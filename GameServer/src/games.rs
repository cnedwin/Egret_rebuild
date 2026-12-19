// SPDX-License-Identifier: Apache-2.0
//! Closed, host-owned profiles. Rule projections never grant command authority.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Buzzer,
    Dribble,
    Firefly,
    Quest,
}

pub struct Profile {
    pub name: &'static str,
    pub kind: Kind,
    pub tick_ms: u64,
    pub counter: &'static str,
    pub bots: &'static [&'static str],
    pub actions: &'static [(&'static str, u64)],
    pub model: bool,
}

impl Profile {
    pub fn max_lag(&self, action: &str) -> Option<u64> {
        self.actions
            .iter()
            .find_map(|&(name, lag)| (name == action).then_some(lag))
    }
}

pub const BUZZER: Profile = Profile {
    name: "buzzer",
    kind: Kind::Buzzer,
    tick_ms: 100,
    counter: "round",
    bots: &["p3", "p4"],
    actions: &[("start", 0), ("buzz", 0), ("answer", 0)],
    model: true,
};

const DRIBBLE: Profile = Profile {
    name: "dribble",
    kind: Kind::Dribble,
    tick_ms: 50,
    counter: "tick",
    bots: &[],
    actions: &[("start", 0), ("move", 8)],
    model: false,
};

const FIREFLY: Profile = Profile {
    name: "firefly",
    kind: Kind::Firefly,
    tick_ms: 100,
    counter: "round",
    bots: &[],
    actions: &[("start", 0), ("light", 0)],
    model: false,
};

const QUEST: Profile = Profile {
    name: "quest",
    kind: Kind::Quest,
    tick_ms: 100,
    counter: "round",
    bots: &[],
    actions: &[("start", 0), ("choose", 0)],
    model: false,
};
const GAMES: &[Profile] = &[BUZZER, DRIBBLE, FIREFLY, QUEST];

pub fn names() -> impl Iterator<Item = &'static str> {
    GAMES.iter().map(|game| game.name)
}

pub fn find(name: &str) -> Option<&'static Profile> {
    GAMES.iter().find(|game| game.name == name)
}

// A project can replace Quest's pick with one bounded integer command.
// The host still owns seat identity, start authority, time and all system inputs.
#[derive(Clone, Debug, serde::Deserialize, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TurnAction {
    pub name: String,
    pub field: String,
    pub minimum: u8,
    pub maximum: u8,
    pub counter: String,
    pub tick_ms: u64,
}

impl TurnAction {
    pub fn read(game: &str, config: &serde_json::Value) -> anyhow::Result<Option<Self>> {
        let Some(value) = config.get("turnActionV1") else {
            return Ok(None);
        };
        let action: Self = serde_json::from_value(value.clone())
            .map_err(|_| anyhow::anyhow!("Invalid turnActionV1"))?;
        let identifier = |s: &str| {
            (1..=24).contains(&s.len())
                && s.bytes().all(|b| b.is_ascii_lowercase())
                && !matches!(
                    s,
                    "constructor"
                        | "prototype"
                        | "join"
                        | "system"
                        | "control"
                        | "bot"
                        | "init"
                        | "tick"
                        | "start"
                        | "move"
                        | "choose"
                        | "light"
                        | "answer"
                        | "buzz"
                        | "seat"
                        | "type"
                        | "payload"
                        | "round"
                )
        };
        anyhow::ensure!(
            game == "quest"
                && config.get("playerCount").is_some()
                && config.get("fullRounds").is_some()
                && identifier(&action.name)
                && identifier(&action.field)
                && action.counter == QUEST.counter
                && action.tick_ms == QUEST.tick_ms
                && action.minimum < action.maximum
                && action.maximum < 64,
            "Invalid turnActionV1: use a Quest room, explicit round mode, a player action with one integer field (0..63), round and 100 ms"
        );
        Ok(Some(action))
    }

    pub fn input(&self, seat: &str, choice: &serde_json::Value) -> crate::runtime::Input {
        crate::runtime::Input::new(
            seat,
            &self.name,
            serde_json::json!({(self.field.as_str()):choice}),
        )
    }

    fn contains(&self, value: &serde_json::Value) -> bool {
        value
            .as_u64()
            .is_some_and(|n| (u64::from(self.minimum)..=u64::from(self.maximum)).contains(&n))
    }

    // The same check applies to live commands, simulated games and recording playback.
    pub fn refusal(
        &self,
        input: &crate::runtime::Input,
        last: Option<&crate::runtime::Frame>,
    ) -> Option<&'static str> {
        if input.seat == "system" {
            return (!matches!(input.r#type.as_str(), "init" | "control" | "tick"))
                .then_some("FORBIDDEN");
        }
        if input.r#type == "start" {
            if input.seat != "p1" || !input.payload.as_object().is_some_and(|o| o.is_empty()) {
                return Some("INVALID_COMMAND");
            }
            return None;
        }
        if self.name != input.r#type {
            return Some("FORBIDDEN");
        }
        let choice = &input.payload[&self.field];
        if !input.payload.as_object().is_some_and(|o| o.len() == 1) || !self.contains(choice) {
            return Some("INVALID_COMMAND");
        }
        let Some(frame) = last else {
            return Some("FORBIDDEN");
        };
        let view = &frame.views[&input.seat];
        if input.seat == "spectator"
            || view["phase"] != "playing"
            || view["turn"] != input.seat
            || !view["choices"]
                .as_array()
                .is_some_and(|choices| choices.iter().any(|c| &c["choice"] == choice))
        {
            return Some("FORBIDDEN");
        }
        None
    }

    pub fn check_view(
        &self,
        seat: &str,
        view: &serde_json::Value,
        board: &serde_json::Value,
    ) -> anyhow::Result<()> {
        use serde_json::json;
        anyhow::ensure!(
            matches!(
                view["phase"].as_str(),
                Some("waiting" | "playing" | "finished")
            ),
            "Invalid turn phase"
        );
        let active = seat != "spectator" && view["phase"] == "playing" && view["turn"] == seat;
        let moves = if active {
            json!([self.name])
        } else if view["phase"] == "waiting" && seat == "p1" {
            json!(["start"])
        } else {
            json!([])
        };
        anyhow::ensure!(
            view["round"].is_u64()
                && view["round"] == board["round"]
                && view["phase"] == board["phase"]
                && view["turn"] == board["turn"]
                && view["actions"] == moves
                && (seat != "spectator" || view["energy"].is_null()),
            "Inconsistent turn action projection"
        );
        let choices = view["choices"]
            .as_array()
            .ok_or_else(|| anyhow::anyhow!("Missing turn choices"))?;
        let mut seen = 0_u64;
        anyhow::ensure!(
            active != choices.is_empty()
                && choices.iter().all(|c| {
                    let v = &c["choice"];
                    if !self.contains(v) {
                        return false;
                    }
                    let mask = 1_u64 << v.as_u64().unwrap();
                    let fresh = seen & mask == 0;
                    seen |= mask;
                    fresh
                }),
            "Invalid or exposed turn choices"
        );
        Ok(())
    }
}

#[cfg(test)]
#[test]
fn each_game_has_unique_player_commands_and_no_system_operations() {
    let mut names = std::collections::HashSet::new();
    for game in GAMES {
        assert!(names.insert(game.name));
        let mut actions = std::collections::HashSet::new();
        for &(name, _) in game.actions {
            assert!(actions.insert(name));
            assert!(!matches!(
                name,
                "system" | "init" | "tick" | "control" | "bot"
            ));
        }
        assert_eq!(game.max_lag("start"), Some(0));
    }
}
