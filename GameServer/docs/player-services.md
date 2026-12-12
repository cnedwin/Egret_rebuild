# EGS player services

English | [简体中文](player-services.zh-CN.md)

The [optional Rust lobby](../examples/lobby/README.md) adds player services without changing the game worker. Login and parties default to a single process. Saves, linked devices, social features and competition records share the lobby's PostgreSQL connection pool and game namespace. Use one namespace per game. See [shared lobbies, sign-in and social subscriptions](live-lobby.md) to retain active sessions and unclaimed codes across restarts.

## Connect an Egret game

Run `egs inspect` or `wing_egs_inspect` and read `egret.services`. It lists the optional SDK methods, database requirements and server-only operations. This is an offline API description. Check that the deployed lobby has the corresponding features enabled. The [TypeScript declarations](../client/cloud.d.mts) define input and result shapes. Keep administrative credentials outside the game, prompts and client logs.

Include `client/cloud.mjs` in the application bundle and import `createGameCloud` from it. The built-in Play server excludes this optional entry. A native game can call `createNativeGameCloud(network, { url })` from `client/cloud-native.mjs` with the RSDK network adapter and use the same methods. The following example assumes a configured game URL, a one-time login code, an existing season and a game-provided render function. Keep the client alive between screens if they share one session.

~~~js
const cloud = createGameCloud({ url: "https://game.example.invalid/lobby" })
try {
  await cloud.claimLogin(loginCode)
  const alerts = await cloud.inbox({ limit: 10 })
  const board = await cloud.leaderboard({ boardId: "quiz", seasonId: "winter" })
  render(alerts.items, board.mine)
} finally {
  try { await cloud.logout() } finally { cloud.dispose() }
}
~~~

## Sign in with an external identity

