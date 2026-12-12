// SPDX-License-Identifier: Apache-2.0
//! A single authenticated row per game serializes the bounded lobby registry.
//! The transaction never spans a call to the room gateway. Account data stays
//! in the existing tables, with a shared row lock fencing session rotation.
use super::{Saves, UNAVAILABLE};
use crate::{
    identity::Logins,
    registry::{Auth, Key, Registry},
    state::Access,
};
use anyhow::{Result, ensure};
use axum::http::StatusCode as Status;
use std::sync::Arc;
use tokio_postgres::Transaction;

const SCHEMA: &str = r#"
SELECT pg_advisory_xact_lock(1701278323, 5);
CREATE TABLE IF NOT EXISTS public.egs_lobby_registry (
    namespace text COLLATE "C" PRIMARY KEY,
    payload bytea NOT NULL CHECK (octet_length(payload) <= 8388608),
    signature bytea NOT NULL CHECK (octet_length(signature) = 32)
);
"#;

pub(super) struct Shared {
    key: Key,
    logins: Logins,
    limits: crate::limits::Admission,
}

impl Shared {
    async fn load(&self, tx: &Transaction<'_>, ns: &str, write: bool) -> Result<(Registry, u64)> {
        let lock = if write { "UPDATE" } else { "SHARE" };
        let sql = format!(
            "SELECT payload, signature FROM public.egs_lobby_registry WHERE namespace=$1 FOR {lock}"
        );
        let row = tx.query_one(&sql, &[&ns]).await?;
        let payload: &[u8] = row.try_get(0)?;
        ensure!(
            self.key.verify(payload, row.try_get(1)?),
            "Invalid lobby snapshot"
        );
        let mut state: Registry = serde_json::from_slice(payload)?;
        state.attach(&self.key, &self.logins);
        state.store.limits = self.limits;
        // Never use a process clock or the transaction start time for admission.
        let now: i64 = tx
            .query_one(
                "SELECT floor(extract(epoch FROM clock_timestamp()))::bigint",
                &[],
            )
            .await?
            .try_get(0)?;
        let now = u64::try_from(now)?;
        state.expire(now);
        Ok((state, now))
    }

    async fn persist(&self, tx: &Transaction<'_>, ns: &str, state: &Registry) -> Result<()> {
        let payload = serde_json::to_vec(state)?;
        let count = tx
            .execute(
                "UPDATE public.egs_lobby_registry SET payload=$2,signature=$3 WHERE namespace=$1",
                &[&ns, &payload, &self.key.sign(&payload)],
            )
            .await?;
        ensure!(count == 1, "Missing registry");
        Ok(())
    }
}

impl Saves {
    pub async fn enable_shared(&mut self, key: Key, state: &Registry) -> Result<()> {
        let shared = Shared {
            key,
            logins: state.logins.clone(),
            limits: state.store.limits,
        };
        self.run(async |tx| {
            tx.batch_execute(SCHEMA).await?;
            let payload = serde_json::to_vec(state)?;
            tx.execute(
                "INSERT INTO public.egs_lobby_registry(namespace,payload,signature)
                VALUES($1,$2,$3) ON CONFLICT(namespace) DO NOTHING",
                &[&self.namespace, &payload, &shared.key.sign(&payload)],
            )
            .await?;
            // Verify settings before binding a listener. Compact expired sessions,
            // queues, invitations, throttles and receipts on every warm start.
            let (current, _) = shared.load(tx, &self.namespace, true).await?;
            shared.persist(tx, &self.namespace, &current).await
        })
        .await
        .map_err(|_| anyhow::anyhow!("Shared lobby unavailable or configuration mismatch"))?;
        self.shared = Some(Arc::new(shared));
        Ok(())
    }

    pub fn for_session(&self, token: &str, player: &str, access: &Access) -> Self {
        let mut scoped = self.clone();
        if self.shared.is_some() {
            scoped.session = Some((token.to_owned(), player.to_owned(), access.clone()));
        }
        scoped
    }

