// SPDX-License-Identifier: Apache-2.0
//! A bounded priority list for disconnected players. Rules cannot inspect
//! hidden enemies, issue transactions, pick up loot or override cooldowns.
use super::{
    battle::{Fighter, Side},
    map::Map,
};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Pilot {
    every_ticks: u8,
    rules: Vec<Rule>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Rule {
    #[serde(default)]
    hp_at_most: Option<u16>,
    #[serde(default)]
    hostile_within_meters: Option<u32>,
    action: Action,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind", deny_unknown_fields)]
enum Action {
    Stop,
    Guard { side: Side },
    ReturnHome,
    FollowParty,
    Engage { side: Side },
}
impl Pilot {
    pub fn parse(input: &str) -> anyhow::Result<Self> {
        anyhow::ensure!(input.len() <= 4096, "Pilot policy exceeds 4096 bytes");
        let plan: Self = serde_json::from_str(input)?;
        anyhow::ensure!(
            (1..=20).contains(&plan.every_ticks) && (1..=8).contains(&plan.rules.len()),
            "Expected 1–8 pilot rules and 1–20 ticks"
        );
        for r in &plan.rules {
            anyhow::ensure!(
                r.hp_at_most.is_none_or(|h| (1..=100).contains(&h))
                    && r.hostile_within_meters
                        .is_none_or(|m| (1..=super::map::MAX_METERS).contains(&m)),
                "Invalid pilot condition"
            );
        }
        Ok(plan)
    }
    pub fn due(&self, tick: u64) -> bool {
        tick.is_multiple_of(self.every_ticks.into())
    }
    pub fn decide(&self, tick: u64, map: Map, all: &BTreeMap<u32, Fighter>, actor: &mut Fighter) {
        if actor.hp == 0 {
            return;
        }
        let me = *actor;
        let nearest = |ally: bool| {
            all.values()
                .filter(|p| {
                    p.id != me.id
                        && p.hp > 0
                        && (me.party != 0 && me.party == p.party) == ally
                        && map.sees(me.pos, p.pos)
                })
                .min_by_key(|p| (me.pos.distance2(p.pos), p.id))
                .copied()
        };
        let enemy = nearest(false);
        // A previous rule must never keep driving the next rule's movement.
        actor.halt();
        for rule in &self.rules {
            if rule.hp_at_most.is_some_and(|h| me.hp > h)
                || rule
                    .hostile_within_meters
                    .is_some_and(|d| !enemy.is_some_and(|p| me.pos.within(p.pos, d as i32 * 100)))
            {
                continue;
            }
            match rule.action {
                Action::Stop => {}
                Action::Guard { side } => {
                    let _ = actor.defend(tick, Some(side));
                }
                Action::ReturnHome => actor.head_home(tick),
                Action::FollowParty => {
                    let Some(p) = nearest(true) else { continue };
                    let _ = actor.steer(tick, 0, 0, Some(p.id));
                }
                Action::Engage { side } => {
                    let Some(p) = enemy else { continue };
                    let _ = actor.steer(tick, 0, 0, Some(p.id));
                    if me.pos.within(p.pos, 300) {
                        let _ = actor.strike(tick, p, side);
                    }
                }
            }
            return;
        }
    }
}
