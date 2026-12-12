# Egret multiplayer project

English | [简体中文](AGENTS.zh-CN.md)

Run from the directory containing `game.json` with Node.js 26.7.0 and the matching EGS executable. Use the absolute path in `EGS_BIN` if `egs` is outside PATH.

1. Run `egs inspect` first. Read `capabilities`, `publicContract`, `parameters` and `commands`. Treat `sourceId` as the identity of the game settings and rules. It excludes client assets.
2. For Firefly Relay keep all four settings and try `egs plan --patch '{"misere":true}'`. For supported quiz changes, run `egs plan --patch '{"targetScore":3}'` with the desired values. For a 5v5 quiz use `{"playerCount":10,"minPlayers":10,"teamCount":2}`. Check each seat and the spectator view. Check the diff, warnings and simulation. Use the same patch and returned source ID with `egs fork --patch '<json>' --source-id <id> --output <new-directory>`. If the source changes, inspect again. A fork copies the template file list. Preserve custom files separately.
3. Edit authoritative logic in `rules/index.ts` and its rule modules. Use the game clock and seed. Keep private answers server-side. In `play/main.mjs` render only the current seat view, check `view.actions` and send intents through `GameRoom.sendCommand`. Egret scenes can use `joinGameRoom` from `client/scene.mjs`. Native players can supply `createNativeGameTransport` from `client/native.mjs`.
4. Run `node --test rules/tests/*.test.mjs` and `egs test --games 2`. Compare an existing recording with `egs replay <recording> --compare`. With Wing connected, use `wing_egs_check` for live sessions and reconnects. Stop every preview after use.
5. Use `egs build --output <new-directory>` for a local package. Only the public subtree is intended for players. Keep invitations, private recordings, credentials and deployment packages out of version control.
6. For optional cross-device progress, use `createGameCloud` from `client/cloud.mjs` in the application bundle if present. Read the save first, then send its version on every write or deletion. On `SAVE_CONFLICT` reload and reconcile. Never use player-writable saves for authoritative awards. For device enrollment, use `linkDevice()` on a primary session, then `claimDevice(linkCode)` on the new device. Keep the code and credential out of project files and logs.
