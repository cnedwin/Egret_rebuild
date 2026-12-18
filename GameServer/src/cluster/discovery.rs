// SPDX-License-Identifier: Apache-2.0
//! Optional, expiring loopback registrations. Room leases remain the routing authority.
use super::*;

pub struct Registration {
    pub owner: String,
    pub port: u16,
    pub expires: i64,
    pub tag: Vec<u8>,
}

impl Cluster {
    pub fn process(&self) -> &str {
        &self.node
    }

    pub async fn prepare_nodes(&self) -> Result<()> {
        use tokio_postgres::config::Host;
        ensure!(
            matches!(self.config.get_hosts(), [Host::Tcp(host)] if host == "127.0.0.1")
                && self.config.get_hostaddrs().is_empty(),
            "Local discovery requires PostgreSQL on 127.0.0.1"
        );
        self.run(Lane::Maintenance, async |client| {
            let tx = client.transaction().await?;
            tx.batch_execute(
                "SELECT pg_advisory_xact_lock(1701278323, 2);
                CREATE TABLE IF NOT EXISTS public.egs_local_nodes (
                    owner varchar(97) PRIMARY KEY,
                    game varchar(64) NOT NULL,
                    port integer NOT NULL CHECK(port BETWEEN 1 AND 65535),
                    expires bigint NOT NULL,
                    tag bytea NOT NULL CHECK(octet_length(tag) = 32)
                )",
            )
            .await?;
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    pub async fn heartbeat(
        &self,
        game: &str,
        port: u16,
        expires: i64,
        tag: &[u8],
    ) -> Result<Vec<Registration>> {
        self.run(Lane::Maintenance, async |client| {
            let tx = client.transaction().await?;
            tx.execute("DELETE FROM public.egs_local_nodes WHERE expires <= floor(extract(epoch FROM clock_timestamp()))::bigint", &[]).await?;
            tx.execute("INSERT INTO public.egs_local_nodes(owner,game,port,expires,tag)
                VALUES($1,$2,$3,$4,$5)
                ON CONFLICT(owner) DO UPDATE SET game=EXCLUDED.game, port=EXCLUDED.port,
                    expires=EXCLUDED.expires, tag=EXCLUDED.tag",
                &[&self.node,&game,&i32::from(port),&expires,&tag]).await?;
            let rows = tx.query("SELECT owner, port, expires, tag FROM public.egs_local_nodes
                WHERE game=$1 AND owner<>$2 ORDER BY owner LIMIT 256", &[&game,&self.node]).await?;
            tx.commit().await?;
            rows.into_iter().map(|row| Ok(Registration {
                owner: row.try_get(0)?,
                port: u16::try_from(row.try_get::<_,i32>(1)?)?,
                expires: row.try_get(2)?,
                tag: row.try_get(3)?,
            })).collect()
        }).await
    }
}
