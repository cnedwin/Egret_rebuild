// SPDX-License-Identifier: Apache-2.0
//! Directions replace one another. Their receipt window belongs to one live
//! connection. The durable event and snapshot are still committed before ACK.
use crate::wire::INPUT_WINDOW;
use serde_json::Value;
use std::collections::VecDeque;

#[derive(Default)]
pub(super) struct Directions {
    high: u64,
    recent: VecDeque<(u64, String, Value)>,
}

impl Directions {
    pub fn lookup(
        &self,
        id: &str,
        connection: u128,
        hash: &str,
    ) -> Result<Result<u64, Value>, &'static str> {
        let (prefix, serial) = id
            .strip_prefix('~')
            .and_then(|s| s.split_once('-'))
            .ok_or("INVALID_COMMAND")?;
        if prefix != format!("{connection:032x}") {
            return Err("STALE_INPUT");
        }
        let sequence = serial.parse::<u64>().map_err(|_| "INVALID_COMMAND")?;
        if sequence == 0 || serial != sequence.to_string() {
            return Err("INVALID_COMMAND");
        }
        if sequence > self.high {
            return Ok(Ok(sequence));
        }
        if let Some((_, saved, reply)) = self.recent.iter().find(|(n, _, _)| *n == sequence) {
            if saved == hash {
                return Ok(Err(reply.clone()));
            }
            return Err("COMMAND_CONFLICT");
        }
        Err("STALE_INPUT")
    }

    pub fn remember(&mut self, sequence: u64, hash: String, response: Value) {
        self.high = sequence;
        if self.recent.len() == INPUT_WINDOW {
            self.recent.pop_front();
        }
        self.recent.push_back((sequence, hash, response));
    }
}
