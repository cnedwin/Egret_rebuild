// SPDX-License-Identifier: Apache-2.0
//! Resolve a trusted room request once. Grants, reconnections and recovery
//! always read the original allocation, including when servers share storage.
use super::{Gateway, Layout, StatusCode};
pub(super) use crate::seats::{Request, provided};

impl Request {
    pub(super) fn admits(&self, seat: &str) -> bool {
        seat == "spectator"
            || crate::seats::PLAYERS
                .iter()
                .take(usize::from(self.player_count))
                .any(|&p| p == seat)
    }
}

impl Gateway {
    pub(super) async fn reserve(
        &self,
        id: &str,
        request: Option<Request>,
    ) -> Result<Option<Layout>, StatusCode> {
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
        let actual = if let Some(db) = &self.hub.database {
            let build = self
                .hub
                .settings
                .with_layout(desired)
                .map_err(|_| StatusCode::BAD_REQUEST)?
                .id();
            db.layout(id, Some((&build, desired)))
                .await
                .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
                .ok_or(StatusCode::CONFLICT)?
        } else {
            let mut rooms = self.rooms.lock().await;
            if rooms.len() >= 4096 && !rooms.contains_key(id) {
                return Err(StatusCode::TOO_MANY_REQUESTS);
            }
            *rooms.entry(id.into()).or_insert(desired)
        };
        if actual.player_count > host.player_count || requested.is_some_and(|r| r != actual) {
            return Err(StatusCode::CONFLICT);
        }
        Ok(Some(actual))
    }

    pub(super) async fn allocated(&self, id: &str) -> Result<Option<Layout>, &'static str> {
        let Some(host) = self.layout else {
            return Ok(None);
        };
        let layout = if let Some(db) = &self.hub.database {
            db.layout(id, None).await.map_err(|_| "ROOM_UNAVAILABLE")?
        } else {
            self.rooms.lock().await.get(id).copied()
        }
        .ok_or("INVALID_TICKET")?;
        if layout.player_count > host.player_count {
            return Err("INVALID_TICKET");
        }
        Ok(Some(layout))
    }
}
