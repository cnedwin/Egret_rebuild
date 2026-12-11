# Egret Game Server (EGS)

English | [简体中文](README.zh-CN.md)

Egret Game Server is a proposed open-source multiplayer server for developers who want to host their own games. The goal is to write the rules in TypeScript, play from several perspectives in [Egret Wing](../Wing/README.md) and deploy the same game package to a cluster you control.

**Design stage.** This directory contains the v1.0 proposal and acceptance plan. Implementation starts at M0. There is no EGS binary, client package or runnable CLI yet.

[Product and architecture](docs/design.md) · [Milestones and acceptance](MILESTONES.md)

## The first match

Two people join a four-player buzzer quiz. Bots take the open seats. A spectator sees the question and the score. The server keeps the answer private. If two players buzz at once, the server grants one the right to answer. Replaying the same inputs must produce the same decision, even if a player reconnects and retries a command.

That example drives three design questions.

| Question | Where to look in the [design](docs/design.md) |
| --- | --- |
| What can a developer edit and export? | Sections 01–03 cover the client, rules, bots and tests, with a workflow for Wing and the CLI. |
| Who can see and change the game state? | Sections 04–07 describe the Rust host, isolated TypeScript rules, per-seat views and AI decisions. |
| What survives a node failure? | Sections 08–10 define turn-based receipts, real-time snapshots, settlement and release criteria. |

## Start a review

For the first implementation, review the [M0 replay and privacy checks](MILESTONES.md#m0) alongside the quiz example in section 07. Section 11 records the reference versions and sources. The proposal uses [Egret Engine 7.2.2 and Wing 1.0.3](https://github.com/cnedwin/Egret_rebuild/tree/fd7c595da9c1174bf937f5034d2793e014cc0858) as its baseline. EGS integration is planned.

[Contribution guide](../CONTRIBUTING.md) · [Documentation license](../LICENSE)
