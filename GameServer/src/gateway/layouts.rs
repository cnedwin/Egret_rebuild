// SPDX-License-Identifier: Apache-2.0
//! Resolve a trusted room request once. Grants, reconnections and recovery
//! always read the original allocation, including when servers share storage.
use super::{
    Gateway, Layout, StatusCode, capacity,
    credentials::{self, Claim, Credentials},
    now_seconds,
};
use crate::cluster::{Allocation, Cluster};
pub(super) use crate::seats::{Request, provided};
use serde_json::Value;
use std::collections::HashMap;

// Entries live for this process. Actor retirement or grant expiry alone
// cannot prove that an old credential will never be presented again.
#[derive(Default)]
pub(super) struct MemoryLayouts<const LIMIT: usize = 4096> {
    entries: HashMap<String, Layout>,
    pub(super) matches: HashMap<String, super::matches::SharedSlot>,
    rejected: u64,
}

impl<const LIMIT: usize> MemoryLayouts<LIMIT> {
    fn reserve(
        &mut self,
        id: &str,
        host: Layout,
        requested: Option<Layout>,
    ) -> Result<Layout, StatusCode> {
        if self.matches.contains_key(id) {
            return Err(StatusCode::CONFLICT);
        }
        if let Some(&stored) = self.entries.get(id) {
            return confirm(host, requested, stored);
        }
        if self.entries.len() >= LIMIT {
            self.rejected = self.rejected.saturating_add(1);
            return Err(StatusCode::TOO_MANY_REQUESTS);
        }
        let desired = requested.unwrap_or(host);
        self.entries.insert(id.into(), desired);
        Ok(desired)
    }

    // A legacy layout and a managed table must never share the same ID.
    pub(super) fn insert_match(
        &mut self,
        id: &str,
        layout: Layout,
        slot: super::matches::SharedSlot,
    ) -> Result<(), StatusCode> {
        if self.entries.contains_key(id) {
            return Err(StatusCode::CONFLICT);
        }
        self.reserve(id, layout, None)?;
        self.matches.insert(id.to_owned(), slot);
        Ok(())
    }

    fn report(&self) -> Value {
        let mut report =
            capacity::quota(self.entries.len(), LIMIT, self.rejected, "layout_id_limit");
        report["storage"] = "memory".into();
        report["recommendation"] = "use_postgresql".into();
        report
    }
}

fn confirm(host: Layout, requested: Option<Layout>, actual: Layout) -> Result<Layout, StatusCode> {
    if actual.player_count > host.player_count || requested.is_some_and(|r| r != actual) {
        return Err(StatusCode::CONFLICT);
    }
    Ok(actual)
}

impl Request {
    pub(super) fn admits(&self, seat: &str) -> bool {
        seat == "spectator"
            || crate::seats::PLAYERS
                .iter()
                .take(usize::from(self.player_count))
                .any(|&p| p == seat)
    }
}

pub(super) struct Admission {
    pub layout: Option<Layout>,
    pub available: bool,
    pub generation: Option<String>,
}

pub(super) fn budget_conflict(layout: Layout, limit: Option<u64>) -> bool {
    limit.is_some_and(|turns| {
        crate::seats::full_round_limit(layout.player_count, Some(turns)).is_err()
    })
}

// A different roster or turn budget can only relay an existing, leased room. Never
// supply creation arguments here. The issuing gateway checks the owner route.
pub(super) async fn leased_room(
    db: &Cluster,
    id: &str,
    layout: Layout,
) -> Result<Allocation, StatusCode> {
    let row = db
        .allocation(id, None)
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .ok_or(StatusCode::BAD_REQUEST)?;
    if row.layout != layout || row.owner.is_none() {
        return Err(StatusCode::CONFLICT);
    }
    Ok(row)
}

