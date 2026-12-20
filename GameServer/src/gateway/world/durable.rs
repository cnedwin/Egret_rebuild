// SPDX-License-Identifier: Apache-2.0
//! A single database worker owns the fence and orders every durable operation.
//! Network cancellation never cancels an admitted command. An ambiguous write
//! stops the process so the next owner resumes from the committed row.
mod encounter;
use super::{Field, Host, field::checkpoint::Snapshot};
use anyhow::{Result, ensure};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
const LEASE: Duration = Duration::from_secs(3);
use tokio::{
    sync::{mpsc, oneshot},
    time::{self, timeout},
};
use tokio_postgres::{Client, Config, NoTls, Transaction, config::Host as DbHost};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum Request {
    Offer {
        id: String,
        target: String,
        players: Vec<u32>,
    },
    Claim {
        id: String,
    },
    Finish {
        id: String,
    },
    Abort {
        id: String,
    },
    Cancel {
        id: String,
    },
    Return {
        id: String,
    },
    Inspect {
        id: String,
    },
    Pull,
    Ack {
        id: String,
        lease: String,
    },
    Rewards {
        player: u32,
    },
    Save,
}

type Reply = Result<Json<Value>, StatusCode>;
pub(super) struct Work(Request, oneshot::Sender<Reply>);
pub(super) struct Store {
    client: Client,
    connection: tokio::task::JoinHandle<()>,
    realm: String,
    epoch: i64,
    inbox: mpsc::Receiver<Work>,
}

pub(super) async fn request(
    State(host): State<Arc<Host>>,
    headers: HeaderMap,
    Json(command): Json<Request>,
) -> Reply {
    host.authorize(&headers)?;
    let (tx, rx) = oneshot::channel();
    host.jobs
        .as_ref()
        .ok_or(StatusCode::NOT_FOUND)?
        .try_send(Work(command, tx))
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    rx.await.map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
}

impl Store {
    pub async fn open(field: &mut Field) -> Result<(Self, mpsc::Sender<Work>)> {
        let raw = std::env::var("EGS_WORLD_DATABASE_URL")?;
        let cfg = raw
            .parse::<Config>()
            .map_err(|_| anyhow::anyhow!("Invalid world database configuration"))?;
        ensure!(
            cfg.get_hosts().len() == 1
                && matches!(&cfg.get_hosts()[0],DbHost::Tcp(h) if h=="127.0.0.1"||h=="::1")
                && cfg.get_hostaddrs().iter().all(|a| a.is_loopback()),
            "Use a dedicated PostgreSQL connection over loopback or a local secure tunnel"
        );
        let (mut client, connection) = cfg.connect(NoTls).await?;
        let connection = tokio::spawn(async move {
            let _ = connection.await;
        });
        // A transaction pooler cannot preserve this session lock. Never reconnect
        // an existing owner in place. Schema installation is serialized separately.
        client
            .batch_execute("SET statement_timeout='3s'; SET lock_timeout='2s'")
            .await?;
        let realm = field.realm.clone();
        ensure!(
            client
                .query_one(
                    "SELECT pg_try_advisory_lock(1827312,hashtext($1))",
                    &[&realm]
                )
                .await?
                .get::<_, bool>(0),
            "Realm already has a writer"
        );
        // A local tunnel could lose its upstream session and leave a stale
        // owner half-open. Drain its entire local lease before taking over.
        // The epoch protects durable writes. The delay protects live play.
        client
            .batch_execute("BEGIN; SELECT pg_advisory_xact_lock(1827313,0)")
            .await?;
        client.batch_execute(include_str!("world.sql")).await?;
        client.batch_execute("COMMIT").await?;
        if client
            .query_opt("SELECT 1 FROM egs_world_owner WHERE realm=$1", &[&realm])
            .await?
            .is_some()
        {
            time::sleep(LEASE + Duration::from_millis(250)).await;
        }
        let start = Instant::now();
        let tx = client.transaction().await?;

        let row=tx.query_one("INSERT INTO egs_world_owner(realm,epoch,snapshot) VALUES($1,1,$2)
            ON CONFLICT(realm) DO UPDATE SET epoch=egs_world_owner.epoch+1 RETURNING epoch,snapshot",
            &[&realm,&serde_json::to_value(field.checkpoint())?]).await?;
        let epoch = row.get(0);
        field.recover(serde_json::from_value(row.get(1))?)?;
        tx.commit().await?;
        field.renew(start + LEASE)?;
        let (sender, inbox) = mpsc::channel(32);
        Ok((
            Self {
                client,
                connection,
                realm,
                epoch,
                inbox,
            },
            sender,
        ))
    }
    pub async fn run(mut self, host: Arc<Host>) -> Result<()> {
        let mut timer = time::interval(Duration::from_secs(1));
        timer.set_missed_tick_behavior(time::MissedTickBehavior::Skip);
        loop {
            let work = tokio::select! {biased;
                _=&mut self.connection=>anyhow::bail!("World database session ended"),
                _=timer.tick()=>None,
                w=self.inbox.recv()=>Some(w.ok_or_else(||anyhow::anyhow!("Missing world queue"))?)
            };
            let checkpoint = work.is_none();
            let (req, reply) = match work {
                Some(Work(req, tx)) => (req, Some(tx)),
                None => (Request::Save, None),
            };
            // Measure from before the first round trip. A late reply can
            // never extend a lost lease beyond the takeover drain.
            let started = Instant::now();
            let remaining = host.field().lease_left(started)?;
            let result = timeout(remaining, self.apply(&host, req)).await??;
            host.field().renew(started + LEASE)?;
            // Never let a slow checkpoint keep a perpetually ready timer
            // ahead of user commands. Coalesce missed intervals.
            if checkpoint {
                // Target start-to-start cadence and always yield a window
                // to queued work. A full extra second after a slow save
                // would consume the next database round trip's lease.
                timer.reset_after(
                    Duration::from_secs(1)
                        .saturating_sub(started.elapsed())
                        .max(Duration::from_millis(50)),
                );
            }
            if let Some(tx) = reply {
                let _ = tx.send(result);
            }
        }
    }

