// SPDX-License-Identifier: Apache-2.0
//! Cross-host placement is a short reservation, never a second room lease.
//! Database time governs both. Only the normal actor claim may advance an epoch.
use super::*;
use serde_json::json;

pub struct Offer {
    pub group: String,
    pub host: String,
    pub boot: String,
    pub endpoint: String,
    pub children: Vec<String>,
    // Short-lived reservations already reflected in this sample.
    pub charged: Vec<String>,
    pub active: i32,
    pub free: i32,
    pub pending: i32,
    pub pressure: i32,
    pub draining: bool,
}

#[derive(Clone, Debug)]
pub struct Destination {
    pub fence: Option<i64>,
    pub host: String,
    pub boot: String,
    pub endpoint: String,
}

#[derive(Default)]
pub struct Eligible {
    pub ready: Vec<String>,
    pub warming: Vec<String>,
}

impl Destination {
    pub fn identity(&self) -> String {
        format!("{}@{}", self.boot, self.endpoint)
    }
}

pub(super) async fn lock_booking(tx: &Transaction<'_>, room: &str) -> Result<()> {
    tx.query_one(
        "SELECT pg_advisory_xact_lock(1701278324,hashtext($1))",
        &[&room],
    )
    .await?;
    Ok(())
}

pub(super) async fn consume(tx: &Transaction<'_>, room: &str, owner: &str) -> Result<()> {
    let n = tx
        .execute(
            "DELETE FROM public.egs_fleet_bookings
        WHERE room_id=$1 AND expires>clock_timestamp() AND child=split_part($2::text,'@',1)",
            &[&room, &owner],
        )
        .await?;
    ensure!(n == 1, "Missing or superseded host reservation");
    Ok(())
}