impl Gateway {
    pub(super) async fn layout_capacity(&self) -> Value {
        if self.layout.is_none() {
            return serde_json::json!({"storage":"legacy"});
        }
        if self.hub.database.is_some() {
            return serde_json::json!({"storage":"postgresql"});
        }
        self.layout_table.lock().await.report()
    }

    // The room may be smaller than this host's default. A different build
    // can still relay to the current owner during a rolling deployment.
    fn can_serve(&self, row: &Allocation) -> bool {
        if let Some(owner) = &row.owner {
            let Some((node, _)) = owner.split_once('@') else {
                return false;
            };
            if node != self.node {
                return self.target(owner).is_some();
            }
            // Restarting a node does not transfer its previous process's lease.
            if !self
                .hub
                .database
                .as_ref()
                .is_some_and(|db| db.owns_lease(owner))
            {
                return false;
            }
        }
        if self
            .layout
            .is_none_or(|host| row.layout.player_count > host.player_count)
        {
            return false;
        }
        self.hub
            .settings
            .with_layout(row.layout)
            .is_ok_and(|s| s.id() == row.build_hash)
    }

    pub(super) async fn reserve(
        &self,
        id: &str,
        request: Option<Request>,
    ) -> Result<Option<Layout>, StatusCode> {
        if self.hub.turn_tables.is_some() {
            // The mesh uses a server-minted generation as the only wire room ID.
            // No client-defined layouts or reusable business IDs are admitted.
            if self.managed
                && let Some(db) = &self.hub.database
            {
                let host = self.layout.ok_or(StatusCode::CONFLICT)?;
                if request
                    .map(|r| r.validate(host))
                    .transpose()?
                    .is_some_and(|l| l != host)
                    || !db
                        .table_active(&self.hub.settings.id(), id)
                        .await
                        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
                {
                    return Err(StatusCode::CONFLICT);
                }
                self.admit_room(id).await?;
                return Ok(Some(host));
            }
            // Legacy credentials carry no generation and must not enter the table pool.
            return Err(StatusCode::CONFLICT);
        }
        self.admit_room(id).await?;
        let Some(host) = self.layout else {
            if request.is_some() {
                return Err(StatusCode::BAD_REQUEST);
            }
            if let Some(db) = &self.hub.database
                && db
                    .layout(id, None)
                    .await
                    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
                    .is_some()
            {
                return Err(StatusCode::CONFLICT);
            }
            return Ok(None);
        };
        let requested = request.map(|r| r.validate(host)).transpose()?;
        let desired = requested.unwrap_or(host);
        // Validate game-specific limits before either storage mode reserves this ID.
        let settings = self.hub.settings.with_layout(desired);
        let actual = if let Some(db) = &self.hub.database {
            let row = match settings {
                Ok(settings) => db
                    .allocation(id, Some((&settings.id(), desired)))
                    .await
                    .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
                    .ok_or(StatusCode::CONFLICT)?,
                Err(_)
                    if desired.team_count == 0
                        && (budget_conflict(desired, self.explicit_round_limit())
                            || (self.hub.settings.turn_action_v1.is_some() && desired != host)) =>
                {
                    leased_room(db, id, desired).await?
                }
                Err(_) => return Err(StatusCode::BAD_REQUEST),
            };
            if !self.can_serve(&row) {
                return Err(StatusCode::CONFLICT);
            }
            confirm(host, requested, row.layout)?
        } else {
            settings.map_err(|_| StatusCode::BAD_REQUEST)?;
            self.layout_table
                .lock()
                .await
                .reserve(id, host, requested)?
        };
        Ok(Some(actual))
    }

