# Player life content bundle (dry-run only)

Sets `playerLife` to 20 points / 5 starting hearts / half display / refill on encounter start / max 10 hearts. Updates the hover_test module with `reachEnd` and `survive` win conditions and `debrisDamage` 20. Adds `addHeartContainer { count: 1 }` to `trg-gate-drone-win-fragment` while keeping `grantRevealToken` for `fragment_gate`. Changes Gate Drone attack damage 8 → 10 and 12 → 20. Rewrites HUD notes from “hero HP next to the lock strip” to “Hearts HUD next to the lock strip”.

**Dry-run only.** Copy studio data to a temp dir and run:

```
forge content apply --game <id> --file docs/samples/player-life-content.json --dry-run --json --data-dir <temp-copy>
```

Never apply this file to the live studio.
