// SPDX-License-Identifier: Apache-2.0
//! One outstanding invitation per account. The link row also serializes issue,
//! claim and revocation across independent lobbies sharing this database.
use super::{Saves, valid_id};
use axum::http::StatusCode as Status;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn token() -> String {
    let [high, low]: [u128; 2] = rand::random();
    format!("{high:032x}{low:032x}")
}

fn hex(value: &str, size: usize) -> bool {
    value.len() == size
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn digest(kind: &[u8], token: &str) -> Vec<u8> {
    Sha256::new()
        .chain_update(kind)
        .chain_update(token.as_bytes())
        .finalize()
        .to_vec()
}

impl Saves {
    pub async fn prepare_devices(&self) -> Result<(), Status> {
        self.run(async |client| {
            let tx = client.transaction().await?;
            tx.batch_execute(
                "SELECT pg_advisory_xact_lock(1701278323, 3);
                 CREATE TABLE IF NOT EXISTS public.egs_lobby_links (
                    namespace text COLLATE \"C\" NOT NULL,
                    player_id text COLLATE \"C\" NOT NULL,
                    code_hash bytea CHECK (octet_length(code_hash) = 32),
                    expires_at timestamptz,
                    CHECK ((code_hash IS NULL) = (expires_at IS NULL)),
                    PRIMARY KEY (namespace, player_id),
                    UNIQUE (namespace, code_hash)
                 );
                 CREATE TABLE IF NOT EXISTS public.egs_lobby_devices (
                    namespace text COLLATE \"C\" NOT NULL,
                    player_id text COLLATE \"C\" NOT NULL,
                    slot smallint NOT NULL CHECK (slot BETWEEN 1 AND 7),
                    device_id text COLLATE \"C\" NOT NULL CHECK (device_id ~ '^[0-9a-f]{32}$'),
                    credential_hash bytea NOT NULL CHECK (octet_length(credential_hash) = 32),
                    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
                    PRIMARY KEY (namespace, player_id, slot),
                    UNIQUE (namespace, device_id),
                    UNIQUE (namespace, credential_hash),
                    FOREIGN KEY (namespace, player_id) REFERENCES public.egs_lobby_links
                 );",
            )
            .await?;
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    pub async fn issue_link(&self, player: &str) -> Result<Value, Status> {
        if !valid_id(player) {
            return Err(Status::BAD_REQUEST);
        }
        let code = token();
        let hash = digest(b"egs-link:", &code);
        let expires = self
            .run(async |client| {
                let tx = client.transaction().await?;
                tx.execute(
                    "INSERT INTO public.egs_lobby_links (namespace, player_id)
                 VALUES ($1, $2) ON CONFLICT (namespace, player_id) DO NOTHING",
                    &[&self.namespace, &player],
                )
                .await?;
                tx.query_one(
                    "SELECT 1 FROM public.egs_lobby_links
                 WHERE namespace=$1 AND player_id=$2 FOR UPDATE",
                    &[&self.namespace, &player],
                )
                .await?;
                // Inspect the quota in a new statement after acquiring the account lock.
                let row = tx
                    .query_opt(
                        "UPDATE public.egs_lobby_links
                 SET code_hash=$3, expires_at=clock_timestamp()+interval '120 seconds'
                 WHERE namespace=$1 AND player_id=$2 AND
                    (SELECT count(*) FROM public.egs_lobby_devices
                     WHERE namespace=$1 AND player_id=$2) < 7
                 RETURNING floor(extract(epoch FROM expires_at))::bigint",
                        &[&self.namespace, &player, &hash],
                    )
                    .await?;
                tx.commit().await?;
                Ok(row.map(|row| row.try_get::<_, i64>(0)).transpose()?)
            })
            .await?
            .ok_or(Status::TOO_MANY_REQUESTS)?;
        Ok(json!({"linkCode":code,"expiresAt":expires}))
    }

    #[cfg(test)]
    async fn claim_link(&self, code: &str) -> Result<Value, Status> {
        self.claim_for(code, |player| player == "player").await
    }

    pub async fn claim_for(
        &self,
        code: &str,
        active: impl Fn(&str) -> bool,
    ) -> Result<Value, Status> {
        if !hex(code, 64) {
            return Err(Status::UNAUTHORIZED);
        }
        let hash = digest(b"egs-link:", code);
        let credential = token();
        let proof = digest(b"egs-device:", &credential);
        let id = format!("{:032x}", rand::random::<u128>());
        let status = self
            .run(async |client| {
                let tx = client.transaction().await?;
                let row = tx
                    .query_opt(
                        "SELECT player_id FROM public.egs_lobby_links
                 WHERE namespace=$1 AND code_hash=$2 FOR UPDATE",
                        &[&self.namespace, &hash],
                    )
                    .await?;
                let Some(row) = row else {
                    tx.rollback().await?;
                    return Ok(Status::UNAUTHORIZED);
                };
                let player: &str = row.try_get(0)?;
                if !active(player) {
                    tx.rollback().await?;
                    return Ok(Status::UNAUTHORIZED);
                }
                // Recheck the database clock after lock waits. A failed insert also
                // rolls back consumption. No raw credential is sent to PostgreSQL.
                let used = tx
                    .execute(
                        "UPDATE public.egs_lobby_links SET code_hash=NULL, expires_at=NULL
                 WHERE namespace=$1 AND player_id=$2 AND expires_at>clock_timestamp()",
                        &[&self.namespace, &player],
                    )
                    .await?;
                if used != 1 {
                    tx.rollback().await?;
                    return Ok(Status::UNAUTHORIZED);
                }
                let inserted = tx
                    .execute(
                        "INSERT INTO public.egs_lobby_devices
                    (namespace, player_id, slot, device_id, credential_hash)
                 SELECT $1, $2, n::smallint, $3, $4 FROM generate_series(1,7) AS slots(n)
                 WHERE NOT EXISTS (SELECT 1 FROM public.egs_lobby_devices
                    WHERE namespace=$1 AND player_id=$2 AND slot=n)
                 LIMIT 1",
                        &[&self.namespace, &player, &id, &proof],
                    )
                    .await?;
                if inserted != 1 {
                    tx.rollback().await?;
                    return Ok(Status::TOO_MANY_REQUESTS);
                }
                tx.commit().await?;
                Ok(Status::OK)
            })
            .await?;
        if status != Status::OK {
            return Err(status);
        }
        Ok(json!({"deviceId":id,"credential":credential}))
    }

    pub async fn identify_device(&self, credential: &str) -> Result<(String, String), Status> {
        if !hex(credential, 64) {
            return Err(Status::UNAUTHORIZED);
        }
        let proof = digest(b"egs-device:", credential);
        self.run(async |client| {
            let row = client
                .query_opt(
                    "SELECT player_id, device_id FROM public.egs_lobby_devices
                 WHERE namespace=$1 AND credential_hash=$2",
                    &[&self.namespace, &proof],
                )
                .await?;
            match row {
                Some(row) => Ok(Some((row.try_get(0)?, row.try_get(1)?))),
                None => Ok(None),
            }
        })
        .await?
        .ok_or(Status::UNAUTHORIZED)
    }

    pub async fn devices(&self, player: &str) -> Result<Value, Status> {
        if !valid_id(player) {
            return Err(Status::BAD_REQUEST);
        }
        self.run(async |client| {
            let rows = client
                .query(
                    "SELECT device_id, floor(extract(epoch FROM created_at))::bigint
                 FROM public.egs_lobby_devices WHERE namespace=$1 AND player_id=$2
                 ORDER BY created_at, device_id",
                    &[&self.namespace, &player],
                )
                .await?;
            let mut devices = Vec::with_capacity(rows.len());
            for row in rows {
                let id: &str = row.try_get(0)?;
                let created: i64 = row.try_get(1)?;
                devices.push(json!({"deviceId":id,"createdAt":created}));
            }
            Ok(json!({"devices":devices}))
        })
        .await
    }

    pub async fn revoke_device(&self, player: &str, id: &str) -> Result<(), Status> {
        if !valid_id(player) || !hex(id, 32) {
            return Err(Status::BAD_REQUEST);
        }
        self.run(async |client| {
            let tx = client.transaction().await?;
            let locked = tx
                .query_opt(
                    "SELECT 1 FROM public.egs_lobby_links
                 WHERE namespace=$1 AND player_id=$2 FOR UPDATE",
                    &[&self.namespace, &player],
                )
                .await?;
            if locked.is_some()
                && tx
                    .execute(
                        "DELETE FROM public.egs_lobby_devices
                 WHERE namespace=$1 AND player_id=$2 AND device_id=$3",
                        &[&self.namespace, &player, &id],
                    )
                    .await?
                    == 1
            {
                // A replayed or foreign revocation cannot erase a newer invitation.
                tx.execute(
                    "UPDATE public.egs_lobby_links SET code_hash=NULL, expires_at=NULL
                     WHERE namespace=$1 AND player_id=$2",
                    &[&self.namespace, &player],
                )
                .await?;
            }
            tx.commit().await?;
            Ok(())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn invitation(saves: &Saves) -> String {
        let reply = saves.issue_link("player").await.unwrap();
        let code = reply["linkCode"].as_str().unwrap();
        assert!(hex(code, 64) && reply["expiresAt"].is_i64());
        code.into()
    }

    #[tokio::test]
    #[ignore = "requires EGS_TEST_DATABASE_URL"]
    async fn transfers_are_private_single_use_and_bounded() -> anyhow::Result<()> {
        let url = std::env::var("EGS_TEST_DATABASE_URL")?;
        let scope = format!("test-{:032x}", rand::random::<u128>());
        let a = Saves::connect(&url, &scope).await?;
        let b = Saves::connect(&url, &scope).await?;
        let other = Saves::connect(&url, &format!("{scope}-other")).await?;
        tokio::try_join!(a.prepare_devices(), b.prepare_devices()).unwrap();
        let old = invitation(&a).await;
        let code = invitation(&b).await;
        assert_eq!(a.claim_link(&old).await.err(), Some(Status::UNAUTHORIZED));
        assert_eq!(
            other.claim_link(&code).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        let pair = tokio::join!(a.claim_link(&code), b.claim_link(&code));
        let reply = match pair {
            (Ok(value), Err(Status::UNAUTHORIZED)) | (Err(Status::UNAUTHORIZED), Ok(value)) => {
                value
            }
            _ => panic!("Expected exactly one admission"),
        };
        assert_eq!(a.claim_link(&code).await.err(), Some(Status::UNAUTHORIZED));
        let id = reply["deviceId"].as_str().unwrap();
        let proof = reply["credential"].as_str().unwrap();
        assert!(hex(id, 32) && hex(proof, 64) && proof != code);
        assert_eq!(
            b.identify_device(proof).await,
            Ok(("player".into(), id.into()))
        );
        for invalid in [&a, &other] {
            assert_eq!(
                invalid.identify_device(&code).await.err(),
                Some(Status::UNAUTHORIZED)
            );
        }
        assert_eq!(
            other.identify_device(proof).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        let list = b.devices("player").await.unwrap();
        let rows = list["devices"].as_array().unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].as_object().unwrap().len(), 2);
        assert!(rows[0]["deviceId"] == id && rows[0]["createdAt"].is_i64());

        let expired = invitation(&a).await;
        a.run(async |client| {
            client
                .execute(
                    "UPDATE public.egs_lobby_links SET expires_at=clock_timestamp()
                 WHERE namespace=$1",
                    &[&scope],
                )
                .await?;
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(
            b.claim_link(&expired).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        let cancelled = invitation(&b).await;
        a.revoke_device("player", id).await.unwrap();
        assert_eq!(
            b.claim_link(&cancelled).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        assert_eq!(
            b.identify_device(proof).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        // Bypass the HTTP pre-check to simulate a request delayed until after revocation.
        let saved = a
            .write("player", 0, 0, Some(Default::default()))
            .await
            .unwrap();
        assert_eq!(
            b.read(Some(id), "player", 0).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        assert_eq!(
            b.write_save(Some(id), "player", 0, 1, None).await.err(),
            Some(Status::UNAUTHORIZED)
        );
        assert_eq!(b.read(None, "player", 0).await.unwrap(), saved);
        let pending = invitation(&a).await;
        b.revoke_device("player", id).await.unwrap();
        b.claim_link(&pending).await.unwrap();
        for _ in 1..7 {
            b.claim_link(&invitation(&a).await).await.unwrap();
        }
        assert_eq!(
            a.issue_link("player").await.err(),
            Some(Status::TOO_MANY_REQUESTS)
        );
        let full = a.devices("player").await.unwrap();
        assert_eq!(full["devices"].as_array().unwrap().len(), 7);
        let removed = full["devices"][0]["deviceId"].as_str().unwrap();
        a.revoke_device("player", removed).await.unwrap();
        b.claim_link(&invitation(&a).await).await.unwrap();
        a.run(async |client| {
            client
                .execute(
                    "DELETE FROM public.egs_lobby_saves WHERE namespace=$1",
                    &[&scope],
                )
                .await?;
            client
                .execute(
                    "DELETE FROM public.egs_lobby_devices WHERE namespace=$1",
                    &[&scope],
                )
                .await?;
            client
                .execute(
                    "DELETE FROM public.egs_lobby_links WHERE namespace=$1",
                    &[&scope],
                )
                .await?;
            Ok(())
        })
        .await
        .unwrap();
        Ok(())
    }
}
