// SPDX-License-Identifier: Apache-2.0
//! Authoritative field combat. Distances are centimetres, durations are 50 ms steps.
//! Movement and strike resolution share one clock, even across a cell boundary.
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use super::map::Map;
const REACH: i32 = 310;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(super) struct Point {
    pub x: i32,
    pub y: i32,
}

impl Point {
    pub fn cell(self, meters: u32) -> [i32; 2] {
        let side = meters as i32 * 100;
        [self.x / side, self.y / side]
    }
    pub fn within(self, other: Self, radius: i32) -> bool {
        self.distance2(other) <= i64::from(radius).pow(2)
    }
    pub fn distance2(self, other: Self) -> i64 {
        let dx = i64::from(self.x - other.x);
        let dy = i64::from(self.y - other.y);
        dx * dx + dy * dy
    }
    fn toward(self, other: Self) -> Self {
        Self {
            x: (other.x - self.x).signum(),
            y: (other.y - self.y).signum(),
        }
    }
    fn ahead(self, other: Self, facing: Self) -> bool {
        self == other || (other.x - self.x) * facing.x + (other.y - self.y) * facing.y > 0
    }
}

#[derive(Serialize, Deserialize, PartialEq, Eq, Clone, Copy, Debug)]
#[serde(rename_all = "camelCase")]
pub(super) enum Side {
    Left,
    Right,
    Thrust,
}

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
pub(super) struct Swing {
    // A bystander may see the attacker but not the victim across a cell edge.
    // Reveal the target only on a contact filtered for both participants.
    #[serde(skip)]
    target: u32,
    side: Side,
    impact: u64,
    #[serde(skip)]
    charged: bool,
}

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct Fighter {
    pub id: u32,
    pub pos: Point,
    #[serde(skip)]
    home: Point,
    facing: Point,
    pub hp: u16,
    pub mounted: bool,
    guard: Option<Side>,
    swing: Option<Swing>,
    ready_at: u64,
    #[serde(skip)]
    pub party: u32,
    #[serde(skip)]
    drive: Point,
    #[serde(skip)]
    returning: bool,
    #[serde(skip)]
    chase: Option<u32>,
    #[serde(skip)]
    until: u64,
    #[serde(skip)]
    run: u8,
}

// Private save format. A client's redacted replication record omits home,
// committed targets and charge. Never reconstruct authority from that record.
#[derive(Clone, serde::Deserialize, Serialize)]
pub(super) struct Saved {
    pos: Point,
    home: Point,
    facing: Point,
    pub hp: u16,
    remaining: u64,
    pending: Option<(u32, Side, u64, bool)>,
}
impl Saved {
    pub fn inherit_condition(&mut self, result: &Self) {
        self.hp = result.hp;
        self.remaining = result.remaining;
        self.pending = None;
    }
    pub fn load(
        &self,
        tick: u64,
        grant: &super::chat::Admission,
        map: Map,
    ) -> anyhow::Result<Fighter> {
        anyhow::ensure!(
            map.contains([self.pos.x, self.pos.y])
                && map.contains([self.home.x, self.home.y])
                && self.facing.x.abs_diff(0) <= 1
                && self.facing.y.abs_diff(0) <= 1
                && self.hp <= 100
                && self.remaining <= 100
                && self
                    .pending
                    .is_none_or(|(_, _, dt, _)| (1..=5).contains(&dt)),
            "Invalid saved fighter"
        );
        let mut a = Fighter::spawn(
            grant.player,
            grant.party,
            grant.mounted,
            [self.home.x, self.home.y],
        );
        a.pos = self.pos;
        a.facing = self.facing;
        a.hp = self.hp;
        a.ready_at = tick + self.remaining;
        a.swing = self.pending.map(|(target, side, dt, charged)| Swing {
            target,
            side,
            impact: tick + dt,
            charged,
        });
        Ok(a)
    }
}
impl Fighter {
    pub fn save(self, tick: u64) -> Saved {
        Saved {
            pos: self.pos,
            home: self.home,
            facing: self.facing,
            hp: self.hp,
            remaining: self.ready_at.saturating_sub(tick),
            pending: self
                .swing
                .filter(|s| s.impact > tick)
                .map(|s| (s.target, s.side, s.impact - tick, s.charged)),
        }
    }
    pub fn busy(self, tick: u64, ids: &[u32]) -> bool {
        (ids.contains(&self.id) && (self.ready_at > tick || self.hp == 0))
            || self
                .swing
                .is_some_and(|s| s.impact > tick && ids.contains(&s.target))
    }
}
// Compact action lane, independent of movement. A new observer still gets
// the readable full record and never needs an earlier actor baseline.
#[derive(Serialize, PartialEq, Eq)]
pub(super) struct Action(u32, u16, Option<Side>, Option<Swing>, u64);

