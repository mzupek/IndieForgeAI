#!/bin/bash
# Encounter asset slots: unit tests, CLI round trip (forge encounter slot list|set|clear), export.
# Isolated mktemp + FORGE_DATA_DIR only. Never the live studio.

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

echo "=========================================="
echo "Encounter asset slots"
echo "=========================================="

if [ ! -f out/cli/forge.js ]; then
  echo "out/cli/forge.js is missing. Run npm run build first."
  exit 1
fi

fail() { echo -e "${RED}✗ $1${NC}"; exit 1; }
pass() { echo -e "${GREEN}✓ $1${NC}"; }

echo "----------------------------------------"
echo "Unit (tsx, no Electron)"
echo "----------------------------------------"
npx tsx --tsconfig tsconfig.node.json src/shared/gameSettings/assetSlots.test.ts
npx tsx --tsconfig tsconfig.node.json src/core/storage/exportAssetSlots.test.ts

echo "----------------------------------------"
echo "Game-agnostic: no title-specific strings in slot modules"
echo "----------------------------------------"
if grep -RInE 'game-neon-recall|Gate Drone|Neon Recall|memory_pad|hoverboard' \
  src/shared/gameSettings/assetSlots.ts \
  src/shared/gameSettings/assetSlotUsage.ts \
  src/renderer/components/EncounterAssetSlots.tsx \
  >/dev/null 2>&1; then
  fail "game-specific strings leaked into slot modules"
fi
pass "no game-specific strings in slot modules"

TEST_DIR=$(mktemp -d -t forge-slots-XXXXXX)
case "$TEST_DIR" in
  *'Application Support/indie-forge-ai'*) echo "Refusing live studio path: $TEST_DIR"; exit 1 ;;
esac
export FORGE_DATA_DIR="$TEST_DIR"
CLI="node out/cli/forge.js --json"
cleanup() { rm -rf "$TEST_DIR"; }
trap cleanup EXIT

# Seed from the shared neutral fixture, with real (tiny) files so export can package them.
cat > "$TEST_DIR/seed.ts" <<TS
import { writeFileSync } from 'fs'
import { assetSlotsTestPipeline } from '$PWD/src/shared/gameSettings/assetSlots.fixture'
writeFileSync('$TEST_DIR/pipeline.json', JSON.stringify(assetSlotsTestPipeline()))
TS
npx tsx --tsconfig tsconfig.node.json "$TEST_DIR/seed.ts"
rm -f "$TEST_DIR/seed.ts"
python3 - <<'PY'
import base64, json, os
d = os.environ["FORGE_DATA_DIR"]
p = json.load(open(os.path.join(d, "pipeline.json")))
os.remove(os.path.join(d, "pipeline.json"))
files = os.path.join(d, "files"); os.makedirs(files)
png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==")
def put(name, data):
  path = os.path.join(files, name); open(path, "wb").write(data); return path
for a in p["visualAssets"]:
  if a.get("image"): a["image"] = put(a["id"] + ".png", png)
for s in p["assetStates"]: s["file"] = put(s["id"] + ".png", png)
for a in p["audioAssets"]: a["file"] = put(a["id"] + ".wav", b"RIFF0000WAVEfmt ")
for s in p["poses"]: s["file"] = put(s["id"] + ".png", png)
studio = {"schemaVersion": 2, "createdAt": p["createdAt"], "updatedAt": p["updatedAt"], "assetPipeline": p}
json.dump(studio, open(os.path.join(d, "studio.json"), "w"), indent=2)
PY
pass "seeded isolated studio from the shared fixture"

