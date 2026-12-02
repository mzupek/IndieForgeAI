#!/bin/bash
# Shot callouts (comic dialog/narration): unit tests, CLI round trip, export 3.1.
# Isolated mktemp + FORGE_DATA_DIR only. Never the live studio.

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

echo "=========================================="
echo "Shot callouts"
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
npx tsx src/shared/storyboard/callouts.test.ts
npx tsx src/shared/storyboard/calloutShapes.test.ts
npx tsx --tsconfig tsconfig.node.json src/core/storage/exportCallouts.test.ts
npx tsx src/shared/storyboard/timelinePointer.test.ts
npx tsx src/shared/storyboard/shotDuration.test.ts

echo "----------------------------------------"
echo "Game-agnostic: no title-specific strings in callout modules"
echo "----------------------------------------"
if grep -RInE 'game-neon-recall|Gate Drone|Neon Recall|memory_pad|hoverboard|Mentor' \
  src/shared/storyboard/callouts.ts \
  src/shared/storyboard/calloutShapes.ts \
  src/renderer/components/CalloutInspector.tsx \
  >/dev/null 2>&1; then
  fail "game-specific strings leaked into callout modules"
fi
pass "no game-specific strings in callout modules"

TEST_DIR=$(mktemp -d -t forge-callouts-XXXXXX)
case "$TEST_DIR" in
  *'Application Support/indie-forge-ai'*) echo "Refusing live studio path: $TEST_DIR"; exit 1 ;;
esac
export FORGE_DATA_DIR="$TEST_DIR"
CLI="node out/cli/forge.js --json"
cleanup() { rm -rf "$TEST_DIR"; }
trap cleanup EXIT

python3 - <<'PY'
import json, os
now = "2026-01-01T00:00:00.000Z"
layer = lambda lid, z, **kw: dict({"id": lid, "zOrder": z, "visible": True, "x": 0.3, "y": 0.6, "scale": 1,
                                  "rotation": 0, "flipX": False, "opacity": 1}, **kw)
studio = {
  "schemaVersion": 2, "createdAt": now, "updatedAt": now,
  "assetPipeline": {
    "schemaVersion": 2, "id": "studio", "name": "Studio", "description": "",
    "games": [
      {"id": "game-a", "name": "Game A", "engine": "unity", "exportRoot": "./exports/a", "createdAt": now, "updatedAt": now},
      {"id": "game-b", "name": "Game B", "engine": "unity", "exportRoot": "./exports/b", "createdAt": now, "updatedAt": now}
    ],
    "characters": [
      {"id": "char-guide", "gameId": "game-a", "name": "Guide", "role": "npc", "tags": [], "createdAt": now, "updatedAt": now},
      {"id": "char-hero", "gameId": "game-a", "name": "Hero", "role": "protagonist", "tags": [], "createdAt": now, "updatedAt": now},
      {"id": "char-other", "gameId": "game-b", "name": "Other", "role": "npc", "tags": [], "createdAt": now, "updatedAt": now}
    ],
    "poses": [], "clips": [], "scenePresets": [], "scenes": [],
    "storyboards": [{"id": "sb-a", "gameId": "game-a", "name": "Board", "shotIds": ["shot-a"], "createdAt": now, "updatedAt": now}],
    "storyboardShots": [{
      "id": "shot-a", "name": "Shot A", "durationSec": 4, "aspectRatio": {"width": 16, "height": 9},
      "layers": [layer("layer-guide", 1, characterId="char-guide"), layer("layer-hero", 2, characterId="char-hero", x=0.7)],
      "cameraTrack": [], "effectsTrack": [], "createdAt": now, "updatedAt": now
    }],
    "exportProfiles": [], "gameDefinitions": [], "visualAssets": [], "assetStates": [], "fonts": [], "palettes": [],
    "eventDefinitions": [], "eventBindings": [], "audioAssets": [],
    "worlds": [], "stages": [], "encounters": [], "regions": [], "enemies": [], "attackTables": [],
    "difficultyProfiles": [], "flags": [], "triggers": [],
    "npcs": [{"id": "npc-guide", "gameId": "game-a", "key": "guide", "characterId": "char-guide", "displayName": "Guide",
              "role": "guide", "placements": [], "schemaVersion": 1, "createdAt": now, "updatedAt": now}],
    "dialogues": [{"id": "dlg-intro", "gameId": "game-a", "key": "intro", "name": "Intro", "startNodeId": "greet",
                   "nodes": [{"id": "greet", "speaker": "npc-guide", "text": "Stay close.", "next": "reply"},
                             {"id": "reply", "speaker": "hero", "text": "Right behind you."}],
                   "schemaVersion": 1, "createdAt": now, "updatedAt": now}],
    "createdAt": now, "updatedAt": now
  }
}
with open(os.path.join(os.environ["FORGE_DATA_DIR"], "studio.json"), "w") as f:
  json.dump(studio, f, indent=2); f.write("\n")