    async fn apply(&mut self, host: &Host, command: Request) -> Result<Reply> {
        let tx = self.client.transaction().await?;
        let realm = &self.realm;
        let result = match command {
            Request::Save => {
                let snapshot = host.field().checkpoint();
                persist(&tx, self.epoch, &snapshot, realm).await?;
                json!({"tick":snapshot.tick,"epoch":self.epoch})
            }
            Request::Pull => {
                let lease = format!("{:032x}", rand::random::<u128>());
                let row=tx.query_opt("UPDATE egs_world_outbox SET attempts=attempts+1,lease=$2,available=now()+interval '5 seconds'
                    WHERE id=(SELECT id FROM egs_world_outbox WHERE realm=$1 AND NOT delivered AND available<=now() ORDER BY available,id LIMIT 1 FOR UPDATE SKIP LOCKED)
                    RETURNING id,payload,attempts",&[realm,&lease]).await?;
                row.map_or(Value::Null,|r|json!({"id":r.get::<_,String>(0),"payload":r.get::<_,Value>(1),"attempt":r.get::<_,i64>(2),"lease":lease}))
            }
            Request::Ack { id, lease } => {
                if tx.execute("UPDATE egs_world_outbox SET delivered=true WHERE realm=$1 AND id=$2 AND lease=$3 AND (delivered OR available>now())",&[realm,&id,&lease]).await?!=1{
                    return Ok(Err(StatusCode::CONFLICT))
                }
                json!({"acknowledged":true})
            }
            Request::Rewards { player } => {
                let total: i64 = tx
                    .query_one(
                        "SELECT count(*) FROM egs_world_reward WHERE realm=$1 AND player=$2",
                        &[realm, &i64::from(player)],
                    )
                    .await?
                    .get(0);
                json!({"player":player,"wins":total})
            }
            other => return encounter::transition(host, tx, realm, self.epoch, other).await,
        };
        tx.commit().await?;
        Ok(Ok(Json(result)))
    }
}

async fn persist(tx: &Transaction<'_>, epoch: i64, snapshot: &Snapshot, realm: &str) -> Result<()> {
    ensure!(
        tx.execute(
            "UPDATE egs_world_owner SET snapshot=$3 WHERE realm=$1 AND epoch=$2",
            &[&realm, &epoch, &serde_json::to_value(snapshot)?]
        )
        .await?
            == 1,
        "Lost realm ownership"
    );
    Ok(())
}
