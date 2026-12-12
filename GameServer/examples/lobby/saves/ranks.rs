// SPDX-License-Identifier: Apache-2.0
//! EGS season records. A season row serializes admissions, scoring and closure.
//! Every operation runs inside the lobby's existing authenticated transaction.
use super::valid_id;
use anyhow::Result;
use axum::http::StatusCode as Status;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio_postgres::Transaction;

pub(crate) use crate::services::COMPETITION as ACTIONS;
pub(crate) use crate::services::COMPETITION_ADMIN as ADMIN_ACTIONS;

pub(super) const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS public.egs_rank_seasons (
  namespace text COLLATE "C" NOT NULL,
  board text COLLATE "C" NOT NULL,
  season text COLLATE "C" NOT NULL,
  rules jsonb NOT NULL,
  sealed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (namespace, board, season)
);
CREATE TABLE IF NOT EXISTS public.egs_rank_members (
  namespace text COLLATE "C" NOT NULL,
  board text COLLATE "C" NOT NULL,
  season text COLLATE "C" NOT NULL,
  player text COLLATE "C" NOT NULL,
  points bigint,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 10000),
  CHECK ((attempts = 0) = (points IS NULL)),
  PRIMARY KEY (namespace, board, season, player),
  FOREIGN KEY (namespace, board, season) REFERENCES public.egs_rank_seasons
);
CREATE INDEX IF NOT EXISTS egs_rank_order ON public.egs_rank_members
  (namespace, board, season, points DESC, player) WHERE points IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.egs_rank_receipts (
  namespace text COLLATE "C" NOT NULL,
  board text COLLATE "C" NOT NULL,
  season text COLLATE "C" NOT NULL,
  player text COLLATE "C" NOT NULL,
  event_id text COLLATE "C" NOT NULL,
  submitted bigint NOT NULL,
  points bigint NOT NULL,
  attempts integer NOT NULL,
  PRIMARY KEY (namespace, board, season, player, event_id),
  FOREIGN KEY (namespace, board, season, player) REFERENCES public.egs_rank_members
);
"#;

