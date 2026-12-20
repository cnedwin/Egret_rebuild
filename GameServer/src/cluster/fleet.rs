// SPDX-License-Identifier: Apache-2.0
//! Cross-host placement is a short reservation, never a second room lease.
//! Database time governs both. Only the normal actor claim may advance an epoch.
use super::*;
use serde_json::json;
use tokio_postgres::types::Json;

const HOST_LIMIT: usize = 256;
const SAMPLE_TTL_MS: u64 = 6000;

pub(crate) struct FleetSummary {
    pub hosts: Vec<Value>,
    pub truncated: bool,
    // Match the local boot, not just a host name reused after a restart.
    pub active_leases: Option<i64>,
    pub outstanding_bookings: Option<i64>,
}

// The new sample never carries a raw node report, process identity or room data.
// Counters are optional even on a live router (rolling upgrades and failed probes).
#[derive(Debug, Default, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HostSample {
    pub players: Option<u64>,
    pub connections: Option<u64>,
    pub router_connections: Option<u64>,
    pub rule_processes: Option<u64>,
    pub queued_messages: Option<u64>,
    pub rules_queued: Option<u64>,
    pub rule_failures: Option<u64>,
    pub cpu: Option<u64>,
    pub memory: Option<u64>,
    #[serde(rename = "freeMiB")]
    pub free_mib: Option<u64>,
    pub max_nodes: Option<u8>,
    pub route_remaining: Option<u64>,
    pub can_grow: Option<bool>,
    pub pressure: Option<bool>,
    pub build: String,
    pub version: String,
    pub nodes_age_ms: Option<u64>,
    pub guard_age_ms: Option<u64>,
}