impl Fighter {
    pub fn spawn(id: u32, party: u32, mounted: bool, entry: [i32; 2]) -> Self {
        let [x, y] = entry;
        Self {
            id,
            party,
            mounted,
            pos: Point { x, y },
            home: Point { x, y },
            facing: Point { x: 1, y: 0 },
            hp: 100,
            drive: Point::default(),
            returning: false,
            chase: None,
            until: 0,
            guard: None,
            swing: None,
            ready_at: 0,
            run: 0,
        }
    }
    // Internal movement leases and party membership never appear on the wire.
    pub fn action(&self) -> Action {
        Action(self.id, self.hp, self.guard, self.swing, self.ready_at)
    }
    pub fn pose(&self) -> (u32, i32, i32, i32, i32) {
        (
            self.id,
            self.pos.x,
            self.pos.y,
            self.facing.x,
            self.facing.y,
        )
    }

    // Disconnection stops held input, but never erases a committed hit or cooldown.
    pub fn release(&mut self) {
        self.halt();
        self.run = 0;
    }
    pub fn head_home(&mut self, tick: u64) {
        self.returning = true;
        self.until = tick + 20;
    }
    pub fn halt(&mut self) {
        self.until = 0;
        self.returning = false;
        self.guard = None;
        self.drive = Point::default();
        self.chase = None;
    }
    pub fn steer(
        &mut self,
        now: u64,
        x: i8,
        y: i8,
        target: Option<u32>,
    ) -> Result<(), &'static str> {
        if self.hp == 0 || x.abs_diff(0) > 1 || y.abs_diff(0) > 1 {
            return Err("INVALID_MOVE");
        }
        self.until = now + 20;
        self.drive = Point {
            x: x.into(),
            y: y.into(),
        };
        self.chase = target;
        Ok(())
    }
    pub fn defend(&mut self, now: u64, side: Option<Side>) -> Result<(), &'static str> {
        if self.hp == 0 || self.ready_at > now {
            return Err("NOT_READY");
        }
        self.guard = side;
        self.run = 0;
        Ok(())
    }
    pub fn strike(&mut self, now: u64, target: Self, side: Side) -> Result<(), &'static str> {
        if self.hp == 0 || self.ready_at > now {
            return Err("NOT_READY");
        }
        if target.hp == 0
            || target.id == self.id
            || !self.pos.within(target.pos, REACH + 350)
            || (self.party != 0 && self.party == target.party)
        {
            return Err("INVALID_TARGET");
        }
        self.guard = None;
        self.swing = Some(Swing {
            target: target.id,
            side,
            impact: now + 5,
            charged: self.mounted && self.run >= 6,
        });
        self.ready_at = now + 15;
        Ok(())
    }
    pub fn revive(&mut self, now: u64) -> Result<(), &'static str> {
        if self.hp != 0 || self.ready_at > now {
            return Err("NOT_READY");
        }
        *self = Self::spawn(
            self.id,
            self.party,
            self.mounted,
            [self.home.x, self.home.y],
        );
        Ok(())
    }
    fn advance(&mut self, now: u64, before: &BTreeMap<u32, Fighter>, map: Map) {
        if self.hp == 0 {
            return;
        }
        if now > self.until {
            self.returning = false;
            self.drive = Point::default();
            self.chase = None;
        }
        let dir = if self.returning {
            self.pos.toward(self.home)
        } else if let Some(target) = self.chase {
            let Some(other) = before
                .get(&target)
                .filter(|p| p.hp > 0 && map.sees(p.pos, self.pos))
            else {
                self.release();
                return;
            };
            let heading = self.pos.toward(other.pos);
            if heading != Point::default() && heading != self.facing {
                self.facing = heading;
                self.run = 0;
            }
            if self.pos.within(other.pos, 160) {
                Point::default()
            } else {
                heading
            }
        } else {
            self.drive
        };
        let speed = if self.guard.is_some() {
            14
        } else if self.mounted {
            75
        } else {
            35
        };
        let step = if dir.x != 0 && dir.y != 0 {
            speed * 707 / 1000
        } else {
            speed
        };
        let pos = if self.returning {
            Point {
                x: self
                    .pos
                    .x
                    .saturating_add((self.home.x - self.pos.x).clamp(-step, step)),
                y: self
                    .pos
                    .y
                    .saturating_add((self.home.y - self.pos.y).clamp(-step, step)),
            }
        } else {
            Point {
                x: self
                    .pos
                    .x
                    .saturating_add(dir.x * step)
                    .clamp(0, map.width() - 1),
                y: self
                    .pos
                    .y
                    .saturating_add(dir.y * step)
                    .clamp(0, map.height() - 1),
            }
        };
        if dir != Point::default() {
            if self.facing != dir {
                self.run = 0
            }
            self.facing = dir;
        }
        self.run = if self.pos == pos || self.guard.is_some() {
            0
        } else {
            self.run.saturating_add(1)
        };
        self.pos = pos;
    }
}

