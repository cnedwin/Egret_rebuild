// SPDX-License-Identifier: Apache-2.0
//! Only a trusted template and host can choose playable seats. Spectators have
//! a separate connection budget. A legacy template keeps its four projections.
use crate::runtime::Settings;
pub use crate::seats::Layout;
use crate::seats::PLAYERS;
use anyhow::{Result, ensure};
use serde_json::{Value, json};

pub const LEGACY: Layout = Layout {
    player_count: 2,
    min_players: 2,
    team_count: 0,
};

#[derive(clap::Args, Default)]
pub struct Options {
    /// Buzzer or quest player seats, including any vacant seats filled by bots.
    #[arg(long)]
    players: Option<u8>,
    /// Minimum connected players to start. Defaults to all player seats.
    #[arg(long)]
    min_players: Option<u8>,
    /// 0 for individual scores or 2 for balanced odd and even teams.
    #[arg(long)]
    teams: Option<u8>,
}

impl Options {
    pub fn apply(&self, config: &mut Value) {
        for (key, value) in [
            ("playerCount", self.players),
            ("minPlayers", self.min_players),
            ("teamCount", self.teams),
        ] {
            if let Some(n) = value {
                config[key] = json!(n);
            }
        }
    }
    pub fn legacy(&self, settings: &Settings, bots: Option<u8>) -> Result<bool> {
        // Preserve the original explicit --players 2 --bots 2 preview invocation.
        Ok(self.players == Some(2)
            && self.min_players.is_none()
            && self.teams.is_none()
            && settings.layout()?.is_none()
            && (settings.game != "buzzer" || bots == Some(2)))
    }
    pub fn configure(&self, mut settings: Settings) -> Result<Settings> {
        let roster = settings.layout()?;
        self.apply(&mut settings.config);
        ensure!(
            settings.turn_action_v1.is_none() || settings.layout()? == roster,
            "Declared turn actions require the project roster"
        );
        match settings.layout()? {
            Some(layout) => settings.with_layout(layout),
            None => Ok(settings),
        }
    }
}

impl Layout {
    pub fn parse(game: &str, config: &Value) -> Result<Option<Self>> {
        if config.get("playerCount").is_none() {
            ensure!(
                config.get("teamCount").is_none() && config.get("minPlayers").is_none(),
                "Set playerCount before choosing minPlayers or teamCount"
            );
            if game == "quest" && config.get("fullRounds").is_some() {
                quest_limit(config, LEGACY.player_count)?;
            }
            return Ok(None);
        }
        ensure!(
            matches!(game, "buzzer" | "quest"),
            "This template has fixed player seats"
        );
        let count = &config["playerCount"];
        let layout: Self = serde_json::from_value(json!({
            "playerCount":count,
            "minPlayers":config.get("minPlayers").unwrap_or(count),
            "teamCount":config.get("teamCount").unwrap_or(&json!(0))
        }))?;
        ensure!(
            game != "quest" || layout.team_count == 0,
            "Quest uses individual scores"
        );
        let layout = layout.validate()?;
        if game == "quest" {
            quest_limit(config, layout.player_count)?;
        }
        Ok(Some(layout))
    }

    pub fn invitations(self) -> impl Iterator<Item = &'static str> {
        self.players().iter().copied().chain(["spectator"])
    }
}

// No marker means an existing project. In particular do not inject new keys
// into hand-authored rule contexts, recorded settings or their identities.
pub fn quest_limit(config: &Value, players: u8) -> Result<u64> {
    let fallback = || config["turnLimit"].as_u64().unwrap_or(12).min(128);
    let Some(rounds) = config.get("fullRounds") else {
        return Ok(fallback());
    };
    ensure!(rounds.is_boolean(), "Expected a boolean for fullRounds");
    let requested = config
        .get("turnLimit")
        .map(|n| {
            n.as_u64()
                .ok_or_else(|| anyhow::anyhow!("Expected a turnLimit integer"))
        })
        .transpose()?;
    if rounds == true {
        crate::seats::full_round_limit(players, requested)
    } else {
        let limit = requested.unwrap_or(12);
        ensure!(
            (2..=128).contains(&limit),
            "Quest turnLimit must be in 2..128"
        );
        Ok(limit)
    }
}
impl Settings {
    pub fn resolved_quest_budget(&self) -> Result<Option<u64>> {
        if self.game != "quest" || self.config.get("fullRounds").is_none() {
            return Ok(None);
        }
        let n = self.layout()?.unwrap_or(LEGACY).player_count;
        quest_limit(&self.config, n).map(Some)
    }
    pub fn quest_turns(&self) -> Result<u64> {
        if let Some(limit) = self.quest_turns_v1 {
            return Ok(limit);
        }
        let count = self.config["playerCount"]
            .as_u64()
            .and_then(|n| u8::try_from(n).ok())
            .unwrap_or(LEGACY.player_count);
        quest_limit(&self.config, count)
    }
    pub fn attach_budget(&self, report: &mut Value) -> Result<()> {
        if self.game != "quest" {
            return Ok(());
        }
        let n = u64::from(self.layout()?.unwrap_or(LEGACY).player_count);
        let turns = self.quest_turns()?;
        let mode = match self.config.get("fullRounds").and_then(Value::as_bool) {
            None => "legacy",
            Some(false) => "fixed",
            Some(true) if self.config.get("turnLimit").is_some() => "explicit",
            Some(true) => "automatic",
        };
        let per_seat: Vec<_> = (0..n)
            .map(|index| turns / n + u64::from(index < turns % n))
            .collect();
        report["turnBudget"] = json!({"mode":mode,"turnLimit":turns,"perSeat":per_seat});
        Ok(())
    }