jget() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
expect_fail() {
  local label="$1" match="$2"; shift 2
  if "$@" >/tmp/forge-slots-x.json 2>/tmp/forge-slots-x.err; then fail "$label: expected failure"; fi
  grep -q "$match" /tmp/forge-slots-x.err || { cat /tmp/forge-slots-x.err; fail "$label: missing '$match'"; }
  pass "$label refused"
}
ENC="enc-hover"
G="--game game-a"
bd() { $CLI encounter slot list $ENC $G | jget '",".join(i["visualAssetId"] + ":" + str(i["parallax"]) for i in [r for r in d["slots"] if r["spec"]["key"]=="backdrop"][0]["binding"])'; }

echo "----------------------------------------"
echo "CLI: forge encounter slot list|set|clear"
echo "----------------------------------------"
OUT=$($CLI encounter slot list $ENC $G)
[ "$(printf '%s' "$OUT" | jget 'd["moduleId"]')" = "hover_test" ] || fail "list module id"
[ "$(printf '%s' "$OUT" | jget 'd["slots"][0]["spec"]["key"]')" = "road" ] || fail "list starts with the first template slot"
[ "$(printf '%s' "$OUT" | jget 'len([s for s in d["slots"] if not s["empty"]])')" = "0" ] || fail "fresh encounter has no bindings"
printf '%s' "$OUT" | jget 'd["warnings"][0]' | grep -q "empty asset slot" || fail "empty-slot warning"
node out/cli/forge.js encounter slot list $ENC $G | grep -q "commFrame .*fallback" || fail "human list shows fallback"
pass "list: template order, nothing bound, one empty-slot warning, fallback hints"

OUT=$($CLI encounter slot set $ENC $G --slot road --asset road)
[ "$(printf '%s' "$OUT" | jget 'd["record"]["assetSlots"]["road"]["visualAssetId"]')" = "va-road" ] || fail "road stored as id"
$CLI encounter slot set $ENC $G --slot jump --audio Jump >/dev/null
OUT=$($CLI encounter slot set $ENC $G --slot buttonJump --asset btn --states normal,pressed)
[ "$(printf '%s' "$OUT" | jget 'd["record"]["assetSlots"]["buttonJump"]["stateIds"]')" = "['st-normal', 'st-pressed']" ] || fail "state names stored as ids"
OUT=$($CLI encounter slot set $ENC $G --slot rider --character @rider --pose ride=ride,leanLeft=lean_left)
[ "$(printf '%s' "$OUT" | jget 'd["record"]["assetSlots"]["rider"]["poses"]["leanLeft"]')" = "lean_left" ] || fail "rider poses"
pass "set visual / states / audio / character by name, key and @key (stored as ids)"

$CLI encounter slot set $ENC $G --slot backdrop --asset back2 --parallax 0.8 >/dev/null
$CLI encounter slot set $ENC $G --slot backdrop --asset back1 --parallax 0.2 --index 0 >/dev/null
[ "$(bd)" = "va-back1:0.2,va-back2:0.8" ] || fail "insert at 0: $(bd)"
$CLI encounter slot set $ENC $G --slot backdrop --asset road --parallax 0 --index 1 --replace >/dev/null
[ "$(bd)" = "va-back1:0.2,va-road:0" ] || fail "replace at 1: $(bd)"
$CLI encounter slot set $ENC $G --slot backdrop --asset back2 --parallax 1 --index 99 >/dev/null
[ "$(bd)" = "va-back1:0.2,va-road:0,va-back2:1" ] || fail "index past end appends: $(bd)"
pass "array: append, insert at index, replace, clamp (index = draw order)"

OUT=$($CLI encounter slot set $ENC $G --slot jump --audio Loop)
printf '%s' "$OUT" | jget 'd["warnings"][0]["message"]' | grep -q "expects sfx" || fail "wrong audio kind should warn"
$CLI encounter slot set $ENC $G --slot jump --audio Jump >/dev/null
OUT=$($CLI encounter slot set $ENC $G --slot shardSymbols --asset back1 --icon icon128)
printf '%s' "$OUT" | jget '[w["message"] for w in d["warnings"]]' | grep -q "Icon is 128x128, expected 256x256" || fail "non-256 icon should warn"
$CLI encounter slot clear $ENC $G --slot shardSymbols >/dev/null
pass "warnings (not errors): wrong audio kind, non-256 icon"

