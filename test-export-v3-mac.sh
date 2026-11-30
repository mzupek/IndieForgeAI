#!/bin/bash
# Export manifest v3 (non-UI). Isolated unit tests / temp data only.
# Does not touch the live studio at ~/Library/Application Support/indie-forge-ai/.
# Does not run Electron.

set -e

echo "=========================================="
echo "Export manifest v3"
echo "=========================================="

echo ""
echo "Unit: v3 helpers, Forge field names, refs, effect order"
npx tsx src/core/storage/exportV3.test.ts

CLI_JS="out/cli/forge.js"
if [ ! -f "$CLI_JS" ]; then
  echo "Missing $CLI_JS — build the CLI first (npm run build or npm run build:cli)"
  exit 1
fi

echo ""
echo "CLI: forge export v3 in an isolated FORGE_DATA_DIR"
TEST_DIR=$(mktemp -d -t forge-export-v3-XXXXXX)
TARGET_DIR=$(mktemp -d -t forge-export-v3-out-XXXXXX)
export FORGE_DATA_DIR="$TEST_DIR"
CLI="node out/cli/forge.js --json"
STUDIO="$TEST_DIR/studio.json"
hash_of() { shasum -a 256 "$1" | awk "{print \$1}"; }
cleanup_cli() { rm -rf "$TEST_DIR" "$TARGET_DIR"; }
trap cleanup_cli EXIT