impl HostSample {
    // Each age on disk is the measurement's age at publication. Add the
    // database heartbeat age exactly once, even when the router is still up.
    fn at_read(mut self, heartbeat_ms: u64) -> Self {
        let age = |ms: u64| {
            ms.checked_add(heartbeat_ms)
                .filter(|&total| total < SAMPLE_TTL_MS)
        };
        self.nodes_age_ms = self.nodes_age_ms.and_then(age);
        let guarded = self.guard_age_ms.is_some();
        self.guard_age_ms = self.guard_age_ms.and_then(age);
        if self.nodes_age_ms.is_none() {
            self.players = None;
            self.connections = None;
            self.rule_processes = None;
            self.queued_messages = None;
            self.rules_queued = None;
            self.rule_failures = None;
            self.pressure = None;
        }
        if self.guard_age_ms.is_none() {
            self.cpu = None;
            self.memory = None;
            self.free_mib = None;
            if guarded {
                self.pressure = None;
            }
        }
        // A transient block, an older reporting contract or exhausted route
        // IDs cannot establish that the host has reached its process limit.
        if self.pressure != Some(false)
            || self.version != env!("CARGO_PKG_VERSION")
            || self.max_nodes.is_none_or(|n| n == 0)
            || self.route_remaining.is_none_or(|n| n == 0)
        {
            self.can_grow = None;
        }
        self
    }
}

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
    pub(crate) sample: Option<HostSample>,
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
    // A failed concurrent build can leave a named but unusable index.
    // Warn without dropping an operator's object or changing room writes.
    const OWNER_INDEX_READY: &str = "SELECT EXISTS (
        SELECT 1 FROM pg_catalog.pg_index
        WHERE indexrelid=to_regclass('egs_fleet_owner_boot')
          AND indrelid='egs_rooms'::regclass AND indisvalid AND indisready)";

    pub async fn prepare_fleet(&self) -> Result<()> {
        let missing = self.run(Lane::Maintenance, async |client| {
            // Take the existing installer lock under READ COMMITTED so the
            // catalog check sees a concurrent installer's committed changes.
            let tx=Self::admission(client).await?;
            tx.batch_execute("SELECT pg_advisory_xact_lock(1701278323, 5);
                CREATE TABLE IF NOT EXISTS public.egs_fleet_hosts (
                    cohort text NOT NULL, host varchar(64) NOT NULL,
                    boot text UNIQUE NOT NULL, endpoint text NOT NULL, children text[] NOT NULL,
                    active integer NOT NULL, pending integer NOT NULL, free integer NOT NULL,
                    pressure integer NOT NULL, draining boolean NOT NULL, issued integer NOT NULL,
                    expires timestamptz NOT NULL, PRIMARY KEY(cohort,host)
                );
                DO $upgrade$
                BEGIN
                    IF (SELECT count(*) FROM pg_catalog.pg_attribute
                        WHERE attrelid='public.egs_fleet_hosts'::regclass AND NOT attisdropped
                        AND attname IN ('sample','sample_until')) < 2 THEN
                        ALTER TABLE public.egs_fleet_hosts
                            ADD COLUMN IF NOT EXISTS sample jsonb,
                            ADD COLUMN IF NOT EXISTS sample_until timestamptz;
                    END IF;
                END;
                $upgrade$;
                CREATE TABLE IF NOT EXISTS public.egs_fleet_bookings (
                    room_id varchar(64) PRIMARY KEY, cohort text NOT NULL, boot text NOT NULL,
                    child text, fence bigint NOT NULL, expires timestamptz NOT NULL
                );
                CREATE INDEX IF NOT EXISTS egs_fleet_booked_host ON public.egs_fleet_bookings(boot);
                CREATE INDEX IF NOT EXISTS egs_fleet_booking_expiry ON public.egs_fleet_bookings(expires)")
                .await?;
            let missing = !tx.query_one(Self::OWNER_INDEX_READY, &[]).await?.get::<_, bool>(0);
            tx.commit().await?;
            Ok(missing)
        }).await?;
        if missing
            && !matches!(
                timeout(SCHEMA_LIMIT, self.prepare_owner_index()).await,
                Ok(Ok(()))
            )
        {
            // This is an optimization only. A restricted deployment can still
            // obtain an exact summary from the same aggregate query.
            eprintln!("Fleet ownership index unavailable; check lease summary query costs");
        }
        Ok(())
    }

    // Do not index lease_until: it changes on every renewal and command.
    // Build the stable ownership index outside a transaction and without
    // blocking room writes. Key 7 also keeps the turn-table foreign key DDL
    // out of this build. The lock dies with this one-off session.
    async fn prepare_owner_index(&self) -> Result<()> {
        let (client, connection) = self.config.connect(NoTls).await?;
        tokio::spawn(connection);
        client
            .batch_execute(&format!(
                "SET statement_timeout = '{SCHEMA_STATEMENT_LIMIT}'"
            ))
            .await?;
        if client
            .query_one("SELECT pg_try_advisory_lock(1701278323, 7)", &[])
            .await?
            .get::<_, bool>(0)
        {
            client
                .batch_execute(
                    "CREATE INDEX CONCURRENTLY IF NOT EXISTS egs_fleet_owner_boot
                 ON egs_rooms (split_part(owner,'-',1))",
                )
                .await?;
            ensure!(
                client
                    .query_one(Self::OWNER_INDEX_READY, &[])
                    .await?
                    .get::<_, bool>(0),
                "Unusable Fleet ownership index"
            );
        }
        Ok(())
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
            // Stamp the sample with this exact heartbeat. An older router can
            // renew the same row without knowing these nullable columns.
            tx.execute("UPDATE public.egs_fleet_hosts SET sample=$4, sample_until=expires, issued=(
                SELECT count(*)::int FROM public.egs_fleet_bookings
                WHERE boot=$1 AND expires>clock_timestamp()
                  AND (child IS NULL OR child=ANY($3::text[]) OR expires>clock_timestamp()+interval '57 seconds')
                  AND NOT(room_id=ANY($2::text[]))) WHERE boot=$1",
                &[&o.boot,&o.charged,&o.children,&o.sample.as_ref().map(Json)]).await?;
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

    // The admission transaction trades one booking for one lease. Count
    // both from a single statement snapshot at one database timestamp, even
    // if the game process has not appeared in a heartbeat yet. Aggregate
    // leases in one join, never a full history scan for each displayed host.
    pub(crate) async fn fleet_summary(
        &self,
        cohort: &str,
        local_boot: &str,
        eligible: &Eligible,
    ) -> Result<FleetSummary> {
        self.run(Lane::Maintenance, async |client| {
            let rows = client
                .query(
                    "WITH page AS (
                        SELECT *, boot=$2 AS is_local, expires>statement_timestamp() AS fresh
                        FROM public.egs_fleet_hosts WHERE cohort=$1
                        ORDER BY is_local DESC, fresh DESC, host LIMIT $3
                     ), leases AS (
                        SELECT p.boot, count(*) AS held
                        FROM page p JOIN egs_rooms r ON split_part(r.owner,'-',1)=p.boot
                        WHERE r.lease_until>statement_timestamp()
                        GROUP BY p.boot
                     )
                     SELECT h.host,cardinality(h.children),h.active,h.pending,
                        greatest(0,h.free-h.issued),h.draining,h.fresh,
                        h.boot||'@'||h.endpoint,h.issued,
                        greatest(0, floor(extract(epoch FROM
                            (statement_timestamp()-h.expires+interval '6 seconds'))*1000))::bigint,
                        CASE WHEN h.sample_until=h.expires AND h.fresh THEN h.sample END,
                        (SELECT count(*) FROM public.egs_fleet_bookings b
                            WHERE b.boot=h.boot AND b.cohort=h.cohort
                            AND b.expires>statement_timestamp()) AS bookings,
                        coalesce(l.held,0) AS active_leases,h.is_local
                     FROM page h LEFT JOIN leases l ON l.boot=h.boot
                     ORDER BY h.is_local DESC, h.fresh DESC, h.host",
                    &[&cohort, &local_boot, &((HOST_LIMIT + 1) as i64)],
                )
                .await?;
            let local = rows.first().filter(|r| r.get::<_,bool>("is_local"));
            let hosts = rows.iter().take(HOST_LIMIT).map(|r| {
                let fresh = r.get::<_, bool>(6);
                let drain = r.get::<_, bool>(5);
                let key: String = r.get(7);
                let warming = fresh && eligible.warming.contains(&key);
                let reachable = fresh && (warming || eligible.ready.contains(&key));
                let mut free = r.get::<_, i32>(4);
                if warming {
                    free = free.min((1 - r.get::<_, i32>(8)).max(0));
                }
                let age = r.get::<_, i64>(9) as u64;
                let sample = r.try_get::<_, Option<Json<HostSample>>>(10)
                    .ok().flatten().map(|v| v.0.at_read(age));
                // Legacy routers still report scheduling counters. Absent
                // measurements never become a negative growth verdict.
                let current = fresh && sample.as_ref().is_none_or(|s| s.nodes_age_ms.is_some());
                let s = sample.unwrap_or_default();
                let serving = reachable && !warming && !drain;
                // Keep the existing zero for unroutable hosts. A live host with
                // incomplete evidence and no advertised space may be starting,
                // waiting for a probe or running an older scheduler.
                let unknown_limit = serving && free == 0 && s.can_grow.is_none()
                    && s.pressure != Some(true) && s.route_remaining != Some(0);
                let estimate = (current && !unknown_limit)
                    .then_some(if reachable && !drain {free} else {0});
                let build = (s.build.len() == 64 && s.build.bytes().all(|b| b.is_ascii_hexdigit()))
                    .then_some(&s.build);
                let version = (!s.version.is_empty() && s.version.len() <= 64
                    && s.version.bytes().all(|b| b.is_ascii_alphanumeric() || b".-+".contains(&b)))
                    .then_some(&s.version);
                json!({
                    "hostId":r.get::<_,&str>(0), "online":fresh, "ageMs":age,
                    "nodesAgeMs":s.nodes_age_ms, "guardAgeMs":s.guard_age_ms,
                    "reachable":reachable, "warming":warming, "draining":fresh.then_some(drain),
                    "processes":fresh.then(||r.get::<_,i32>(1)),
                    "activeRooms":current.then(||r.get::<_,i32>(2)),
                    "reservedRooms":fresh.then(||r.get::<_,i32>(3)),
                    "estimatedRooms":estimate,
                    "outstandingBookings":r.get::<_,i64>("bookings"),
                    "activeLeases":r.get::<_,i64>("active_leases"),
                    "players":s.players, "connections":s.connections, "routerConnections":s.router_connections,
                    "ruleProcesses":s.rule_processes, "queuedMessages":s.queued_messages,
                    "rulesQueued":s.rules_queued, "ruleFailures":s.rule_failures,
                    "cpu":s.cpu, "memory":s.memory, "freeMiB":s.free_mib,
                    "routeRemaining":s.route_remaining,
                    "maxNodes":s.max_nodes, "canGrow":s.can_grow.filter(|_| serving), "pressure":s.pressure,
                    "build":build, "version":version
                })
            }).collect();
            Ok(FleetSummary {
                hosts,
                truncated: rows.len() > HOST_LIMIT,
                active_leases: local.map(|r| r.get("active_leases")),
                outstanding_bookings: local.map(|r| r.get("bookings")),
            })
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
    let installer = Cluster::connect(&std::env::var("EGS_TEST_DATABASE_URL")?, "installer").await?;
    let (first_install, second_install) =
        tokio::join!(db.prepare_fleet(), installer.prepare_fleet());
    first_install?;
    second_install?;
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
        sample: None,
    };
    db.offer(host("a", &a)).await?;
    assert!(db.offer(host("a", &b)).await.is_err());
    let mut eligible = Eligible::default();
    assert!(db.place(&group, &id, true, &eligible).await.is_err());
    eligible.ready.push(format!("{a}@127.0.0.1:1"));
    let first = db.place(&group, &id, true, &eligible).await?;
    assert_eq!(first.boot, a);
    // An idle, unconfirmed booking is visible even before the next heartbeat.
    let legacy = db
        .fleet_summary(&group, &a, &eligible)
        .await?
        .hosts
        .remove(0);
    assert_eq!(legacy["outstandingBookings"], 1);
    assert_eq!(legacy["activeRooms"], 0);
    assert_eq!(legacy["activeLeases"], 0);
    assert!(legacy["estimatedRooms"].is_null());
    assert!(legacy["nodesAgeMs"].is_null() && legacy["guardAgeMs"].is_null());
    assert!(legacy["routeRemaining"].is_null() && legacy["canGrow"].is_null());
    assert!(legacy["players"].is_null() && legacy["routerConnections"].is_null());
    let mut measured = host("a", &a);
    measured.sample = Some(HostSample {
        nodes_age_ms: Some(120),
        guard_age_ms: Some(230),
        route_remaining: Some(46),
        players: Some(0),
        router_connections: Some(2),
        build: "a".repeat(64),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        ..HostSample::default()
    });
    db.offer(measured).await?;
    let live = db
        .fleet_summary(&group, &a, &eligible)
        .await?
        .hosts
        .remove(0);
    assert_eq!(live["players"], 0);
    assert_eq!(live["routerConnections"], 2);
    assert_eq!(live["version"], env!("CARGO_PKG_VERSION"));
    assert_eq!(live["build"], "a".repeat(64));
    let age = live["ageMs"].as_u64().context("heartbeat age")?;
    assert_eq!(live["nodesAgeMs"], age + 120);
    assert_eq!(live["guardAgeMs"], age + 230);
    assert_eq!(live["routeRemaining"], 46);
    assert!(live["cpu"].is_null());
    assert!(!live.to_string().contains(&a) && !live.to_string().contains("127.0.0.1"));
    assert!(db.place(&group, &other, true, &eligible).await.is_err());
    let mut outsider = host("a", &b);
    outsider.group = format!("other-{group}");
    let incompatible = outsider.group.clone();
    db.offer(outsider).await?;
    assert!(db.place(&incompatible, &id, true, &eligible).await.is_err());
    db.confirm_booking(&id, &a, &child, first.fence).await?;
    let mut charged = host("a", &a);
    charged.charged.push(id.clone());
    charged.pending = 1;
    charged.free = 0;
    db.offer(charged).await?;
    let held = db
        .fleet_summary(&group, &a, &eligible)
        .await?
        .hosts
        .remove(0);
    assert_eq!(held["outstandingBookings"], 1);
    assert_eq!(held["reservedRooms"], 1);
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
    let mut draining = host("c", &replacement);
    draining.draining = true;
    draining.free = 0;
    db.offer(draining).await?;
    assert!(db.vacant(probe).await?.is_empty());
    let before = db.fleet_summary(&group, &replacement, &eligible).await?;
    assert!(!before.truncated);
    assert_eq!(before.outstanding_bookings, Some(1));
    assert_eq!(before.active_leases, Some(0));
    let lease = runner.claim(&id, "rules").await?.context("claim")?;
    // No heartbeat between the claim and this read. The stale counters
    // are zero but a live database lease still belongs to this exact boot.
    let during = db.fleet_summary(&group, &replacement, &eligible).await?;
    assert_eq!(during.outstanding_bookings, Some(0));
    assert_eq!(during.active_leases, Some(1));
    let local = &during.hosts[0];
    assert_eq!(local["hostId"], "c");
    assert_eq!(local["draining"], true);
    assert_eq!(local["activeRooms"], 0);
    assert_eq!(local["reservedRooms"], 0);
    assert_eq!(local["outstandingBookings"], 0);
    assert_eq!(local["activeLeases"], 1);
    assert_eq!(during.hosts[1]["activeLeases"], 0);
    assert!(db.vacant(probe).await?.is_empty());
    runner.release(&id, lease.epoch).await?;
    let after = db.fleet_summary(&group, &replacement, &eligible).await?;
    assert_eq!(after.active_leases, Some(0));
    assert_eq!(after.outstanding_bookings, Some(0));
    assert_eq!(db.vacant(probe).await?, probe);
    db.offer(host("c", &replacement)).await?;
    assert_eq!(
        db.place(&group, &other, true, &eligible).await?.boot,
        replacement
    );
    // Old binaries update the existing host without touching the new columns.
    let mut renewed = host("a", &a);
    renewed.sample = Some(HostSample {
        nodes_age_ms: Some(0),
        players: Some(1),
        ..HostSample::default()
    });
    db.offer(renewed).await?;
    db.run(Lane::Maintenance, async |c| {
        c.execute(
            "UPDATE public.egs_fleet_hosts SET expires=expires+interval '1 millisecond'
            WHERE boot=$1",
            &[&a],
        )
        .await?;
        Ok(())
    })
    .await?;
    let old = db
        .fleet_summary(&group, &a, &eligible)
        .await?
        .hosts
        .remove(0);
    assert_eq!(old["online"], true);
    assert!(old["players"].is_null());
    db.run(Lane::Maintenance, async |c| {
        c.execute(
            "UPDATE public.egs_fleet_hosts SET expires=statement_timestamp()-interval '1 second'
            WHERE boot=$1",
            &[&a],
        )
        .await?;
        Ok(())
    })
    .await?;
    let expired = db
        .fleet_summary(&group, &a, &eligible)
        .await?
        .hosts
        .remove(0);
    assert_eq!(expired["online"], false);
    assert!(expired["ageMs"].as_i64().is_some_and(|ms| ms >= 6000));
    assert!(expired["activeRooms"].is_null() && expired["estimatedRooms"].is_null());
    assert!(expired["nodesAgeMs"].is_null() && expired["guardAgeMs"].is_null());
    assert!(expired["routeRemaining"].is_null() && expired["canGrow"].is_null());
    Ok(())
}

#[test]
fn heartbeat_does_not_refresh_old_measurements() {
    let sample = |age| {
        HostSample {
            nodes_age_ms: Some(4000),
            guard_age_ms: Some(5000),
            cpu: Some(0),
            memory: Some(20),
            free_mib: Some(32),
            players: Some(0),
            connections: Some(2),
            router_connections: Some(3),
            pressure: Some(true),
            can_grow: Some(false),
            ..HostSample::default()
        }
        .at_read(age)
    };
    let first = sample(999);
    assert_eq!(first.nodes_age_ms, Some(4999));
    assert_eq!(first.guard_age_ms, Some(5999));
    assert_eq!(first.cpu, Some(0));
    let second = sample(1000);
    assert_eq!(second.nodes_age_ms, Some(5000));
    assert_eq!(second.guard_age_ms, None);
    assert_eq!(second.players, Some(0));
    assert_eq!(second.connections, Some(2));
    assert!(second.cpu.is_none() && second.memory.is_none() && second.free_mib.is_none());
    assert!(second.can_grow.is_none() && second.pressure.is_none());
    let sample = sample(2000);
    assert!(sample.nodes_age_ms.is_none() && sample.guard_age_ms.is_none());
    assert!(sample.players.is_none() && sample.connections.is_none());
    assert_eq!(sample.router_connections, Some(3));
}

#[test]
fn process_limit_requires_a_current_compatible_report_and_route_headroom() {
    let sample = || HostSample {
        nodes_age_ms: Some(10),
        pressure: Some(false),
        max_nodes: Some(1),
        can_grow: Some(false),
        route_remaining: Some(1),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        ..HostSample::default()
    };
    assert_eq!(sample().at_read(1).can_grow, Some(false));
    for remaining in [None, Some(0)] {
        let mut blocked = sample();
        blocked.route_remaining = remaining;
        let row = blocked.at_read(10);
        assert_eq!(row.route_remaining, remaining);
        assert_eq!(row.can_grow, None);
    }
    let mut other = sample();
    other.version = "0.0.0-legacy".into();
    assert_eq!(other.at_read(1).can_grow, None);
    let mut old = sample();
    old.nodes_age_ms = Some(u64::MAX);
    let old = old.at_read(1);
    assert!(old.nodes_age_ms.is_none() && old.can_grow.is_none());
}

#[tokio::test]
#[ignore = "requires EGS_TEST_DATABASE_URL"]
async fn summary_prioritizes_local_and_live_hosts_before_the_sentinel() -> Result<()> {
    let db = Cluster::connect(&std::env::var("EGS_TEST_DATABASE_URL")?, "mesh-page").await?;
    db.prepare_fleet().await?;
    let group = format!("{:032x}", rand::random::<u128>());
    let local = format!("{group}-local");
    let eligible = Eligible::default();
    // One fixture insert, no running hosts. Both priority rows sort last by name.
    db.run(Lane::Maintenance, async |c| {
        c.execute(
            "INSERT INTO public.egs_fleet_hosts
             (cohort,host,boot,endpoint,children,active,pending,free,pressure,draining,issued,expires)
             SELECT $1::text, 'a'||i, $1::text||'-'||i, '127.0.0.1:1', '{}'::text[],
                    0,0,0,0,false,0,statement_timestamp()-interval '1 second'
             FROM generate_series(1,255) AS s(i)
             UNION ALL SELECT $1,'z-local',$2,'127.0.0.1:1','{}',0,0,0,0,false,0,
                    statement_timestamp()-interval '1 second'
             UNION ALL SELECT $1,'z-peer',$1||'-peer','127.0.0.1:1','{}',0,0,1,0,false,0,
                    statement_timestamp()+interval '6 seconds'",
            &[&group,&local],
        ).await?;
        Ok(())
    }).await?;
    let page = db.fleet_summary(&group, &local, &eligible).await?;
    assert!(page.truncated);
    assert_eq!(page.hosts.len(), HOST_LIMIT);
    assert_eq!(page.hosts[0]["hostId"], "z-local");
    assert_eq!(page.hosts[1]["hostId"], "z-peer");
    assert_eq!(page.hosts[1]["online"], true);
    db.run(Lane::Maintenance, async |c| {
        c.execute(
            "DELETE FROM public.egs_fleet_hosts WHERE cohort=$1 AND boot=$2",
            &[&group, &local],
        )
        .await?;
        Ok(())
    })
    .await?;
    let exact = db.fleet_summary(&group, &local, &eligible).await?;
    assert!(!exact.truncated);
    assert_eq!(exact.hosts.len(), HOST_LIMIT);
    assert!(exact.active_leases.is_none() && exact.outstanding_bookings.is_none());
    db.run(Lane::Maintenance, async |c| {
        c.execute(
            "DELETE FROM public.egs_fleet_hosts WHERE cohort=$1",
            &[&group],
        )
        .await?;
        Ok(())
    })
    .await
}
