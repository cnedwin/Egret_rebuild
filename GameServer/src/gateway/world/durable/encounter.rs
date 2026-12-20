// SPDX-License-Identifier: Apache-2.0
//! Backend-controlled handoff. Only one side may admit a participant.
//! Departure removes the seat first. Arrival only opens after durable commit.
use super::super::field::{LIMIT, checkpoint::Seat};
use super::{Host, Json, Reply, Request, StatusCode, Transaction, Value, json, persist};
use crate::room::valid_id;
use anyhow::{Result, ensure};

fn receipt(id: &str, phase: &str) -> Reply {
    Ok(Json(json!({"id":id,"phase":phase})))
}
const CONFLICT: Reply = Err(StatusCode::CONFLICT);

pub(super) async fn transition(
    host: &Host,
    tx: Transaction<'_>,
    realm: &str,
    epoch: i64,
    command: Request,
) -> Result<Reply> {
    let id = match &command {
        Request::Offer { id, .. }
        | Request::Claim { id }
        | Request::Finish { id }
        | Request::Return { id }
        | Request::Cancel { id }
        | Request::Abort { id }
        | Request::Inspect { id } => id,
        _ => unreachable!(),
    };
    if !valid_id(id) {
        return Ok(Err(StatusCode::BAD_REQUEST));
    }
    // Also serialize the absent-row case when two origins choose the same ID.
    for attempt in 0..=8 {
        if tx
            .query_one(
                "SELECT pg_try_advisory_xact_lock(1827314,hashtext($1))",
                &[id],
            )
            .await?
            .get::<_, bool>(0)
        {
            break;
        }
        if attempt == 8 {
            return Ok(Err(StatusCode::SERVICE_UNAVAILABLE));
        }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    let row=tx.query_opt("SELECT origin,destination,players,originals,outcome,phase FROM egs_encounter WHERE id=$1 FOR UPDATE",&[id]).await?;
    let arena = host.field().arena;
    if let Request::Offer {
        target, players, ..
    } = &command
    {
        if arena
            || target == realm
            || !valid_id(target)
            || target.len() > 24
            || !(2..=LIMIT).contains(&players.len())
            || players.contains(&0)
            || players.windows(2).any(|p| p[0] >= p[1])
        {
            return Ok(Err(StatusCode::BAD_REQUEST));
        }
        if let Some(row) = row {
            return Ok(
                if row.get::<_, String>(0) == realm
                    && row.get::<_, String>(1) == *target
                    && row.get::<_, Value>(2) == json!(players)
                {
                    receipt(id, &row.get::<_, String>(5))
                } else {
                    CONFLICT
                },
            );
        }
        let (seats, snapshot) = {
            let mut field = host.field();
            let Some(seats) = field.detach(players, id) else {
                return Ok(CONFLICT);
            };
            (seats, field.checkpoint())
        };
        tx.execute("INSERT INTO egs_encounter (id,origin,destination,players,originals,phase) VALUES($1,$2,$3,$4,$5,'offered')",
            &[id,&realm,target,&json!(players),&json!(seats)]).await?;
        persist(&tx, epoch, &snapshot, realm).await?;
        tx.commit().await?;
        return Ok(receipt(id, "offered"));
    }
    let Some(row) = row else {
        return Ok(Err(StatusCode::NOT_FOUND));
    };
    let origin: String = row.get(0);
    let target: String = row.get(1);
    if (if arena {
        target.as_str()
    } else {
        origin.as_str()
    }) != realm
    {
        return Ok(Err(StatusCode::NOT_FOUND));
    }
    let players: Vec<u32> = serde_json::from_value(row.get(2))?;
    let mut seats: Vec<Seat> = serde_json::from_value(row.get(3))?;
    let outcome: Option<Value> = row.get(4);
    let phase: String = row.get(5);
    let state = phase.as_str();
    if matches!(command, Request::Inspect { .. }) {
        return Ok(Ok(Json(
            json!({"id":id,"origin":origin,"target":target,"players":players,"phase":phase}),
        )));
    }
    let mut arriving = Vec::new();
    let mut result = outcome;
    let next = match command {
        Request::Claim { .. } if arena && state == "offered" => {
            let field = host.field();
            if field.current.is_some() {
                return Ok(CONFLICT);
            }
            for seat in &mut seats {
                seat.in_arena(realm, id);
                if !seat.fits(&field) {
                    return Ok(CONFLICT);
                }
            }
            arriving = seats;
            "running"
        }
        Request::Cancel { .. } if !arena && state == "offered" => {
            arriving = seats;
            "cancelled"
        }
        Request::Finish { .. } | Request::Abort { .. } if arena && state == "running" => {
            let finish = matches!(command, Request::Finish { .. });
            let mut field = host.field();
            if field.current.as_ref() != Some(id) || field.decided() != finish {
                return Ok(CONFLICT);
            }
            let departed = field
                .detach(&players, id)
                .ok_or_else(|| anyhow::anyhow!("Incomplete arena roster"))?;
            if finish {
                result = Some(json!(departed));
                "finished"
            } else {
                "aborted"
            }
        }
        Request::Return { .. } if !arena && matches!(state, "finished" | "aborted") => {
            let mut winners = Vec::new();
            if let Some(body) = &result {
                let end: Vec<Seat> = serde_json::from_value(body.clone())?;
                ensure!(end.len() == seats.len(), "Invalid result size");
                for (s, e) in seats.iter_mut().zip(end) {
                    ensure!(s.id() == e.id(), "Invalid encounter roster");
                    s.return_from(&e);
                    if s.hp() > 0 {
                        winners.push(i64::from(s.id()));
                    }
                }
                // One round trip regardless of how many players survived.
                tx.execute("INSERT INTO egs_world_reward(encounter,realm,player) SELECT $1,$2,unnest($3::bigint[])",&[id,&realm,&winners]).await?;
            }
            let payload = json!({"realm":realm,"encounter":id,"winnerIds":winners,"aborted":state=="aborted","players":players});
            tx.execute(
                "INSERT INTO egs_world_outbox(id,realm,payload) VALUES($1,$2,$3)",
                &[id, &realm, &payload],
            )
            .await?;
            arriving = seats;
            "returned"
        }
        // Duplicate requests never perform a second mutation. Return the
        // current phase, including after the caller missed a commit reply.
        Request::Claim { .. } if arena && !matches!(state, "cancelled" | "offered") => {
            return Ok(receipt(id, state));
        }
        Request::Cancel { .. } if !arena && state == "cancelled" => return Ok(receipt(id, state)),
        Request::Return { .. } if !arena && state == "returned" => return Ok(receipt(id, state)),
        Request::Finish { .. } if arena && result.is_some() => return Ok(receipt(id, state)),
        Request::Abort { .. }
            if arena && matches!(state, "aborted" | "returned") && result.is_none() =>
        {
            return Ok(receipt(id, state));
        }
        _ => return Ok(CONFLICT),
    };
    let mut snapshot = host.field().checkpoint();
    if arena && !arriving.is_empty() {
        snapshot.current = Some(id.clone());
    }
    if !arena {
        for player in &players {
            ensure!(
                snapshot.away.remove(player).as_ref() == Some(id),
                "Lost return reservation"
            );
        }
    }
    snapshot.seats.extend(arriving.iter().cloned());
    persist(&tx, epoch, &snapshot, realm).await?;
    tx.execute(
        "UPDATE egs_encounter SET phase=$2,outcome=$3 WHERE id=$1",
        &[id, &next, &result],
    )
    .await?;
    tx.commit().await?;
    if !arriving.is_empty() {
        let mut field = host.field();
        field.current = snapshot.current;
        field.away = snapshot.away;
        field.attach(arriving)?;
    }
    Ok(receipt(id, next))
}