PY
pass "seeded isolated two-game studio"

jget() { python3 -c "import json,sys; d=json.load(sys.stdin); print(eval(sys.argv[1]))" "$1"; }
expect_fail() {
  local label="$1" match="$2"; shift 2
  if "$@" >/tmp/forge-callout-x.json 2>/tmp/forge-callout-x.err; then fail "$label: expected failure"; fi
  grep -q "$match" /tmp/forge-callout-x.err || { cat /tmp/forge-callout-x.err; fail "$label: missing '$match'"; }
  pass "$label refused"
}

echo "----------------------------------------"
echo "CLI: forge shot callout add|list|show|move|update|remove (read order)"
echo "----------------------------------------"
order() { $CLI shot callout list --shot shot-a | jget '",".join(c["id"] for c in d)'; }
kinds() { $CLI shot callout list --shot shot-a | jget '",".join(c["kind"] for c in d)'; }

OUT=$($CLI shot callout add --shot shot-a --kind bubble --speaker char-guide --x 0.62 --y 0.18 \
  --tail char-guide --style shout --dialogue @intro --line greet)
BUBBLE=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
[ "$(printf '%s' "$OUT" | jget 'd["callout"]["dialogueId"]')" = "dlg-intro" ] || fail "dialogue key not stored as id"
[ "$(printf '%s' "$OUT" | jget 'd["index"]')" = "0" ] || fail "first add is index 0"
[ "$(printf '%s' "$OUT" | jget 'len(d["warnings"])')" = "0" ] || fail "unexpected warnings"
printf '%s' "$OUT" | jget '"t" in d["callout"] or "durationSec" in d["callout"]' | grep -q False || fail "timing fields present"
pass "add bubble linked to dialogue line ($BUBBLE)"

OUT=$($CLI shot callout add --shot shot-a --kind caption --text "Narration box." --x 0.5 --y 0.08 --tail layer-hero)
CAPTION=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
printf '%s' "$OUT" | jget 'd["warnings"][0]' | grep -q "Caption boxes draw no tail" || fail "caption tail warning missing"
[ "$(printf '%s' "$OUT" | jget 'd["index"]')" = "1" ] || fail "append goes last"
pass "add caption appends (tail warning)"

OUT=$($CLI shot callout add --shot shot-a --kind thought --text "A thought." --x 0.8 --y 0.25 --tail layer-hero --index 0)
THOUGHT=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
[ "$(printf '%s' "$OUT" | jget 'd["index"]')" = "0" ] || fail "insert index 0"
[ "$(order)" = "$THOUGHT,$BUBBLE,$CAPTION" ] || fail "insert at 0 order: $(order)"
pass "add --index 0 inserts at the front"

OUT=$($CLI shot callout add --shot shot-a --text "Middle." --index 2)
MIDDLE=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
[ "$(order)" = "$THOUGHT,$BUBBLE,$MIDDLE,$CAPTION" ] || fail "insert at 2 order"
OUT=$($CLI shot callout add --shot shot-a --text "Past the end." --index 99)
[ "$(printf '%s' "$OUT" | jget 'd["index"]')" = "4" ] || fail "index past end appends"
LAST=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
pass "insert at 2, index past the end appends"

