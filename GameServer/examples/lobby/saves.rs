// SPDX-License-Identifier: Apache-2.0
//! Private, versioned save slots for the optional lobby. Only the server selects
//! the namespace and authenticated owner. Room settlement uses separate tables.
mod devices;
mod ranks;
mod shared;
mod social;

use crate::state::Access;
use anyhow::{Result, ensure};
use axum::http::StatusCode as Status;
use serde_json::{Map, Value, json};
use std::{sync::Arc, time::Duration};
use tokio::{
    sync::{Mutex, Semaphore},
    time::timeout,
};
use tokio_postgres::{Client, Config, NoTls, config::Host};

const LIMIT: Duration = Duration::from_secs(3);
const UNAVAILABLE: Status = Status::SERVICE_UNAVAILABLE;
type Data = Map<String, Value>;

#[derive(Clone)]
pub struct Saves {
    namespace: String,
    config: Config,
    capacity: Arc<Semaphore>,
    idle: Arc<Mutex<Vec<Client>>>,
    shared: Option<Arc<shared::Shared>>,
    session: Option<(String, String, Access)>,
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn response(slot: u8, version: i64, data: Option<Data>) -> Value {
    json!({"slot":slot, "version":version.to_string(), "data":data})
}

impl Saves {
    pub async fn connect(url: &str, namespace: &str) -> Result<Self> {
        let mut config: Config = url
            .parse()
            .map_err(|_| anyhow::anyhow!("Invalid save database configuration"))?;
        ensure!(
            valid_id(namespace)
                && matches!(config.get_hosts(), [Host::Tcp(h)] if h == "127.0.0.1")
                && config.get_hostaddrs().is_empty()
                && config.get_options().is_none(),
            "Expected a save namespace and a single loopback PostgreSQL server"
        );
        config.connect_timeout(LIMIT);
        let saves = Self {
            namespace: namespace.into(),
            config,
            capacity: Arc::new(Semaphore::new(4)),
            idle: Arc::default(),
            shared: None,
            session: None,
        };
        // Serialize concurrent first boots. Encoded JSON text preserves escaped
        // NUL characters, which PostgreSQL cannot materialize in a jsonb string.
        saves
            .run(async |client| {
                let tx = client.transaction().await?;
                tx.batch_execute(
                    "SELECT pg_advisory_xact_lock(1701278323, 2);
                 CREATE TABLE IF NOT EXISTS public.egs_lobby_saves (
                    namespace text COLLATE \"C\" NOT NULL,
                    player_id text COLLATE \"C\" NOT NULL,
                    slot smallint NOT NULL CHECK (slot BETWEEN 0 AND 7),
                    version bigint NOT NULL CHECK (version > 0),
                    payload text CHECK (octet_length(payload) <= 16384),
                    PRIMARY KEY (namespace, player_id, slot)
                 );",
                )
                .await?;
                tx.commit().await?;
                Ok(())
            })
            .await
            .map_err(|_| anyhow::anyhow!("Save database unavailable"))?;
        saves
            .prepare_devices()
            .await
            .map_err(|_| anyhow::anyhow!("Device registry unavailable"))?;
        saves
            .run(async |client| {
                let tx = client.transaction().await?;
                tx.batch_execute("SELECT pg_advisory_xact_lock(1701278323, 4)")
                    .await?;
                tx.batch_execute(social::SCHEMA).await?;
                tx.batch_execute(ranks::SCHEMA).await?;
                tx.commit().await?;
                Ok(())
            })
            .await
            .map_err(|_| anyhow::anyhow!("Player services unavailable"))?;
        Ok(saves)
    }

