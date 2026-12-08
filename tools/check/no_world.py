#!/usr/bin/env python3
"""tools/check/no_world.py: enforce SHAPE-5 (pure core) and CODE-5 (no mutable globals)."""

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
FORBIDDEN_IN_CORE = [
    (re.compile(r"""from\s+["']node:(?:fs|child_process|os|path|url)"""), "node I/O import"),
    (re.compile(r"\bprocess\."), "process access"),
    (re.compile(r"\bDate\.now\s*\("), "Date.now() clock read"),
    (re.compile(r"\bnew\s+Date\s*\(\s*\)"), "new Date() clock read"),
    (re.compile(r"\bfetch\s*\("), "network fetch"),
    (re.compile(r"\bconsole\."), "console output"),
    (re.compile(r"\bMath\.random\s*\("), "Math.random()"),
    (re.compile(r"\b(?:document|window|localStorage|Spicetify|navigator)\b"), "browser or Spotify access"),
    (re.compile(r"\b(?:setTimeout|setInterval|requestAnimationFrame|performance)\b"), "timer or clock"),
    (re.compile(r"\bgetComputedStyle\b"), "computed style read"),
]
MODULE_LET = re.compile(r"^(?:export\s+)?let\s+\w+", re.M)


def strip_comments(text: str) -> str:
    """Blank out // and /* */ comments, keeping offsets and newlines: a comment that
    says "window" is not a finding. Strings are kept (an import path is a string)."""
    out = []
    i = 0
    n = len(text)
    while i < n:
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
        elif text[i] in "\"'`":
            q = text[i]
            j = i + 1
            while j < n and text[j] != q:
                j += 2 if text[j] == "\\" else 1
            out.append(text[i:j + 1])
            i = j + 1
        else:
            out.append(text[i])
            i += 1
    return "".join(out)


def main() -> int:
    bad = 0
    for path in sorted((ROOT / "core").rglob("*.ts")):
        rel = path.relative_to(ROOT)
        text = strip_comments(path.read_text(encoding="utf-8"))
        for pat, desc in FORBIDDEN_IN_CORE:
            for m in pat.finditer(text):
                line = text.count("\n", 0, m.start()) + 1
                print(f"{rel}:{line}: {desc} in core/ (SHAPE-5/CODE-5)")
                bad = 1
        for m in MODULE_LET.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            print(f"{rel}:{line}: module-level mutable let (CODE-5)")
            bad = 1

    for path in sorted((ROOT / "sys").rglob("*.ts")) if (ROOT / "sys").is_dir() else []:
        rel = path.relative_to(ROOT)
        text = strip_comments(path.read_text(encoding="utf-8"))
        for m in MODULE_LET.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            print(f"{rel}:{line}: module-level mutable let (CODE-5)")
            bad = 1

    print("no_world: FAIL" if bad else "no_world: pass")
    return bad


if __name__ == "__main__":
    sys.exit(main())
