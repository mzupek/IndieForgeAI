#!/bin/bash
# Shards, comm board, campaign fields, and export 3.1 (phases A–D).
# Isolated mktemp + FORGE_DATA_DIR only. Never the live studio.

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

echo "=========================================="
echo "Shards, comm board, and export 3.1"
echo "=========================================="
echo ""

if [ ! -f out/cli/forge.js ]; then
  echo "out/cli/forge.js is missing. Run npm run build first."
  exit 1
fi

echo "----------------------------------------"
echo "Unit (tsx, isolated tmpdir, no Electron)"
echo "----------------------------------------"
npx tsx src/shared/story/shards.test.ts
echo ""
npx tsx --tsconfig tsconfig.node.json src/core/storage/shardService.test.ts
echo ""
npx tsx src/shared/gameSettings/commBoard.test.ts
echo ""
npx tsx src/shared/gameSettings/commCampaign.test.ts
echo ""
npx tsx --tsconfig tsconfig.node.json src/core/storage/exportV3.test.ts
echo ""
npx tsx --tsconfig tsconfig.node.json src/core/storage/exportManifestV31.fixture.test.ts
echo ""

TEST_DIR=$(mktemp -d -t forge-shards-comm-XXXXXX)
export FORGE_DATA_DIR="$TEST_DIR"
CLI="node out/cli/forge.js --json"
EXPORT_DIR="$TEST_DIR/export"

# Guard: never the live studio data dir.
case "$TEST_DIR" in
  *'Application Support/indie-forge-ai'*)
    echo "Refusing to use a data dir under the live studio path: $TEST_DIR"
    exit 1
    ;;
esac

fail() { echo -e "${RED}✗ $1${NC}"; exit 1; }
pass() { echo -e "${GREEN}✓ $1${NC}"; }

cleanup() { rm -rf "$TEST_DIR"; }
trap cleanup EXIT

pick_id() {
  python3 -c '
import json,sys
raw=sys.stdin.read()
obj=json.loads(raw)
def walk(o):
    if isinstance(o, list) and o:
        return walk(o[0])
    if not isinstance(o, dict):
        return ""
    if isinstance(o.get("id"), str) and ("key" in o or "engine" in o or "kind" in o or "name" in o or "record" in o or True):
        if "id" in o and isinstance(o["id"], str):
            # Prefer record/imported wrappers first
            pass
    for k in ("record", "imported", "records", "audio", "asset"):
        if k in o:
            got=walk(o[k])
            if got: return got
    if isinstance(o.get("id"), str):
        return o["id"]
    return ""
print(walk(obj))
'
}

echo "----------------------------------------"
echo "CLI (isolated FORGE_DATA_DIR)"
echo "----------------------------------------"

GAME_JSON=$($CLI games create --name "Comm Campaign Sample" --engine unity --key comm_campaign_sample)
GID=$(printf '%s' "$GAME_JSON" | pick_id)
[ -n "$GID" ] || fail "games create did not return an id"
pass "created game $GID"

python3 - <<PY
import json, os
from pathlib import Path
Path(os.environ["FORGE_DATA_DIR"], "modules.json").write_text(json.dumps({
  "modules": [
    {"id": "comm_board", "label": "Comm board", "typeIds": ["puzzle"]},
    {"id": "hover_test", "label": "Hover test", "typeIds": ["minigame"]},
    {"id": "memory_pad", "label": "Memory pad", "typeIds": ["battle"]}
  ]
}))
PY

$CLI games settings update --game "$GID" --file "$TEST_DIR/modules.json" >/dev/null
$CLI games settings play-modes set-defaults --game "$GID" >/dev/null
$CLI games settings life set --game "$GID" \
  --continue-policy adventure=unlimited --continue-policy classic=gameOver >/dev/null
pass "modules, play-modes, and continue policy"