    // Discard a session on error or cancellation. After an uncertain write,
    // clients must read the committed version before deciding what to save.
    pub(crate) async fn run<T>(
        &self,
        action: impl AsyncFnOnce(&mut tokio_postgres::Transaction<'_>) -> Result<T>,
    ) -> Result<T, Status> {
        timeout(LIMIT, async {
            let _permit = self.capacity.acquire().await.map_err(|_| UNAVAILABLE)?;
            let idle = self.idle.lock().await.pop();
            let mut client = match idle.filter(|c| !c.is_closed()) {
                Some(client) => client,
                None => {
                    let (client, connection) =
                        self.config.connect(NoTls).await.map_err(|_| UNAVAILABLE)?;
                    tokio::spawn(connection);
                    client
                        .batch_execute(
                            "SET statement_timeout = 2500;
                         SET lock_timeout = 1000;
                         SET idle_in_transaction_session_timeout = 3000;
                         SET synchronous_commit = on;",
                        )
                        .await
                        .map_err(|_| UNAVAILABLE)?;
                    client
                }
            };
            // READ COMMITTED observes the preceding writer after a lock wait.
            // Inner transactions on this handle become PostgreSQL savepoints.
            let mut tx = client
                .build_transaction()
                .isolation_level(tokio_postgres::IsolationLevel::ReadCommitted)
                .start()
                .await
                .map_err(|_| UNAVAILABLE)?;
            if !self.current_session(&tx).await.map_err(|_| UNAVAILABLE)? {
                tx.rollback().await.map_err(|_| UNAVAILABLE)?;
                self.idle.lock().await.push(client);
                return Err(Status::UNAUTHORIZED);
            }
            let result = action(&mut tx).await.map_err(|_| UNAVAILABLE)?;
            tx.commit().await.map_err(|_| UNAVAILABLE)?;
            self.idle.lock().await.push(client);
            Ok(result)
        })
        .await
        .map_err(|_| UNAVAILABLE)?
    }

    pub fn player_action(action: &str) -> bool {
        social::ACTIONS.contains(&action) || ranks::ACTIONS.contains(&action)
    }
    pub fn admin_action(action: &str) -> bool {
        ranks::ADMIN_ACTIONS.contains(&action)
    }

    // Route classification is repeated inside the transaction. A player cannot
    // choose an administrator path or write another account's score.
    pub async fn service(
        &self,
        identity: Option<(&str, Option<&str>)>,
        action: &str,
        body: &[u8],
        active: &(dyn Fn(&str) -> bool + Sync),
    ) -> Result<Value, Status> {
        self.run(async |client| {
            let tx = client.transaction().await?;
            let namespace = &self.namespace;
            let response = if let Some((player, device)) = identity {
                if !Self::player_action(action) || !active(player) {
                    return Ok(Err(Status::FORBIDDEN));
                }
                if let Some(id) = device
                    && tx
                        .query_opt(
                            "SELECT 1 FROM public.egs_lobby_devices
                     WHERE namespace=$1 AND player_id=$2 AND device_id=$3 FOR KEY SHARE",
                            &[namespace, &player, &id],
                        )
                        .await?
                        .is_none()
                {
                    return Ok(Err(Status::UNAUTHORIZED));
                }
                if social::ACTIONS.contains(&action) {
                    social::handle(&tx, namespace, player, action, body, active).await?
                } else {
                    ranks::handle(&tx, namespace, Some(player), action, body, active).await?
                }
            } else {
                ranks::handle(&tx, namespace, None, action, body, active).await?
            };
            if response.is_ok() {
                tx.commit().await?;
            } else {
                tx.rollback().await?;
            }
            Ok(response)
        })
        .await?
    }

    pub async fn read(
        &self,
        device: Option<&str>,
        player: &str,
        slot: u8,
    ) -> Result<Value, Status> {
        if !valid_id(player) || slot > 7 {
            return Err(Status::BAD_REQUEST);
        }
        self.run(async |client| {
            // Check membership in the same database snapshot as the save. A device
            // removed by another lobby cannot read progress written after revocation.
            let row = client
                .query_opt(
                    "SELECT s.version, s.payload FROM (SELECT 1) AS owner
                 LEFT JOIN public.egs_lobby_saves s ON s.namespace=$1 AND s.player_id=$2 AND s.slot=$3
                 WHERE $4::text IS NULL OR EXISTS (
                    SELECT 1 FROM public.egs_lobby_devices
                    WHERE namespace=$1 AND player_id=$2 AND device_id=$4)",
                    &[&self.namespace, &player, &i16::from(slot), &device],
                )
                .await?;
            let Some(row) = row else { return Ok(None) };
            let Some(version) = row.try_get::<_,Option<i64>>(0)? else {
                return Ok(Some(response(slot, 0, None)));
            };
            ensure!(version > 0, "Invalid stored version");
            let payload: Option<&str> = row.try_get(1)?;
            let data = match payload {
                Some(encoded) => match serde_json::from_str(encoded)? {
                    Value::Object(data) => Some(data),
                    _ => anyhow::bail!("Invalid stored payload"),
                },
                None => None,
            };
            Ok(Some(response(slot, version, data)))
        })
        .await?
        .ok_or(Status::UNAUTHORIZED)
    }

    pub async fn check_device(&self, player: &str, id: &str) -> Result<(), Status> {
        self.run(async |client| {
            let active = client
                .query_opt(
                    "SELECT 1 FROM public.egs_lobby_devices
                 WHERE namespace=$1 AND player_id=$2 AND device_id=$3",
                    &[&self.namespace, &player, &id],
                )
                .await?;
            Ok(active)
        })
        .await?
        .map(|_| ())
        .ok_or(Status::UNAUTHORIZED)
    }

    #[cfg(test)]
    async fn write(
        &self,
        player: &str,
        slot: u8,
        version: i64,
        data: Option<Data>,
    ) -> Result<Value, Status> {
        self.write_save(None, player, slot, version, data).await
    }

    pub async fn write_save(
        &self,
        device: Option<&str>,
        player: &str,
        slot: u8,
        version: i64,
        data: Option<Data>,
    ) -> Result<Value, Status> {
        if !valid_id(player) || slot > 7 || version < 0 {
            return Err(Status::BAD_REQUEST);
        }
        let next = version.checked_add(1).ok_or(Status::CONFLICT)?;
        let payload = data
            .as_ref()
            .map(serde_json::to_string)
            .transpose()
            .map_err(|_| Status::BAD_REQUEST)?;
        if payload.as_ref().is_some_and(|p| p.len() > 16384) {
            return Err(Status::PAYLOAD_TOO_LARGE);
        }
        // Creation and replacement each need just one atomic statement. Even
        // after deletion the row retains its revision to fence stale devices.
        let changed = self
            .run(async |client| {
                // Serialize a linked write with revocation, including requests already
                // waiting for a database connection when another lobby deletes the device.
                let index = i16::from(slot);
                let Some(id) = device else {
                    return Self::change(
                        client.client(),
                        &self.namespace,
                        player,
                        index,
                        version,
                        &payload,
                    )
                    .await
                    .map(Some);
                };
                let tx = client.transaction().await?;
                if tx
                    .query_opt(
                        "SELECT 1 FROM public.egs_lobby_devices
                     WHERE namespace=$1 AND player_id=$2 AND device_id=$3 FOR KEY SHARE",
                        &[&self.namespace, &player, &id],
                    )
                    .await?
                    .is_none()
                {
                    tx.rollback().await?;
                    return Ok(None);
                }
                let count = Self::change(
                    tx.client(),
                    &self.namespace,
                    player,
                    index,
                    version,
                    &payload,
                )
                .await?;
                tx.commit().await?;
                Ok(Some(count))
            })
            .await?
            .ok_or(Status::UNAUTHORIZED)?;
        match changed {
            1 => Ok(response(slot, next, data)),
            0 => Err(Status::CONFLICT),
            _ => Err(UNAVAILABLE),
        }
    }

    async fn change(
        client: &Client,
        namespace: &str,
        player: &str,
        index: i16,
        version: i64,
        payload: &Option<String>,
    ) -> Result<u64> {
        let count = if version == 0 {
            let insert = "INSERT INTO public.egs_lobby_saves
                    (namespace, player_id, slot, version, payload) VALUES ($1, $2, $3, 1, $4)
                    ON CONFLICT (namespace, player_id, slot) DO NOTHING";
            client
                .execute(insert, &[&namespace, &player, &index, &payload])
                .await?
        } else {
            let update = "UPDATE public.egs_lobby_saves SET version=version+1, payload=$4
                    WHERE namespace=$1 AND player_id=$2 AND slot=$3 AND version=$5";
            client
                .execute(update, &[&namespace, &player, &index, &payload, &version])
                .await?
        };
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn validate_before_connecting() {
        for url in [
            "postgresql://example.invalid/db",
            "postgresql://127.0.0.1,localhost/db",
            "postgresql://127.0.0.1/db?hostaddr=192.0.2.1",
        ] {
            assert!(Saves::connect(url, "game").await.is_err());
        }
        assert!(
            Saves::connect("postgresql://127.0.0.1/db", "")
                .await
                .is_err()
        );
    }

    #[tokio::test]
    #[ignore = "requires EGS_TEST_DATABASE_URL"]
    async fn concurrent_devices_preserve_revisions_and_private_payloads() -> Result<()> {
        let url = std::env::var("EGS_TEST_DATABASE_URL")?;
        let namespace = format!("test-{:032x}", rand::random::<u128>());
        let other = format!("{namespace}-other");
        let (a, b) = tokio::try_join!(
            Saves::connect(&url, &namespace),
            Saves::connect(&url, &namespace)
        )?;
        let separate = Saves::connect(&url, &other).await?;
        let blank = Ok(response(7, 0, None));
        assert_eq!(a.read(None, "user", 7).await, blank);
        assert_eq!(a.write("user", 7, 1, None).await, Err(Status::CONFLICT));
        for version in [0, 1] {
            let first = Data::from_iter([("chapter".into(), json!("萤\0火"))]);
            let second = Data::from_iter([("chapter".into(), json!("雪\0山"))]);
            let (left, right) = tokio::join!(
                a.write("user", 7, version, Some(first.clone())),
                b.write("user", 7, version, Some(second.clone()))
            );
            let expected = match (left, right) {
                (Ok(actual), Err(Status::CONFLICT)) => {
                    assert_eq!(actual, response(7, version + 1, Some(first)));
                    actual
                }
                (Err(Status::CONFLICT), Ok(actual)) => {
                    assert_eq!(actual, response(7, version + 1, Some(second)));
                    actual
                }
                _ => panic!("Expected exactly one writer"),
            };
            assert_eq!(b.read(None, "user", 7).await, Ok(expected));
            assert_eq!(a.read(None, "User", 7).await, blank);
            assert_eq!(separate.read(None, "user", 7).await, blank);
            assert_eq!(a.read(None, "user", 0).await, Ok(response(0, 0, None)));
        }
        assert_eq!(a.write("user", 7, 2, None).await, Ok(response(7, 3, None)));
        for old in [0, 1, 2] {
            assert_eq!(
                b.write("user", 7, old, Some(Data::new())).await,
                Err(Status::CONFLICT)
            );
        }
        assert_eq!(b.read(None, "user", 7).await, Ok(response(7, 3, None)));
        a.run(async |client| {
            let rows = client
                .execute(
                    "UPDATE public.egs_lobby_saves SET version=$2 WHERE namespace=$1",
                    &[&namespace, &i64::MAX],
                )
                .await?;
            ensure!(rows == 1, "Missing test slot");
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(
            b.write("user", 7, i64::MAX, None).await,
            Err(Status::CONFLICT)
        );
        assert_eq!(
            a.read(None, "user", 7).await,
            Ok(response(7, i64::MAX, None))
        );
        a.run(async |client| {
            client
                .execute(
                    "DELETE FROM public.egs_lobby_saves WHERE namespace=$1",
                    &[&namespace],
                )
                .await?;
            Ok(())
        })
        .await
        .unwrap();
        Ok(())
    }
}
