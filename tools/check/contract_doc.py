#!/usr/bin/env python3
"""tools/check/contract_doc.py: enforce SHAPE-2/3: every folder has a CONTRACT.md and an
index.ts, and every name the index.ts exports is named (in backticks) in the contract."""

from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
REQUIRED_TOP = ["AGENTS.md", "CLAUDE.md", "tui-hud.ts"]
REQUIRED_SECTIONS = ["## Job", "## Owns", "## Publishes", "## Behaviours"]
# `export { a, b as c } from`, `export type { ... } from`, `export function|const|type x`
EXPORT_LIST = re.compile(r"^export\s+(?:type\s+)?\{([^}]*)\}", re.M)
EXPORT_ONE = re.compile(
    r"^export\s+(?:async\s+)?(?:function|const|let|type|interface|class)\s+(\w+)", re.M
)


def exported_names(index: Path) -> list[str]:
    """Every name index.ts makes public (the alias, for `a as b`)."""
    text = index.read_text(encoding="utf-8")
    names = [m.group(1) for m in EXPORT_ONE.finditer(text)]
    for m in EXPORT_LIST.finditer(text):
        for part in m.group(1).split(","):
            part = part.strip()
            if part:
                names.append(part.split(" as ")[-1].strip())
    return names


def main() -> int:
    bad = 0
    for rel in REQUIRED_TOP:
        if not (ROOT / rel).is_file():
            print(f"missing top file: {rel} (SHAPE-4)")
            bad = 1

    for parent in ("core", "sys"):
        base = ROOT / parent
        if not base.is_dir():
            continue  # the folders are being cut out of tui-hud.ts one at a time
        for child in sorted(base.iterdir()):
            if not child.is_dir():
                continue
            rel = child.relative_to(ROOT)
            contract = child / "CONTRACT.md"
            index = child / "index.ts"
            if not contract.is_file():
                print(f"{rel}: missing CONTRACT.md (SHAPE-2)")
                bad = 1
            else:
                text = contract.read_text(encoding="utf-8")
                lines = text.splitlines()
                if len(lines) > 80:
                    print(f"{rel}/CONTRACT.md: {len(lines)} lines (>80)")
                    bad = 1
                for sec in REQUIRED_SECTIONS:
                    if sec not in text:
                        print(f"{rel}/CONTRACT.md: missing '{sec}' (SHAPE-2)")
                        bad = 1
            if not index.is_file():
                print(f"{rel}: missing index.ts (SHAPE-3)")
                bad = 1
            elif contract.is_file():
                text = contract.read_text(encoding="utf-8")
                for name in exported_names(index):
                    if not re.search(r"`" + re.escape(name) + r"\b", text):
                        print(f"{rel}/index.ts: exports '{name}', not in CONTRACT.md (SHAPE-2)")
                        bad = 1

    print("contract_doc: FAIL" if bad else "contract_doc: pass")
    return bad


if __name__ == "__main__":
    sys.exit(main())
