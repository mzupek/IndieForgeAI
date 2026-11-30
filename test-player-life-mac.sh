#!/bin/bash
# Player life (non-UI). Isolated unit tests / temp data only.
# Does not touch the live studio at ~/Library/Application Support/indie-forge-ai/.
# Does not run Electron.

set -e

echo "=========================================="
echo "Player life"
echo "=========================================="

echo ""
echo "Unit: helpers, defaults, derived max, lints"
npx tsx src/shared/gameSettings/playerLife.test.ts

echo ""
echo "Unit: refillLife / addHeartContainer effects"
npx tsx src/shared/story/conditions.test.ts

echo ""
echo "Unit: onLose self-restart + refillLife refusal"
npx tsx src/shared/worldContent/validate.test.ts

echo ""
echo "Storage: set/show/clear + auto flag (mktemp)"
npx tsx --tsconfig tsconfig.node.json src/core/storage/gameSettingsService.test.ts

echo ""
echo "Unit: content apply playerLife + heart container play"
npx tsx src/shared/story/canon.test.ts

echo ""
echo "CLI: forge game settings life (isolated FORGE_DATA_DIR, needs built out/cli)"
TEST_DIR=$(mktemp -d -t forge-player-life-XXXXXX)
export FORGE_DATA_DIR="$TEST_DIR"
CLI="node out/cli/forge.js --json"
STUDIO="$TEST_DIR/studio.json"
hash_of() { shasum -a 256 "$1" | awk '{print $1}'; }
cleanup_cli() { rm -rf "$TEST_DIR"; }
trap cleanup_cli EXIT
python3 - <<'PY'
import json, os
now = "2026-01-01T00:00:00.000Z"
settings = {
  "poseSlots": [],
  "assetCategories": [],
  "encounterTypes": ["battle", "puzzle", "minigame", "story"],
  "modules": []
}
studio = {
  "schemaVersion": 2,
  "createdAt": now,
  "updatedAt": now,
  "assetPipeline": {
    "schemaVersion": 2,
    "id": "studio",
    "name": "Studio",
    "description": "",
    "games": [
      {
        "id": "game-a",
        "name": "Game A",
        "engine": "unity",
        "exportRoot": "./exports/a",
        "settings": settings,
        "createdAt": now,
        "updatedAt": now
      }
    ],
    "characters": [],
    "poses": [],
    "clips": [],
    "scenePresets": [],
    "scenes": [],
    "storyboards": [],
    "storyboardShots": [],
    "exportProfiles": [],
    "gameDefinitions": [],
    "visualAssets": [],
    "assetStates": [],
    "fonts": [],
    "palettes": [],
    "eventDefinitions": [],
    "eventBindings": [],
    "audioAssets": [],
    "worlds": [],
    "stages": [],
    "encounters": [],
    "regions": [],
    "enemies": [],
    "attackTables": [],
    "flags": [],
    "triggers": [],
    "npcs": [],
    "dialogues": [],
    "storyCircles": [],
    "revealTokens": [],
    "createdAt": now,
    "updatedAt": now
  }
}
os.makedirs(os.environ["FORGE_DATA_DIR"], exist_ok=True)
with open(os.path.join(os.environ["FORGE_DATA_DIR"], "studio.json"), "w") as f:
    json.dump(studio, f, indent=2)
    f.write("\n")
print("wrote isolated studio")
PY

SHOW=$($CLI game settings life show --game game-a)
echo "$SHOW" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d.get('playerLife') is None, d"

SET=$($CLI game settings life set --game game-a)
echo "$SET" | python3 -c "
import sys,json
d=json.load(sys.stdin)['playerLife']
assert d['pointsPerHeart']==20 and d['startingHearts']==5
assert d['heartsDisplay']=='half' and d['refillOnEncounterStart'] is True
"

SHOW2=$($CLI game settings life show --game game-a)
echo "$SHOW2" | python3 -c "
import sys,json
d=json.load(sys.stdin)['playerLife']
assert d['pointsPerHeart']==20 and d['startingHearts']==5
"

SET2=$($CLI game settings life set --game game-a --points-per-heart 10 --starting-hearts 3 --max-hearts 6 --display whole --refill-on-encounter-start false)
echo "$SET2" | python3 -c "
import sys,json
d=json.load(sys.stdin)['playerLife']
assert d['pointsPerHeart']==10
assert d['startingHearts']==3
assert d['maxHearts']==6
assert d['heartsDisplay']=='whole'
assert d['refillOnEncounterStart'] is False
"

H1=$(hash_of "$STUDIO")
DRY=$($CLI game settings life clear --game game-a --dry-run)
echo "$DRY" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d.get('cleared') is True and d.get('dryRun') is True, d"
H2=$(hash_of "$STUDIO")
[ "$H1" = "$H2" ] || { echo "dry-run clear wrote studio.json"; exit 1; }

$CLI game settings life clear --game game-a >/dev/null
SHOW3=$($CLI game settings life show --game game-a)
echo "$SHOW3" | python3 -c "import sys,json; d=json.load(sys.stdin); assert d.get('playerLife') is None, d"
echo "CLI life show/set/clear passed"

echo ""
echo ""
echo "Source: player-life app files stay game-agnostic"
python3 - <<'PY'
from pathlib import Path
banned = ["Neon Recall", "Ring em Up", "game-neon-recall", "game-ring-em-up"]
banned.append("Ring 'em Up")
paths = [
    Path("src/shared/gameSettings/playerLife.ts"),
    Path("src/shared/gameSettings/playerLife.test.ts"),
    Path("src/renderer/components/GameSettingsView.tsx"),
    Path("src/renderer/components/DifficultyPanel.tsx"),
    Path("src/renderer/components/ConditionBuilder.tsx"),
    Path("src/cli/commands/gameSettings.ts"),
    Path("src/core/storage/gameSettingsService.ts"),
]
hits = []
for path in paths:
    text = path.read_text(encoding="utf-8")
    for term in banned:
        if term in text:
            hits.append(f"{path}: contains {term!r}")
if hits:
    raise SystemExit("Game names in player-life app code:\n" + "\n".join(hits))
print("source checks passed")
PY

echo ""
echo "All player life tests passed"