expect_fail "unknown slot" "Unknown asset slot 'nope'" $CLI encounter slot set $ENC $G --slot nope --asset road
expect_fail "other-game asset" "belongs to game" $CLI encounter slot set $ENC $G --slot road --asset va-other
expect_fail "unknown state" "no state 'glow'" $CLI encounter slot set $ENC $G --slot buttonJump --asset btn --states glow
expect_fail "unknown pose slot" "Unknown pose slot" $CLI encounter slot set $ENC $G --slot rider --character rider --pose ride=nope
expect_fail "missing parallax" "needs --parallax" $CLI encounter slot set $ENC $G --slot backdrop --asset back1
expect_fail "parallax range" "0 to 1" $CLI encounter slot set $ENC $G --slot backdrop --asset back1 --parallax 2
expect_fail "wrong bind flag" "pass --audio" $CLI encounter slot set $ENC $G --slot jump --asset road
expect_fail "bad index" "whole number" $CLI encounter slot set $ENC $G --slot backdrop --asset back1 --parallax 0.1 --index x
expect_fail "unknown encounter" "not found" $CLI encounter slot list nope $G
[ "$(bd)" = "va-back1:0.2,va-road:0,va-back2:1" ] || fail "refused writes changed the backdrop"

OUT=$($CLI encounter slot set $ENC $G --slot road --asset va-icon256 --dry-run)
[ "$(printf '%s' "$OUT" | jget 'd["dryRun"]')" = "True" ] || fail "dry-run flag"
[ "$($CLI encounter slot list $ENC $G | jget '[s for s in d["slots"] if s["spec"]["key"]=="road"][0]["binding"]["visualAssetId"]')" = "va-road" ] || fail "dry-run wrote"
pass "refusals leave the studio untouched; --dry-run writes nothing"

$CLI encounter update $ENC $G --name "Renamed" >/dev/null
[ "$($CLI encounter slot list $ENC $G | jget 'len([s for s in d["slots"] if not s["empty"]])')" = "5" ] || fail "encounter update wiped slots"
pass "encounter update keeps slots"

echo "----------------------------------------"
echo "Guards: assets and characters bound to a slot cannot be removed"
echo "----------------------------------------"
expect_fail "visual in use" "encounter" $CLI asset delete va-road $G
expect_fail "state in use" "encounter" $CLI asset-state delete st-pressed $G
expect_fail "audio in use" "encounter" $CLI audio remove aud-jump $G
expect_fail "character in use" "encounter" $CLI character delete char-rider $G
pass "removal guards name the encounter slot"

echo "----------------------------------------"
echo "Module template: forge game module update --asset-slot-specs"
echo "----------------------------------------"
expect_fail "bad spec json" "Invalid JSON" $CLI game module update hover_test $G --asset-slot-specs "{"
expect_fail "bad spec" "key must start with a lowercase letter" $CLI game module update hover_test $G --asset-slot-specs '[{"key":"Bad","label":"x","bind":"visual"}]'
expect_fail "drop bound slot" "Cannot drop asset slot" $CLI game module update hover_test $G --asset-slot-specs '[{"key":"bg","label":"Background","bind":"visual"}]'
$CLI game module list $G | jget '[m for m in d["modules"] if m["id"]=="hover_test"][0]["assetSlotSpecs"][0]["key"]' | grep -q road || fail "module list shows the effective template"
pass "template validation and drop guard; list shows the effective template"

