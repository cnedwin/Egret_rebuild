// SPDX-License-Identifier: Apache-2.0
use crate::{
    egs::Egs,
    state::{Action, Store},
};
use anyhow::{Context, Result, ensure};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Path, Request, State},
    http::{HeaderValue, StatusCode as Status, header},
    response::Response,
    routing::post,
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    env,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    net::TcpListener,
    sync::{Mutex, Semaphore},
    time::timeout,
};

// Replace this interface with the application's verified account provider.
// Never take the player ID from a request body or an invitation.
trait IdentityProvider: Send + Sync {
    fn verify(&self, proof: &str) -> Option<&str>;
}

struct Accounts(HashMap<String, String>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Account {
    player_id: String,
    credential: String,
}

impl Accounts {
    fn load(admin: &str) -> Result<Self> {
        let accounts: Vec<Account> = serde_json::from_str(&env::var("EGS_LOBBY_IDENTITIES")?)
            .map_err(|_| anyhow::anyhow!("Invalid lobby account configuration"))?;
        ensure!(
            (1..=128).contains(&accounts.len()),
            "Expected 1 to 128 accounts"
        );
        let mut ids = HashMap::new();
        for Account {
            player_id,
            credential,
        } in accounts
        {
            ensure!(
                (1..=64).contains(&player_id.len())
                    && player_id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                    && credential.len() == 64
                    && credential.bytes().all(|b| b.is_ascii_hexdigit())
                    && credential != admin
                    && player_id != admin
                    && player_id != credential
                    && !ids.contains_key(&player_id)
                    && !ids.values().any(|id| id == &player_id || id == &credential)
                    && ids.insert(credential, player_id).is_none(),
                "Invalid or duplicate lobby account"
            );
        }
        Ok(Self(ids))
    }
}

impl IdentityProvider for Accounts {
    fn verify(&self, proof: &str) -> Option<&str> {
        self.0.get(proof).map(String::as_str)
    }
}

struct Lobby {
    accounts: Box<dyn IdentityProvider>,
    store: Mutex<Store>,
    egs: Egs,
    calls: Semaphore,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Empty {}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Intent {
    request_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Invitation {
    request_id: String,
    code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Room {
    room_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Query {
    room_id: String,
    match_id: String,
}

fn parse<T: DeserializeOwned>(bytes: &[u8]) -> Result<T, Status> {
    if bytes.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(Status::BAD_REQUEST);
    }
    serde_json::from_slice(bytes).map_err(|_| Status::BAD_REQUEST)
}

fn seconds() -> Result<u64, Status> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| Status::SERVICE_UNAVAILABLE)?
        .as_secs())
}

// A concurrent login retires the previous session, including calls which
// were awaiting an upstream response. Never hold the store lock over I/O.
async fn confirm<'a>(
    lobby: &'a Lobby,
    token: &str,
    room: &str,
) -> Result<tokio::sync::MutexGuard<'a, Store>, Status> {
    let mut store = lobby.store.lock().await;
    let now = seconds()?;
    store.expire(now);
    let player = store.player(token, now)?;
    store.seat(&player, room)?;
    Ok(store)
}

async fn route(
    State(lobby): State<Arc<Lobby>>,
    Path(action): Path<String>,
    request: Request,
) -> Result<Json<Value>, Status> {
    if request.uri().query().is_some() {
        return Err(Status::BAD_REQUEST);
    }
    let (head, body) = request.into_parts();
    let mut headers = head.headers.get_all(header::AUTHORIZATION).iter();
    let proof = headers
        .next()
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|key| {
            matches!(key.len(), 32 | 64)
                && key.bytes().all(|b| b.is_ascii_hexdigit())
                && headers.next().is_none()
        })
        .ok_or(Status::UNAUTHORIZED)?;
    let bytes = timeout(Duration::from_secs(3), to_bytes(body, 512))
        .await
        .map_err(|_| Status::REQUEST_TIMEOUT)?
        .map_err(|_| Status::PAYLOAD_TOO_LARGE)?;
    let mut store = lobby.store.lock().await;
    let now = seconds()?;
    store.expire(now);
    if action == "login" {
        parse::<Empty>(&bytes)?;
        let player = lobby.accounts.verify(proof).ok_or(Status::UNAUTHORIZED)?;
        return Ok(Json(store.login(player, now)));
    }
    let player = store.player(proof, now)?;
    let value = match action.as_str() {
        "create" | "match" => {
            let req: Intent = parse(&bytes)?;
            let op = if action == "create" {
                Action::Create
            } else {
                Action::Match
            };
            store.enter(&player, req.request_id, op, now)?
        }
        "join" | "watch" => {
            let req: Invitation = parse(&bytes)?;
            let op = if action == "join" {
                Action::Join(req.code)
            } else {
                Action::Watch(req.code)
            };
            store.enter(&player, req.request_id, op, now)?
        }
        "cancel" => store.cancel(&player, &parse::<Room>(&bytes)?.room_id, now)?,
        "grant" => {
            let id = parse::<Room>(&bytes)?.room_id;
            let seat = store.seat(&player, &id)?;
            drop(store);
            let _slot = lobby
                .calls
                .try_acquire()
                .map_err(|_| Status::TOO_MANY_REQUESTS)?;
            let grant = lobby
                .egs
                .grant(&id, seat)
                .await
                .map_err(|_| Status::BAD_GATEWAY)?;
            drop(confirm(&lobby, proof, &id).await?);
            grant
        }
        "result" => {
            let Query {
                room_id: id,
                match_id,
            } = parse(&bytes)?;
            store.seat(&player, &id)?;
            if let Some(final_view) = store.result(&id, &match_id)? {
                return Ok(Json(final_view));
            }
            drop(store);
            let _slot = lobby
                .calls
                .try_acquire()
                .map_err(|_| Status::TOO_MANY_REQUESTS)?;
            let result = timeout(Duration::from_secs(4), lobby.egs.result(&id))
                .await
                .map_err(|_| Status::GATEWAY_TIMEOUT)?
                .map_err(|_| Status::BAD_GATEWAY)?;
            if result["matchId"] != match_id {
                return Err(Status::CONFLICT);
            }
            confirm(&lobby, proof, &id).await?.finish(&id, result)?
        }
        _ => return Err(Status::NOT_FOUND),
    };
    Ok(Json(value))
}

async fn no_store(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

pub async fn run() -> Result<()> {
    let admin = env::var("EGS_ADMIN_KEY")?;
    let accounts = Box::new(Accounts::load(&admin)?);
    let egs = Egs::new(env::var("EGS_PORT")?.parse()?, admin)?;
    let port = env::var("EGS_LOBBY_PORT")
        .unwrap_or_else(|_| "0".into())
        .parse::<u16>()?;
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port))
        .await
        .context("Lobby bind")?;
    let app = Router::new()
        .route("/lobby/{action}", post(route))
        .layer(axum::middleware::map_response(no_store))
        .with_state(Arc::new(Lobby {
            accounts,
            egs,
            store: Mutex::default(),
            calls: Semaphore::new(16),
        }));
    println!("{}", json!({"port":listener.local_addr()?.port()}));
    axum::serve(listener, app).await?;
    Ok(())
}