#[derive(Serialize)]
pub(super) struct Impact {
    pub attacker: u32,
    pub target: u32,
    pub damage: u16,
    pub result: &'static str,
}

pub(super) fn advance(now: u64, fighters: &mut BTreeMap<u32, Fighter>, map: Map) -> Vec<Impact> {
    let before = fighters.clone();
    for fighter in fighters.values_mut() {
        fighter.advance(now, &before, map)
    }
    // Resolve every contact from the same post-movement state. Iteration order
    // cannot suppress a simultaneous counterstrike or award a second defeat.
    let mut results = Vec::new();
    for a in fighters.values() {
        let Some(s) = a.swing.filter(|s| s.impact == now) else {
            continue;
        };
        let Some(b) = fighters.get(&s.target) else {
            continue;
        };
        let (damage, result) = if b.hp == 0
            || (a.party != 0 && a.party == b.party)
            || !map.sees(a.pos, b.pos)
            || !a.pos.within(b.pos, REACH)
            || !a.pos.ahead(b.pos, a.facing)
        {
            (0, "miss")
        } else if b.guard == Some(s.side) && b.pos.ahead(a.pos, b.facing) {
            (0, "blocked")
        } else if s.charged && s.side == Side::Thrust && a.run >= 6 {
            (45, "charge")
        } else {
            (25, "hit")
        };
        results.push(Impact {
            attacker: a.id,
            target: b.id,
            damage,
            result,
        });
    }
    for a in fighters.values_mut() {
        if a.swing.is_some_and(|s| s.impact <= now) {
            a.swing = None;
        }
    }
    for hit in &mut results {
        let b = fighters.get_mut(&hit.target).unwrap();
        hit.damage = hit.damage.min(b.hp);
        b.hp -= hit.damage;
        if hit.damage > 0 && b.hp == 0 {
            b.release();
            b.swing = None;
            b.ready_at = now + 100;
            hit.result = "defeated";
        }
    }
    results
}
