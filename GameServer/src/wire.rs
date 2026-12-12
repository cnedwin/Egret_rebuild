// SPDX-License-Identifier: Apache-2.0
//! Size the same UTF-8 object that a player or spectator will receive.
use serde::Serialize;
use serde_json::Value;

pub const VIEW_LIMIT: usize = 64 * 1024;
pub const INPUT_WINDOW: usize = 32;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View<'a> {
    pub version: u8,
    pub r#type: &'static str,
    pub room_id: &'a str,
    pub match_id: &'a str,
    pub seq: String,
    pub epoch: String,
    pub game: &'a str,
    pub seat: &'a str,
    pub connection_id: String,
    pub server_now_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_window: Option<usize>,
    pub view: &'a Value,
}

impl<'a> View<'a> {
    pub fn projection(game: &'a str, seat: &'a str, view: &'a Value) -> Self {
        // Reserve enough space for later admissions, including a new owner
        // and the longest valid IDs. Counts are decimal strings on the wire.
        Self {
            version: 1,
            r#type: "view",
            room_id: "0000000000000000000000000000000000000000000000000000000000000000",
            match_id: "00000000000000000000000000000000",
            seq: u64::MAX.to_string(),
            epoch: u64::MAX.to_string(),
            game,
            seat,
            connection_id: format!("{:032x}", u128::MAX),
            server_now_ms: u64::MAX,
            input_window: (game == "dribble" && seat != "spectator").then_some(INPUT_WINDOW),
            view,
        }
    }
    pub fn fits(&self) -> anyhow::Result<bool> {
        Ok(serde_json::to_vec(self)?.len() <= VIEW_LIMIT)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn envelope_includes_metadata_and_utf8_even_when_a_string_requires_escaping() {
        for unit in ["x", "雪", "🌊", "\""] {
            let mut data = json!({"title":unit.repeat(100)});
            let bytes = serde_json::to_vec(&View::projection("dribble", "p1", &data))
                .unwrap()
                .len();
            let mut field = data["title"].as_str().unwrap().to_string();
            field.push_str(&"x".repeat(VIEW_LIMIT - bytes));
            data["title"] = json!(field);
            assert!(View::projection("dribble", "p1", &data).fits().unwrap());
            field.push('!');
            data["title"] = json!(field);
            assert!(!View::projection("dribble", "p1", &data).fits().unwrap());
        }
    }
}
