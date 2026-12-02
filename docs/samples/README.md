# Sample packs

Scratch content used by tests, docs, and the Unity importer. Nothing here is written from, or into, the live studio.

## Export manifest 3.1 fixtures

| Pack | What it is |
| --- | --- |
| [`export-manifest-v3.1/`](export-manifest-v3.1/) | **Shipped 3.1 fixture.** `schemaVersion` 3, `schemaMinor` 1, all `contentHash` JSON blocks. Expected digest is in that README. |
| [`export-manifest-v3.1-phase-a/`](export-manifest-v3.1-phase-a/) | Historical Phase A snapshot (`schemaMinor` 0): shard catalog, sets, `onShardLockIn`. |
| [`export-manifest-v3.1-phase-b/`](export-manifest-v3.1-phase-b/) | Historical Phase B snapshot (`schemaMinor` 0): `comm_board`, hover lock-in, miss fields. |
| [`export-manifest-v3.1-phase-c/`](export-manifest-v3.1-phase-c/) | Historical Phase C snapshot (`schemaMinor` 0): growth, Echo, noise, play modes, two-phase Gate. |

Regenerate only from an isolated `--data-dir`. See `docs/SHARDS_COMM_AUTHORING.md`, `CLI.md`, and `EXPORT.md`. Recompute the shipped pack's `contentHash` with `src/core/storage/exportManifestV31.fixture.test.ts`. Isolated CLI coverage: `scripts/test-shards-comm-mac.sh`.

## Other studio content samples

World / hover / player-life / Gate content JSON and Markdown in this folder are earlier authoring samples. They are not 3.1 export packs.
