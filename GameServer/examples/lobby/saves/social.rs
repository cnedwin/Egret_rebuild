// SPDX-License-Identifier: Apache-2.0
//! Optional social actions for the EGS lobby. All identities are scoped to a game.
//! The session selects the actor. Only targets can be named in the request body.
use super::valid_id;
use crate::seats::provided;
use axum::http::StatusCode as Status;
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use tokio_postgres::{Row, Transaction};

pub(crate) use crate::services::SOCIAL as ACTIONS;

// One ordering for joins, chat and cursors lets a new membership exclude earlier history.
pub(super) const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS public.egs_live_targets (
    namespace text COLLATE "C" NOT NULL,
    player text COLLATE "C" NOT NULL,
    signal text COLLATE "C" NOT NULL UNIQUE,
    PRIMARY KEY (namespace, player)
);
CREATE SEQUENCE IF NOT EXISTS public.egs_social_id;
CREATE TABLE IF NOT EXISTS public.egs_contacts (
    namespace text COLLATE "C" NOT NULL,
    player text COLLATE "C" NOT NULL,
    peer text COLLATE "C" NOT NULL CHECK (peer <> player),
    state text NOT NULL CHECK (state IN ('pending','received','friend','blocked')),
    id bigint NOT NULL DEFAULT nextval('public.egs_social_id'),
    PRIMARY KEY (namespace,player,peer)
);
CREATE TABLE IF NOT EXISTS public.egs_guilds (
    namespace text COLLATE "C" NOT NULL,
    id bigint NOT NULL DEFAULT nextval('public.egs_social_id'),
    owner text COLLATE "C" NOT NULL,
    name text NOT NULL CHECK (octet_length(name) BETWEEN 1 AND 48),
    request_id text COLLATE "C" NOT NULL,
    closed boolean NOT NULL DEFAULT false,
    PRIMARY KEY (namespace,id),
    UNIQUE (namespace,owner,request_id)
);
CREATE TABLE IF NOT EXISTS public.egs_members (
    namespace text COLLATE "C" NOT NULL,
    guild bigint NOT NULL,
    player text COLLATE "C" NOT NULL,
    id bigint NOT NULL DEFAULT nextval('public.egs_social_id'),
    removed boolean NOT NULL DEFAULT false,
    PRIMARY KEY (namespace,guild,player),
    FOREIGN KEY (namespace,guild) REFERENCES public.egs_guilds
);
CREATE INDEX IF NOT EXISTS egs_members_by_player ON public.egs_members(namespace,player,id);
CREATE TABLE IF NOT EXISTS public.egs_chat (
    namespace text COLLATE "C" NOT NULL,
    id bigint NOT NULL DEFAULT nextval('public.egs_social_id'),
    sender text COLLATE "C" NOT NULL,
    request_id text COLLATE "C" NOT NULL,
    recipient text COLLATE "C",
    guild bigint,
    body text NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 160),
    CHECK ((recipient IS NULL) <> (guild IS NULL)),
    PRIMARY KEY (namespace,id),
    FOREIGN KEY (namespace,guild) REFERENCES public.egs_guilds,
    UNIQUE (namespace,sender,request_id)
);
CREATE INDEX IF NOT EXISTS egs_chat_direct ON public.egs_chat(namespace,sender,recipient,id);
CREATE INDEX IF NOT EXISTS egs_chat_guild ON public.egs_chat(namespace,guild,id);
CREATE TABLE IF NOT EXISTS public.egs_inbox (
    namespace text COLLATE "C" NOT NULL,
    id bigint NOT NULL DEFAULT nextval('public.egs_social_id'),
    recipient text COLLATE "C" NOT NULL,
    sender text COLLATE "C" NOT NULL,
    kind text NOT NULL,
    guild bigint,
    message bigint,
    PRIMARY KEY (namespace,recipient,id),
    FOREIGN KEY (namespace,message) REFERENCES public.egs_chat ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS egs_inbox_message ON public.egs_inbox(namespace,message);
CREATE TABLE IF NOT EXISTS public.egs_social_budget (
    namespace text COLLATE "C" NOT NULL,
    player text COLLATE "C" NOT NULL,
    minute bigint NOT NULL,
    used integer NOT NULL,
    PRIMARY KEY (namespace,player)
);
"#;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Peer {
    player_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Guild {
    guild_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Remove {
    guild_id: String,
    player_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Create {
    name: String,
    request_id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Send {
    #[serde(default, deserialize_with = "provided")]
    player_id: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    guild_id: Option<String>,
    request_id: String,
    text: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Page {
    #[serde(default, deserialize_with = "provided")]
    player_id: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    guild_id: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    before: Option<String>,
    #[serde(default, deserialize_with = "provided")]
    limit: Option<u8>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Read {
    id: String,
}

enum Failure {
    Reject(Status),
    Database(tokio_postgres::Error),
}

impl From<tokio_postgres::Error> for Failure {
    fn from(error: tokio_postgres::Error) -> Self {
        Self::Database(error)
    }
}

type Result<T> = std::result::Result<T, Failure>;
const BAD: Failure = Failure::Reject(Status::BAD_REQUEST);
const DENIED: Failure = Failure::Reject(Status::FORBIDDEN);
const CONFLICT: Failure = Failure::Reject(Status::CONFLICT);
const FULL: Failure = Failure::Reject(Status::TOO_MANY_REQUESTS);

fn parse<T: DeserializeOwned>(body: &[u8]) -> Result<T> {
    if body.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(BAD);
    }
    serde_json::from_slice(body).map_err(|_| BAD)
}

fn id(raw: &str) -> Result<i64> {
    raw.parse::<i64>()
        .ok()
        .filter(|n| *n > 0 && n.to_string() == raw)
        .ok_or(BAD)
}

fn valid_text(text: &str, bytes: usize) -> bool {
    text.len() <= bytes && !text.trim().is_empty() && !text.chars().any(char::is_control)
}

fn page(rows: Vec<Row>, limit: usize) -> Result<Value> {
    let more = rows.len() > limit;
    let items = rows
        .into_iter()
        .take(limit)
        .map(|row| row.try_get::<_, Value>(0))
        .collect::<std::result::Result<Vec<_>, _>>()?;
    let next = if more {
        items.last().and_then(|item| item.get("id"))
    } else {
        None
    };
    Ok(json!({"items":items,"next":next}))
}

struct Social<'a, 'db> {
    tx: &'a Transaction<'db>,
    ns: &'a str,
    me: &'a str,
    active: &'a (dyn Fn(&str) -> bool + Sync),
}

pub(super) async fn handle(
    tx: &Transaction<'_>,
    namespace: &str,
    player: &str,
    action: &str,
    body: &[u8],
    active: &(dyn Fn(&str) -> bool + Sync),
) -> anyhow::Result<std::result::Result<Value, Status>> {
    // Independent lobby processes must agree on the order of joins, blocks and sends.
    // This small account registry allows one writer per game and concurrent readers.
    let lock = match action {
        "friends" | "guilds" | "guildMembers" | "messages" | "inbox" => {
            "SELECT pg_advisory_xact_lock_shared(1701278324, hashtext($1))"
        }
        _ => "SELECT pg_advisory_xact_lock(1701278324, hashtext($1))",
    };
    tx.query_one(lock, &[&namespace]).await?;
    let social = Social {
        tx,
        ns: namespace,
        me: player,
        active,
    };
    match social.dispatch(action, body).await {
        Ok(json) => Ok(Ok(json)),
        Err(Failure::Reject(status)) => Ok(Err(status)),
        Err(Failure::Database(error)) => Err(error.into()),
    }
}

impl Social<'_, '_> {
    async fn dispatch(&self, action: &str, body: &[u8]) -> Result<Value> {
        match action {
            "friends" | "guilds" | "guildMembers" | "messages" | "inbox" => {
                return self.list(action, parse(body)?).await;
            }
            "createGuild" => return self.create(parse(body)?).await,
            "joinGuild" | "leaveGuild" => {
                let guild = id(&parse::<Guild>(body)?.guild_id)?;
                if action == "joinGuild" {
                    self.join(guild).await?
                } else {
                    self.leave(guild, self.me).await?
                }
            }
            "removeGuildMember" => {
                let removal = parse::<Remove>(body)?;
                if !valid_id(&removal.player_id) || removal.player_id == self.me {
                    return Err(BAD);
                }
                self.leave(id(&removal.guild_id)?, &removal.player_id)
                    .await?;
            }
            "sendMessage" => return self.send(parse(body)?).await,
            "readNotification" => {
                let notice = id(&parse::<Read>(body)?.id)?;
                let removed = self
                    .tx
                    .execute(
                        "DELETE FROM public.egs_inbox WHERE namespace = $1 AND recipient = $2
                        AND id = $3",
                        &[&self.ns, &self.me, &notice],
                    )
                    .await?;
                if removed != 0 {
                    self.notify(None, None, None).await?;
                }
            }
            "friendRequest" | "friendAccept" | "friendRemove" | "blockPlayer" | "unblockPlayer" => {
                self.contact(action, &parse::<Peer>(body)?.player_id)
                    .await?;
            }
            _ => return Err(BAD),
        }
        Ok(json!({"ok":true}))
    }

    async fn charge(&self) -> Result<()> {
        if self.tx.execute("INSERT INTO public.egs_social_budget AS budget(namespace, player, minute, used)
            VALUES($1, $2, floor(extract(epoch FROM clock_timestamp())/60)::bigint, 1)
            ON CONFLICT(namespace, player) DO UPDATE
            SET minute = excluded.minute, used = CASE WHEN budget.minute = excluded.minute THEN budget.used+1 ELSE 1 END
            WHERE budget.minute <> excluded.minute OR budget.used < 30", &[&self.ns, &self.me]).await? == 0 {
            return Err(FULL);
        }
        Ok(())
    }

    fn peer(&self, other: &str) -> Result<()> {
        if !valid_id(other) || other == self.me {
            return Err(BAD);
        }
        if !(self.active)(other) {
            return Err(DENIED);
        }
        Ok(())
    }

    async fn blocked(&self, other: &str) -> Result<bool> {
        Ok(self
            .tx
            .query_opt(
                "SELECT 1 FROM public.egs_contacts WHERE namespace = $1 AND state = 'blocked'
                AND ((player = $2 AND peer = $3) OR (player = $3 AND peer = $2)) LIMIT 1",
                &[&self.ns, &self.me, &other],
            )
            .await?
            .is_some())
    }

    // The author can leave while a reader still sees their earlier messages.
    // Only a current reader can gain or lose that history. A reciprocal block
    // keeps it hidden regardless of the author's own block list.
    async fn visibility(&self, other: &str, linked: bool) -> Result<()> {
        let affected = linked
            || self
                .tx
                .query_opt(
                    "SELECT 1 FROM public.egs_members reader
                    JOIN public.egs_chat m USING (namespace, guild)
                    WHERE reader.namespace = $1 AND reader.player = $3 AND NOT reader.removed
                    AND m.sender = $2 AND m.id > reader.id
                    AND NOT EXISTS (SELECT 1 FROM public.egs_contacts c WHERE c.namespace = $1
                        AND c.player = $3 AND c.peer = $2 AND c.state = 'blocked') LIMIT 1",
                    &[&self.ns, &self.me, &other],
                )
                .await?
                .is_some();
        self.notify(affected.then_some(other), None, None).await
    }

    async fn contact(&self, action: &str, other: &str) -> Result<()> {
        let (tx, ns, me) = (self.tx, self.ns, self.me);
        if !valid_id(other) || other == me {
            return Err(BAD);
        }
        if action == "unblockPlayer" {
            let removed = tx.execute(
                "DELETE FROM public.egs_contacts WHERE namespace = $1 AND player = $2 AND peer = $3
                AND state = 'blocked'",
                &[&ns, &me, &other],
            )
            .await?;
            if removed != 0 {
                self.visibility(other, false).await?;
            }
            return Ok(());
        }
        if action == "friendRemove" || action == "blockPlayer" {
            if action == "blockPlayer" {
                self.peer(other)?
            }
            let changed = tx
                .execute(
                    "DELETE FROM public.egs_contacts WHERE namespace = $1 AND state <> 'blocked'
                AND ((player = $2 AND peer = $3) OR (player = $3 AND peer = $2))",
                    &[&ns, &me, &other],
                )
                .await?;
            let notices = tx
                .execute(
                    "DELETE FROM public.egs_inbox WHERE namespace = $1 AND (guild IS NULL OR $4)
                AND ((sender = $2 AND recipient = $3) OR (sender = $3 AND recipient = $2))",
                    &[&ns, &me, &other, &(action == "blockPlayer")],
                )
                .await?;
            let mut blocked = false;
            if action == "blockPlayer" {
                blocked = tx
                    .execute(
                        "INSERT INTO public.egs_contacts(namespace, player, peer, state)
                    VALUES ($1, $2, $3, 'blocked') ON CONFLICT DO NOTHING",
                        &[&ns, &me, &other],
                    )
                    .await?
                    != 0;
            }
            if changed != 0 || blocked || notices != 0 {
                self.visibility(other, changed != 0 || notices != 0).await?;
            }
            return Ok(());
        }
        self.peer(other)?;
        if self.blocked(other).await? {
            return Err(DENIED);
        }
        let state = tx
            .query_opt(
                "SELECT state FROM public.egs_contacts
                WHERE namespace = $1 AND player = $2 AND peer = $3",
                &[&ns, &me, &other],
            )
            .await?
            .map(|row| row.try_get::<_, String>(0))
            .transpose()?;
        match (action, state.as_deref()) {
            ("friendRequest", None) => {
                self.charge().await?;
                tx.execute(
                    "INSERT INTO public.egs_contacts(namespace, player, peer, state)
                    VALUES($1, $2, $3, 'pending'), ($1, $3, $2, 'received')",
                    &[&ns, &me, &other],
                )
                .await?;
            }
            ("friendAccept", Some("received")) => {
                tx.execute(
                    "UPDATE public.egs_contacts SET state = 'friend'
                    WHERE namespace = $1 AND ((player = $2 AND peer = $3) OR (player = $3
                    AND peer = $2))",
                    &[&ns, &me, &other],
                )
                .await?;
                tx.execute(
                    "DELETE FROM public.egs_inbox WHERE namespace = $1 AND sender = $3
                    AND recipient = $2 AND kind = 'friendRequest'",
                    &[&ns, &me, &other],
                )
                .await?;
            }
            ("friendRequest", Some("pending")) | (_, Some("friend")) => return Ok(()),
            _ => return Err(CONFLICT),
        }
        tx.execute("INSERT INTO public.egs_inbox(namespace, recipient, sender, kind) VALUES($1, $3, $2, $4)", &[&ns, &me, &other, &action]).await?;
        self.notify(Some(other), None, None).await
    }

    async fn capacity(&self) -> Result<()> {
        let row = self
            .tx
            .query_one(
                "SELECT count(*) FROM public.egs_members
            WHERE namespace = $1 AND player = $2 AND NOT removed",
                &[&self.ns, &self.me],
            )
            .await?;
        if row.try_get::<_, i64>(0)? >= 8 {
            return Err(FULL);
        }
        Ok(())
    }

    async fn create(&self, create: Create) -> Result<Value> {
        let (tx, ns, me) = (self.tx, self.ns, self.me);
        if !valid_text(&create.name, 48) || !valid_id(&create.request_id) {
            return Err(BAD);
        }
        if let Some(row) = tx
            .query_opt(
                "SELECT id, name, closed FROM public.egs_guilds
            WHERE namespace = $1 AND owner = $2 AND request_id = $3",
                &[&ns, &me, &create.request_id],
            )
            .await?
        {
            if row.try_get::<_, bool>(2)? || row.try_get::<_, &str>(1)? != create.name {
                return Err(CONFLICT);
            }
            return Ok(json!({"guildId":row.try_get::<_,i64>(0)?.to_string()}));
        }
        self.capacity().await?;
        self.charge().await?;
        let guild: i64 = tx
            .query_one(
                "INSERT INTO public.egs_guilds(namespace, owner, name, request_id)
                VALUES($1, $2, $3, $4) RETURNING id",
                &[&ns, &me, &create.name, &create.request_id],
            )
            .await?
            .try_get(0)?;
        tx.execute(
            "INSERT INTO public.egs_members(namespace, player, guild) VALUES($1, $2, $3)",
            &[&ns, &me, &guild],
        )
        .await?;
        self.notify(None, None, None).await?;
        Ok(json!({"guildId":guild.to_string()}))
    }

    async fn owner(&self, guild: i64) -> Result<String> {
        Ok(self
            .tx
            .query_opt("SELECT owner FROM public.egs_guilds WHERE namespace = $1 AND id = $2 AND NOT closed", &[&self.ns, &guild])
            .await?
            .ok_or(DENIED)?
            .try_get(0)?)
    }
    async fn member(&self, guild: i64) -> Result<i64> {
        Ok(self
            .tx
            .query_opt(
                "SELECT id FROM public.egs_members WHERE namespace = $1 AND player = $2
                AND guild = $3 AND NOT removed",
                &[&self.ns, &self.me, &guild],
            )
            .await?
            .ok_or(DENIED)?
            .try_get(0)?)
    }
    async fn count(&self, guild: i64) -> Result<i64> {
        Ok(self
            .tx
            .query_one(
                "SELECT count(*) FROM public.egs_members
                WHERE namespace = $1 AND guild = $2 AND NOT removed",
                &[&self.ns, &guild],
            )
            .await?
            .try_get(0)?)
    }

    async fn join(&self, guild: i64) -> Result<()> {
        let (tx, ns, me) = (self.tx, self.ns, self.me);
        if let Some(row) = tx
            .query_opt(
                "SELECT removed FROM public.egs_members
            WHERE namespace = $1 AND player = $2 AND guild = $3",
                &[&ns, &me, &guild],
            )
            .await?
        {
            return if row.try_get::<_, bool>(0)? {
                Err(DENIED)
            } else {
                Ok(())
            };
        }
        let owner = self.owner(guild).await?;
        if !(self.active)(&owner) || self.blocked(&owner).await? {
            return Err(DENIED);
        }
        self.capacity().await?;
        if self.count(guild).await? >= 32 {
            return Err(FULL);
        }
        tx.execute(
            "INSERT INTO public.egs_members(namespace, player, guild) VALUES($1, $2, $3)",
            &[&ns, &me, &guild],
        )
        .await?;
        self.notify(None, Some(guild), None).await
    }

    async fn leave(&self, guild: i64, player: &str) -> Result<()> {
        let (tx, ns, me) = (self.tx, self.ns, self.me);
        let owner = self.owner(guild).await?;
        if player != me {
            if owner != me {
                return Err(DENIED);
            }
            if tx
                .execute(
                    "UPDATE public.egs_members SET removed = true
                WHERE namespace = $1 AND player = $2 AND guild = $3 AND NOT removed",
                    &[&ns, &player, &guild],
                )
                .await?
                == 0
            {
                return Err(CONFLICT);
            }
        } else {
            self.member(guild).await?;
            if owner == me {
                if self.count(guild).await? > 1 {
                    return Err(CONFLICT);
                }
                tx.execute(
                    "UPDATE public.egs_guilds SET closed = true
                    WHERE namespace = $1 AND id = $2",
                    &[&ns, &guild],
                )
                .await?;
            }
            tx.execute("DELETE FROM public.egs_members WHERE namespace = $1 AND player = $2 AND guild = $3", &[&ns, &me, &guild]).await?;
        }
        tx.execute(
            "DELETE FROM public.egs_inbox WHERE namespace = $1 AND recipient = $2 AND guild = $3",
            &[&ns, &player, &guild],
        )
        .await?;
        if player != me && !self.blocked(player).await? {
            tx.execute(
                "INSERT INTO public.egs_inbox(namespace, recipient, sender, kind, guild)
                VALUES($1, $2, $3, 'guildRemove', $4)",
                &[&ns, &player, &me, &guild],
            )
            .await?;
        }
        self.notify(Some(player), Some(guild), None).await
    }

    async fn channel(&self, peer: Option<&str>, guild: Option<&str>) -> Result<Option<i64>> {
        match (peer, guild) {
            (Some(other), None) => {
                self.peer(other)?;
                if self
                    .tx
                    .query_opt(
                        "SELECT 1 FROM public.egs_contacts WHERE namespace = $1 AND player = $2
                        AND peer = $3 AND state = 'friend'",
                        &[&self.ns, &self.me, &other],
                    )
                    .await?
                    .is_none()
                {
                    return Err(DENIED);
                }
                Ok(None)
            }
            (None, Some(raw)) => Ok(Some(id(raw)?)),
            _ => Err(BAD),
        }
    }

    async fn send(&self, input: Send) -> Result<Value> {
        let (tx, ns, me) = (self.tx, self.ns, self.me);
        let Send {
            player_id: peer,
            guild_id,
            request_id,
            text,
        } = input;
        if !valid_id(&request_id) || !valid_text(&text, 160) {
            return Err(BAD);
        }
        let guild = self.channel(peer.as_deref(), guild_id.as_deref()).await?;
        if let Some(guild) = guild {
            self.member(guild).await?;
        }
        if let Some(row) = tx
            .query_opt(
                "SELECT id, recipient, guild, body FROM public.egs_chat
            WHERE namespace = $1 AND sender = $2 AND request_id = $3",
                &[&ns, &me, &request_id],
            )
            .await?
        {
            if row.try_get::<_, Option<String>>(1)? != peer
                || row.try_get::<_, Option<i64>>(2)? != guild
                || row.try_get::<_, &str>(3)? != text
            {
                return Err(CONFLICT);
            }
            return Ok(json!({"id":row.try_get::<_,i64>(0)?.to_string()}));
        }
        self.charge().await?;
        let message: i64 = tx
            .query_one(
                "INSERT INTO public.egs_chat(namespace, sender, recipient, guild, request_id, body)
                VALUES($1, $2, $3, $4, $5, $6) RETURNING id",
                &[&ns, &me, &peer, &guild, &request_id, &text],
            )
            .await?
            .try_get(0)?;
        if let Some(guild) = guild {
            tx.execute("INSERT INTO public.egs_inbox(namespace, recipient, sender, kind, guild, message) SELECT $1, m.player, $2, 'guildMessage', $3, $4
                FROM public.egs_members m WHERE m.namespace = $1 AND m.guild = $3 AND NOT m.removed
                AND m.player <> $2 AND NOT EXISTS ( SELECT 1
                FROM public.egs_contacts c WHERE c.namespace = $1 AND c.state = 'blocked'
                AND ((c.player = $2 AND c.peer = m.player) OR (c.player = m.player
                AND c.peer = $2)))", &[&ns, &me, &guild, &message]).await?;
        } else {
            tx.execute(
                "INSERT INTO public.egs_inbox(namespace, recipient, sender, kind, message)
                VALUES($1, $3, $2, 'message', $4)",
                &[&ns, &me, &peer, &message],
            )
            .await?;
        }
        // Retention spans all channels. A different audience can lose an old
        // message, even if they already acknowledged its inbox item. Match the
        // same current friendship, join boundary and blocks as messages().
        tx.query(
            "WITH expired AS (
                DELETE FROM public.egs_chat WHERE namespace = $1 AND sender = $2 AND id <= (
                    SELECT id FROM public.egs_chat WHERE namespace = $1 AND sender = $2
                    ORDER BY id DESC OFFSET 1024 LIMIT 1)
                RETURNING id, recipient, guild
            )
            SELECT pg_notify('egs_social_v1', t.signal) FROM public.egs_live_targets t
            WHERE t.namespace = $1 AND t.player <> $2 AND EXISTS (
                SELECT 1 FROM expired e WHERE
                    (e.recipient = t.player AND EXISTS (
                        SELECT 1 FROM public.egs_contacts c WHERE c.namespace = $1
                        AND c.player = t.player AND c.peer = $2 AND c.state = 'friend'))
                    OR (EXISTS (
                        SELECT 1 FROM public.egs_members m WHERE m.namespace = $1
                        AND m.guild = e.guild AND m.player = t.player AND NOT m.removed AND m.id < e.id)
                    AND NOT EXISTS (
                        SELECT 1 FROM public.egs_contacts c WHERE c.namespace = $1 AND c.state = 'blocked'
                        AND ((c.player = $2 AND c.peer = t.player) OR (c.player = t.player AND c.peer = $2))))
            )",
            &[&ns, &me],
        )
        .await?;
        self.notify(None, None, Some(message)).await?;
        Ok(json!({"id":message.to_string()}))
    }

    async fn list(&self, action: &str, input: Page) -> Result<Value> {
        let (tx, ns, me) = (self.tx, self.ns, self.me);
        let Page {
            player_id: peer,
            guild_id,
            before,
            limit,
        } = input;
        let before = before.as_deref().map(id).transpose()?.unwrap_or(i64::MAX);
        let limit = limit.unwrap_or(20);
        if !(1..=50).contains(&limit) {
            return Err(BAD);
        }
        let fetch = i64::from(limit) + 1;
        if action != "messages"
            && (peer.is_some() || (action != "guildMembers" && guild_id.is_some()))
        {
            return Err(BAD);
        }
        let rows = match action {
            "friends" => tx.query("SELECT jsonb_build_object('id', id::text, 'playerId', peer, 'state', state)
                FROM public.egs_contacts WHERE namespace = $1 AND player = $2 AND id < $3
                ORDER BY id DESC LIMIT $4", &[&ns, &me, &before, &fetch]).await?,
            "guilds" => tx.query("SELECT jsonb_build_object('id', m.id::text, 'guildId', g.id::text,
                   'name', g.name, 'ownerId', g.owner)
                FROM public.egs_members m JOIN public.egs_guilds g ON g.id = m.guild
                AND g.namespace = m.namespace WHERE m.namespace = $1 AND m.player = $2
                AND NOT m.removed AND m.id < $3 ORDER BY m.id DESC LIMIT $4", &[&ns, &me, &before, &fetch]).await?,
            "guildMembers" => {
                let guild = id(guild_id.as_deref().ok_or(BAD)?)?;
                self.member(guild).await?;
                tx.query("SELECT jsonb_build_object('id', id::text, 'playerId', player)
                    FROM public.egs_members WHERE namespace = $1 AND guild = $2 AND NOT removed
                    AND id < $3 ORDER BY id DESC LIMIT $4", &[&ns, &guild, &before, &fetch]).await?
            }
            "messages" => match self.channel(peer.as_deref(), guild_id.as_deref()).await? {
                Some(guild) => {
                    let joined = self.member(guild).await?;
                    tx.query("SELECT jsonb_build_object('id', m.id::text, 'senderId', m.sender, 'text', m.body)
                        FROM public.egs_chat m WHERE m.namespace = $1 AND m.guild = $2 AND m.id < $3
                        AND m.id > $4 AND NOT EXISTS ( SELECT 1
                        FROM public.egs_contacts c WHERE c.namespace = $1 AND c.state = 'blocked'
                        AND ((c.player = $5 AND c.peer = m.sender) OR (c.player = m.sender
                        AND c.peer = $5))) ORDER BY m.id DESC LIMIT $6", &[&ns, &guild, &before, &joined, &me, &fetch])
                        .await?
                }
                None => tx.query("SELECT jsonb_build_object('id', id::text, 'senderId', sender, 'text', body)
                    FROM public.egs_chat WHERE namespace = $1 AND ((sender = $2 AND recipient = $3)
                    OR (sender = $3 AND recipient = $2)) AND id < $4
                    ORDER BY id DESC LIMIT $5", &[&ns, &me, &peer, &before, &fetch]).await?,
            },
            "inbox" => tx.query("SELECT jsonb_strip_nulls(jsonb_build_object('id', id::text, 'senderId', sender,
                   'kind', kind, 'messageId', message::text, 'guildId', guild::text))
                FROM public.egs_inbox WHERE namespace = $1 AND recipient = $2 AND id < $3
                ORDER BY id DESC LIMIT $4", &[&ns, &me, &before, &fetch]).await?,
            _ => return Err(BAD),
        };
        page(rows, usize::from(limit))
    }
}

// PostgreSQL delivers notifications only on commit. The payload is a random
// routing value, never an account ID, namespace, session or message. Offline
// players need no subscription row until their first authenticated socket.
impl super::Saves {
    pub fn listener_config(&self) -> tokio_postgres::Config {
        self.config.clone()
    }

    pub async fn live_route(&self, player: &str) -> std::result::Result<String, Status> {
        self.run(async |client| {
            let key = format!("{:032x}", rand::random::<u128>());
            client
                .execute(
                    "INSERT INTO public.egs_live_targets(namespace, player, signal)
                 VALUES ($1, $2, $3) ON CONFLICT (namespace, player) DO NOTHING",
                    &[&self.namespace, &player, &key],
                )
                .await?;
            let row = client
                .query_one(
                    "SELECT signal FROM public.egs_live_targets WHERE namespace=$1 AND player=$2",
                    &[&self.namespace, &player],
                )
                .await?;
            Ok(row.try_get(0)?)
        })
        .await
    }
}

impl Social<'_, '_> {
    async fn notify(
        &self,
        other: Option<&str>,
        guild: Option<i64>,
        message: Option<i64>,
    ) -> Result<()> {
        // Chat fan-out follows the inbox insert, including its membership and
        // block filters. Roster changes go to members and the affected player.
        self.tx
            .query(
                "SELECT pg_notify('egs_social_v1', t.signal)
             FROM public.egs_live_targets t WHERE t.namespace=$1 AND (
                t.player=$2 OR t.player=$3 OR
                EXISTS (SELECT 1 FROM public.egs_members m WHERE m.namespace=$1
                        AND m.guild=$4 AND m.player=t.player AND NOT m.removed) OR
                EXISTS (SELECT 1 FROM public.egs_inbox i WHERE i.namespace=$1
                        AND i.message=$5 AND i.recipient=t.player))",
                &[&self.ns, &self.me, &other, &guild, &message],
            )
            .await?;
        Ok(())
    }
}