echo "----------------------------------------"
echo "content export / apply round trip"
echo "----------------------------------------"
CONTENT_DIR="$TEST_DIR/content"
$CLI content export $G --out "$CONTENT_DIR" >/dev/null
python3 - "$CONTENT_DIR/content.json" <<'PY'
import json, sys
c = json.load(open(sys.argv[1]))
e = c["encounters"][0]
assert "assetSlots" in e and e["assetSlots"]["road"]["visualAssetId"] == "va-road", e.get("assetSlots")
print("content.json carries assetSlots")
PY
$CLI encounter slot clear $ENC $G --slot road >/dev/null
OUT=$($CLI content apply $G --file "$CONTENT_DIR/content.json")
[ "$($CLI encounter slot list $ENC $G | jget '[s for s in d["slots"] if s["spec"]["key"]=="road"][0]["binding"]["visualAssetId"]')" = "va-road" ] || fail "content apply did not restore the slot"
OUT=$($CLI content apply $G --file "$CONTENT_DIR/content.json")
[ "$(printf '%s' "$OUT" | jget 'len(d["updates"]) + len(d["creates"])')" = "0" ] || fail "re-apply should report no changes"
pass "content export carries assetSlots; apply restores them; re-apply is a no-op"

echo "----------------------------------------"
echo "Export 3.1: encounters[].assetSlots, settings.modules[].assetSlotSpecs"
echo "----------------------------------------"
EXPORT_DIR="$TEST_DIR/export"
node out/cli/forge.js --data-dir "$TEST_DIR" export game-a --manifest-version 3 --target "$EXPORT_DIR" >/dev/null
python3 - "$EXPORT_DIR/manifest.json" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
assert m["schemaVersion"] == 3 and m["schemaMinor"] == 1, (m["schemaVersion"], m["schemaMinor"])
val = m.get("validation") or {}
errs = [e for e in val.get("errors") or [] if "slot" in e.lower()]
assert not errs, errs
warns = [w for w in val.get("warnings") or [] if "empty asset slot" in w]
assert len(warns) == 1, warns
enc = m["encounters"][0]
s = enc["assetSlots"]
assert list(s.keys()) == sorted(s.keys()), list(s.keys())
assert [i["visualAssetId"] for i in s["backdrop"]] == ["va-back1", "va-road", "va-back2"]
assert [i["parallax"] for i in s["backdrop"]] == [0.2, 0, 1]
assert s["buttonJump"] == {"stateIds": ["st-normal", "st-pressed"], "visualAssetId": "va-btn"}
assert s["jump"] == {"audioAssetId": "aud-jump"}
assert s["rider"]["characterId"] == "char-rider" and s["rider"]["poses"] == {"leanLeft": "lean_left", "ride": "ride"}
assert "/" not in json.dumps(s).replace("//", ""), "no paths"
mod = [x for x in m["settings"]["modules"] if x["id"] == "hover_test"][0]
keys = [x["key"] for x in mod["assetSlotSpecs"]]
assert keys[:2] == ["road", "backdrop"] and "rider" in keys and "heartsHud" in keys, keys
print("manifest slots ok:", len(keys), "specs")
PY
pass "export: ids only, canonical order, array order kept, template stamped, one empty-slot warning, no errors"

$CLI encounter slot clear $ENC $G --slot backdrop --index 0 >/dev/null
[ "$(bd)" = "va-road:0,va-back2:1" ] || fail "clear --index"
for k in backdrop road jump buttonJump rider; do $CLI encounter slot clear $ENC $G --slot "$k" >/dev/null; done
[ "$($CLI encounter slot clear $ENC $G --slot road | jget 'd["cleared"]')" = "False" ] || fail "clear twice"
node out/cli/forge.js --data-dir "$TEST_DIR" export game-a --manifest-version 3 --target "$EXPORT_DIR" >/dev/null
python3 -c "import json,sys; e=json.load(open(sys.argv[1]))['encounters'][0]; assert 'assetSlots' not in e, e" "$EXPORT_DIR/manifest.json"
pass "clear item / slot; export omits empty assetSlots"

echo "=========================================="
echo -e "${GREEN}Encounter asset slot tests passed${NC}"
echo "=========================================="