impl Cluster {
    pub async fn prepare_fleet(&self) -> Result<()> {
        self.run(Lane::Maintenance, async |client| {
            let tx=client.transaction().await?;
            tx.batch_execute("SELECT pg_advisory_xact_lock(1701278323, 5);
                CREATE TABLE IF NOT EXISTS public.egs_fleet_hosts (
                    cohort text NOT NULL, host varchar(64) NOT NULL,
                    boot text UNIQUE NOT NULL, endpoint text NOT NULL, children text[] NOT NULL,
                    active integer NOT NULL, pending integer NOT NULL, free integer NOT NULL,
                    pressure integer NOT NULL, draining boolean NOT NULL, issued integer NOT NULL,
                    expires timestamptz NOT NULL, PRIMARY KEY(cohort,host)
                );
                CREATE TABLE IF NOT EXISTS public.egs_fleet_bookings (
                    room_id varchar(64) PRIMARY KEY, cohort text NOT NULL, boot text NOT NULL,
                    child text, fence bigint NOT NULL, expires timestamptz NOT NULL
                );
                CREATE INDEX IF NOT EXISTS egs_fleet_booked_host ON public.egs_fleet_bookings(boot);
                CREATE INDEX IF NOT EXISTS egs_fleet_booking_expiry ON public.egs_fleet_bookings(expires)")
                .await?;
            tx.commit().await?;
            Ok(())
        }).await
    }

    // A duplicate name cannot evict a host that is still renewing. Do not
    // hold a database transaction while starting children or calling a peer.
    pub async fn offer(&self, o: Offer) -> Result<()> {
        self.run(Lane::Maintenance, async |client| {
            let tx=Self::admission(client).await?;
            let n=tx.execute("INSERT INTO public.egs_fleet_hosts AS h
                (cohort,host,boot,endpoint,children,active,pending,free,pressure,draining,issued,expires)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,clock_timestamp()+interval '6 seconds')
                ON CONFLICT(cohort,host) DO UPDATE SET boot=excluded.boot, endpoint=excluded.endpoint,
                    children=excluded.children, active=excluded.active, pending=excluded.pending,
                    free=excluded.free, pressure=excluded.pressure, draining=excluded.draining,
                    issued=0, expires=excluded.expires
                WHERE h.boot=excluded.boot OR (h.expires<=clock_timestamp() AND NOT EXISTS (
                     SELECT 1 FROM egs_rooms WHERE lease_until>clock_timestamp()
                       AND split_part(owner,'-',1)=h.boot))",
                &[&o.group,&o.host,&o.boot,&o.endpoint,&o.children,&o.active,&o.pending,&o.free,
                    &o.pressure,&o.draining]).await?;
            ensure!(n==1,"Fleet host ID is already active");
            // This host row is locked. A booking created after the manager
            // sampled its pool must stay charged until that pool sees it.
            tx.execute("UPDATE public.egs_fleet_hosts SET issued=(
                SELECT count(*)::int FROM public.egs_fleet_bookings
                WHERE boot=$1 AND expires>clock_timestamp()
                  AND (child IS NULL OR child=ANY($3::text[]) OR expires>clock_timestamp()+interval '57 seconds')
                  AND NOT(room_id=ANY($2::text[]))) WHERE boot=$1",
                &[&o.boot,&o.charged,&o.children]).await?;
            // Bounded retirement, also when no more rooms are being opened.
            tx.batch_execute("DELETE FROM public.egs_fleet_bookings WHERE room_id IN (
                    SELECT room_id FROM public.egs_fleet_bookings WHERE expires<=clock_timestamp()
                    ORDER BY expires LIMIT 128 FOR UPDATE SKIP LOCKED);
                DELETE FROM public.egs_fleet_hosts h WHERE expires < clock_timestamp()-interval '1 minute'
                    AND NOT EXISTS (SELECT 1 FROM egs_rooms WHERE lease_until>clock_timestamp()
                       AND split_part(owner,'-',1)=h.boot)").await?;
            tx.commit().await?;
            Ok(())
        }).await
    }

    // Use one snapshot. A concurrent claim atomically replaces the booking
    // with a lease, so the gap between the two can never look like a vacancy.
    pub async fn vacant(&self, ids: &[String]) -> Result<Vec<String>> {
        self.run(Lane::Maintenance, async |client| {
            let rows = client
                .query(
                    "SELECT id FROM unnest($1::text[]) AS q(id)
                 WHERE NOT EXISTS (SELECT 1 FROM public.egs_fleet_bookings
                    WHERE room_id=q.id AND expires>statement_timestamp())
                   AND NOT EXISTS (SELECT 1 FROM egs_rooms
                    WHERE room_id=q.id AND lease_until>statement_timestamp())",
                    &[&ids],
                )
                .await?;
            Ok(rows.into_iter().map(|r| r.get(0)).collect())
        })
        .await
    }

    pub async fn peers(&self, cohort: &str, local: &str) -> Result<Vec<Destination>> {
        self.run(Lane::Maintenance, async |client| {
            let rows = client
                .query(
                    "SELECT host,boot,endpoint FROM public.egs_fleet_hosts
                WHERE cohort=$1 AND boot<>$2 AND expires>clock_timestamp()
                ORDER BY host LIMIT 256",
                    &[&cohort, &local],
                )
                .await?;
            Ok(rows
                .into_iter()
                .map(|r| Destination {
                    host: r.get(0),
                    boot: r.get(1),
                    endpoint: r.get(2),
                    fence: None,
                })
                .collect())
        })
        .await
    }

    pub async fn fleet_summary(&self, cohort: &str, eligible: &Eligible) -> Result<Vec<Value>> {
        self.run(Lane::Admission, async |client| {
            let rows = client
                .query(
                    "SELECT host,cardinality(children),active,pending,
                    greatest(0,free-issued),draining,expires>clock_timestamp(),boot||'@'||endpoint,issued
                FROM public.egs_fleet_hosts WHERE cohort=$1 ORDER BY host LIMIT 256",
                    &[&cohort],
                )
                .await?;
            Ok(rows
                .iter()
                .map(|r| {
                    let fresh = r.get::<_, bool>(6);
                    let drain = r.get::<_, bool>(5);
                    let key:String=r.get(7);
                    let ready=eligible.ready.contains(&key);
                    let warming=eligible.warming.contains(&key);
                    let reachable=fresh && (ready || warming);
                    let free = r.get::<_,i32>(4);
                    let free = if warming { free.min((1-r.get::<_,i32>(8)).max(0)) }else{free};
                    json!({"hostId":r.get::<_,&str>(0),"processes":r.get::<_,i32>(1),
                    "activeRooms":r.get::<_,i32>(2),"reservedRooms":r.get::<_,i32>(3),
                    "reachable":reachable,"warming":warming && fresh,"estimatedRooms":if reachable && !drain {free} else {0},
                    "draining":drain,"online":fresh})
                })
                .collect())
        })
        .await
    }

    // Refresh on successful local admission only. A delayed reply from a
    // former host cannot extend a different placement or supersede a lease.
    pub async fn confirm_booking(
        &self,
        room: &str,
        boot: &str,
        child: &str,
        fence: Option<i64>,
    ) -> Result<()> {
        self.run(Lane::Admission,async |client| {
            let tx=Self::admission(client).await?;
            lock_booking(&tx,room).await?;
            let row=tx.query_one("WITH booked AS (
                UPDATE public.egs_fleet_bookings SET child=$3,expires=clock_timestamp()+interval '60 seconds'
                WHERE room_id=$1 AND boot=$2 AND fence=$4 AND (child IS NULL OR child=$3)
                  AND expires>clock_timestamp() AND NOT EXISTS (
                    SELECT 1 FROM egs_rooms WHERE room_id=$1 AND lease_until>clock_timestamp()
                    AND split_part(owner,'@',1)<>$3)
                RETURNING 1)
                SELECT coalesce(
                  (SELECT split_part(owner,'@',1)=$3 FROM egs_rooms
                    WHERE room_id=$1 AND lease_until>clock_timestamp()),
                  EXISTS (SELECT 1 FROM booked))", &[&room,&boot,&child,&fence]).await?;
            ensure!(row.get::<_,bool>(0),"Placement changed");
            tx.commit().await?;
            Ok(())
        }).await
    }

    pub async fn place(
        &self,
        cohort: &str,
        room: &str,
        allocate: bool,
        eligible: &Eligible,
    ) -> Result<Destination> {
        self.run(Lane::Admission, async |client| {
            // Reconnects with a live lease require one read, no placement
            // lock and no spare capacity. Recheck ownership inside the cold path.
            if let Some(row) = client
                .query_opt(
                    "SELECT h.host,h.boot,h.endpoint FROM egs_rooms r JOIN public.egs_fleet_hosts h
                 ON h.boot=split_part(r.owner,'-',1) AND h.cohort=$1
                 WHERE r.room_id=$2 AND r.lease_until>clock_timestamp()",
                    &[&cohort, &room],
                )
                .await?
            {
                return Ok(Destination {
                    host: row.get(0),
                    boot: row.get(1),
                    endpoint: row.get(2),
                    fence: None,
                });
            }
            let tx = Self::admission(client).await?;
            // Admission from any gateway for the same room must agree before
            // its first actor exists. This lock is per room, not fleet-wide.
            lock_booking(&tx, room).await?;
            // Rotation can race the gateway's signature and status checks.
            // Do not charge a fresh booking after the old generation was sealed.
            if let Some(pool)=&self.table_pool {
                ensure!(tx.query_opt("SELECT 1 FROM public.egs_turn_generations WHERE generation=$1 AND cohort=$2 AND is_current AND reason IS NULL", &[&room,pool]).await?.is_some(),"Inactive generation");
            }
            let route = tx
                .query_one(
                    "SELECT
                (SELECT split_part(owner,'@',1) FROM egs_rooms WHERE room_id=$1
                    AND lease_until>clock_timestamp()),
                (SELECT boot FROM public.egs_fleet_bookings WHERE room_id=$1
                    AND expires>clock_timestamp()),
                (SELECT cohort FROM public.egs_fleet_bookings WHERE room_id=$1
                    AND expires>clock_timestamp())",
                    &[&room],
                )
                .await?;
            let child: Option<String> = route.get(0);
            let pending: Option<String> = route.get(1);
            let mut selected = None;
            let mut fence = None;
            if let Some(child) = &child {
                // Even a stale heartbeat cannot supersede a live lease.
                selected = tx
                    .query_opt(
                        "SELECT host,boot,endpoint FROM public.egs_fleet_hosts
                    WHERE cohort=$1 AND boot=split_part($2::text,'-',1)",
                        &[&cohort, child],
                    )
                    .await?;
            }
            if child.is_none()
                && let Some(boot) = pending
            {
                ensure!(
                    route.get::<_, Option<&str>>(2) == Some(cohort),
                    "Incompatible pending booking"
                );
                selected = tx
                    .query_opt(
                        "SELECT h.host,h.boot,h.endpoint,b.fence FROM public.egs_fleet_hosts h
                    JOIN public.egs_fleet_bookings b ON b.boot=h.boot
                    WHERE h.cohort=$1 AND h.boot=$2 AND h.expires>clock_timestamp()
                    AND b.room_id=$3 AND (b.child IS NULL OR b.child=ANY(h.children)
                      OR b.expires>clock_timestamp()+interval '57 seconds')",
                        &[&cohort, &boot, &room],
                    )
                    .await?;
            }
            if child.is_none() {
                fence = selected.as_ref().map(|v| v.get::<_, i64>(3));
            }
            let row = if let Some(row) = selected {
                row
            } else {
                ensure!(child.is_none() && allocate, "No eligible owner");
                // Charge admissions between samples. A peer still checks its
                // local whole-room budget and host guard before signing tickets.
                let row = tx
                    .query_opt(
                        "WITH choice AS (
                    SELECT boot FROM public.egs_fleet_hosts WHERE cohort=$1
                        AND expires>clock_timestamp() AND NOT draining AND free>issued
                        AND ((boot||'@'||endpoint)=ANY($2::text[]) OR
                             (issued=0 AND (boot||'@'||endpoint)=ANY($3::text[])))
                    ORDER BY (active+pending+issued)::bigint*1000/greatest(1,active+pending+free)
                        +pressure,active+pending+issued,host LIMIT 1 FOR UPDATE)
                    UPDATE public.egs_fleet_hosts AS h SET issued=h.issued+1
                    FROM choice WHERE h.boot=choice.boot AND h.free>h.issued
                        AND h.expires>clock_timestamp() AND NOT h.draining
                    RETURNING h.host,h.boot,h.endpoint",
                        &[&cohort, &eligible.ready, &eligible.warming],
                    )
                    .await?
                    .context("No fleet capacity")?;
                fence = Some(rand::random::<i64>());
                tx.execute(
                    "INSERT INTO public.egs_fleet_bookings(room_id,boot,cohort,fence,expires)
                    VALUES($1,$2,$3,$4,clock_timestamp()+interval '12 seconds')
                    ON CONFLICT(room_id) DO UPDATE SET boot=excluded.boot,cohort=excluded.cohort,
                        child=NULL,fence=excluded.fence,expires=excluded.expires",
                    &[&room, &row.get::<_, &str>(1), &cohort, &fence],
                )
                .await?;
                row
            };
            tx.commit().await?;
            Ok(Destination {
                host: row.get(0),
                boot: row.get(1),
                endpoint: row.get(2),
                fence,
            })
        })
        .await
    }
}

