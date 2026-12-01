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
echo "CLI: forge shot callout add|list|show|update|remove"
echo "----------------------------------------"
OUT=$($CLI shot callout add --shot shot-a --kind bubble --speaker char-guide --x 0.62 --y 0.18 \
  --tail char-guide --start 0.5 --duration 2.5 --style shout --dialogue @intro --line greet)
BUBBLE=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
[ "$(printf '%s' "$OUT" | jget 'd["callout"]["dialogueId"]')" = "dlg-intro" ] || fail "dialogue key not stored as id"
[ "$(printf '%s' "$OUT" | jget 'len(d["warnings"])')" = "0" ] || fail "unexpected warnings"
pass "add bubble linked to dialogue line ($BUBBLE)"

OUT=$($CLI shot callout add --shot shot-a --kind caption --text "Meanwhile, across town." --x 0.5 --y 0.08 \
  --start-ms 0 --duration-ms 1250 --tail layer-hero)
CAPTION=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
printf '%s' "$OUT" | jget 'd["warnings"][0]' | grep -q "Caption boxes draw no tail" || fail "caption tail warning missing"
pass "add caption (ms options) with tail warning"

OUT=$($CLI shot callout add --shot shot-a --kind thought --text "Is this the right way?" --x 0.8 --y 0.25 \
  --tail layer-hero --start 3 --duration 1)
THOUGHT=$(printf '%s' "$OUT" | jget 'd["callout"]["id"]')
pass "add thought"

[ "$($CLI shot callout list --shot shot-a | jget '",".join(c["kind"] for c in d)')" = "caption,bubble,thought" ] \
  || fail "list not sorted by start"
node out/cli/forge.js shot callout list --shot shot-a | grep -q "bubble" || fail "human list"
[ "$($CLI shot callout show --id "$THOUGHT" | jget 'd["shotId"]')" = "shot-a" ] || fail "show"
pass "list (sorted) and show"

expect_fail "end past shot" "after shot duration 4s" $CLI shot callout add --shot shot-a --text x --start 3.5 --duration 1
expect_fail "cross-game speaker" "char-other" $CLI shot callout add --shot shot-a --text x --speaker char-other
expect_fail "unknown tail" "Tail target 'nope'" $CLI shot callout add --shot shot-a --text x --tail nope
expect_fail "line without dialogue" "lineId requires dialogueId" $CLI shot callout add --shot shot-a --text x --line greet
expect_fail "bad line" "Line 'nope' not found" $CLI shot callout add --shot shot-a --text x --dialogue dlg-intro --line nope
expect_fail "empty text" "Callout text is required" $CLI shot callout add --shot shot-a --text ""
expect_fail "anchor range" "anchor x must be in" $CLI shot callout add --shot shot-a --text x --x 1.5
expect_fail "bad kind" "bubble, caption, thought" $CLI shot callout add --shot shot-a --text x --kind shout
expect_fail "empty update" "at least one field" $CLI shot callout update --id "$THOUGHT"

OUT=$($CLI shot callout update --id "$BUBBLE" --line reply)
printf '%s' "$OUT" | jget 'd["warnings"][0]' | grep -q "differs from dialogue line speaker" || fail "speaker mismatch warning"
$CLI shot callout update --id "$BUBBLE" --line greet --text "" >/dev/null
OUT=$($CLI shot callout update --id "$THOUGHT" --style "" --start 2.5)
[ "$(printf '%s' "$OUT" | jget 'd["callout"].get("styleKey")')" = "None" ] || fail "style clear"
[ "$(printf '%s' "$OUT" | jget 'd["callout"]["t"]')" = "2.5" ] || fail "start update"
pass "update: retarget line (warning), clear field, move start"

expect_fail "shot shrink" "a callout ends at" $CLI shot update --id shot-a --duration 3
pass "shrink guard"

expect_fail "dialogue remove guard" "shot callout" $CLI dialogue remove @intro --game game-a

echo "----------------------------------------"
echo "Export 3.1: storyboards[].shots[].callouts[]"
echo "----------------------------------------"
EXPORT_DIR="$TEST_DIR/export"
node out/cli/forge.js --data-dir "$TEST_DIR" export game-a --manifest-version 3 --target "$EXPORT_DIR" >/dev/null
python3 - "$EXPORT_DIR/manifest.json" "$BUBBLE" <<'PY'
import json, sys
m = json.load(open(sys.argv[1])); bubble_id = sys.argv[2]
assert m["schemaVersion"] == 3 and m["schemaMinor"] == 1, (m["schemaVersion"], m["schemaMinor"])
errs = [e for e in (m.get("validation") or {}).get("errors") or [] if "callout" in e]
assert not errs, errs
shot = m["storyboards"][0]["shots"][0]
cs = shot["callouts"]
assert [c["kind"] for c in cs] == ["caption", "bubble", "thought"], cs
for c in cs:
  assert list(c.keys()) == sorted(c.keys()), c
caption, bubble, thought = cs
assert caption["startMs"] == 0 and caption["durationMs"] == 1250 and "tailTargetId" not in caption
assert bubble["id"] == bubble_id and bubble["text"] == "Stay close." and bubble["dialogueId"] == "dlg-intro"
assert bubble["lineId"] == "greet" and bubble["tailTargetKind"] == "character" and bubble["tailLayerId"] == "layer-guide"
assert thought["startMs"] == 2500 and thought["durationMs"] == 1000 and thought["tailLayerId"] == "layer-hero"
assert "styleKey" not in thought
print("manifest callouts ok")
PY
pass "export emits callouts (schemaMinor 1, canonical keys)"

$CLI layer remove --shot shot-a --id layer-hero >/dev/null
[ "$($CLI shot callout show --id "$THOUGHT" | jget 'd["callout"].get("tailTargetId")')" = "None" ] || fail "tail not cleared"
pass "layer removal clears dangling tail"

for id in "$BUBBLE" "$CAPTION" "$THOUGHT"; do $CLI shot callout remove --id "$id" >/dev/null; done
[ "$($CLI shot callout list --shot shot-a | jget 'len(d)')" = "0" ] || fail "remove"
node out/cli/forge.js --data-dir "$TEST_DIR" export game-a --manifest-version 3 --target "$EXPORT_DIR" >/dev/null
python3 -c "import json,sys; s=json.load(open(sys.argv[1]))['storyboards'][0]['shots'][0]; assert 'callouts' not in s, s" "$EXPORT_DIR/manifest.json"
pass "remove all; export omits empty callouts"

echo "=========================================="
echo -e "${GREEN}Shot callout tests passed${NC}"
echo "=========================================="