python3 - <<'PY'
import math, os, struct, wave
from pathlib import Path
base = Path(os.environ["FORGE_DATA_DIR"])
def wav(path, seconds, freq):
    rate = 8000
    n = int(rate * seconds)
    with wave.open(str(path), "w") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate)
        frames = b"".join(struct.pack("<h", int(8000 * math.sin(2 * math.pi * freq * i / rate))) for i in range(n))
        w.writeframes(frames)
wav(base / "static.wav", 0.2, 880)
wav(base / "noise.wav", 0.4, 120)
PY

SFX_ID=$( $CLI audio import "$TEST_DIR/static.wav" --game "$GID" --kind sfx --name "Static miss" | pick_id )
NOISE_ID=$( $CLI audio import "$TEST_DIR/noise.wav" --game "$GID" --kind noise --name "World comm noise" | pick_id )
[ -n "$SFX_ID" ] && [ -n "$NOISE_ID" ] || fail "audio import did not return ids"
pass "imported sfx and noise audio"

$CLI games settings comm-board set --game "$GID" \
  --starting-pad-count 4 --max-pad-count 6 --pattern-modes reverse,speed \
  --miss-feedback-audio-static "$SFX_ID" >/dev/null
$CLI power create --game "$GID" --key pattern_echo --name "Pattern Echo" \
  --charges-per-encounter 1 --behavior echo_replay >/dev/null
$CLI noise-profile create --game "$GID" --key noise-world --name "World comm noise" \
  --progresses-on round \
  --stages "[{\"index\":1,\"audioId\":\"$NOISE_ID\",\"label\":\"idle\",\"loop\":true}]" >/dev/null
pass "comm-board, power, and noise-profile"

SCENE_ID=$( $CLI scene create --game "$GID" --name "World Start" | pick_id )
[ -n "$SCENE_ID" ] || fail "scene create did not return an id"
$CLI world create --game "$GID" --key world-a --name "World A" --order 1 \
  --entry-scene "$SCENE_ID" --noise-profile @noise-world >/dev/null
$CLI stage create --game "$GID" --world @world-a --key stage-a --name "Stage A" --order 1 \
  --entry-scene "$SCENE_ID" >/dev/null
pass "entry scene, world, and stage"

$CLI shard create --game "$GID" --key alpha --name Alpha --color '#2EC4B6' --pad-index 1 >/dev/null
$CLI shard create --game "$GID" --key beta --name Beta --color '#FF6B6B' --pad-index 2 >/dev/null
$CLI shard create --game "$GID" --key gamma --name Gamma --color '#FFD166' --pad-index 3 >/dev/null
$CLI shard create --game "$GID" --key delta --name Delta --color '#118AB2' --pad-index 4 >/dev/null
$CLI shard-set create --game "$GID" --key pair --name Pair --shards '@alpha,@beta' \
  --sequence-length 2 --sequence '[1,2]' >/dev/null
$CLI shard-set create --game "$GID" --key duo --name Duo --shards '@gamma,@delta' \
  --sequence-length 2 --sequence '[3,4]' >/dev/null
SHARDS=$($CLI shard list --game "$GID")
echo "$SHARDS" | python3 -c 'import json,sys; d=json.load(sys.stdin); rows=d if isinstance(d,list) else d.get("shards") or d.get("records") or []; assert len(rows)==4, d' \
  || fail "expected 4 shards"
pass "shards and shard-sets"

$CLI definition create --game "$GID" >/dev/null
$CLI definition theme-slot add --game "$GID" --key wrist_comm_hud --name "Wrist Comm HUD" >/dev/null
$CLI definition theme-slot add --game "$GID" --key continue_screen --name "Continue screen" >/dev/null
$CLI difficulty create --game "$GID" --key hard --name Hard --miss-damage 20 >/dev/null
$CLI definition tuning add --game "$GID" --name "Comm default" \
  --param padCount=4 --param 'sequenceLengths=[2,2]' \
  --param missSpendsLife=true --param missDamage=10 --param missFeedback=static >/dev/null
pass "theme slots, difficulty, and comm tuning"

