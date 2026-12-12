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
        self.apply(&mut settings.config);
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
        Ok(Some(layout.validate()?))
    }

    pub fn invitations(self) -> impl Iterator<Item = &'static str> {
        self.players().iter().copied().chain(["spectator"])
    }
}

impl Settings {
    pub fn layout(&self) -> Result<Option<Layout>> {
        Layout::parse(&self.game, &self.config)
    }
    pub fn with_layout(&self, layout: Layout) -> Result<Self> {
        let mut settings = self.clone();
        for (key, value) in serde_json::to_value(layout.validate()?)?
            .as_object()
            .unwrap()
        {
            settings.config[key] = value.clone();
        }
        settings.layout()?;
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
