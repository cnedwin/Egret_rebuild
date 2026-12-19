# Design a turn-based game

English | [简体中文](quest.zh-CN.md)

With the [CLI on PATH](../README.md), run `egs new island --template quest` for the island courier game. To create another game, an Agent can supply a complete JSON graph offline. In this market example one player can spend energy to ship goods, leaving the next player in the dunes.

```sh
design='{"title":"Wind Market","energy":1,"targetScore":6,"strategy":"reserve","palette":"ember","scenes":[{"name":"Oasis","moves":[{"label":"Barter","energy":1,"points":0,"next":1},{"label":"Sell","energy":-1,"points":3,"next":0}]},{"name":"Dunes","moves":[{"label":"Dig","energy":0,"points":1,"next":0},{"label":"Ship","energy":-2,"points":5,"next":1}]}]}'
egs new market --design "$design" --players 12 --min-players 2
egs --project market inspect
egs --project market plan --patch '{"turnLimit":24}'
egs --project market test --games 1 --record market.egs
egs --project market replay market.egs
egs --project market dev --port 0
```

For multiplayer Quest use direct EGS invitations, or set `EGS_LOBBY_PLAYERS` to the gateway capacity in the [lobby](../examples/lobby/README.md). Party and team requests are disabled for Quest. Open the local invitations for p1 and p2. Start as p1. Use the buttons or A–D. Stop the preview before exporting with `egs --project market build --output deployment`. The server keeps the graph private. Only distribute the public subtree to players. Recordings and invitations are private.

## Turns per seat

New stock Quest projects default to `fullRounds: true`. Omit `turnLimit` for a total of `ceil(12 / n) × n` at the allocated layout. Count playable seats including bots and exclude spectators. Five seats get 15 moves, three each. Sixteen seats get 16 moves, one each. The minimum start count, reconnection and bot takeover leave that allocation intact. Early victories and tie breaks still apply. Equal opportunities do not imply equal win rates.

- An explicit full-round `turnLimit` must be a multiple of the seat count in 2–128. Choose whether to accept a suggested value. It is never substituted automatically. Dynamic rooms validate their own layout. Prefer omitting the limit for variable room sizes.
- For an intentionally short game, submit `{"fullRounds":false,"turnLimit":4}`. Three seats get 2, 1 and 1 moves. Fixed totals default to 12 when omitted.
- Read `turnBudget` from `new`, `inspect` or `plan` for the limit and ordered `perSeat` counts assuming no early win. Modes are `automatic`, `explicit` (whole rounds), `fixed` and `legacy`. Projects without a marker keep their original settings and recordings. Add the marker only for projects that use the stock turn contract. Pass `inspect.effectiveConfig` when calling the raw rule separately. Custom rules retain their own interpretation.

New modes bind the resolved total to the room identity and store it as `questTurnsV1` in the recording header. Older hosts may run the same project for 12 turns. Upgrade the gateway, lobby and rules hosts serving new rooms first. Keep compatible nodes for existing matches and avoid launching new templates on older hosts.

## Design contract

- Use the keys above with optional `fullRounds` and `turnLimit`. The UTF-8 limit is 4096 bytes. Use 1–24 visible characters per title, scene name or move label. Scene names are distinct and move labels are distinct within a scene.
- Provide 1–8 scenes reachable by following edges from scene zero, with 2–4 moves each. Every move sets the shared scene to its zero-based `next`. A move adds 0–9 points to the acting player and changes their own energy by −9 to +9. Start with 0–9 energy, capped at 9. Unaffordable moves disappear. Each scene needs a move with a nonnegative energy change.
- Players act in seat order. First to `targetScore` (1–100) wins. After `turnLimit` moves (2–128), highest score wins, with earlier seats breaking ties. There are 2–16 individual seats. The minimum connected count defaults to all seats, with a lower bound of two.
- Use `ocean` or `ember` for the board. A `greedy` bot takes the highest score. A `reserve` bot also values energy when below three. Both use the same legal choices as a player. Only the acting seat gets choices. Send the original `choice` with `room.sendCommand('choose', { choice })`, even when prior options are hidden.
- Use `--brief` instead of `--design` to send up to 2048 UTF-8 bytes to the configured [author model](compute-and-models.md). Only validation failures in generated data allow up to two fresh attempts. Do not include secrets. The model supplies data only. The CLI validates the graph and simulates the generated project before creating the output directory.

## Iterate in Wing

Use `wing_egs_create` with a fresh project ID and the JSON object in `design` or a prompt in `brief`. Inspect, plan, fork and run `wing_egs_check` in the [Wing integration](../wing/README.md). Edit the graph in `rules/questDesign.ts`, the bot in `rules/agents/quest.ts` and the board in `play/board.mjs`. Keep the generated opening test in sync with intentional changes. Run `node --test rules/tests/*.test.mjs` in the new project.

This beta covers a shared graph, deterministic turns and individual scores. Use reviewed TypeScript for other mechanics. Automated checks establish reproducible transitions on sampled paths. They cannot certify balance, every reachable inventory, writing quality or game appeal.
