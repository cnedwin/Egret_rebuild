// SPDX-License-Identifier: Apache-2.0
//! Check a single accepted command and split out pre-0.4 receipts once.
//! Migration runs after validation, under the same room lock as the lease.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use tokio_postgres::Transaction;

pub(super) fn check(key: &str, value: &Value, seq: u64, epoch: u64) -> Result<()> {
    let (seat, command) = key.split_once(':').context("Invalid receipt key")?;
    ensure!(
        crate::seats::PLAYERS.contains(&seat)
            && crate::room::valid_id(command)
            && value.as_array().is_some_and(|r| r.len() == 3)
            && value[0]
                .as_str()
                .is_some_and(|hash| hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()))
            && value[1].as_u64() == Some(seq)
            && seq > 0
            && value[2].as_u64() == Some(epoch) && epoch > 0,
        "Invalid command receipt"
    );
    Ok(())
}

pub(super) async fn migrate(tx: &Transaction<'_>, room: &str, state: &Value) -> Result<()> {
    let old = state["receipts"]
        .as_object()
        .context("Missing legacy receipts")?;
    for (key, receipt) in old {
        check(
            key,
            receipt,
            receipt[1].as_u64().unwrap_or(0),
            receipt[2].as_u64().unwrap_or(0),
        )?;
    }
    // Copy only receipts which identify the same event, epoch and acting seat.
    // If one is missing or malformed, roll back all inserts and the lease itself.
    let moved = tx
        .execute(
            "INSERT INTO egs_receipts (room_id,command_key,receipt,receipt_hash)
         SELECT r.room_id,c.key,c.value,
           sha256(convert_to(jsonb_build_array(r.room_id,c.key,c.value)::text,'UTF8'))
         FROM egs_rooms r
         CROSS JOIN LATERAL jsonb_each(r.snapshot->'receipts') c
         JOIN egs_events e ON e.room_id=r.room_id AND e.seq=(c.value->>1)::bigint
            AND e.epoch=(c.value->>2)::bigint
            AND e.event#>>'{input,seat}'=split_part(c.key,':',1)
         WHERE r.room_id=$1",
            &[&room],
        )
        .await?;
    ensure!(
        moved == old.len() as u64,
        "Inconsistent legacy receipt history"
    );
    let updated = tx
        .execute(
            "WITH compact AS (
            UPDATE egs_rooms
            SET snapshot = (snapshot - 'receipts') || jsonb_build_object('receiptCount',$2::bigint)
            WHERE room_id=$1 RETURNING room_id,seq,snapshot
         )
         UPDATE egs_events e SET snapshot_hash =
            sha256(convert_to('egs-receipts-v1/' || c.snapshot::text,'UTF8'))
         FROM compact c WHERE (e.room_id,e.seq)=(c.room_id,c.seq)",
            &[&room, &i64::try_from(moved)?],
        )
        .await?;
    ensure!(updated == 1, "Missing legacy snapshot");
    Ok(())
}