1. Configure `EGS_LOBBY_PROVIDERS` privately as a JSON array such as `[{"provider":"studio","subject":"user-17","playerId":"alice"}]`. The player must already exist in `EGS_LOBBY_IDENTITIES`. A provider name is a case-sensitive alias for one trusted issuer and audience. Use 1–32 ASCII letters, digits, hyphens or underscores. The subject is the stable verified user ID, 1–128 visible ASCII bytes. Up to 512 unique pairs are allowed. Omitting the setting disables issuance.
2. The application backend verifies the platform login, including issuer, audience, expiry and request binding. It derives the provider and subject from that verified result. Only this backend may send `{"provider":"studio","subject":"user-17"}` to `POST /lobby/issueLogin` using the administrator bearer from `EGS_ADMIN_KEY`. Keep that path and the three competition management paths private. For a dedicated browser integration see [GitHub sign-in](live-lobby.md#github-login-for-browser-games).
3. Deliver the returned `loginCode` privately to the game. Call `claimLogin(loginCode)` within 60 seconds on the issuing lobby or a shared replica. The SDK sends an empty object to `POST /lobby/claimLogin` with the code as bearer. Each player has one pending code. New issuance replaces it. A successful login retires the previous session in that lobby or shared group. This session cannot manage linked devices. If redemption times out, obtain a fresh code. Keep codes out of URLs and storage.

## Match two parties in the optional lobby

Use a verified buzzer host with `EGS_LOBBY_PLAYERS` set to its capacity (4–16). Each team needs 2–8 players and must fit in half the configured capacity. The lobby takes player identity from the authenticated session. Never include a player ID or a seat in these requests. Keep the invitation code private.

| POST under `/lobby/` | JSON body | Who and what |
| --- | --- | --- |
| `createParty` | `{"requestId":"create"}` | The creator becomes leader. Only the leader sees the invitation `code` while forming a party. |
| `joinParty` | `{"requestId":"join","code":"<code>"}` | Join one open party. Each account can belong to one forming or queued party at a time. |
| `partyStatus` | `{}` or `{"partyId":"<id>"}` | Members can query a specific party. An empty object looks up the active party, then the latest match, otherwise `idle`. |
| `matchParty` | `{"requestId":"match","partyId":"<id>","region":"ap","mode":"ranked"}` | The leader queues all current members. The other party must have exactly the same size and optional region and mode. |
| `cancelParty` | `{"requestId":"cancel","partyId":"<id>"}` | The leader stops searching, keeps the members and obtains a new invitation code. |
| `leaveParty` | `{"requestId":"leave","partyId":"<id>"}` | A non-leader leaves, which also ends any search and changes the invitation code. |
| `disbandParty` | `{"requestId":"end","partyId":"<id>"}` | The leader closes an unmatched party and its search. |

Members see `partyId`, `leader` (whether they lead), `size`, `expiresAt` and `status`. While `forming`, invite teammates. When `queued`, poll `partyStatus`. Once `matched`, each member receives their own `seat`, the shared `roomId` and `room`. Post `{"roomId":"<roomId>"}` to `/lobby/grant` with each member's session, then connect through the usual ticket flow. The waiting party takes odd seats and its opponents take even seats. Within each side, seats follow join order. The room requires every player to connect and uses two teams. Successful matches cannot be cancelled or disbanded.

Use a distinct `requestId` per mutation and retry the same intent with the same ID. A retry reads current status, or `closed` after access ends. Leave and disband retries return `left` or `disbanded` without changing a later roster. Region and mode are case-sensitive labels of 1–32 ASCII letters, digits, underscores or hyphens. An omitted label matches only another omission. These labels partition the queue locally and do not select a network endpoint.

The lobby allows 128 active parties by default. Set `EGS_LOBBY_MAX_PARTIES` to a value from 1 to 512. Cancelling a queue or verifying a finished match frees its active slots. Total retained parties cannot exceed the active limit plus 512. Formation and queueing share a five-minute deadline. Match status remains available for five more minutes after pairing. Existing room membership lasts independently and can be recovered at login. Five incorrect invitation attempts in one minute temporarily block further attempts for that account. Up to 4,096 party receipts (128 per account) are kept for one hour. With sharing disabled, restarting the lobby clears in-memory state.

If the captain already has 16 rooms, joining the queue returns 429. If that quota fills while waiting, the next matching attempt returns the waiting team to formation with a fresh code and queues its opponent.

## Optional social actions

These actions use the lobby's existing PostgreSQL connection, game namespace and account session. No extra service is required. Send a JSON object to `POST /lobby/<action>` with `Authorization: Bearer <session>`. The server chooses the caller. A `playerId` in a request always names someone else. Treat names and messages as plain text.

| Action | Request | Result |
| --- | --- | --- |
| `friendRequest`, `friendAccept`, `friendRemove`, `blockPlayer`, `unblockPlayer` | `{playerId}` | `{ok:true}` |
| `friends` | Page | Entries with `id, playerId, state` |
| `createGuild` | `{requestId,name}` | `{guildId}` |
| `joinGuild`, `leaveGuild` | `{guildId}` | `{ok:true}` |
| `removeGuildMember` | `{guildId,playerId}` | `{ok:true}` |
| `guilds` | Page | Current memberships with `id, guildId, name, ownerId` |
| `guildMembers` | Page with `guildId` | Members with `id, playerId` |
| `sendMessage` | `{requestId,text}` and exactly one of `playerId` or `guildId` | `{id}` |
| `messages` | Page with exactly one of `playerId` or `guildId` | Messages with `id, senderId, text` |
| `inbox` | Page | Unread events with `id, kind, senderId` and optional `guildId` or `messageId` or both |
| `readNotification` | `{id}` | `{ok:true}` |

Pages accept optional `before` and `limit` fields. The default limit is 20 and the range is 1–50. Read `{items,next}` in descending ID order. To load older entries, pass the previous `next` as the exclusive `before` cursor. Stop when `next` is null. Server IDs and cursors are canonical positive decimal strings. Use the returned `guildId` to join a guild. A membership's `id` only identifies its row in the list.

- A request creates `pending` and `received` entries. Only the recipient can accept. Both then see `friend` and can read and send direct messages. Either player can cancel, decline or end the friendship with `friendRemove`. Each player owns their own `blocked` entries. A block clears the relationship and mutual alerts, prevents friend requests and direct messages, and hides each player's guild chat from the other while active. It leaves guild rosters unchanged. Unblocking requires a new friend request before direct chat resumes.
- Guilds are open to players who know the ID, subject to the owner's block relationship and capacity. Each player can belong to eight guilds, with up to 32 players per guild. Only current members can browse the roster and chat. History begins at the latest join. Leaving allows re-entry. Only the owner may remove another member, which prevents that member from rejoining. The owner can leave only when alone, closing the guild. Closed guild records retain creation receipts.
- The inbox carries `friendRequest`, `friendAccept`, `message`, `guildMessage` and `guildRemove`. Acknowledgement only removes an entry from the caller's own inbox. Read chat text from `messages` after authorization.
- Use 1–64 ASCII letters, digits, hyphens or underscores for `requestId`. Retry a guild creation or message with the same fields. Changing the payload for a retained request returns 409. Closed guilds stay closed. Each sender retains 1,024 messages across all destinations, including their retry receipts. Pruning also removes related alerts. A player can initiate up to 30 new friend requests, guild creations and messages combined per clock minute across lobbies. Accepted retries are free. Choose a fresh request ID for every new command.
- A guild name allows 48 UTF-8 bytes, a message 160. Both require nonblank text without control characters. Unknown fields, explicit null for optional fields and malformed IDs return 400. Permission failures return 403, state conflicts 409 and capacity or rate limits 429. A game-scoped transaction lock orders writes across lobby processes. This example targets small account rosters and uses polling.

## Seasonal leaderboards and tournaments

The lobby stores each board under its configured game namespace. Use a new season ID for every event. A season keeps its original rules and standings. Closing it seals those rows in place. There is no reset job or background process. Requests use POST /lobby/{action} with a JSON object and a bearer token.

### Player session

| Action | Input | Response |
| --- | --- | --- |
| seasons | boardId, optional offset and limit | seasons and total, newest start first, then season ID in ascending byte order |
| leaderboard | boardId, seasonId, optional offset and limit | season, records, mine, joined, total |
| joinTournament | boardId, seasonId | boardId, seasonId, joined true |

Each season has boardId, seasonId, startsAt, endsAt, operator, tournament, closed and participants. Each record has playerId, score, attempts and rank. Higher scores come first. Equal scores receive consecutive ranks in ascending ASCII player ID order. Ranks begin at one. The caller receives their own record in mine even on a different page. Before scoring, mine is null. Total counts ranked records. Participants also counts entrants awaiting a score. Joined refers only to tournament membership.

### Trusted backend

| Action | Input | Response |
| --- | --- | --- |
| createSeason | boardId, seasonId, startsAt, endsAt, operator and optional tournament | boardId, seasonId |
| recordScore | boardId, seasonId, playerId, eventId, score | same identifiers, resulting score and attempts |
| closeSeason | boardId, seasonId | boardId, seasonId, closed true |

The backend authenticates separately, verifies the match result and chooses the recipient. It must never embed its credential in the game. A normal season enrolls a player on the first recorded score. For a tournament, supply an object containing joinFrom, joinUntil, capacity and maxAttempts. Players must join first. The server accepts registration from joinFrom up to but excluding joinUntil. This window can begin before scoring and ends no later than endsAt. Scoring runs from startsAt up to but excluding endsAt. All times are integer Unix seconds from 0 through 253402300799. The database clock governs both windows. Manual closure stops both immediately.

Use operator best to retain the highest result or sum to accumulate points. Each distinct accepted event consumes one attempt, including a lower result under best. Retry with the same event ID per player, board and season to receive the original receipt, even after closing. Reusing an event ID with a different score or changing an existing season definition returns HTTP 409. Repeating a successful join, identical creation or closure is safe. Transactions serialize scoring, closure and last-slot registration across lobbies.

IDs contain 1–64 ASCII letters, digits, underscores or hyphens. A board holds up to 10,000 seasons. Capacity and maxAttempts range from 1 to 10,000. Ordinary seasons allow 10,000 players and 10,000 attempts per player. Submitted scores are integers from 0 to 1,000,000,000. Offset defaults to 0 and ranges from 0 to 9,999. Limit defaults to 20 and ranges from 1 to 50. Live pages can change when new scores arrive. The module rejects malformed requests and unknown fields with HTTP 400. A missing season returns 404. Closed windows, full capacity, unregistered tournament scoring and exhausted attempts return 409.

Use the administrator bearer only on the backend. New scores require a configured player. A duplicate accepted event can still recover its receipt after an account is removed.

## Exercise the example

From `GameServer/` with the [build prerequisites](../README.md), export `EGS_TEST_DATABASE_URL` for a disposable PostgreSQL database with host `127.0.0.1`. The integration tests start local services and stop them after use. Verify that the database cases ran.

~~~sh
cargo build --locked --features model-http --bin egs --example lobby
EGS_TEST_LOBBY=1 node --test tests/identity.test.mjs tests/social.test.mjs tests/parties.test.mjs tests/ranks.test.mjs
~~~
