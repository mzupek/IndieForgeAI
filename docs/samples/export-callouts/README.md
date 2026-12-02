# Shot callouts export sample

`storyboards-with-callouts.json` is a trimmed `storyboards[]` array showing
`storyboards[].shots[].callouts[]` as Forge exports it (schema 3.1, additive): untimed, tap-to-advance, array order = read order, each with `order` equal to its index. Text is neutral fixture text only.
It is generated from the test-only pipeline in
`src/shared/storyboard/callouts.fixture.ts` by
`src/core/storage/exportCallouts.test.ts` (set `UPDATE_CALLOUT_SAMPLE=1` to regenerate).

The same test injects this array into the frozen `export-manifest-v3.1` fixture
and confirms `contentHash` stays
`sha256:19a56287e56cac496db2e0fbf4d86fca69aeef8a90d8fe0f9fe3d62d5cc1cbab`:
callouts are not a contentHash block and reference no files (reordering them never changes the hash).

Field reference: EXPORT.md, "Shot callouts".
