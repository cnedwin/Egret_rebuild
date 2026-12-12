# Multiplayer rooms

English | [简体中文](multiplayer.zh-CN.md)

Use the buzzer template for a 12-seat party or a 5v5 match. Dribble and Firefly Relay keep their original rosters. To try a party locally, put the [EGS executable](../README.md) on PATH and run these commands from the repository root. Choose an unused name for the new `quiz` directory.

~~~sh
egs new quiz --template buzzer --players 12 --min-players 8
egs --project quiz inspect
egs --project quiz test --games 2
egs --project quiz dev --port 0
~~~

Open eight distinct player links including `p1`. Start from `p1`. Bots fill the four vacancies. Join another seat and check that the player takes control. Disconnect for over a second and reconnect to the same seat. Compare the spectator score with both players' views. Keep invitation links private, close the tabs and stop the host when finished.

## Choose a roster

| CLI | Field in game.json under config | Rule |
| --- | --- | --- |
| `--players` | `playerCount` | 2–16 playable seats. Without this field the original quiz keeps two players plus two fixed bots. |
| `--min-players` | `minPlayers` | 2 through the chosen capacity, defaulting to all seats. Only connected players count toward starting. |
| `--teams` | `teamCount` | 0 for individual scoring by default. Use 2 for two teams with an even capacity of at least four. Odd seats play for team A and even seats for team B. |

For 5v5 use `--players 10 --teams 2`. An Agent can pass `{"playerCount":10,"minPlayers":10,"teamCount":2}` to `egs plan --patch`, then apply that patch with `egs fork` using the inspected source ID. [Wing](../wing/README.md) accepts the same fields. When shrinking a room, check the minimum as well. A team wins when its combined score reaches the target.

## Allocate rooms on one server

Run `egs serve --game buzzer --players 16` with the [server credentials](../README.md#run-and-recover). The capacity is both the default and the ceiling. A trusted backend can send this body to `POST /v1/grants` and give only the returned seat grant to a client.

~~~json
{"roomId":"final-01","seat":"p10","room":{"playerCount":10,"minPlayers":10,"teamCount":2}}
~~~

With `POST /v1/rooms`, omit `seat` and protect the full response. Omit `room` to reuse an allocation or accept the host default for a new ID. An explicit room uses its own defaults. Invalid settings return 400. Changing an existing allocation returns 409. The [lobby](../examples/lobby/README.md) accepts the same room fields for invitations and matching.

In memory, the server retains up to 4,096 allocated IDs until restart. New IDs then return 429. Each room reserves a connection per playable seat within a total of 64. With PostgreSQL, nodes recover the stored settings and receipts. Give replacement nodes enough capacity and configure a peer route to each live owner. Use separate room IDs for legacy and configurable hosts. Legacy rooms reserve persistent state on first connection, while configurable rooms reserve it on allocation. Keep the same rules and seed for replay. Every player projection and the spectator view are checked.
