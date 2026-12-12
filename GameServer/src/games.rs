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
