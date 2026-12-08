#!/usr/bin/env python3
"""tools/check/contract_doc.py: enforce SHAPE-2 (CONTRACT.md + index.ts)."""

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
REQUIRED_TOP = ["AGENTS.md", "CLAUDE.md", "tui-hud.ts"]
REQUIRED_SECTIONS = ["## Job", "## Owns", "## Publishes", "## Behaviours"]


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

    print("contract_doc: FAIL" if bad else "contract_doc: pass")
    return bad


if __name__ == "__main__":
    sys.exit(main())