python3 - <<"PY"
import json, os
now = "2026-01-01T00:00:00.000Z"
settings = {
  "poseSlots": [],
  "assetCategories": [],
  "encounterTypes": ["battle"],
  "modules": [],
  "playerLife": {
    "pointsPerHeart": 20,
    "startingHearts": 5,
    "maxHearts": 10,
    "heartsDisplay": "half",
    "refillOnEncounterStart": True
  }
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
    "games": [{
      "id": "game-a",
      "key": "game-a",
      "name": "Game A",
      "engine": "unity",
      "exportRoot": "./exports/a",
      "settings": settings,
      "createdAt": now,
      "updatedAt": now
    }],
    "characters": [],
    "poses": [],
    "clips": [],
    "scenePresets": [],
    "scenes": [],
    "storyboards": [],
    "storyboardShots": [],
    "exportProfiles": [],
    "gameDefinitions": [{
      "id": "def-a",
      "gameId": "game-a",
      "stage": "MVP",
      "pillars": [],
      "puzzleCore": "",
      "storySynopsis": "",
      "cast": [],
      "linkedAssets": {"poses": [], "clips": [], "presets": []},
      "themeSlots": [],
      "interactions": [],
      "tuningProfiles": [{"id": "tune-a", "name": "Default", "params": {"missDamage": 10}}],
      "keepCutInvent": {"keep": [], "cut": [], "invent": []},
      "mvpBoard": [],
      "markdownSource": "",
      "createdAt": now,
      "updatedAt": now
    }],
    "visualAssets": [],
    "assetStates": [],
    "fonts": [],
    "palettes": [],
    "eventDefinitions": [],
    "eventBindings": [],
    "audioAssets": [],
    "worlds": [{
      "id": "world-1", "gameId": "game-a", "key": "world-1", "name": "World 1",
      "order": 1, "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
    "stages": [{
      "id": "stage-1", "gameId": "game-a", "worldId": "world-1", "key": "stage-1",
      "name": "Stage 1", "order": 1, "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
    "encounters": [{
      "id": "enc-1", "gameId": "game-a", "stageId": "stage-1", "key": "enc-one",
      "name": "Encounter One", "typeId": "battle", "moduleId": "pad",
      "stars": [], "order": 1, "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
    "regions": [],
    "enemies": [],
    "attackTables": [{
      "id": "atk-1", "gameId": "game-a", "key": "attacks", "name": "Attacks",
      "moduleId": "pad", "selection": "weighted", "noRepeatInARow": True,
      "reveal": "roundStart", "skipFinalRound": False,
      "rows": [
        {"id": "r1", "label": "Light", "telegraph": "t", "kind": "zap", "damage": 10, "weight": 1},
        {"id": "r2", "label": "Heavy", "telegraph": "t", "kind": "zap", "damage": 20, "weight": 1}
      ],
      "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
    "difficultyProfiles": [{
      "id": "diff-normal", "gameId": "game-a", "key": "normal", "name": "Normal",
      "heroHpMultiplier": 1, "playbackSpeed": 1, "attackWeightScale": 1, "hintCharges": 0,
      "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
    "flags": [{
      "id": "flag-life", "gameId": "game-a", "key": "life_heart_containers",
      "name": "Heart containers", "type": "int", "default": 0, "scope": "game",
      "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
    "triggers": [{
      "id": "trg-win", "gameId": "game-a", "key": "trg-win-fragment",
      "name": "Win fragment", "kind": "onEncounterWin", "sourceRef": "enc-1",
      "once": False, "effects": [{"addHeartContainer": {"count": 1}}],
      "schemaVersion": 2, "createdAt": now, "updatedAt": now
    }],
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

H1=$(hash_of "$STUDIO")

echo "dry-run does not write studio.json or the target"
DRY=$($CLI export game-a --dry-run --target "$TARGET_DIR")
printf "%s
" "$DRY" > "$TEST_DIR/dry.json"
python3 - "$TEST_DIR/dry.json" <<"PY"
import json, sys
from pathlib import Path
d=json.loads(Path(sys.argv[1]).read_text())
assert d.get("dryRun") is True, d
assert d.get("validation", {}).get("canExport") is True, d.get("validation")
PY
H2=$(hash_of "$STUDIO")
[ "$H1" = "$H2" ] || { echo "dry-run wrote studio.json"; exit 1; }
if [ -e "$TARGET_DIR/manifest.json" ]; then
  echo "dry-run wrote manifest.json"; exit 1
fi
echo "  dry-run ok"

echo "v3 export writes Forge-shaped manifest"
$CLI export game-a --target "$TARGET_DIR" >/tmp/forge-export-v3-out.json
python3 - "$TARGET_DIR/manifest.json" "$STUDIO" <<"PY"
import json, sys
from pathlib import Path
manifest = json.loads(Path(sys.argv[1]).read_text())
studio_after = json.loads(Path(sys.argv[2]).read_text())
assert manifest["schemaVersion"] == 3, manifest.get("schemaVersion")
assert manifest["schemaMinor"] == 0, manifest.get("schemaMinor")
assert manifest["exportedAt"].endswith("Z") or "+00:00" in manifest["exportedAt"], manifest["exportedAt"]
assert isinstance(manifest.get("forgeVersion"), str) and manifest["forgeVersion"], manifest
assert str(manifest.get("contentHash","")).startswith("sha256:"), manifest.get("contentHash")
assert manifest["game"]["id"] == "game-a"
assert manifest["game"].get("key") == "game-a"
assert manifest["game"].get("startWorldId") == "world-1"
life = manifest["settings"]["playerLife"]
assert life["pointsPerHeart"] == 20 and life["startingHearts"] == 5
assert life["maxHearts"] == 10 and life["heartsDisplay"] == "half"
assert life["refillOnEncounterStart"] is True
assert life["newContainerArrivesFull"] is True
assert "startHearts" not in life and "halfHearts" not in life
assert manifest["revealTokenRules"]["held"] == "savedCountPerType"
assert manifest["revealTokenRules"]["spenders"] == []
flags = {f.get("key"): f for f in manifest["flags"]}
assert flags["life_heart_containers"]["type"] == "int"
assert flags["life_heart_containers"]["default"] == 0
assert flags["life_heart_containers"]["scope"] == "game"
trigs = {t.get("key"): t for t in manifest["triggers"]}
fx = trigs["trg-win-fragment"]["effects"][0]
assert "addHeartContainer" in fx and fx["addHeartContainer"]["count"] == 1
assert "do" not in fx
rows = manifest["attackTables"][0]["rows"]
assert sorted(r["damage"] for r in rows) == [10, 20]
assert manifest["difficultyProfiles"][0]["heroHpMultiplier"] == 1
assert manifest["tuningProfiles"][0]["params"]["missDamage"] == 10
assert manifest["validation"]["ok"] is True
assert "checks" in manifest["validation"]
assert studio_after["assetPipeline"]["games"][0]["id"] == "game-a"
print("v3 manifest assertions passed")
PY

H3=$(hash_of "$STUDIO")
[ "$H1" = "$H3" ] || { echo "v3 export wrote studio.json"; exit 1; }

echo "v2 flag still emits schemaVersion 2 without v3 collections"
V2_DIR=$(mktemp -d -t forge-export-v2-XXXXXX)
$CLI export game-a --target "$V2_DIR" --manifest-version 2 >/dev/null
python3 - "$V2_DIR/manifest.json" <<"PY"
import json, sys
from pathlib import Path
m = json.loads(Path(sys.argv[1]).read_text())
assert m["schemaVersion"] == 2, m.get("schemaVersion")
assert "schemaMinor" not in m
assert "settings" not in m
assert "playerLife" not in m
assert "contentHash" not in m
assert "triggers" not in m
print("v2 compatibility assertions passed")
PY
rm -rf "$V2_DIR"

H4=$(hash_of "$STUDIO")
[ "$H1" = "$H4" ] || { echo "v2 export wrote studio.json"; exit 1; }

echo ""
echo "Source: export v3 app files stay game-agnostic"
python3 - <<"PY"
from pathlib import Path
banned = ["Neon Recall", "Ring em Up", "game-neon-recall", "game-ring-em-up", "Ring em Up"]
# Ring plus em is checked without an apostrophe in the name.
paths = [
    Path("src/shared/types/exportManifest.ts"),
    Path("src/core/storage/exportV3.ts"),
    Path("src/core/storage/exportV3.test.ts"),
    Path("src/cli/commands/export.ts"),
]
hits = []
for path in paths:
    text = path.read_text(encoding="utf-8")
    for term in banned:
        if term in text:
            hits.append(f"{path}: contains {term!r}")
if hits:
    raise SystemExit("Game names in export v3 app code:\n" + "\n".join(hits))
print("source checks passed")
PY

echo ""
echo "All export v3 tests passed"