PATTERN='{"rounds":2,"defaultVariation":"normal","defaultSequenceSource":"authored","roundsSpec":[{"index":1,"variation":"normal","sequenceSource":"authored","sequence":[1,2]},{"index":2,"variation":"reverse","sequenceSource":"authored","sequence":[3,4]}]}'
PHASES='[{"key":"open-the-gate","moduleId":"memory_pad"},{"key":"hack-the-drone","moduleId":"comm_board","padSource":"unlockedShards","pattern":{"rounds":2,"defaultVariation":"normal","defaultSequenceSource":"authored"}}]'

$CLI encounter create --game "$GID" --stage @stage-a --key enc-comm-lockin --name "Lock-in" \
  --type puzzle --module comm_board --order 1 --tuning "Comm default" \
  --pattern "$PATTERN" --continue-reset worldStart --play-mode adventure \
  --noise-profile @noise-world >/dev/null
$CLI encounter create --game "$GID" --stage @stage-a --key enc-hover-test --name Hover \
  --type minigame --module hover_test --order 2 \
  --lock-in-encounter @enc-comm-lockin --lock-in-sets @pair,@duo \
  --continue-reset worldStart --play-mode adventure >/dev/null
$CLI encounter create --game "$GID" --stage @stage-a --key enc-gate-two-phase --name "Gate two-phase" \
  --type battle --module memory_pad --order 3 \
  --continue-reset worldStart --play-mode adventure --phases "$PHASES" >/dev/null
$CLI trigger create --game "$GID" --key on_pair_lock --name "Pair lock" \
  --kind onShardLockIn --source @pair --once >/dev/null
pass "lock-in, hover, two-phase Gate, and onShardLockIn"

node out/cli/forge.js --data-dir "$TEST_DIR" export "$GID" --manifest-version 3 --target "$EXPORT_DIR"
MANIFEST="$EXPORT_DIR/manifest.json"
[ -f "$MANIFEST" ] || fail "export did not write manifest.json"

python3 - <<PY
import json, sys
from pathlib import Path
m = json.loads(Path("$MANIFEST").read_text())
errors = (m.get("validation") or {}).get("errors") or []
if m.get("schemaVersion") != 3:
    sys.exit("schemaVersion is not 3")
if m.get("schemaMinor") != 1:
    sys.exit(f"schemaMinor is {m.get('schemaMinor')}, expected 1")
if errors:
    sys.exit("export errors: " + "; ".join(errors))
h = m.get("contentHash") or ""
if not h.startswith("sha256:") or len(h) != len("sha256:") + 64:
    sys.exit(f"bad contentHash: {h}")
flags = {f["id"] for f in m.get("flags") or []}
shards = m.get("shards") or []
if len(shards) != 4:
    sys.exit(f"expected 4 shards, got {len(shards)}")
for s in shards:
    if s.get("collectedFlagId") not in flags or s.get("lockedFlagId") not in flags:
        sys.exit(f"flag ref does not resolve for shard {s.get('key')}")
if not (m.get("settings") or {}).get("commBoard"):
    sys.exit("settings.commBoard missing")
if not (m.get("settings") or {}).get("playModes"):
    sys.exit("settings.playModes missing")
if not m.get("themeSlots"):
    sys.exit("themeSlots missing")
if not m.get("noiseProfiles"):
    sys.exit("noiseProfiles missing")
encs = {e.get("key"): e for e in m.get("encounters") or []}
if "phases" not in encs.get("enc-gate-two-phase", {}):
    sys.exit("enc-gate-two-phase has no phases")
if not encs.get("enc-hover-test", {}).get("lockInSetIds"):
    sys.exit("hover is missing lockInSetIds")
print("export ok")
PY
pass "export 3.1: schemaMinor 1, no errors, flag ids and campaign blocks present"

echo ""
echo "=========================================="
echo -e "${GREEN}Shards / comm / 3.1 tests passed${NC}"
echo "=========================================="