$CLI shot callout list --shot shot-a | jget '",".join(str(c["order"]) for c in d)' | grep -q "0,1,2,3,4" || fail "list order field"
node out/cli/forge.js shot callout list --shot shot-a | grep -q "#0" || fail "human list shows order"
[ "$($CLI shot callout show --id "$THOUGHT" | jget 'd["shotId"]')" = "shot-a" ] || fail "show"
[ "$($CLI shot callout show --id "$MIDDLE" | jget 'd["order"]')" = "2" ] || fail "show order"
pass "list returns read order with order; show"

OUT=$($CLI shot callout move --id "$LAST" --to 0)
[ "$(printf '%s' "$OUT" | jget 'd["index"]')" = "0" ] || fail "move result index"
[ "$(order)" = "$LAST,$THOUGHT,$BUBBLE,$MIDDLE,$CAPTION" ] || fail "move to 0 order"
$CLI shot callout move --id "$LAST" --to 99 >/dev/null
[ "$(order)" = "$THOUGHT,$BUBBLE,$MIDDLE,$CAPTION,$LAST" ] || fail "move clamps to last"
$CLI shot callout move --id "$MIDDLE" --to 1 >/dev/null
[ "$(order)" = "$THOUGHT,$MIDDLE,$BUBBLE,$CAPTION,$LAST" ] || fail "move to 1 order"
pass "move to front, past end (clamped), and middle"

expect_fail "move unknown id" "Callout not found" $CLI shot callout move --id nope --to 0
expect_fail "move negative" "whole number" $CLI shot callout move --id "$LAST" --to -1
expect_fail "add bad index" "whole number" $CLI shot callout add --shot shot-a --text x --index abc
expect_fail "start flag removed" "unknown option" $CLI shot callout add --shot shot-a --text x --start 1
expect_fail "duration flag removed" "unknown option" $CLI shot callout add --shot shot-a --text x --duration 1
expect_fail "cross-game speaker" "char-other" $CLI shot callout add --shot shot-a --text x --speaker char-other
expect_fail "unknown tail" "Tail target 'nope'" $CLI shot callout add --shot shot-a --text x --tail nope
expect_fail "line without dialogue" "lineId requires dialogueId" $CLI shot callout add --shot shot-a --text x --line greet
expect_fail "bad line" "Line 'nope' not found" $CLI shot callout add --shot shot-a --text x --dialogue dlg-intro --line nope
expect_fail "empty text" "Callout text is required" $CLI shot callout add --shot shot-a --text ""
expect_fail "anchor range" "anchor x must be in" $CLI shot callout add --shot shot-a --text x --x 1.5
expect_fail "bad kind" "bubble, caption, thought" $CLI shot callout add --shot shot-a --text x --kind shout
expect_fail "empty update" "at least one field" $CLI shot callout update --id "$THOUGHT"
[ "$(order)" = "$THOUGHT,$MIDDLE,$BUBBLE,$CAPTION,$LAST" ] || fail "refused writes changed order"

OUT=$($CLI shot callout update --id "$BUBBLE" --line reply)
printf '%s' "$OUT" | jget 'd["warnings"][0]' | grep -q "differs from dialogue line speaker" || fail "speaker mismatch warning"
$CLI shot callout update --id "$BUBBLE" --line greet --text "" >/dev/null
OUT=$($CLI shot callout update --id "$THOUGHT" --style "" --x 0.3)
[ "$(printf '%s' "$OUT" | jget 'd["callout"].get("styleKey")')" = "None" ] || fail "style clear"
[ "$(printf '%s' "$OUT" | jget 'd["callout"]["anchor"]["x"]')" = "0.3" ] || fail "anchor update"
[ "$(order)" = "$THOUGHT,$MIDDLE,$BUBBLE,$CAPTION,$LAST" ] || fail "update must not reorder"
pass "update: retarget line (warning), clear field, move anchor; order unchanged"

