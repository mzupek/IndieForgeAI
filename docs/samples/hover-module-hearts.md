# Generic hover module + Hearts HUD sample

Game-agnostic example of a hover encounter module and a shared Hearts HUD theme slot. It is not tied to a specific game.

- Win conditions: `reachEnd` (param `lengthSec`) and `survive` (param `durationSec`).
- Tuning param `debrisDamage` defaults to 20 (a multiple of the default `pointsPerHeart/2`).
- Theme slot **Hearts HUD** with full / half / empty states, reused by battle and hover encounters.

Apply only against a temp copy of studio data, never the live `studio.json`. New theme slots may need an `id` when merging into an existing Game Definition (`definition apply` or a content bundle `gameDefinition` patch).