type Reply = Result<Result<Value, Status>>;
const LIMIT: i64 = 10_000;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Tournament {
    join_from: i64,
    join_until: i64,
    capacity: i64,
    max_attempts: i32,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Season {
    board_id: String,
    season_id: String,
    starts_at: i64,
    ends_at: i64,
    operator: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    tournament: Option<Tournament>,
}

impl Season {
    fn valid(&self) -> bool {
        valid_id(&self.board_id)
            && valid_id(&self.season_id)
            && matches!(self.operator.as_str(), "best" | "sum")
            && self.starts_at >= 0
            && self.starts_at < self.ends_at
            && self.ends_at <= 253_402_300_799
            && self.tournament.as_ref().is_none_or(|t| {
                t.join_from >= 0
                    && t.join_from < t.join_until
                    && t.join_until <= self.ends_at
                    && (1..=LIMIT).contains(&t.capacity)
                    && (1..=10_000).contains(&t.max_attempts)
            })
    }

    fn view(&self, closed: bool, participants: i64) -> Value {
        json!({"boardId":self.board_id,"seasonId":self.season_id,
            "startsAt":self.starts_at,"endsAt":self.ends_at,"operator":self.operator,
            "tournament":self.tournament,"closed":closed,"participants":participants})
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Key {
    board_id: String,
    season_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Score {
    board_id: String,
    season_id: String,
    player_id: String,
    event_id: String,
    score: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Page {
    board_id: String,
    #[serde(default)]
    season_id: String,
    #[serde(default)]
    offset: i64,
    #[serde(default = "page_size")]
    limit: i64,
}

fn page_size() -> i64 {
    20
}

enum Request {
    Create(Season),
    Record(Score),
    Close(Key),
    Join(Key),
    Read(Page),
    List(Page),
}

impl Request {
    fn parse(action: &str, body: &[u8]) -> Option<Self> {
        // Serde also accepts positional arrays for structs. Require objects,
        // then decode the original bytes to reject duplicate fields.
        if body.len() > 1024 {
            return None;
        }
        let shape: Value = serde_json::from_slice(body).ok()?;
        let fields = shape.as_object()?;
        if fields.get("tournament").is_some_and(|t| !t.is_object()) {
            return None;
        }
        let req = match action {
            "createSeason" => Self::Create(serde_json::from_slice(body).ok()?),
            "recordScore" => Self::Record(serde_json::from_slice(body).ok()?),
            "closeSeason" => Self::Close(serde_json::from_slice(body).ok()?),
            "joinTournament" => Self::Join(serde_json::from_slice(body).ok()?),
            "leaderboard" => Self::Read(serde_json::from_slice(body).ok()?),
            "seasons" if !fields.contains_key("seasonId") => {
                Self::List(serde_json::from_slice(body).ok()?)
            }
            _ => return None,
        };
        let (board, season) = req.key();
        if !valid_id(board) || (!matches!(req, Self::List(_)) && !valid_id(season)) {
            return None;
        }
        match &req {
            Self::Create(s) if !s.valid() => None,
            Self::Record(s)
                if !valid_id(&s.player_id)
                    || !valid_id(&s.event_id)
                    || !(0..=1_000_000_000).contains(&s.score) =>
            {
                None
            }
            Self::List(p) | Self::Read(p)
                if !(0..LIMIT).contains(&p.offset) || !(1..=50).contains(&p.limit) =>
            {
                None
            }
            _ => Some(req),
        }
    }

    fn key(&self) -> (&str, &str) {
        match self {
            Self::Create(s) => (&s.board_id, &s.season_id),
            Self::Record(s) => (&s.board_id, &s.season_id),
            Self::Close(k) | Self::Join(k) => (&k.board_id, &k.season_id),
            Self::Read(p) | Self::List(p) => (&p.board_id, &p.season_id),
        }
    }
}

async fn create(tx: &Transaction<'_>, ns: &str, s: &Season) -> Reply {
    // Bound the catalog even if separate lobbies create different seasons concurrently.
    let board = &s.board_id;
    let id = &s.season_id;
    tx.query_one(
        "SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))",
        &[&ns, board],
    )
    .await?;
    let rules = serde_json::to_value(s)?;
    let old = tx
        .query_opt(
            "SELECT rules FROM public.egs_rank_seasons
        WHERE namespace=$1 AND board=$2 AND season=$3",
            &[&ns, board, id],
        )
        .await?;
    if let Some(row) = old {
        if row.try_get::<_, Value>(0)? != rules {
            return Ok(Err(Status::CONFLICT));
        }
    } else {
        let count = tx
            .execute(
                "INSERT INTO public.egs_rank_seasons(namespace,board,season,rules)
            SELECT $1,$2,$3,$4 WHERE
            (SELECT count(*) FROM public.egs_rank_seasons WHERE namespace=$1 AND board=$2)<$5",
                &[&ns, board, id, &rules, &LIMIT],
            )
            .await?;
        if count != 1 {
            return Ok(Err(Status::CONFLICT));
        }
    }
    Ok(Ok(json!({"boardId":board,"seasonId":id})))
}

async fn list(tx: &Transaction<'_>, ns: &str, p: &Page) -> Reply {
    // Count and page share one snapshot even when the requested page is empty.
    let rows = tx
        .query(
            "WITH catalog AS (
          SELECT season,rules,sealed FROM public.egs_rank_seasons WHERE namespace=$1 AND board=$2
        ), page AS (
          SELECT * FROM catalog ORDER BY (rules->>'startsAt')::bigint DESC,season LIMIT $3 OFFSET $4
        )
        SELECT total, page.rules, page.sealed,
          (SELECT count(*) FROM public.egs_rank_members m
           WHERE m.namespace=$1 AND m.board=$2 AND m.season=page.season),
          floor(extract(epoch FROM statement_timestamp()))::bigint
        FROM (SELECT count(*) AS total FROM catalog) totals LEFT JOIN page ON true
        ORDER BY (page.rules->>'startsAt')::bigint DESC, page.season",
            &[&ns, &p.board_id, &p.limit, &p.offset],
        )
        .await?;
    let total: i64 = rows[0].try_get(0)?;
    let mut seasons = Vec::new();
    for row in rows {
        if let Some(rules) = row.try_get::<_, Option<Value>>(1)? {
            let s: Season = serde_json::from_value(rules)?;
            seasons.push(s.view(
                row.try_get::<_, bool>(2)? || row.try_get::<_, i64>(4)? >= s.ends_at,
                row.try_get(3)?,
            ));
        }
    }
    Ok(Ok(json!({"seasons":seasons,"total":total})))
}

struct Snapshot {
    season: Season,
    closed: bool,
    now: i64,
    participants: i64,
}

impl Snapshot {
    async fn join(&self, tx: &Transaction<'_>, ns: &str, player: &str) -> Reply {
        let Some(t) = &self.season.tournament else {
            return Ok(Err(Status::CONFLICT));
        };
        let board = &self.season.board_id;
        let id = &self.season.season_id;
        let prior = tx
            .query_opt(
                "SELECT 1 FROM public.egs_rank_members
            WHERE namespace=$1 AND board=$2 AND season=$3 AND player=$4",
                &[&ns, board, id, &player],
            )
            .await?;
        if prior.is_none() {
            if self.closed
                || self.participants >= t.capacity
                || !(t.join_from..t.join_until).contains(&self.now)
            {
                return Ok(Err(Status::CONFLICT));
            }
            tx.execute(
                "INSERT INTO public.egs_rank_members(namespace,board,season,player)
                VALUES ($1,$2,$3,$4)",
                &[&ns, board, id, &player],
            )
            .await?;
        }
        Ok(Ok(json!({"boardId":board,"seasonId":id,"joined":true})))
    }

    async fn record(&self, tx: &Transaction<'_>, ns: &str, s: &Score, active: bool) -> Reply {
        let (board, id, player, event) = (&s.board_id, &s.season_id, &s.player_id, &s.event_id);
        let receipt = |score: i64, attempts: i32| {
            json!({"boardId":board,"seasonId":id,
            "playerId":player,"eventId":event,"score":score,"attempts":attempts})
        };
        // An uncertain commit can be retried after the deadline or after another
        // result. Preserve the original response, including the attempt count.
        if let Some(old) = tx
            .query_opt(
                "SELECT submitted,points,attempts FROM public.egs_rank_receipts
            WHERE namespace=$1 AND board=$2 AND season=$3 AND player=$4 AND event_id=$5",
                &[&ns, board, id, player, event],
            )
            .await?
        {
            if old.try_get::<_, i64>(0)? != s.score {
                return Ok(Err(Status::CONFLICT));
            }
            return Ok(Ok(receipt(old.try_get(1)?, old.try_get(2)?)));
        }
        if !active {
            return Ok(Err(Status::FORBIDDEN));
        }
        if self.closed || self.now < self.season.starts_at {
            return Ok(Err(Status::CONFLICT));
        }
        let member = tx
            .query_opt(
                "SELECT points,attempts FROM public.egs_rank_members
            WHERE namespace=$1 AND board=$2 AND season=$3 AND player=$4",
                &[&ns, board, id, player],
            )
            .await?;
        let (previous, used) = match member {
            Some(row) => (
                row.try_get::<_, Option<i64>>(0)?.unwrap_or(0),
                row.try_get::<_, i32>(1)?,
            ),
            None if self.season.tournament.is_some() || self.participants >= LIMIT => {
                return Ok(Err(Status::CONFLICT));
            }
            None => (0, 0),
        };
        let max = self
            .season
            .tournament
            .as_ref()
            .map_or(10_000, |t| t.max_attempts);
        if used >= max {
            return Ok(Err(Status::CONFLICT));
        }
        let attempts = used + 1;
        // The largest sum is 10,000 * 10^9 and is an exact JS integer.
        let points = if self.season.operator == "sum" {
            previous + s.score
        } else {
            previous.max(s.score)
        };
        tx.execute(
            "INSERT INTO public.egs_rank_members(namespace,board,season,player,points,attempts)
            VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (namespace,board,season,player)
            DO UPDATE SET points=$5,attempts=$6",
            &[&ns, board, id, player, &points, &attempts],
        )
        .await?;
        tx.execute("INSERT INTO public.egs_rank_receipts(namespace,board,season,player,event_id,submitted,points,attempts)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", &[&ns,board,id,player,event,&s.score,&points,&attempts]).await?;
        Ok(Ok(receipt(points, attempts)))
    }

    async fn read(&self, tx: &Transaction<'_>, ns: &str, player: &str, p: &Page) -> Reply {
        let counts = tx
            .query_one(
                "SELECT count(points),count(*) FILTER (WHERE player=$4)
            FROM public.egs_rank_members WHERE namespace=$1 AND board=$2 AND season=$3",
                &[&ns, &p.board_id, &p.season_id, &player],
            )
            .await?;
        let total: i64 = counts.try_get(0)?;
        let joined = self.season.tournament.is_some() && counts.try_get::<_, i64>(1)? == 1;
        let rows = tx.query("WITH standings AS (
            SELECT player,points,attempts,row_number() OVER (ORDER BY points DESC,player) AS place
            FROM public.egs_rank_members WHERE namespace=$1 AND board=$2 AND season=$3 AND points IS NOT NULL
        ) SELECT * FROM standings WHERE player=$4 OR (place>$5 AND place<=$6) ORDER BY place",
            &[&ns,&p.board_id,&p.season_id,&player,&p.offset,&(p.offset+p.limit)]).await?;
        let mut records = Vec::new();
        let mut mine = Value::Null;
        for row in rows {
            let owner: &str = row.try_get(0)?;
            let rank: i64 = row.try_get(3)?;
            let entry = json!({"playerId":owner,"score":row.try_get::<_,i64>(1)?,
                "attempts":row.try_get::<_,i32>(2)?,"rank":rank});
            if player == owner {
                mine = entry.clone();
            }
            if rank > p.offset && rank <= p.offset + p.limit {
                records.push(entry);
            }
        }
        Ok(Ok(
            json!({"season":self.season.view(self.closed,self.participants),
            "records":records,"mine":mine,"joined":joined,"total":total}),
        ))
    }
}

pub(super) async fn handle(
    tx: &Transaction<'_>,
    namespace: &str,
    player: Option<&str>,
    action: &str,
    body: &[u8],
    active: &(dyn Fn(&str) -> bool + Sync),
) -> Reply {
    if !valid_id(namespace) || player.is_some_and(|p| !valid_id(p)) {
        return Ok(Err(Status::BAD_REQUEST));
    }
    let routes = if player.is_some() {
        ACTIONS
    } else {
        ADMIN_ACTIONS
    };
    if !routes.contains(&action) {
        return Ok(Err(Status::FORBIDDEN));
    }
    let Some(req) = Request::parse(action, body) else {
        return Ok(Err(Status::BAD_REQUEST));
    };
    if !matches!(
        (&req, player),
        (
            Request::Create(_) | Request::Record(_) | Request::Close(_),
            None
        ) | (
            Request::Read(_) | Request::List(_) | Request::Join(_),
            Some(_)
        )
    ) {
        return Ok(Err(Status::FORBIDDEN));
    }
    let (board, id) = req.key();
    match &req {
        Request::Create(s) => return create(tx, namespace, s).await,
        Request::List(p) => return list(tx, namespace, p).await,
        _ => {}
    }
    let lock = if matches!(req, Request::Read(_)) {
        "SHARE"
    } else {
        "UPDATE"
    };
    let sql = format!(
        "SELECT rules,sealed FROM public.egs_rank_seasons
        WHERE namespace=$1 AND board=$2 AND season=$3 FOR {lock}"
    );
    let Some(row) = tx.query_opt(&sql, &[&namespace, &board, &id]).await? else {
        return Ok(Err(Status::NOT_FOUND));
    };
    if matches!(req, Request::Close(_)) {
        tx.execute(
            "UPDATE public.egs_rank_seasons SET sealed=true
            WHERE namespace=$1 AND board=$2 AND season=$3 AND NOT sealed",
            &[&namespace, &board, &id],
        )
        .await?;
        return Ok(Ok(json!({"boardId":board,"seasonId":id,"closed":true})));
    }
    // Read the authoritative time and occupancy after the lock, including a
    // commit by the writer we just waited for under READ COMMITTED.
    let stats = tx
        .query_one(
            "SELECT floor(extract(epoch FROM clock_timestamp()))::bigint,count(*)
        FROM public.egs_rank_members WHERE namespace=$1 AND board=$2 AND season=$3",
            &[&namespace, &board, &id],
        )
        .await?;
    let now: i64 = stats.try_get(0)?;
    let season: Season = serde_json::from_value(row.try_get(0)?)?;
    let closed = row.try_get::<_, bool>(1)? || now >= season.ends_at;
    let snapshot = Snapshot {
        season,
        closed,
        now,
        participants: stats.try_get(1)?,
    };
    match (&req, player) {
        (Request::Record(s), None) => {
            snapshot
                .record(tx, namespace, s, active(&s.player_id))
                .await
        }
        (Request::Join(_), Some(who)) => snapshot.join(tx, namespace, who).await,
        (Request::Read(p), Some(who)) => snapshot.read(tx, namespace, who, p).await,
        _ => Ok(Err(Status::FORBIDDEN)),
    }
}