    pub fn layout(&self) -> Result<Option<Layout>> {
        Layout::parse(&self.game, &self.config)
    }
    pub fn with_layout(&self, layout: Layout) -> Result<Self> {
        ensure!(
            self.turn_action_v1.is_none() || self.layout()? == Some(layout),
            "Declared turn actions require the project roster"
        );
        let mut settings = self.clone();
        for (key, value) in serde_json::to_value(layout.validate()?)?
            .as_object()
            .unwrap()
        {
            settings.config[key] = value.clone();
        }
        settings.layout()?;
        settings.quest_turns_v1 = settings.resolved_quest_budget()?;
        Ok(settings)
    }
}

pub fn projections(layout: Option<Layout>) -> impl Iterator<Item = &'static str> {
    let seats = layout.map_or(&PLAYERS[..4], Layout::players);
    seats.iter().copied().chain(["spectator"])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn quest_budget_uses_the_final_roster_and_never_silently_rounds_explicit_totals() {
        for seats in 2u8..=16 {
            let n = u64::from(seats);
            for minimum in [2, seats] {
                let auto = json!({"playerCount":seats,"minPlayers":minimum,"fullRounds":true});
                let layout = Layout::parse("quest", &auto).unwrap().unwrap();
                assert_eq!(
                    quest_limit(&auto, layout.player_count).unwrap(),
                    12u64.div_ceil(n) * n
                );
            }
            for requested in 0..=129u64 {
                let config = json!({"playerCount":seats,"turnLimit":requested,"fullRounds":true});
                assert_eq!(
                    Layout::parse("quest", &config).is_ok(),
                    (2..=128).contains(&requested) && requested.is_multiple_of(n)
                );
            }
        }
        for value in [json!(null), json!(0), json!("true")] {
            assert!(Layout::parse("quest", &json!({"fullRounds":value})).is_err());
        }
        // An arbitrary rule that predates the marker owns its original keys.
        assert!(Layout::parse("quest", &json!({"playerCount":16,"turnLimit":3})).is_ok());
        assert_eq!(
            quest_limit(&json!({"fullRounds":false,"turnLimit":2}), 8).unwrap(),
            2
        );
    }

    #[test]
    fn unsupported_shapes_never_change_a_legacy_roster() {
        assert_eq!(Layout::parse("buzzer", &json!({})).unwrap(), None);
        for shape in [
            json!({"playerCount":17}),
            json!({"playerCount":1}),
            json!({"playerCount":2.5}),
            json!({"minPlayers":2}),
            json!({"teamCount":2}),
            json!({"playerCount":10,"minPlayers":11}),
            json!({"playerCount":11,"teamCount":2}),
            json!({"playerCount":4,"teamCount":1}),
            json!({"playerCount":2,"teamCount":2}),
            json!({"playerCount":12,"minPlayers":null}),
        ] {
            assert!(Layout::parse("buzzer", &shape).is_err())
        }
        assert!(Layout::parse("firefly", &json!({"playerCount":12})).is_err());
        let layout = Layout::parse("buzzer", &json!({"playerCount":16}))
            .unwrap()
            .unwrap();
        assert_eq!(layout.min_players, 16);
        assert_eq!(layout.players()[15], "p16");
        assert_eq!(layout.invitations().count(), 17);
        assert_eq!(projections(None).count(), 5);
    }
}
