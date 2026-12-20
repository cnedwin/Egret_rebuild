// SPDX-License-Identifier: Apache-2.0
//! A trusted game backend grants membership. A client selects a scope, never
//! supplies its sender ID, position, room or audience list.
use super::battle::Point;
use super::map::{MAX_METERS, Map};
use crate::room::valid_id;
use serde::Deserialize;

#[derive(Clone, serde::Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Admission {
    pub realm: String,
    pub player: u32,
    #[serde(default)]
    pub encounter: Option<String>,
    #[serde(default)]
    pub revision: u32,
    #[serde(default)]
    pub party: u32,
    #[serde(default)]
    pub entry: Option<[i32; 2]>,
    #[serde(default)]
    pub mounted: bool,
    #[serde(default)]
    guilds: Vec<String>,
    #[serde(default)]
    room: Option<String>,
    #[serde(default)]
    channels: Vec<String>,
    #[serde(default)]
    blocked: Vec<u32>,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub broadcaster: bool,
}

// A realm opts in to a small, ordered list of routes. An admission only
// narrows that list. Team membership also serves combat and can exist with
// no chat at all. Extensions must be named in both places.
pub(super) struct Policy {
    names: Vec<String>,
    radius: i32,
}

impl Policy {
    pub fn new(
        names: Vec<String>,
        meters: Option<u32>,
        default_meters: u32,
    ) -> anyhow::Result<Self> {
        anyhow::ensure!(names.len() <= 21, "Too many chat routes");
        let mut extensions = 0;
        for (i, name) in names.iter().enumerate() {
            anyhow::ensure!(!names[..i].contains(name), "Duplicate chat route {name}");
            match name.as_str() {
                "world" | "guild" | "party" | "room" | "nearby" => (),
                _ if name.strip_prefix("ext:").is_some_and(valid_id) => extensions += 1,
                _ => anyhow::bail!("Unknown chat route {name}"),
            }
        }
        anyhow::ensure!(extensions <= 16, "Too many chat extensions");
        if let Some(r) = meters {
            anyhow::ensure!(
                (1..=MAX_METERS).contains(&r) && names.iter().any(|n| n == "nearby"),
                "--nearby-meters requires nearby chat and a radius of 1..={MAX_METERS}"
            );
        }
        Ok(Self {
            names,
            radius: meters.unwrap_or(default_meters) as i32 * 100,
        })
    }

    fn available(&self, grant: &Admission, name: &str) -> bool {
        match name {
            "party" => grant.party != 0,
            "room" => grant.room.is_some(),
            "guild" => !grant.guilds.is_empty(),
            "nearby" | "world" => true,
            _ => name
                .strip_prefix("ext:")
                .is_some_and(|id| grant.channels.iter().any(|c| c == id)),
        }
    }

    pub fn describe(&self, grant: &Admission) -> serde_json::Value {
        let channels: Vec<_> = self
            .names
            .iter()
            .map(String::as_str)
            .filter(|name| self.available(grant, name))
            .collect();
        let mut result = serde_json::json!({"channels":channels,"muted":grant.muted});
        if channels.contains(&"guild") {
            result["guilds"] = serde_json::json!(grant.guilds);
        }
        if channels.contains(&"nearby") {
            result["nearbyMeters"] = (self.radius / 100).into();
        }
        result
    }

    pub fn route<'a>(
        &self,
        grant: &'a Admission,
        channel: &'a str,
        guild: Option<&'a str>,
        position: Point,
    ) -> Option<Audience<'a>> {
        if !self.names.iter().any(|name| name == channel) || !self.available(grant, channel) {
            return None;
        }
        grant.audience(channel, guild, position, self.radius)
    }
}

pub(super) enum Audience<'a> {
    World,
    Guild(&'a str),
    Party(u32),
    Room(&'a str),
    Nearby(Point, i32),
    Extension(&'a str),
}

impl Admission {
    pub fn valid(&self, realm: &str, map: Option<Map>) -> bool {
        self.realm == realm
            && self.player != 0
            && self
                .entry
                .is_none_or(|pair| map.is_some_and(|m| m.contains(pair)))
            && self.blocked.len() <= 128
            && self.guilds.len() <= 8
            && self.guilds.iter().all(|g| valid_id(g))
            && self.room.as_ref().is_none_or(|id| valid_id(id))
            && self.channels.len() <= 16
            && self.channels.iter().all(|name| valid_id(name))
    }

    fn audience<'a>(
        &'a self,
        channel: &'a str,
        guild: Option<&'a str>,
        position: Point,
        radius: i32,
    ) -> Option<Audience<'a>> {
        if self.muted || (channel != "guild" && guild.is_some()) {
            return None;
        }
        match channel {
            "world" => Some(Audience::World),
            "nearby" => Some(Audience::Nearby(position, radius)),
            "party" => Some(Audience::Party(self.party)),
            "room" => self.room.as_deref().map(Audience::Room),
            "guild" => {
                let id = match (guild, self.guilds.as_slice()) {
                    (Some(id), _) if self.guilds.iter().any(|g| g == id) => id,
                    (None, [only]) => only,
                    _ => return None,
                };
                Some(Audience::Guild(id))
            }
            _ => channel.strip_prefix("ext:").map(Audience::Extension),
        }
    }

    pub fn receives(&self, from: &Self, scope: &Audience<'_>, position: Point) -> bool {
        if self.blocked.contains(&from.player) || from.blocked.contains(&self.player) {
            return false;
        }
        match *scope {
            Audience::World => true,
            Audience::Guild(id) => self.guilds.iter().any(|g| g == id),
            Audience::Party(party) => self.party == party,
            Audience::Room(room) => self.room.as_deref() == Some(room),
            Audience::Nearby(origin, radius) => origin.within(position, radius),
            Audience::Extension(id) => self.channels.iter().any(|name| name == id),
        }
    }
}
