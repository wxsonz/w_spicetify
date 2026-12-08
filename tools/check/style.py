#!/usr/bin/env python3
"""tools/check/style.py: enforce CODE-9, CODE-10, TS-5 and TS-8 on the typed folders.

Covers tui-hud.ts, core/, sys/, shared/ and tests/. Ported from ../usg/tools/check/style.py, plus nested ternaries and the
parameter limit for arrow functions and inner named functions."""

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
SNAKE_FILE = re.compile(r"^[a-z][a-z0-9_]*(\.test|\.d)?\.ts$")
KR_BRACE = re.compile(
    r"^\t*(?:export\s+)?(?:async\s+)?(?:function\b|if\s*\(|else\b|for\s*\(|while\s*\(|try\b|catch\b|switch\s*\().*\{\s*$"
)
# every named function, top-level or inner (`(function lay(...)` too)
FUNC_DEF = re.compile(r"\bfunction\s+([a-zA-Z0-9_]+)(?:<[^>]*>)?\s*\(")
# an arrow function bound to a name: `const name = (...) =>` (its list may span lines)
ARROW_DEF = re.compile(r"\b(?:const|let)\s+([a-zA-Z0-9_]+)\s*(?::[^=]+)?=\s*(?:async\s+)?\(")
# a ternary `?`: not `?.`, `??`, `?:` (optional member) or `?)` (optional parameter)
TERNARY = re.compile(r"(?<!\?)\?(?![?.:)=])")
BAD_TS = [
    (re.compile(r":\s*any\b|\bas\s+any\b"), "forbidden 'any' (TS-5)"),
    (re.compile(r"@ts-ignore|@ts-expect-error"), "forbidden @ts-ignore (TS-5)"),
]


def ts_files() -> list[Path]:
    out = [ROOT / "tui-hud.ts"]
    for folder in ("core", "sys", "shared", "tests"):
        base = ROOT / folder
        if base.is_dir():
            out.extend(sorted(base.rglob("*.ts")))
    return out


def count_params(raw: str) -> int:
    text = raw.strip().replace("=>", "  ")  # an arrow's `>` is not a bracket
    if not text:
        return 0
    depth = 0
    count = 1
    for ch in text:
        if ch in "([{<":
            depth += 1
        elif ch in ")]}>":
            depth -= 1
        elif ch == "," and depth == 0:
            count += 1
    # ignore trailing comma
    if text.endswith(","):
        count -= 1
    return count


def regex_can_start(text: str, i: int) -> bool:
    """A `/` at i starts a regex literal when what comes before it can't end a value:
    an operator, an opening bracket, a comma, or `return` (else it is a division)."""
    before = text[:i].rstrip()
    if not before:
        return True
    if re.search(r"\breturn$", before):
        return True
    return before[-1] in "=(,:;!&|?{}[+-*%<>~^"


def regex_end(text: str, i: int) -> int:
    """The offset just after the regex literal (and its flags) starting at i."""
    j = i + 1
    in_class = False
    while j < len(text) and text[j] != "\n":
        c = text[j]
        if c == "\\":
            j += 2
            continue
        if c == "[":
            in_class = True
        elif c == "]":
            in_class = False
        elif c == "/" and not in_class:
            j += 1
            while j < len(text) and text[j].isalpha():
                j += 1
            return j
        j += 1
    return j


def strip_noise(text: str) -> str:
    """Blank out comments and string / template contents, keeping offsets and newlines."""
    out = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        two = text[i:i + 2]
        if two == "//":
            j = text.find("\n", i)
            j = n if j < 0 else j
            out.append(" " * (j - i))
            i = j
        elif two == "/*":
            j = text.find("*/", i + 2)
            j = n if j < 0 else j + 2
            out.append(re.sub(r"[^\n]", " ", text[i:j]))
            i = j
        elif ch == "/" and regex_can_start(text, i):
            j = regex_end(text, i)
            out.append("/" + re.sub(r"[^\n]", " ", text[i + 1:j - 1]) + "/")
            i = j
        elif ch in "\"'`":
            j = i + 1
            while j < n and text[j] != ch:
                j += 2 if text[j] == "\\" else 1
            out.append(ch + re.sub(r"[^\n]", " ", text[i + 1:j]) + ch)
            i = j + 1
        else:
            out.append(ch)
            i += 1
    return "".join(out)


