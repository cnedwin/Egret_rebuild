# Gameplay genes
[简体中文](GAMEPLAY-GENES.zh-CN.md) · [Wing guide](../README.md)

Imagine a gliding game where a courier flies along a coast. A creator says, “I can finish by holding a direction. Flying well makes no difference.” Try changing one decision. While the courier rides an updraft, the feathers light up. Leave early to keep a safe speed, or stay for a stronger burst and risk overshooting the landing.

This design sketch borrows the timing decision behind ending a drift in Rally. The portable idea is **when to cash in a gain**. A game where players only tap a landing point gives them no way to leave the current. Keep the flight controls intact in that case. A gameplay gene describes a choice through its input, rule, visible feedback and cost.

## Try one change in a game you already have

1. Open **Chat → Gameplay genes** (对话 → 玩法基因). Start with up to five suggestions. Filter by feel, pacing and feedback, strategy, long-term goals or your own library to see other eligible ideas. In quiet mode, open the panel on demand.
2. Under **This game** (本作), review similar implementations and missing conditions. Expand a suggestion for the trade-off, source and playtest. Ask what new decision the player would make.
3. Choose **Try on a copy** (在副本试做). Wing creates a separate project even for editable games. The configured agent is asked to adapt one change to this game's assets, characters, controls, saves and pinned settings. Copy the brief instead to use your own agent. Copying alone sends no request.
4. From the same starting point, try triggering and avoiding the change. Switch to the original (切回原作) and back to the copy (再玩副本). Confirm that you compared both versions and experienced the rule before choosing **Keep after playing** (试玩后保留) or **Poor fit** (不合适). A tie, an unclear difference or a runtime problem records the outcome without changing your genre preferences. Continue on the copy if you keep it. The original remains available in the hub. The two projects do not synchronize saves, seeds or input.
5. Under **Extract** (提炼), inspect the local file and line for a rule such as restoring energy after a clear in Five Lanterns. Choose **Extract** to put it in your local library. Wing looks for both a clear event and an existing energy field in the receiving game. **Forget** (遗忘) removes it. Use **Hide for this game** (仅本作隐藏) and **Undo hide** (撤销隐藏) to change only one project's list.

Trying a change requires an agent that can edit code. Browsing, extracting and copying briefs work offline. If a job stops or fails, any copy already created may remain in the workspace for inspection or manual removal. Wing only records a trial if it finds a change in executable code. The creator still needs to judge the result.

## From shipped examples to reusable decisions

The [showcase revision](https://github.com/cnedwin/PortedGamesEgret/tree/c278063ab478378f4cd9bcfd83439e41910195ec) contributed eleven observed rules. The [catalog](../server/gene-examples.mjs) links to each file and line range and lists a trade-off and a playtest. All 25 original IDs remain. Pick-of-three gains a concrete example, and ten rules gain new IDs. The games retain their code and art.

| Decision | Examples | Check before adapting |
| --- | --- | --- |
| Take a gain now or risk waiting | Rally, SnowTemple | Can players control the release or dodge? Compare early and late input. |
| Raise output or clear a backlog | PeachCreek, SandScroll, CanalWatch | Find a capacity, distribution or queue bottleneck. Test for dead ends. |
| Figure out what went wrong | LubanBridge, InquestScrolls | Can the player test part of a structure or submit a set of answers? Help without giving away the answer. |
| Turn feel into a choice | LanternShadows, jelly-pandas | Can players control takeoff or landing? Test edge inputs and compare the effect of different fall heights. |
| Advance or change tactics | FPS, NightWardens | Identify a contested objective or progression checkpoint. Check for duplicate rewards. |

## Fit and learning boundaries

- **Read the project.** Use the modules reached by the bundler from `src/main.ts`, or `game.mjs` for a single-file game. Controls, genres and identifiers help estimate fit. Extraction checks triggers and state writes in syntax trees. Exclude comments, descriptions, autoplay and test files. A cross-genre suggestion needs a specific action. A light beam, drifting particles and an asynchronous task alone tell us little about structural stress, racing or territory control.
- **Expose uncertainty.** Genre shortlists candidates. Similar implementations, unmet prerequisites and local hides are separate outcomes. Indirect calls, unusual names, large files outside the analysis budget and dynamic mechanics can evade detection. The panel shows up to six new discoveries. Duplicate detection uses the entire set found during that scan.
- **Keep learning bounded.** Wing recognizes supported combinations of ten event types with energy, boost, combo, resource and experience changes. Cross-project rules in the Wing home file `gene-notebook.json` contain only known combination IDs. Feedback separately records project associations, digests and bounded preferences. Choices in similar genres affect ordering within fit constraints. Static analysis runs locally and trains no external model. Agent edits use the configured agent and its workspace settings.
- **Bind feedback to a version.** Changes to the project, suggestions or feedback may require a refresh. A trial gets one verdict. Clicks, tuning, successful builds and generated prompts cannot signal approval. Older profile counters remain compatible. The workbench ranks with genre-specific feedback.

## How to measure value

On December 11, 2026 we compared the top two default suggestions across 12 templates from engine baseline `9cc8d85d`. New rules flagged 13 of the previous 24 slots as likely to overlap with existing mechanics, including hints and undo in Tidelight. The new ranking filters those candidates. This checks internal consistency. It does not measure recommendation accuracy. Ten templates yielded twelve observations of eleven distinct relationships. Two had insufficient evidence.

Headless Edge 158 on Windows exercised extraction, reload, forgetting and unchanged source in Five Lanterns. A project using a local agent double exercised filtering, hiding, restoring, two-way switching, feedback and original preservation. These checks cover the editor workflow.

Use three kinds of evidence before broadening recommendations. Ask designers to review fit and rejection reasons blind. Observe creators' time from an intention to a playable comparison, scope of edits and reversions. Finally give players the same starting state in both versions in randomized order. Increase general weight only when players can explain the choice, use it again voluntarily and still complete the original loop. Record counterexamples such as no visible change, worse clarity or broken pacing. Keep individual taste separate from public recommendations.

### Three playable comparisons

Three independent agents each modified a copy of one template. On Windows, headless Edge 158 exercised both builds of each pair through a card play, a market delivery or a dodge. The action pair shares an opening seed and uses sound effects only. These checks establish that players can reach each interaction. Human preference and retention are still unknown.

Wing checks the resources a game uses, looks for mechanics already present in the copy and keeps the original test instructions. For an unclear outcome, make the decision easier to see on the next attempt. Fix a broken run before comparing again. Automated runs, simulated votes and exported ballots leave creator preferences unchanged.

### Reproduce

Install Wing's dependencies and build it. Run these commands from the repository root. Set `WING_TEST_BROWSER_EXE` to the absolute path of Edge or Chromium to include the workbench UI. Integration tests use local doubles.

```sh
node --test Wing/tests/gene-discovery.test.mjs Wing/tests/gene-examples.test.mjs Wing/tests/gene-lab.test.mjs
node --test --test-name-pattern "gene" Wing/tests/game-studio.test.mjs
```
