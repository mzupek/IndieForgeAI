# Export manifest 3.1 — Phase A fixture

Scratch sample pack for the shard catalog, shard sets, `grantShard`, `onShardLockIn` (`once` persisted), and flag mirrors.

Generated from an isolated `FORGE_DATA_DIR` / `--data-dir` studio, not the live studio. Early-phase pack: later collections (comm board, continues, Gate phases, `themeSlots`) are omitted until those phases. `schemaMinor` stays 0 until Phase D stamps 1.

The pack game is a generic "Shard Catalog Sample". It is not a live title export.

Shard `collectedFlagId` and `lockedFlagId` are flag keys (`shard_<key>`, `locked_shard_<key>`) that point at the mirror records in `flags[]`.