    // Verify a credential before any storage read. A credential of this release
    // names its layout; a 0.4.3 credential is checked with the host layout and,
    // only when that fails, with one storage read that never queues. The room is
    // read after the signature holds, and its stored layout must be the signed one.
    pub(super) async fn verified<T>(
        &self,
        id: &str,
        token: &str,
        check: impl Fn(&Credentials<'_>) -> Option<T>,
    ) -> Result<(T, Admission), &'static str> {
        let Some(host) = self.layout else {
            let value = check(&self.credentials(None)).ok_or("INVALID_TICKET")?;
            return Ok((value, self.allocated(id, false).await?));
        };
        if self.hub.database.is_none()
            && let Some(slot) = super::matches::find(self, id).await
        {
            return super::matches::verify(self, slot, check).await;
        }
        if self.hub.turn_tables.is_some() {
            if self.managed
                && let Some(db) = &self.hub.database
            {
                let value = check(&self.credentials(Some(host))).ok_or("INVALID_TICKET")?;
                if db
                    .table_active(&self.hub.settings.id(), id)
                    .await
                    .map_err(|_| "ROOM_UNAVAILABLE")?
                {
                    return Ok((
                        value,
                        Admission {
                            layout: Some(host),
                            available: true,
                            generation: None,
                        },
                    ));
                }
            }
            return Err("INVALID_TICKET");
        }
        let claimed = match credentials::claim(token) {
            Claim::Layout(layout) => Some(layout),
            Claim::Absent => None,
            Claim::Invalid => return Err("INVALID_TICKET"),
        };
        let signed = claimed.unwrap_or(host);
        if let Some(value) = check(&self.credentials(Some(signed))) {
            let admission = self.allocated(id, false).await?;
            if admission.layout != Some(signed) {
                return Err("INVALID_TICKET");
            }
            return Ok((value, admission));
        }
        if claimed.is_some() || !credentials::current(token, now_seconds()) {
            return Err("INVALID_TICKET");
        }
        let admission = self.allocated(id, true).await?;
        let value = check(&self.credentials(admission.layout)).ok_or("INVALID_TICKET")?;
        Ok((value, admission))
    }

    async fn allocated(&self, id: &str, unqueued: bool) -> Result<Admission, &'static str> {
        let Some(_) = self.layout else {
            return Ok(Admission {
                layout: None,
                available: true,
                generation: None,
            });
        };
        let (layout, available) = if let Some(db) = &self.hub.database {
            let row = if unqueued {
                db.lookup(id).await
            } else {
                db.allocation(id, None).await
            }
            .map_err(|_| "ROOM_UNAVAILABLE")?
            .ok_or("INVALID_TICKET")?;
            (row.layout, self.can_serve(&row))
        } else {
            let table = self.layout_table.lock().await;
            if table.matches.contains_key(id) {
                return Err("INVALID_TICKET");
            }
            let layout = table.entries.get(id).copied().ok_or("INVALID_TICKET")?;
            (layout, true)
        };
        Ok(Admission {
            layout: Some(layout),
            available,
            generation: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn layout_capacity_pins_the_last_slot_and_counts_only_new_id_refusals() {
        let mut table = MemoryLayouts::<2>::default();
        let host = Layout {
            player_count: 8,
            min_players: 2,
            team_count: 0,
        };
        let small = Layout {
            player_count: 4,
            ..host
        };
        assert_eq!(table.reserve("first", host, None), Ok(host));
        assert_eq!(table.report()["remaining"], 1);
        assert_eq!(table.reserve("last", host, Some(small)), Ok(small));
        assert_eq!(table.report()["reason"], "layout_id_limit");
        assert_eq!(table.report()["rejected"], 0);
        assert_eq!(
            table.reserve("new", host, None),
            Err(StatusCode::TOO_MANY_REQUESTS)
        );
        assert_eq!(table.reserve("last", host, Some(small)), Ok(small));
        assert_eq!(
            table.reserve("last", host, Some(host)),
            Err(StatusCode::CONFLICT)
        );
        assert_eq!(table.reserve("last", host, None), Ok(small));
        assert_eq!(table.reserve("first", host, None), Ok(host));
        assert_eq!(
            table.report(),
            json!({"storage":"memory","used":2,"limit":2,"remaining":0,"rejected":1,
                "reason":"layout_id_limit","recommendation":"use_postgresql"})
        );
    }
}
