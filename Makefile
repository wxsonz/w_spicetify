.PHONY: check build typecheck test check-shape pin

# everything; nothing is done while it fails (PROOF-1)
check: typecheck build test check-shape

build:
	npm run -s build -- --log-level=warning

# tui-hud.ts, core/, sys/, shared/ and tests/ (tsconfig.json)
typecheck:
	npx tsc -p .

test:
	node --test "tests/**/*.test.ts"

check-shape:
	python3 tools/check/contract_doc.py
	python3 tools/check/no_cross.py
	python3 tools/check/no_world.py
	python3 tools/check/style.py

# what the loaded extension produces in the running Spotify (PROOF-3); diff two of these
pin:
	@node tools/pin.mjs
