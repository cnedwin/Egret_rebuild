// SPDX-License-Identifier: Apache-2.0
//! Managed Quest tables. The backend addresses a logical table; admission,
//! leases and the child actor address one immutable physical generation.
use super::*;
use crate::gateway::referee;
use serde::de::{MapAccess, Visitor};

pub(super) const REFEREE: &str = "/v1/admin/matches/referee";
pub(super) const RELAY: &str = "/v1/mesh-referee";
const BAD: StatusCode = StatusCode::BAD_REQUEST;
type Reply = Result<(StatusCode, Value), StatusCode>;

pub(super) async fn handle(State(s): State<Service>, request: Request) -> Response {
    match dispatch(&s, request).await {
        Ok((status, Value::Null)) | Err(status) => status.into_response(),
        Ok((status, data)) => (status, Json(data)).into_response(),
    }
}

fn profile(s: &Service) -> Result<(&Cluster, &str), StatusCode> {
    if s.health["turnTables"] != true || s.health["game"] != "quest" {
        return Err(StatusCode::NOT_IMPLEMENTED);
    }
    Ok((
        s.database.as_ref().ok_or(UNAVAILABLE)?,
        s.health["buildHash"].as_str().ok_or(UNAVAILABLE)?,
    ))
}

async fn dispatch(s: &Service, request: Request) -> Reply {
    let op = match request.uri().path() {
        "/v1/admin/matches/open" => "open",
        "/v1/admin/matches/close" => "close",
        "/v1/admin/matches/rotate" => "rotate",
        "/v1/admin/matches/status" => "status",
        "/v1/admin/matches/grant" => "grant",
        REFEREE => "referee",
        _ => return Err(StatusCode::NOT_FOUND),
    };
    let limit = if op == "referee" { CAP } else { 1024 };
    let query = request.uri().query().is_some();
    let bytes = operator(s, request, limit).await.map_err(|status| {
        // operator maps both URI queries and over-limit bodies to 400.
        if op == "referee" && !query && status == BAD {
            StatusCode::PAYLOAD_TOO_LARGE
        } else {
            status
        }
    })?;
    if op == "referee" {
        return ruling(s, bytes, false).await;
    }
    let (db, build) = profile(s)?;
    let mut data = fields(&bytes)?;
    if op != "grant" {
        return admin_reply(db, build, op, &data).await;
    }

    let seat = data
        .as_object_mut()
        .and_then(|v| v.remove("seat"))
        .ok_or(BAD)?;
    let seat = seat.as_str().ok_or(BAD)?;
    if !matches!(seat, "p1" | "p2" | "p3" | "p4") {
        return Err(BAD);
    }
    // A grant is not a booking. Session exchange and socket admission must
    // still independently verify the signed generation before placement.
    locate(db, build, &data).await?;
    let play = data["generation"].as_str().ok_or(BAD)?;
    let host: Layout = serde_json::from_value(s.health["room"].clone()).map_err(|_| UNAVAILABLE)?;
    if host.player_count != 4 || host.min_players != 4 || host.team_count != 0 {
        return Err(UNAVAILABLE);
    }
    let mut grant = Credentials {
        secret: &s.secret,
        game: "quest",
        layout: Some(host),
    }
    .grant(play, seat, now_seconds())
    .ok_or(BAD)?;
    grant["generation"] = play.into();
    Ok((StatusCode::OK, grant))
}

// Reject duplicate keys before constructing a Value. All non-referee request
// fields are strings; table_admin checks the exact set for each operation.
fn fields(bytes: &[u8]) -> Result<Value, StatusCode> {
    struct Fields;
    impl<'de> Visitor<'de> for Fields {
        type Value = Value;

        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a table request")
        }

        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
            let mut data = serde_json::Map::new();
            while let Some((key, value)) = map.next_entry::<String, String>()? {
                if data.insert(key, value.into()).is_some() {
                    return Err(serde::de::Error::custom("duplicate table field"));
                }
            }
            Ok(Value::Object(data))
        }
    }
    let mut input = serde_json::Deserializer::from_slice(bytes);
    let data = serde::Deserializer::deserialize_map(&mut input, Fields).map_err(|_| BAD)?;
    input.end().map_err(|_| BAD)?;
    Ok(data)
}