$CLI shot update --id shot-a --duration 1 >/dev/null || fail "callouts must not block shrinking the shot"
$CLI shot update --id shot-a --duration 4 >/dev/null
pass "no shrink guard for callouts"

expect_fail "dialogue remove guard" "shot callout" $CLI dialogue remove @intro --game game-a

echo "----------------------------------------"
echo "Legacy timing fields are tolerated"
echo "----------------------------------------"
python3 - <<'PY'
import json, os
path = os.path.join(os.environ["FORGE_DATA_DIR"], "studio.json")
d = json.load(open(path))
shot = d["assetPipeline"]["storyboardShots"][0]
shot["callouts"][0].update({"t": 1.0, "durationSec": 2.0, "startMs": 1000, "durationMs": 2000})
json.dump(d, open(path, "w"), indent=2)
PY
$CLI shot callout list --shot shot-a | jget 'any(k in c for c in d for k in ("t","durationSec","startMs","durationMs"))' | grep -q False || fail "legacy timing not stripped on load"
pass "legacy timing fields stripped on load"

echo "----------------------------------------"
echo "Export 3.1: storyboards[].shots[].callouts[] (order = index)"
echo "----------------------------------------"
EXPORT_DIR="$TEST_DIR/export"
node out/cli/forge.js --data-dir "$TEST_DIR" export game-a --manifest-version 3 --target "$EXPORT_DIR" >/dev/null
python3 - "$EXPORT_DIR/manifest.json" "$THOUGHT,$MIDDLE,$BUBBLE,$CAPTION,$LAST" <<'PY'
import json, sys
m = json.load(open(sys.argv[1])); want = sys.argv[2].split(",")
assert m["schemaVersion"] == 3 and m["schemaMinor"] == 1, (m["schemaVersion"], m["schemaMinor"])
errs = [e for e in (m.get("validation") or {}).get("errors") or [] if "callout" in e]
assert not errs, errs
cs = m["storyboards"][0]["shots"][0]["callouts"]
assert [c["id"] for c in cs] == want, [c["id"] for c in cs]
assert [c["order"] for c in cs] == list(range(len(cs))), [c["order"] for c in cs]
for c in cs:
  assert list(c.keys()) == sorted(c.keys()), c
  assert not ({"startMs", "durationMs", "t", "durationSec"} & set(c)), c
by = {c["id"]: c for c in cs}
b = by[want[2]]
assert b["text"] == "Stay close." and b["dialogueId"] == "dlg-intro" and b["lineId"] == "greet"
assert b["tailTargetKind"] == "character" and b["tailLayerId"] == "layer-guide"
assert "tailTargetId" not in by[want[3]], "caption has no tail"
assert by[want[0]]["tailLayerId"] == "layer-hero"
print("manifest callouts ok")
PY
pass "export emits callouts in read order (schemaMinor 1, order = index, canonical keys)"

$CLI layer remove --shot shot-a --id layer-hero >/dev/null
[ "$($CLI shot callout show --id "$THOUGHT" | jget 'd["callout"].get("tailTargetId")')" = "None" ] || fail "tail not cleared"
pass "layer removal clears dangling tail"

for id in "$BUBBLE" "$CAPTION" "$THOUGHT" "$MIDDLE" "$LAST"; do $CLI shot callout remove --id "$id" >/dev/null; done
[ "$($CLI shot callout list --shot shot-a | jget 'len(d)')" = "0" ] || fail "remove"
node out/cli/forge.js --data-dir "$TEST_DIR" export game-a --manifest-version 3 --target "$EXPORT_DIR" >/dev/null
python3 -c "import json,sys; s=json.load(open(sys.argv[1]))['storyboards'][0]['shots'][0]; assert 'callouts' not in s, s" "$EXPORT_DIR/manifest.json"
pass "remove all; export omits empty callouts"

echo "=========================================="
echo -e "${GREEN}Shot callout tests passed${NC}"
echo "=========================================="