#[cfg(test)]
#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn mesh_reservations_survive_samples_and_renewal_but_not_child_loss() -> Result<()> {
    let db = Cluster::connect(&std::env::var("EGS_TEST_DATABASE_URL")?, "mesh-test").await?;
    db.prepare_fleet().await?;
    let group = format!("{:032x}", rand::random::<u128>());
    let a = format!("{:032x}", rand::random::<u128>());
    let b = format!("{:032x}", rand::random::<u128>());
    let child = format!("{a}-1");
    let id = format!("hold-{group}");
    let other = format!("next-{group}");
    let host = |name: &str, boot: &str| Offer {
        group: group.clone(),
        host: name.to_owned(),
        boot: boot.to_owned(),
        endpoint: "127.0.0.1:1".into(),
        children: vec![format!("{boot}-1")],
        active: 0,
        pending: 0,
        free: 1,
        pressure: 0,
        draining: false,
        charged: vec![],
    };
    db.offer(host("a", &a)).await?;
    assert!(db.offer(host("a", &b)).await.is_err());
    let mut eligible = Eligible::default();
    assert!(db.place(&group, &id, true, &eligible).await.is_err());
    eligible.ready.push(format!("{a}@127.0.0.1:1"));
    let first = db.place(&group, &id, true, &eligible).await?;
    assert_eq!(first.boot, a);
    db.offer(host("a", &a)).await?;
    assert!(db.place(&group, &other, true, &eligible).await.is_err());
    let mut outsider = host("a", &b);
    outsider.group = format!("other-{group}");
    let incompatible = outsider.group.clone();
    db.offer(outsider).await?;
    assert!(db.place(&incompatible, &id, true, &eligible).await.is_err());
    db.confirm_booking(&id, &a, &child, first.fence).await?;
    let age = async || {
        db.run(Lane::Admission,async |c| {
        c.execute("UPDATE public.egs_fleet_bookings SET expires=clock_timestamp()+interval '2 seconds'
                    WHERE room_id=$1", &[&id]).await?;
        Ok(())
    }).await
    };
    age().await?;
    db.confirm_booking(&id, &a, &child, first.fence).await?;
    let extended = db
        .run(Lane::Admission, async |c| {
            Ok(c.query_one(
                "SELECT expires>clock_timestamp()+interval '50 seconds'
            FROM public.egs_fleet_bookings WHERE room_id=$1",
                &[&id],
            )
            .await?
            .get::<_, bool>(0))
        })
        .await?;
    assert!(extended);
    let mut lost = host("a", &a);
    lost.children.clear();
    age().await?;
    let renewed = format!("{a}-2");
    lost.children.push(renewed.clone());
    db.offer(lost).await?;
    let retry = db.place(&group, &id, true, &eligible).await?;
    assert_eq!(retry.boot, a);
    assert_ne!(retry.fence, first.fence);
    assert!(
        db.confirm_booking(&id, &a, &child, first.fence)
            .await
            .is_err()
    );
    db.confirm_booking(&id, &a, &renewed, retry.fence).await?;
    assert!(
        db.confirm_booking(&id, &a, &child, retry.fence)
            .await
            .is_err()
    );
    let mut empty = host("a", &a);
    empty.children.clear();
    empty.free = 0;
    age().await?;
    db.offer(empty).await?;
    let replacement = format!("{:032x}", rand::random::<u128>());
    db.offer(host("c", &replacement)).await?;
    eligible.ready.push(format!("{replacement}@127.0.0.1:1"));
    assert_eq!(
        db.place(&group, &id, true, &eligible).await?.boot,
        replacement
    );
    assert!(
        db.confirm_booking(&id, &a, &child, first.fence)
            .await
            .is_err()
    );
    // A short game may start and finish between two samples. Its admission
    // must not consume the last slot again after the lease is released.
    let slot = db.place(&group, &id, true, &eligible).await?;
    let node = format!("{replacement}-1");
    db.confirm_booking(&id, &replacement, &node, slot.fence)
        .await?;
    let runner = Cluster::connect_child(
        &std::env::var("EGS_TEST_DATABASE_URL")?,
        &format!("{node}@{:032x}", rand::random::<u128>()),
        true,
    )
    .await?;
    let probe = std::slice::from_ref(&id);
    assert!(db.vacant(probe).await?.is_empty());
    let lease = runner.claim(&id, "rules").await?.context("claim")?;
    assert!(db.vacant(probe).await?.is_empty());
    runner.release(&id, lease.epoch).await?;
    assert_eq!(db.vacant(probe).await?, probe);
    db.offer(host("c", &replacement)).await?;
    assert_eq!(
        db.place(&group, &other, true, &eligible).await?.boot,
        replacement
    );
    Ok(())
}
