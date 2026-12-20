// SPDX-License-Identifier: Apache-2.0
//! The application owns a table name. Only the current generation owns credentials,
//! one actor inbox and one receipt budget. No gate is held across different tables.
use super::{
    Credentials, DEADLINE, Gateway, Json, Layout, Message, Request, Shared, State, StatusCode,
    admin_body, layouts, now_seconds,
    room::{self, Inbox, valid_id},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use tokio::sync::{Mutex, OwnedMutexGuard, oneshot};
use tokio::time::timeout;

pub(super) type SharedSlot = Arc<Mutex<Slot>>;
type Reply = Result<Json<Value>, StatusCode>;
const BUSY: StatusCode = StatusCode::SERVICE_UNAVAILABLE;
const CONFLICT: StatusCode = StatusCode::CONFLICT;
const BAD: StatusCode = StatusCode::BAD_REQUEST;

#[derive(Clone, Copy, Deserialize, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
enum Reason {
    Settled,
    Dissolved,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Open {
    room_id: String,
    request_id: String,
    #[serde(default, deserialize_with = "layouts::provided")]
    previous_generation: Option<String>,
    #[serde(default, deserialize_with = "layouts::provided")]
    room: Option<layouts::Request>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Seat {
    room_id: String,
    generation: String,
    seat: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Query {
    room_id: String,
    generation: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Finish {
    room_id: String,
    generation: String,
    reason: Reason,
    #[serde(default, deserialize_with = "layouts::provided")]
    expected_seq: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Rotate {
    room_id: String,
    generation: String,
    reason: Reason,
    #[serde(default, deserialize_with = "layouts::provided")]
    expected_seq: Option<String>,
    request_id: String,
}

#[derive(PartialEq)]
struct Creation {
    request: String,
    previous: Option<String>,
    rotation: Option<(Reason, Option<u64>)>,
}

pub(super) struct Slot {
    layout: Layout,
    creation: Creation,
    generation: String,
    signing_key: String,
    inbox: Option<Inbox>,
    closed: Option<Reason>,
    // None means the actor disappeared without a confirmed final snapshot.
    final_counts: Option<room::Counts>,
}

impl Slot {
    fn new(layout: Layout, creation: Creation) -> Self {
        Self {
            layout,
            creation,
            generation: format!("{:032x}", rand::random::<u128>()),
            signing_key: format!(
                "{:032x}{:032x}",
                rand::random::<u128>(),
                rand::random::<u128>()
            ),
            inbox: None,
            closed: None,
            final_counts: Some(room::Counts::default()),
        }
    }

    fn active(&self) -> bool {
        self.closed.is_none() && self.inbox.as_ref().is_none_or(|i| !i.control.is_closed())
    }
    fn credentials<'a>(&'a self, app: &'a Gateway) -> Credentials<'a> {
        Credentials {
            secret: &self.signing_key,
            layout: Some(self.layout),
            game: &app.hub.settings.game,
        }
    }
    fn description(&self, id: &str) -> Value {
        let state = if self.closed.is_some() {
            "closed"
        } else if !self.active() {
            "expired"
        } else if self.inbox.is_some() {
            "active"
        } else {
            "ready"
        };
        json!({"roomId":id,"generation":self.generation,"room":self.layout,"state":state,"reason":self.closed})
    }
    fn report(&self, app: &Gateway, id: &str, counts: Option<room::Counts>) -> Reply {
        let mut body = self.description(id);
        if let Some(room::Counts {
            seq,
            used,
            refusals,
        }) = counts
        {
            let mut per_seat = json!({});
            for (seat, used) in self.layout.players().iter().zip(refusals) {
                let limit = room::REFUSAL_LIMIT;
                let remaining = limit.saturating_sub(used);
                per_seat[*seat] = json!({"used":used,"limit":limit,"remaining":remaining,"warning":remaining<=limit/10});
            }
            body["refusalBudgets"] = per_seat;
            let limit = room::command_limit(app.hub.settings.profile().map_err(|_| BUSY)?.kind);
            let remaining = limit.saturating_sub(used);
            body["seq"] = seq.to_string().into();
            body["commandBudget"] = json!({"used":used,"limit":limit,"remaining":remaining,
                "warning":remaining<=limit/10});
        } else {
            body["seq"] = Value::Null;
            body["commandBudget"] = Value::Null;
            body["refusalBudgets"] = Value::Null;
        }
        Ok(Json(body))
    }
    async fn counts(
        &self,
        finish: bool,
        expected: Option<u64>,
        rotation: Option<&Gateway>,
    ) -> Result<Option<room::Counts>, StatusCode> {
        let permit = match rotation {
            Some(app) => Some(app.hub.rotation_permit().await.ok_or_else(|| {
                // An active room can pass admission during drain, but its successor cannot.
                app.rejected();
                BUSY
            })?),
            None => None,
        };
        let Some(inbox) = self.inbox.as_ref() else {
            if expected.is_some() && expected != self.final_counts.map(|x| x.seq) {
                return Err(CONFLICT);
            }
            return Ok(self.final_counts);
        };
        if inbox.control.is_closed() {
            return if expected.is_some() {
                Err(CONFLICT)
            } else {
                Ok(None)
            };
        }
        let (reply, rx) = oneshot::channel();
        inbox
            .input
            .try_send(Message::Barrier {
                finish,
                expected,
                reply,
            })
            .map_err(|_| BUSY)?;
        drop(permit);
        // A closing barrier must not be abandoned on HTTP cancellation. Its owner
        // keeps this table locked until the old actor has dropped both receivers.
        let counts = rx.await.map_err(|_| BUSY)?.ok_or(CONFLICT)?;
        if finish {
            inbox.control.closed().await;
        }
        Ok(Some(counts))
    }
    async fn finish(
        &mut self,
        reason: Reason,
        expected: Option<u64>,
        rotation: Option<&Gateway>,
    ) -> Result<(), StatusCode> {
        if let Some(previous) = self.closed {
            if previous != reason
                || expected.is_some_and(|s| self.final_counts.map(|c| c.seq) != Some(s))
            {
                return Err(CONFLICT);
            }
            return Ok(());
        }
        let counts = self.counts(true, expected, rotation).await?;
        if counts.is_none() && reason == Reason::Settled {
            return Err(CONFLICT);
        }
        self.final_counts = counts;
        self.inbox = None;
        self.signing_key.clear();
        self.closed = Some(reason);
        Ok(())
    }
}

fn sequence(s: Option<&str>) -> Result<Option<u64>, StatusCode> {
    s.map(|v| {
        v.parse::<u64>()
            .ok()
            .filter(|n| n.to_string() == v)
            .ok_or(BAD)
    })
    .transpose()
}

async fn read<T: serde::de::DeserializeOwned>(
    app: &Gateway,
    request: Request,
) -> Result<T, StatusCode> {
    if request.uri().query().is_some() {
        return Err(BAD);
    }
    let body = admin_body(app, request).await?;
    if app.hub.database.is_some() || app.layout.is_none() {
        return Err(StatusCode::NOT_IMPLEMENTED);
    }
    Ok(body)
}
pub(super) async fn find(app: &Gateway, id: &str) -> Option<SharedSlot> {
    app.layout_table.lock().await.matches.get(id).cloned()
}
async fn current(
    app: &Gateway,
    id: &str,
    generation: &str,
) -> Result<OwnedMutexGuard<Slot>, StatusCode> {
    if !valid_id(id) || !valid_id(generation) {
        return Err(BAD);
    }
    let slot = find(app, id).await.ok_or(StatusCode::NOT_FOUND)?;
    let slot = timeout(DEADLINE, slot.lock_owned())
        .await
        .map_err(|_| BUSY)?;
    if slot.generation != generation {
        return Err(CONFLICT);
    }
    Ok(slot)
}

// Never create or reopen a match on a control request. The inbox can only
// refer to this generation, even if rotation wins the race after lookup.
pub(super) async fn live(app: &Gateway, id: &str, generation: &str) -> Result<Inbox, StatusCode> {
    let slot = current(app, id, generation).await?;
    if !slot.active() {
        return Err(CONFLICT);
    }
    slot.inbox.clone().ok_or(CONFLICT)
}

pub(super) async fn open(State(app): State<Shared>, request: Request) -> Reply {
    let Open {
        room_id: id,
        request_id,
        previous_generation,
        room,
    } = read(&app, request).await?;
    if !valid_id(&id) || !valid_id(&request_id) {
        return Err(BAD);
    }
    let host = app.layout.ok_or(BAD)?;
    let requested = room.map(|r| r.validate(host)).transpose()?;
    if app.hub.turn_tables.is_some() && requested.is_some_and(|r| r != host) {
        return Err(BAD);
    }
    let creation = Creation {
        request: request_id,
        previous: previous_generation,
        rotation: None,
    };
    let entry = {
        let mut table = app.layout_table.lock().await;
        if let Some(slot) = table.matches.get(&id) {
            slot.clone()
        } else {
            if creation.previous.is_some() {
                return Err(CONFLICT);
            }
            let layout = requested.unwrap_or(host);
            app.hub.settings.with_layout(layout).map_err(|_| BAD)?;
            app.admit_room(&id).await?;
            let slot = Slot::new(layout, creation);
            let answer = slot.description(&id);
            table.insert_match(&id, layout, Arc::new(Mutex::new(slot)))?;
            return Ok(Json(answer));
        }
    };
    let mut slot = timeout(DEADLINE, entry.lock()).await.map_err(|_| BUSY)?;
    if requested.is_some_and(|r| r != slot.layout) {
        return Err(CONFLICT);
    }
    if slot.creation != creation {
        if slot.closed.is_none() || creation.previous.as_ref() != Some(&slot.generation) {
            return Err(CONFLICT);
        }
        app.admit_room(&id).await?;
        *slot = Slot::new(slot.layout, creation);
    }
    Ok(Json(slot.description(&id)))
}

pub(super) async fn grant(State(app): State<Shared>, request: Request) -> Reply {
    let Seat {
        room_id: id,
        generation,
        seat,
    } = read(&app, request).await?;
    let slot = current(&app, &id, &generation).await?;
    if !slot.active() {
        return Err(CONFLICT);
    }
    app.admit_room(&id).await?;
    if app.hub.turn_tables.is_some() && seat == "spectator" {
        // Spectator streams must not consume the handover allowance.
        // The operator can still relay an authorized public projection.
        return Err(BAD);
    }
    let mut reply = slot
        .credentials(&app)
        .grant(&id, &seat, now_seconds())
        .ok_or(BAD)?;
    reply["generation"] = generation.into();
    Ok(Json(reply))
}

pub(super) async fn status(State(app): State<Shared>, request: Request) -> Reply {
    let Query {
        room_id: id,
        generation,
    } = read(&app, request).await?;
    let slot = current(&app, &id, &generation).await?;
    let counts = timeout(DEADLINE, slot.counts(false, None, None))
        .await
        .map_err(|_| BUSY)??;
    slot.report(&app, &id, counts)
}

// Once queued, the operation belongs to the server even if the HTTP peer leaves.
// At most one such task per table can hold the slot. Callers retry the same CAS.
pub(super) async fn close(State(app): State<Shared>, request: Request) -> Reply {
    let Finish {
        room_id: id,
        generation,
        reason,
        expected_seq,
    } = read(&app, request).await?;
    let expected = sequence(expected_seq.as_deref())?;
    let mut slot = current(&app, &id, &generation).await?;
    timeout(
        DEADLINE,
        tokio::spawn(async move {
            slot.finish(reason, expected, None).await?;
            slot.report(&app, &id, slot.final_counts)
        }),
    )
    .await
    .map_err(|_| BUSY)?
    .map_err(|_| BUSY)?
}

pub(super) async fn rotate(State(app): State<Shared>, request: Request) -> Reply {
    let Rotate {
        room_id: id,
        generation,
        reason,
        expected_seq,
        request_id,
    } = read(&app, request).await?;
    if !valid_id(&id) || !valid_id(&generation) || !valid_id(&request_id) {
        return Err(BAD);
    }
    let expected = sequence(expected_seq.as_deref())?;
    let entry = find(&app, &id).await.ok_or(StatusCode::NOT_FOUND)?;
    let mut slot = timeout(DEADLINE, entry.lock_owned())
        .await
        .map_err(|_| BUSY)?;
    let creation = Creation {
        request: request_id,
        previous: Some(generation.clone()),
        rotation: Some((reason, expected)),
    };
    if slot.creation == creation {
        return Ok(Json(slot.description(&id)));
    }
    if slot.generation != generation || slot.closed.is_some() {
        return Err(CONFLICT);
    }
    app.admit_room(&id).await?;
    timeout(
        DEADLINE,
        tokio::spawn(async move {
            slot.finish(reason, expected, Some(&app)).await?;
            *slot = Slot::new(slot.layout, creation);
            Ok(Json(slot.description(&id)))
        }),
    )
    .await
    .map_err(|_| BUSY)?
    .map_err(|_| BUSY)?
}

pub(super) async fn verify<T>(
    app: &Gateway,
    slot: SharedSlot,
    check: impl Fn(&Credentials<'_>) -> Option<T>,
) -> Result<(T, layouts::Admission), &'static str> {
    let slot = timeout(DEADLINE, slot.lock())
        .await
        .map_err(|_| "ROOM_UNAVAILABLE")?;
    if !slot.active() {
        return Err("INVALID_TICKET");
    }
    let value = check(&slot.credentials(app)).ok_or("INVALID_TICKET")?;
    Ok((
        value,
        layouts::Admission {
            layout: Some(slot.layout),
            available: true,
            generation: Some(slot.generation.clone()),
        },
    ))
}

pub(super) async fn enter(
    app: &Gateway,
    id: &str,
    settings: crate::runtime::Settings,
    join: Message,
    generation: Option<&str>,
) -> Option<Inbox> {
    let Some(generation) = generation else {
        return app.hub.enter(id, settings, join).await;
    };
    // Verify again after any await between ticket verification and the join.
    let mut slot = current(app, id, generation).await.ok()?;
    if !slot.active() {
        return None;
    }
    if let Some(inbox) = &slot.inbox {
        return app.hub.rejoin(id, inbox, join).await;
    }
    let inbox = app
        .hub
        .enter_generation(id, settings, join, Some(generation))
        .await?;
    slot.inbox = Some(inbox.clone());
    Some(inbox)
}
