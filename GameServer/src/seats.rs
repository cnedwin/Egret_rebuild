// SPDX-License-Identifier: Apache-2.0
//! Capacity and seat names shared by the optional lobby and the authoritative host.
use anyhow::{Result, ensure};
use axum::http::StatusCode;
use serde::{Deserialize, Serialize};

pub const PLAYERS: [&str; 16] = [
    "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10", "p11", "p12", "p13", "p14", "p15",
    "p16",
];

#[derive(Debug, Copy, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Layout {
    pub player_count: u8,
    pub min_players: u8,
    pub team_count: u8,
}

/// Resolve the budget once the actual playable seats (including bots) are known.
/// Defaults stay implicit in the project so another layout can use its own total.
pub fn full_round_limit(players: u8, requested: Option<u64>) -> Result<u64> {
    ensure!((2..=16).contains(&players), "Expected 2..16 seats");
    let seats = u64::from(players);
    let Some(turns) = requested else {
        return Ok(12u64.div_ceil(seats) * seats);
    };
    if !(2..=128).contains(&turns) || !turns.is_multiple_of(seats) {
        let nearest = ((turns.min(128) + seats / 2) / seats).clamp(1, 128 / seats) * seats;
        anyhow::bail!(
            "Quest full rounds require a turnLimit multiple of {players} in 2..128. Nearest legal total: {nearest}"
        );
    }
    Ok(turns)
}

impl Layout {
    pub fn validate(self) -> Result<Self> {
        ensure!(
            (2..=16).contains(&self.player_count)
                && (2..=self.player_count).contains(&self.min_players),
            "Expected 2 <= minPlayers <= playerCount <= 16"
        );
        ensure!(
            self.team_count == 0
                || (self.team_count == 2
                    && self.player_count >= 4
                    && self.player_count.is_multiple_of(2)),
            "Two teams require an even playerCount of at least four"
        );
        Ok(self)
    }

    pub fn players(self) -> &'static [&'static str] {
        &PLAYERS[..usize::from(self.player_count)]
    }
}

// Omitted values use defaults. An explicit null must not silently create
// a room with different capacity or controller requirements.
pub fn provided<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub(crate) player_count: u8,
    #[serde(default, deserialize_with = "provided")]
    min_players: Option<u8>,
    #[serde(default)]
    team_count: u8,
}

impl Request {
    pub fn validate(&self, host: Layout) -> Result<Layout, StatusCode> {
        let layout = Layout {
            player_count: self.player_count,
            min_players: self.min_players.unwrap_or(self.player_count),
            team_count: self.team_count,
        }
        .validate()
        .map_err(|_| StatusCode::BAD_REQUEST)?;
        if layout.player_count > host.player_count {
            return Err(StatusCode::BAD_REQUEST);
        }
        Ok(layout)
    }
}
