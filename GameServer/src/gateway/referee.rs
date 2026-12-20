// SPDX-License-Identifier: Apache-2.0
//! The admin credential never enters the actor, the rules or the replay.
use super::*;
use crate::room::referee::{Action, Call, Reply};
use tokio::sync::oneshot;

#[derive(Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct RequestBody {
    pub(super) room_id: String,
    pub(super) generation: String,
    action: Action,
}

pub(super) fn parse(bytes: &[u8]) -> Result<RequestBody, StatusCode> {
    let body: RequestBody = serde_json::from_slice(bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    if !valid_id(&body.room_id) || !valid_id(&body.generation) || !body.action.valid() {
        return Err(StatusCode::BAD_REQUEST);
    }
    if bytes.len() > 1024 && !matches!(&body.action, Action::Publish { .. }) {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    Ok(body)
}

pub(super) async fn handle(
    State(app): State<Shared>,
    request: Request,
) -> Result<Response, StatusCode> {
    authorize(&app, request.headers())?;
    if request.uri().query().is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let managed = app.managed && app.hub.turn_tables.is_some() && app.hub.database.is_some();
    let limit = CAP;
    let bytes = timeout(DEADLINE, to_bytes(request.into_body(), limit))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    let arrival = app.timings.as_ref().map(|r| r.arrive(bytes.len()));
    let RequestBody {
        room_id: id,
        generation,
        action,
    } = parse(&bytes)?;
    if app.hub.settings.game != "quest" {
        return Err(StatusCode::CONFLICT);
    }
    // No lookup through Hub::enter. Even a read must never open or revive a room.
    let inbox = if let Some(db) = &app.hub.database {
        if !managed {
            return Err(StatusCode::CONFLICT);
        }
        let busy = StatusCode::SERVICE_UNAVAILABLE;
        let (code, _) = db
            .table_admin(
                &app.hub.settings.id(),
                "locate",
                &json!({"roomId":id,"generation":generation}),
            )
            .await
            .map_err(|_| busy)?;
        if code != 200 {
            return Err(StatusCode::CONFLICT);
        }
        // A local inbox can outlive a lease during handover. Never read its
        // projections or answer retries on behalf of the next owner.
        let owner = db.owner(&generation).await.map_err(|_| busy)?;
        if !owner.as_deref().is_some_and(|name| db.owns_lease(name)) {
            return Err(busy);
        }
        app.hub.table_inbox(&generation).await.ok_or(busy)?
    } else {
        super::matches::live(&app, &id, &generation).await?
    };
    let (reply, rx) = oneshot::channel();
    let call = Call {
        arrival: arrival.map(crate::timings::Arrival::ready),
        room_id: if managed { generation.clone() } else { id },
        generation,
        action,
        reply,
    };
    inbox
        .control
        .try_send(Message::Referee(Box::new(call)))
        .map_err(|err| {
            if let Message::Referee(mut call) = err.into_inner()
                && let Some(a) = &mut call.arrival
            {
                a.refused();
            }
            app.rejected();
            StatusCode::SERVICE_UNAVAILABLE
        })?;
    let result = timeout(DEADLINE, rx)
        .await
        .map_err(|_| StatusCode::GATEWAY_TIMEOUT)?
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    let (status, body) = match result {
        Reply::Ok(data) => (StatusCode::OK, data),
        Reply::Conflict(data) => (StatusCode::CONFLICT, data),
        Reply::Refused(data) => (StatusCode::UNPROCESSABLE_ENTITY, data),
        Reply::Fault(data) => (StatusCode::BAD_GATEWAY, data),
    };
    Ok((status, Json(body)).into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_actions_cannot_carry_a_seat_clock_or_untyped_worker_input() {
        let decode = |action: &str| {
            parse(format!(r#"{{"roomId":"table","generation":"g","action":{action}}}"#).as_bytes())
        };
        for ok in [
            r#"{"op":"read"}"#,
            r#"{"op":"resolve","requestId":"a","intentSeq":"3","expectedSeq":"4","choice":1}"#,
            r#"{"op":"timer","requestId":"b","timerId":"turn_3","expectedSeq":"4"}"#,
        ] {
            assert!(decode(ok).is_ok(), "{ok}");
        }
        for bad in [
            r#"{"op":"read","seat":"p2"}"#,
            r#"{"op":"read","op":"timer"}"#,
            r#"{"op":"control"}"#,
            r#"{"op":"resolve","requestId":"a","expectedSeq":"4","choice":1}"#,
            r#"{"op":"resolve","requestId":"a","intentSeq":"3","expectedSeq":"04","choice":1}"#,
            r#"{"op":"timer","requestId":"a","timerId":"turn_3","expectedSeq":4}"#,
            r#"{"op":"timer","requestId":"a","timerId":"../b","expectedSeq":"3"}"#,
            r#"{"op":"timer","requestId":"a","timerId":"t","expectedSeq":"3","nowMs":99}"#,
        ] {
            assert!(decode(bad).is_err(), "{bad}");
        }
    }
}
