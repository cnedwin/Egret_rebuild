// SPDX-License-Identifier: Apache-2.0
//! Admission limits belong to the shared registry. Socket and account ceilings
//! apply to the process and do not change existing signed room identities.
use anyhow::{Result, ensure};
use serde::Serialize;
use std::env;

#[derive(Clone, Copy, PartialEq, Serialize)]
pub(crate) struct Admission {
    pub rooms: usize,
    pub parties: usize,
    pub receipts: usize,
}

impl Default for Admission {
    fn default() -> Self {
        Self {
            rooms: 128,
            parties: 128,
            receipts: 4096,
        }
    }
}

impl Admission {
    pub fn load() -> Result<Self> {
        let defaults = Self::default();
        Ok(Self {
            rooms: limit("EGS_LOBBY_MAX_ROOMS", defaults.rooms, 512)?,
            parties: limit("EGS_LOBBY_MAX_PARTIES", defaults.parties, 512)?,
            receipts: limit("EGS_LOBBY_MAX_RECEIPTS", defaults.receipts, 8192)?,
        })
    }
}

pub fn limit(name: &str, default: usize, maximum: usize) -> Result<usize> {
    let Some(raw) = env::var_os(name) else {
        return Ok(default);
    };
    let value = raw.to_str().and_then(|s| s.parse::<usize>().ok());
    ensure!(
        value.is_some_and(|n| (1..=maximum).contains(&n) && raw == n.to_string().as_str()),
        "Expected {name} between 1 and {maximum}"
    );
    Ok(value.expect("validated limit"))
}
