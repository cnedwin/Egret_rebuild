// SPDX-License-Identifier: Apache-2.0
//! Each occupied area shares a sorted visibility list. A slow socket retains only
//! its last sent list and compares against the newest complete simulation frame.
use super::battle::{Action, Fighter, Point};
use super::map::Map;
use axum::extract::ws::Message;
use serde::Serialize;
use std::{collections::BTreeMap, sync::Arc};

type Cell = [i32; 2];
type Group = Arc<[Fighter]>;
pub(super) struct Frame {
    tick: u64,
    players: BTreeMap<u32, Point>,
    map: Map,
    areas: BTreeMap<Cell, Group>,
    global: Option<Group>,
    counts: Vec<(Cell, u16)>,
}

impl Frame {
    pub fn new(tick: u64, map: Map, actors: &BTreeMap<u32, Fighter>) -> Self {
        let mut cells = BTreeMap::<Cell, Vec<Fighter>>::new();
        let mut players = BTreeMap::new();
        let mut counts = BTreeMap::<Cell, u16>::new();
        for (&id, &actor) in actors {
            players.insert(id, actor.pos);
            if !map.global {
                cells.entry(map.cell(actor.pos)).or_default().push(actor);
            }
            if let Some(size) = map.overview_meters {
                *counts.entry(actor.pos.cell(size)).or_default() += 1;
            }
        }
        let counts = counts.into_iter().collect();
        let mut areas = BTreeMap::new();
        if !map.global {
            for &[x, y] in cells.keys() {
                let mut visible = Vec::new();
                for dx in -1..=1 {
                    for dy in -1..=1 {
                        if let Some(near) = cells.get(&[x + dx, y + dy]) {
                            visible.extend_from_slice(near);
                        }
                    }
                }
                visible.sort_unstable_by_key(|a| a.id);
                areas.insert([x, y], visible.into());
            }
        }
        let global = map.global.then(|| actors.values().copied().collect());
        Self {
            tick,
            map,
            players,
            areas,
            global,
            counts,
        }
    }
}

#[derive(Default)]
pub(super) struct View {
    last: Group,
    eye: Point,
    overview: Option<u64>,
}

#[derive(Serialize)]
struct Delta<'a> {
    #[serde(rename = "type")]
    kind: &'static str,
    tick: u64,
    cell: Cell,
    upsert: Vec<&'a Fighter>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    motion: Vec<(u32, i32, i32, i32, i32)>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    action: Vec<Action>,
    remove: Vec<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    overview: Option<&'a [(Cell, u16)]>,
}

// Only the motion lane is binary. The negotiated WebSocket subprotocol
// fixes the packet shape. Absolute centimetres survive skipped state frames.
fn write_varint(out: &mut Vec<u8>, mut n: u32) {
    while n >= 128 {
        out.push((n as u8) | 128);
        n >>= 7;
    }
    out.push(n as u8);
}

impl Delta<'_> {
    fn motion_packet(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(17 + self.motion.len() * 9);
        out.extend_from_slice(&self.tick.to_le_bytes());
        for n in self.cell {
            out.extend_from_slice(&(n as u32).to_le_bytes());
        }
        out.push(self.motion.len() as u8);
        for &(id, x, y, dx, dy) in &self.motion {
            write_varint(&mut out, id);
            write_varint(&mut out, x as u32);
            write_varint(&mut out, y as u32);
            out.push(((dy + 1) * 3 + dx + 1) as u8);
        }
        out
    }
}

impl View {
    #[cfg(test)]
    pub fn encode(&mut self, id: u32, frame: &Frame) -> Option<String> {
        self.packet(id, frame, false)?
            .into_text()
            .ok()
            .map(|s| s.to_string())
    }
    pub fn packet(&mut self, id: u32, frame: &Frame, compact: bool) -> Option<Message> {
        let eye = *frame.players.get(&id)?;
        let cell = frame.map.cell(eye);
        let visible = frame.global.as_ref().or_else(|| frame.areas.get(&cell))?;
        let mut upsert = Vec::new();
        let mut motion = Vec::new();
        let mut action = Vec::new();
        let mut remove = Vec::new();
        // Both lists are ordered by player ID, independent of cell crossings.
        // The grid is a broad phase only. Filter the previous candidates
        // using the previous eye or moving the observer leaves stale actors.
        let mut old = self
            .last
            .iter()
            .filter(|p| frame.map.sees(self.eye, p.pos))
            .peekable();
        for actor in visible.iter().filter(|p| frame.map.sees(eye, p.pos)) {
            while old.peek().is_some_and(|prior| prior.id < actor.id) {
                remove.push(old.next()?.id);
            }
            match old.next_if(|prior| prior.id == actor.id) {
                Some(prior) if actor.mounted == prior.mounted => {
                    if actor.action() != prior.action() {
                        action.push(actor.action())
                    }
                    if actor.pose() != prior.pose() {
                        motion.push(actor.pose())
                    }
                }
                _ => upsert.push(actor),
            }
        }
        remove.extend(old.map(|a| a.id));
        let full = self.overview.is_none();
        let overview =
            frame.map.overview_meters.is_some() && self.overview != Some(frame.tick / 20);
        self.eye = eye;
        self.last = visible.clone();
        self.overview = Some(frame.tick / 20);
        let delta = Delta {
            kind: if full { "snapshot" } else { "delta" },
            tick: frame.tick,
            cell,
            upsert,
            motion,
            action,
            remove,
            overview: overview.then_some(&frame.counts),
        };
        if compact
            && !full
            && !overview
            && delta.upsert.is_empty()
            && delta.action.is_empty()
            && delta.remove.is_empty()
        {
            return Some(Message::Binary(delta.motion_packet().into()));
        }
        Some(Message::Text(
            serde_json::to_string(&delta)
                .expect("world snapshot")
                .into(),
        ))
    }
}
