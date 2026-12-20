// SPDX-License-Identifier: Apache-2.0
//! The admin credential never enters the actor, the rules or the replay.
use super::*;
use crate::room::referee::{Action, Call, Reply};
use tokio::sync::oneshot;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RequestBody {
    room_id: String,
    generation: String,
    action: Action,
}

fn parse(bytes: &[u8]) -> Result<RequestBody, StatusCode> {
    let body: RequestBody = serde_json::from_slice(bytes).map_err(|_| StatusCode::BAD_REQUEST)?;
    if !valid_id(&body.room_id) || !valid_id(&body.generation) || !body.action.valid() {
        return Err(StatusCode::BAD_REQUEST);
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
    let bytes = timeout(DEADLINE, to_bytes(request.into_body(), CAP))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?;
    let arrival = app.timings.as_ref().map(|r| r.arrive(bytes.len()));
    let RequestBody {
        room_id: id,
        generation,
        action,
    } = parse(&bytes)?;
    if bytes.len() > 1024 && !matches!(&action, Action::Publish { .. }) {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    if app.hub.database.is_some() || app.hub.settings.game != "quest" {
        return Err(StatusCode::CONFLICT);
    }
    // No lookup through Hub::enter. Even a read must never open or revive a room.
    let inbox = super::matches::live(&app, &id, &generation).await?;
    let (reply, rx) = oneshot::channel();
    let call = Call {
        arrival: arrival.map(crate::timings::Arrival::ready),
        room_id: id,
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
