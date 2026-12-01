# Export manifest 3.1 — Phase A fixture

Scratch sample pack for the shard catalog, shard sets, `grantShard`, `onShardLockIn` (`once` persisted), and flag mirrors.

Generated from an isolated `FORGE_DATA_DIR` / `--data-dir` studio, not the live studio. The pack game is a generic "Shard Catalog Sample". It is not a live title export.

This is a **historical Phase A snapshot** (`schemaMinor` 0), captured before Phase D stamped `schemaMinor` 1. Later collections (comm board, continues, Gate phases, `themeSlots`) are omitted on purpose. The shipped 3.1 pack is [`../export-manifest-v3.1/`](../export-manifest-v3.1/). Authoring: `docs/SHARDS_COMM_AUTHORING.md`. Contract: `EXPORT.md`.

Shard `collectedFlagId` and `lockedFlagId` are the `flags[].id` values of the auto mirror records whose keys are `shard_<key>` and `locked_shard_<key>`. Same id form as every other flag ref.
