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


def main() -> int:
    bad = 0
    for path in sorted((ROOT / "core").rglob("*.ts")):
        rel = path.relative_to(ROOT)
        text = path.read_text(encoding="utf-8")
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
        text = path.read_text(encoding="utf-8")
        for m in MODULE_LET.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            print(f"{rel}:{line}: module-level mutable let (CODE-5)")
            bad = 1

    print("no_world: FAIL" if bad else "no_world: pass")
    return bad


if __name__ == "__main__":
    sys.exit(main())
