#!/usr/bin/env python3
"""tools/check/no_cross.py: enforce SHAPE-3 and TS-5 import boundaries."""

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
IMPORT_RE = re.compile(r"""^\s*(?:import|export)\b[^'"]*?from\s+["']([^"']+)["']""", re.M)


def ts_files() -> list[Path]:
    out = []
    if (ROOT / "tui-hud.ts").is_file():
        out.append(ROOT / "tui-hud.ts")
    for folder in ("core", "sys", "tests"):
        base = ROOT / folder
        if base.is_dir():
            out.extend(sorted(base.rglob("*.ts")))
    return out


def folder_of(path: Path) -> str:
    rel = path.relative_to(ROOT).parts
    if len(rel) >= 3 and rel[0] in ("core", "sys"):
        return f"{rel[0]}/{rel[1]}"
    return rel[0]


def main() -> int:
    bad = 0
    for path in ts_files():
        rel_str = str(path.relative_to(ROOT))
        src_folder = folder_of(path)
        text = path.read_text(encoding="utf-8")
        for m in IMPORT_RE.finditer(text):
            spec = m.group(1)
            line = text.count("\n", 0, m.start()) + 1
            if spec.startswith("node:"):
                continue
            if not spec.startswith("."):
                print(f"{rel_str}:{line}: external import '{spec}' (SHAPE-6)")
                bad = 1
                continue
            if not spec.endswith(".ts"):
                print(f"{rel_str}:{line}: missing .ts extension '{spec}' (TS-5)")
                bad = 1
                continue
            target = (path.parent / spec).resolve()
            try:
                t_rel = target.relative_to(ROOT)
            except ValueError:
                print(f"{rel_str}:{line}: import escapes repo '{spec}'")
                bad = 1
                continue
            t_str = str(t_rel)
            t_folder = folder_of(target)
            if src_folder.startswith("core") and t_folder.startswith("sys"):
                print(f"{rel_str}:{line}: core imports sys '{t_str}' (SHAPE-5)")
                bad = 1
            if src_folder != t_folder:
                ok = t_rel.name == "index.ts"
                if not ok:
                    print(
                        f"{rel_str}:{line}: cross-folder inner import '{t_str}' (SHAPE-3)"
                    )
                    bad = 1

    print("no_cross: FAIL" if bad else "no_cross: pass")
    return bad


if __name__ == "__main__":
    sys.exit(main())
