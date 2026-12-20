// SPDX-License-Identifier: Apache-2.0
//! Game-defined spatial policy. Wire positions are integer centimetres.
//! The numeric bound keeps even a diagonal squared distance within i64.
use super::battle::Point;
use serde_json::{Value, json};

pub(super) const MAX_METERS: u32 = i32::MAX as u32 / 100;

fn meters(text: &str) -> Result<u32, String> {
    text.parse::<u32>()
        .ok()
        .filter(|v| (1..=MAX_METERS).contains(v))
        .ok_or_else(|| format!("Expected 1..={MAX_METERS} integer metres"))
}

#[derive(clap::Args, Clone, Copy)]
pub(super) struct Map {
    /// Width of the playable rectangle in metres.
    #[arg(long, default_value_t = 4096, value_parser = meters)]
    pub map_width_meters: u32,
    /// Height of the playable rectangle in metres.
    #[arg(long, default_value_t = 4096, value_parser = meters)]
    pub map_height_meters: u32,
    /// Exact radius for actor discovery, replication and pursuit in metres.
    #[arg(long, default_value_t = 64, value_parser = meters, conflicts_with = "global")]
    pub view_meters: u32,
    /// Send all actors. This does not extend weapon or chat range.
    #[arg(long)]
    pub global: bool,
    /// Optional coarse counts per square of this size in metres, once per second.
    #[arg(long, value_parser = meters)]
    pub overview_meters: Option<u32>,
    /// State updates per second. Simulation remains at 20 Hz.
    #[arg(long, default_value_t = 10, value_parser = clap::value_parser!(u8).range(1..=20))]
    pub sync_hz: u8,
}

impl Map {
    pub fn public(self) -> Value {
        json!({"widthMeters": self.map_width_meters, "heightMeters": self.map_height_meters,
            "global": self.global, "viewMeters": (!self.global).then_some(self.view_meters),
            "syncHz": self.sync_hz, "overviewMeters": self.overview_meters})
    }
    pub fn contains(self, [x, y]: [i32; 2]) -> bool {
        (0..self.width()).contains(&x) && (0..self.height()).contains(&y)
    }
    pub fn width(self) -> i32 {
        self.map_width_meters as i32 * 100
    }
    pub fn height(self) -> i32 {
        self.map_height_meters as i32 * 100
    }
    pub fn center(self) -> [i32; 2] {
        [self.width() / 2, self.height() / 2]
    }
    pub fn sees(self, a: Point, b: Point) -> bool {
        self.global || a.within(b, self.view_meters as i32 * 100)
    }
    pub fn cell(self, p: Point) -> [i32; 2] {
        p.cell(self.view_meters)
    }
    pub fn publishes(self, tick: u64) -> bool {
        // Fractional cadence (e.g. 7 Hz) without changing combat timing.
        let rate = u64::from(self.sync_hz);
        (tick % 20) * rate % 20 < rate
    }
}
