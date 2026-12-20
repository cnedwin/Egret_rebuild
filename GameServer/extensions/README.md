# Optional EGS integrations

English | [简体中文](README.zh-CN.md)

These three first-party TypeScript examples cover [section 9 of the design](../docs/design.md). Each runs in memory, adds no packages and leaves the EGS wire protocol and published browser files unchanged.

Import the [world and chat clients](../docs/world.md) from `@egret/egs-client/world` and the media adapter from `@egret/egs-client/agora`. The optional Agora integration separates backend token issuance in `agoraIssuer.mjs` from capture and playback in `agoraClient.mjs`. Use `worldRelay.mjs` on the backend to forward committed encounter results.

## Run the examples

Use Node.js 26.7.0 from the repository root in a POSIX shell. After the tests, the example prints the two vote totals `[ 1, 1 ]`, a quiz question and the winning seat `p2`.

~~~sh
node --test GameServer/tests/extensions.test.mjs
node --input-type=module <<'JS'
import { createLiveGame } from './GameServer/extensions/liveGame.ts';
import { createGameHost } from './GameServer/extensions/gameHost.ts';
import { buzzerRules } from './GameServer/rules/index.ts';
import { createDedicatedServer } from './GameServer/extensions/dedicatedServer.ts';

let ms = 0;
const live = createLiveGame({
  hostId: 'host', playerIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'], now: () => ms
});
const host = live.table('host');
host.announce('Where should we go?');
const round = host.startPoll(['Lake', 'Forest'], 5000);
live.table('b').reply(round, 'Wait for sunrise');
live.votes('guest1').vote(round, 0);
live.votes('guest2').vote(round, 1);
ms = 5000;
console.log(live.spectator.view().poll.counts);

const speaker = createGameHost({
  announce: host.announce,
  chooseTone: cue => cue === 'question' ? 'upbeat' : 'plain'
});
const ctx = { nowMs: 0, seed: 42, seq: '0', config: {} };
const lobby = buzzerRules.step(null, { seat: 'system', type: 'init' }, ctx).state;
const match = buzzerRules.step(lobby, { seat: 'p1', type: 'start' }, { ...ctx, seq: '1' }).state;
await speaker.update(buzzerRules.view(match, 'spectator'));
console.log(live.spectator.view().message);
speaker.dispose();

const { coordinator, server } = createDedicatedServer();
const { allocationId, seats } = coordinator.request('room01', ['p1', 'p2']);
server.ready(allocationId);
for (const seat of seats) {
  const { ticket } = coordinator.issueTicket(allocationId, seat);
  server.admit(allocationId, seat, ticket);
}
server.reportResult(allocationId, 'p2');
server.reportResult(allocationId, 'p2');
console.log(coordinator.result(allocationId).winner);
JS
~~~

## LiveGame

Bind [the table and vote ports](liveGame.ts) in a trusted adapter after authentication. Use distinct, stable IDs of 1–64 ASCII letters, digits, underscores or hyphens. Never take an actor ID from the payload. Send only the appropriate view to each connection.

- One host announces plain text and opens a poll for 1–60,000 ms with 2–8 unique choices. Render all text as text. Messages and replies allow 280 UTF-16 code units each, choice labels allow 64.
- The seven players take seats `p1` through `p7` in roster order. Each can reply once per round. Only the sender and host see the reply. The host receives replies in seat order.
- `spectator.view()` exposes the announcement and public poll. A spectator cannot join the table. The separate `votes(id)` port accepts only a round number and zero-based choice. Table members cannot vote. Rebinding a viewer after reconnect preserves the first vote.
- The poll stores a set of voter IDs for deduplication and separate counts. It stores no ID-to-choice mapping. Counts remain hidden until the deadline. The first check at or after that instant clears the set and rejects further votes and replies. The next round starts with fresh replies and counters.
- A round accepts up to 10,000 distinct votes. The test fills this bound sequentially. Concurrent arrivals, sharded aggregation, media and a spectator gateway remain outside this example.

## Text host for the buzzer quiz

Create [one host](gameHost.ts) per match and pass committed `buzzer` spectator views to `update` in order. The host immediately announces the target score, each new question or the winner in English or Simplified Chinese (`language: 'zh-CN'`). A refreshed view of the same question produces no duplicate announcement. Replace one line on the main table or use `announce: line => { label.textContent = line; }` in a browser. Call `dispose()` on exit.

The optional `chooseTone(cue, signal)` callback can use a local or cloud model. Send only the category `opening`, `question` or `winner` to the model. Pass the signal to the transport to cancel old requests. Keep credentials and all room data out of the prompt. The callback cannot choose the result or supply display text. Only `upbeat` adds a fixed introduction. `plain`, failures, unrecognized output and timeouts leave the rule text in place. The default timeout is 250 ms, configurable from 1 to 2,000 ms. A newer announcement or disposal invalidates pending output. Keep the callback asynchronous and separate from rule execution. The example uses a local selector and contacts no provider.

## Dedicated server simulation

Keep both [coordination and server ports](dedicatedServer.ts) private. The coordinator requests a room for 1–64 distinct seats, using the same ID format as LiveGame. The simulated server signals readiness before the coordinator issues a ticket to the authenticated seat holder. Each ticket uses Web Crypto `randomUUID()`, works once for that allocation and seat, and expires after 30 seconds. A replacement invalidates its predecessor immediately. Never log tickets.

After all seats enter, the server reports a winning seat or `null` for a draw. Repeating a result for the same allocation returns its original receipt. A conflicting result fails with `RESULT_CONFLICT`. There is no external process, persistent settlement or crash recovery here.

These examples use local monotonic milliseconds from `performance.now()`, rounded down. For polls and tickets, tests can inject a clock returning nondecreasing, nonnegative integer milliseconds. Reject inputs at the deadline. Keep clock values local to the instance.
