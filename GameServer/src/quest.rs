// SPDX-License-Identifier: Apache-2.0
//! Parse game data before any file is created. Only fixed templates emit code.
use crate::model::Design;
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::HashSet;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Quest {
    title: String,
    energy: u8,
    target_score: u8,
    #[serde(default = "default_rounds")]
    full_rounds: bool,
    turn_limit: Option<u64>,
    palette: String,
    strategy: String,
    scenes: Vec<Scene>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Scene {
    name: String,
    moves: Vec<Move>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Move {
    label: String,
    points: u8,
    energy: i8,
    next: usize,
}

fn label(s: &str) -> bool {
    (1..=24).contains(&s.chars().count())
        && s.trim() == s
        && !s
            .chars()
            .any(|c| c.is_control() || matches!(c,'\u{2028}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
}

fn default_rounds() -> bool {
    true
}
pub fn parse(source: &str) -> Result<Design> {
    ensure!(source.len() <= 4096, "Invalid quest size");
    // Serde also decodes structs from positional sequences. Require named
    // objects at all levels, then decode the original bytes to reject duplicate keys.
    let shape: serde_json::Value =
        serde_json::from_str(source).map_err(|_| anyhow::anyhow!("Invalid quest JSON"))?;
    ensure!(
        shape["scenes"]
            .as_array()
            .is_some_and(|scenes| scenes.iter().all(|scene| scene["moves"]
                .as_array()
                .is_some_and(|moves| moves.iter().all(serde_json::Value::is_object)))),
        "Invalid quest schema"
    );
    ensure!(
        !shape
            .get("turnLimit")
            .is_some_and(serde_json::Value::is_null),
        "Invalid quest turnLimit"
    );
    let data: Quest =
        serde_json::from_str(source).map_err(|_| anyhow::anyhow!("Invalid quest schema"))?;
    data.design()
}

impl Quest {
    fn design(self) -> Result<Design> {
        ensure!(
            label(&self.title)
                && self.energy <= 9
                && (1..=100).contains(&self.target_score)
                && (self.full_rounds || self.turn_limit.is_none_or(|v| (2..=128).contains(&v)))
                && matches!(self.palette.as_str(), "ocean" | "ember")
                && matches!(self.strategy.as_str(), "greedy" | "reserve")
                && (1..=8).contains(&self.scenes.len()),
            "Invalid quest options"
        );
        let mut names = HashSet::new();
        for scene in &self.scenes {
            ensure!(
                label(&scene.name)
                    && names.insert(&scene.name)
                    && (2..=4).contains(&scene.moves.len())
                    && scene.moves.iter().any(|m| m.energy >= 0),
                "Invalid quest scene or missing free move"
            );
            let mut labels = HashSet::new();
            for m in &scene.moves {
                ensure!(
                    label(&m.label)
                        && labels.insert(&m.label)
                        && (-9..=9).contains(&m.energy)
                        && m.points <= 9
                        && m.next < self.scenes.len(),
                    "Invalid quest move"
                );
            }
        }
        let mut stack = vec![0];
        let mut seen = HashSet::new();
        while let Some(index) = stack.pop() {
            if seen.insert(index) {
                stack.extend(self.scenes[index].moves.iter().map(|m| m.next));
            }
        }
        ensure!(
            seen.len() == self.scenes.len(),
            "Invalid quest graph contains unreachable scenes"
        );
        let mut manifest = json!({"version":1,"game":"quest","config":{"targetScore":self.target_score,"fullRounds":self.full_rounds,"playerCount":2}});
        if let Some(limit) = self.turn_limit {
            manifest["config"]["turnLimit"] = json!(limit);
        }
        let style = json!({"title":self.title,"energy":self.energy,"palette":self.palette,"strategy":self.strategy,"scenes":self.scenes});
        ensure!(
            serde_json::to_vec(&style)?.len() <= 4096,
            "Invalid quest size"
        );
        Ok(Design {
            manifest,
            style: Some(style),
        })
    }
}