    // The same transaction guards and executes each account action. An earlier
    // HTTP check alone would allow a queued save to outlive a remote logout.
    pub(super) async fn current_session(&self, tx: &Transaction<'_>) -> Result<bool> {
        let Some((token, player, access)) = &self.session else {
            return Ok(true);
        };
        let shared = self
            .shared
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("No registry"))?;
        let (state, now) = shared.load(tx, &self.namespace, false).await?;
        Ok(
            matches!(state.store.identity(token,now),Ok((who,role)) if &who==player && &role==access),
        )
    }

    pub async fn transition<T>(
        &self,
        auth: Auth<'_>,
        write: bool,
        op: impl FnOnce(&mut Registry, u64) -> Result<T, Status>,
    ) -> Result<T, Status> {
        let shared = self.shared.as_ref().ok_or(UNAVAILABLE)?;
        self.run(async |tx| {
            let (mut state, now) = shared.load(tx, &self.namespace, write).await?;
            match auth.resolve(&state, now) {
                Err(status) => return Ok(Err(status)),
                Ok(Some((player, Access::Device(id)))) => {
                    let active = tx
                        .query_opt(
                            "SELECT 1 FROM public.egs_lobby_devices
                        WHERE namespace=$1 AND player_id=$2 AND device_id=$3 FOR KEY SHARE",
                            &[&self.namespace, &player, &id],
                        )
                        .await?;
                    if active.is_none() {
                        return Ok(Err(Status::UNAUTHORIZED));
                    }
                }
                _ => {}
            }
            let result = op(&mut state, now);
            // Failed invitation attempts also mutate the bounded miss counters.
            if write {
                shared.persist(tx, &self.namespace, &state).await?;
            }
            Ok(result)
        })
        .await?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{identity::Identity, seats::Layout, state::Action};
    use serde_json::{Value, json};

    #[tokio::test]
    #[ignore = "requires EGS_TEST_DATABASE_URL"]
    async fn snapshot_guards_secrets_rotation_corruption_and_expiry() -> Result<()> {
        let url = std::env::var("EGS_TEST_DATABASE_URL")?;
        let ns = format!("shared-{:032x}", rand::random::<u128>());
        let layout = Some(Layout {
            player_count: 4,
            min_players: 4,
            team_count: 0,
        });
        let logins = Logins::configured(
            r#"[{"provider":"test","subject":"privateSubject","playerId":"a"}]"#,
            |_| true,
        )?;
        let initial = Registry::new(layout, logins);
        let key = Key::default();
        let mut left = Saves::connect(&url, &ns).await?;
        let mut right = Saves::connect(&url, &ns).await?;
        left.enable_shared(key.clone(), &initial).await?;
        right.enable_shared(key.clone(), &initial).await?;
        let values = left
            .transition(Auth::Public, true, |state, now| {
                let login = state.store.login("a", Access::Primary, now);
                let code = state
                    .logins
                    .issue(&Identity::new("test".into(), "privateSubject".into()), now)?;
                let room =
                    state
                        .store
                        .enter("a", "request-a".into(), Action::Create(layout), now)?;
                let join = room["joinCode"].as_str().unwrap().to_owned();
                let watch = room["watchCode"].as_str().unwrap().to_owned();
                state
                    .store
                    .enter("b", "request-b".into(), Action::Join(join), now)?;
                state
                    .store
                    .enter("c", "request-c".into(), Action::Watch(watch), now)?;
                let party = state.parties.handle(
                    &mut state.store,
                    "a",
                    "createParty",
                    br#"{"requestId":"create"}"#,
                    now,
                )?;
                let request = json!({"requestId":"join","code":party["code"]}).to_string();
                state.parties.handle(
                    &mut state.store,
                    "b",
                    "joinParty",
                    request.as_bytes(),
                    now,
                )?;
                Ok([
                    login["session"].clone(),
                    code["loginCode"].clone(),
                    room["joinCode"].clone(),
                    room["watchCode"].clone(),
                    party["code"].clone(),
                ])
            })
            .await
            .unwrap();
        let token = values[0].as_str().unwrap();
        let delayed = left.for_session(token, "a", &Access::Primary);
        // Read the actual row sent to PostgreSQL. Fail without printing any secret.
        let raw = right
            .run(async |tx| {
                let row = tx
                    .query_one(
                        "SELECT payload FROM public.egs_lobby_registry WHERE namespace=$1",
                        &[&ns],
                    )
                    .await?;
                Ok(row.try_get::<_, Vec<u8>>(0)?)
            })
            .await
            .unwrap();
        let text = std::str::from_utf8(&raw)?;
        assert!(!text.contains("privateSubject"));
        for value in &values {
            assert!(!text.contains(value.as_str().unwrap()));
        }
        right
            .transition(Auth::Session(token), true, |state, now| {
                state.store.login("a", Access::Configured, now);
                Ok(())
            })
            .await
            .unwrap();
        assert_eq!(
            delayed
                .write_save(None, "a", 0, 0, Some(Default::default()))
                .await
                .err(),
            Some(Status::UNAUTHORIZED)
        );
        assert_eq!(left.read(None, "a", 0).await.unwrap()["version"], "0");

        // Age the complete registry, then observe the compacted on-disk image
        // after startup without waiting for real 1-hour room lifetimes.
        left.transition(Auth::Public, true, |state, now| {
            state.expire(now + 3601);
            state.store.login("a", Access::Primary, 1);
            state
                .store
                .enter("a", "expired".into(), Action::Create(layout), 1)?;
            state
                .logins
                .issue(&Identity::new("test".into(), "privateSubject".into()), 1)?;
            state.parties.handle(
                &mut state.store,
                "a",
                "createParty",
                br#"{"requestId":"old"}"#,
                1,
            )?;
            Ok(())
        })
        .await
        .unwrap();
        let mut next = Saves::connect(&url, &ns).await?;
        next.enable_shared(key.clone(), &initial).await?;
        let disk=next.run(async |tx|{
            let row=tx.query_one("UPDATE public.egs_lobby_registry SET signature=decode(repeat('00',32),'hex')
                    WHERE namespace=$1 RETURNING payload",&[&ns]).await?;
            Ok(serde_json::from_slice::<Value>(row.try_get(0)?)?)
        }).await.unwrap();
        for (section, key) in [
            ("store", "sessions"),
            ("store", "rooms"),
            ("store", "receipts"),
            ("parties", "parties"),
            ("parties", "receipts"),
            ("logins", "pending"),
        ] {
            assert_eq!(disk[section][key], json!({}));
        }
        assert_eq!(
            right.transition(Auth::Public, true, |_, _| Ok(())).await,
            Err(UNAVAILABLE)
        );
        assert!(left.enable_shared(key, &initial).await.is_err());
        next.run(async |tx| {
            tx.execute(
                "DELETE FROM public.egs_lobby_registry WHERE namespace=$1",
                &[&ns],
            )
            .await?;
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(
            next.transition(Auth::Public, false, |_, _| Ok(())).await,
            Err(UNAVAILABLE)
        );
        Ok(())
    }
}