async fn admin_reply(db: &Cluster, build: &str, op: &str, data: &Value) -> Reply {
    let (code, reply) = db
        .table_admin(build, op, data)
        .await
        .map_err(|_| UNAVAILABLE)?;
    Ok((StatusCode::from_u16(code).map_err(|_| UNAVAILABLE)?, reply))
}

async fn locate(db: &Cluster, build: &str, data: &Value) -> Result<(), StatusCode> {
    let (status, _) = admin_reply(db, build, "locate", data).await?;
    if status != StatusCode::OK {
        return Err(status);
    }
    Ok(())
}

/// Only called after the peer challenge. The peer has no generic admin proxy.
pub(super) async fn relay(s: &Service, bytes: Bytes) -> Reply {
    ruling(s, bytes, true).await
}

async fn ruling(s: &Service, bytes: Bytes, forwarded: bool) -> Reply {
    let (db, build) = profile(s)?;
    if bytes.len() > CAP {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    // Parse the original bytes on each hop to retain strict action and
    // duplicate-recipient checks. Never forward the operator's headers.
    let body = referee::parse(&bytes)?;
    let play = &body.generation;
    let identity = json!({"roomId": body.room_id, "generation": play});
    locate(db, build, &identity).await?;

    let owner = db
        .owner(play)
        .await
        .map_err(|_| UNAVAILABLE)?
        .ok_or(StatusCode::CONFLICT)?;
    let (node_id, _) = owner.split_once('@').ok_or(UNAVAILABLE)?;
    if let Some(mesh) = &s.mesh {
        let (remote, fence) = mesh.place(play, false).await?;
        // A pending route has no actor. Never send private publications to
        // a cold reservation or redirect them again after an ownership race.
        if let Some(peer) = remote {
            let boot = node_id.split_once('-').map(|(boot, _)| boot);
            if forwarded || peer.fence.is_some() || boot != Some(peer.boot.as_str()) {
                return Err(UNAVAILABLE);
            }
            return mesh.call_with_status(&peer, RELAY, bytes).await;
        }
        if fence.is_some() {
            return Err(UNAVAILABLE);
        }
    } else if forwarded {
        return Err(UNAVAILABLE);
    }

    // Select the actual lease holder, even between scheduler samples. Do
    // not allocate a route or hold a pool lock across the loopback request.
    let node = lock(&s.pool)
        .nodes
        .iter()
        .find(|n| n.ready && n.process.id == node_id)
        .map(|n| n.process.clone())
        .ok_or(UNAVAILABLE)?;
    // Re-encoding can expand short numbers past the ingress limit. Preserve
    // the exact action bytes. The child revalidates the logical/physical pair.
    let logical = body.room_id;
    let (status, mut reply) = rpc(node.port, &node.key, REFEREE, Some(bytes), Some(&node))
        .await
        .map_err(|_| UNAVAILABLE)?;
    if status == StatusCode::OK {
        if reply["generation"] != play.as_str() || reply["roomId"] != play.as_str() {
            return Err(UNAVAILABLE);
        }
        reply["roomId"] = logical.into();
        // A logical name may be longer than the physical ID. Enforce the
        // same public limit locally and when returning a wrapped peer reply.
        if serde_json::to_vec(&reply).map_err(|_| UNAVAILABLE)?.len() > crate::wire::VIEW_LIMIT {
            return Ok((
                StatusCode::UNPROCESSABLE_ENTITY,
                json!({"error":"VIEW_TOO_LARGE","seq":reply["seq"]}),
            ));
        }
    }
    Ok((status, reply))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn management_fields_are_unique_strings() {
        let good = br#"{"roomId":"a","generation":"g","seat":"p1"}"#;
        assert_eq!(fields(good).unwrap()["seat"], "p1");
        for bad in [
            r#"{"roomId":"a","roomId":"b"}"#,
            r#"{"seat":"spectator","seat":"p1"}"#,
            r#"{"expectedSeq":null}"#,
            r#"{"expectedSeq":1}"#,
            r#"{"requestId":"r"} {}"#,
        ] {
            assert_eq!(fields(bad.as_bytes()).unwrap_err(), BAD);
        }
    }
}