CSS_MARK = "/* css */"


def template_text(text: str, i: int, found: set[int]) -> int:
    """From just after a template's opening backtick: add the offsets of its literal
    text (and of templates nested in its `${…}`) to found; the offset after its end."""
    while i < len(text) and text[i] != "`":
        if text.startswith("${", i):
            i = template_code(text, i + 2, found)
            continue
        step = 2 if text[i] == "\\" else 1
        found.update(k for k in range(i, i + step) if text[k] != "\n")
        i += step
    return i + 1


def template_code(text: str, i: int, found: set[int]) -> int:
    """From just after `${`: the offset after the `}` that closes it."""
    depth = 1
    while i < len(text) and depth:
        ch = text[i]
        if ch == "`":
            i = template_text(text, i + 1, found)
            continue
        if ch in "\"'":
            i += 1
            while i < len(text) and text[i] != ch:
                i += 2 if text[i] == "\\" else 1
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
        i += 1
    return i


def css_offsets(text: str) -> set[int]:
    """The offsets of the text of every template literal marked `/* css */`
    (decisions/002): free of the column and tab rules."""
    found: set[int] = set()
    for m in re.finditer(re.escape(CSS_MARK) + r"\s*`", text):
        template_text(text, m.end(), found)
    return found


def param_list(code: str, open_at: int) -> str:
    """The text between the parenthesis at open_at and its partner."""
    depth = 0
    for j in range(open_at, len(code)):
        if code[j] == "(":
            depth += 1
        elif code[j] == ")":
            depth -= 1
            if depth == 0:
                return code[open_at + 1:j]
    return ""


def statements(code: str):
    """(start offset, text) of each piece between ; { and } at any depth."""
    start = 0
    for m in re.finditer(r"[;{}]", code):
        yield start, code[start:m.start()]
        start = m.end()
    yield start, code[start:]


def main() -> int:
    bad = 0
    for path in ts_files():
        rel = path.relative_to(ROOT)
        # the wiring file is named after the extension (decisions/001)
        if not SNAKE_FILE.match(path.name) and path != ROOT / "tui-hud.ts":
            print(f"{rel}: filename not snake_case (CODE-10)")
            bad = 1
        text = path.read_text(encoding="utf-8")
        lines = text.splitlines()
        if lines:
            first = lines[0]
            if first.startswith("#!"):
                first = lines[1] if len(lines) > 1 else ""
            if not first.startswith("//"):
                print(f"{rel}:1: missing top header comment (CODE-9)")
                bad = 1

        css = css_offsets(text)
        at = 0
        for idx, line in enumerate(text.split("\n")[:len(lines)], 1):
            own = "".join(c for k, c in enumerate(line, at) if k not in css)
            in_css = at in css
            at += len(line) + 1
            if not in_css and line.startswith(" ") and not line.lstrip().startswith("*"):
                print(f"{rel}:{idx}: leading spaces instead of tabs (CODE-10)")
                bad = 1
            col = len(own.expandtabs(4))
            if col > 80:
                print(f"{rel}:{idx}: {col} cols (>80, CODE-10)")
                bad = 1
            if KR_BRACE.match(strip_noise(line)):
                print(f"{rel}:{idx}: K&R brace instead of Allman (CODE-10)")
                bad = 1

        code = strip_noise("".join(
            " " if k in css else c for k, c in enumerate(text)))
        for pat in (FUNC_DEF, ARROW_DEF):
            for m in pat.finditer(code):
                n = count_params(param_list(code, m.end() - 1))
                if n > 4:
                    line = code.count("\n", 0, m.start()) + 1
                    print(f"{rel}:{line}: {m.group(1)} takes {n} params (>4, CODE-10)")
                    bad = 1

        for at, piece in statements(code):
            if len(TERNARY.findall(piece)) > 1:
                line = code.count("\n", 0, at + len(piece) - len(piece.lstrip())) + 1
                print(f"{rel}:{line}: nested ternary (TS-8)")
                bad = 1

        for pat, msg in BAD_TS:
            for m in pat.finditer(code):
                line = text.count("\n", 0, m.start()) + 1
                print(f"{rel}:{line}: {msg}")
                bad = 1

    print("style: FAIL" if bad else "style: pass")
    return bad


if __name__ == "__main__":
    sys.exit(main())
