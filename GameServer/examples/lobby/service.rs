// SPDX-License-Identifier: Apache-2.0
use crate::{
    egs::Egs,
    identity::Logins,
    parties::{self, Parties},
    saves::Saves,
    seats::{Layout, Request as RoomRequest, provided},
    state::{Access, Action, Store},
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
    collections::{HashMap, HashSet},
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
    fn verify(&self, proof: &str) -> Option<(String, Access)>;
    fn active(&self, player: &str) -> bool;
}

struct Accounts {
    proofs: HashMap<String, (String, Access)>,
    players: HashSet<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Account {
    player_id: String,
    credential: String,
    #[serde(default)]
    device_credentials: Vec<String>,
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
        let mut players = HashSet::new();
        for Account {
            player_id,
            credential,
            device_credentials,
        } in accounts
        {
            ensure!(
                (1..=64).contains(&player_id.len())
                    && player_id
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                    && player_id != admin
                    && device_credentials.len() <= 7
                    && !ids.contains_key(&player_id)
                    && players.insert(player_id.clone()),
                "Invalid or duplicate lobby account"
            );
            for (i, proof) in std::iter::once(credential)
                .chain(device_credentials)
                .enumerate()
            {
                let access = if i == 0 {
                    Access::Primary
                } else {
                    Access::Configured
                };
                ensure!(
                    proof.len() == 64
                        && proof.bytes().all(|b| b.is_ascii_hexdigit())
                        && proof != admin
                        && !players.contains(&proof)
                        && ids.insert(proof, (player_id.clone(), access)).is_none(),
                    "Invalid or duplicate lobby credential"
                );
            }
        }
        Ok(Self {
            proofs: ids,
            players,
        })
    }
}

impl IdentityProvider for Accounts {
    fn verify(&self, proof: &str) -> Option<(String, Access)> {
        self.proofs.get(proof).cloned()
    }

    fn active(&self, player: &str) -> bool {
        self.players.contains(player)
    }
}

struct Lobby {
    accounts: Box<dyn IdentityProvider>,
    store: Mutex<Store>,
    logins: Mutex<Logins>,
    parties: Mutex<Parties>,
    saves: Option<Saves>,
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
    #[serde(default, deserialize_with = "provided")]
    room: Option<RoomRequest>,
}

impl Intent {
    fn resolve(&self, host: Option<Layout>) -> Result<Option<Layout>, Status> {
        let Some(request) = &self.room else {
            return Ok(host);
        };
        request.validate(host.ok_or(Status::BAD_REQUEST)?).map(Some)
    }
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

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ReadSave {
    slot: u8,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WriteSave {
    slot: u8,
    version: String,
    // Required even on deletion. Omitting data must never erase a save.
    data: Value,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RevokeDevice {
    device_id: String,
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

// A linked session contains an ID, never a reusable device credential. Recheck
// the shared registry on every request and after upstream room operations.
async fn active(lobby: &Lobby, player: &str, access: &Access) -> Result<(), Status> {
    if let Access::Device(id) = access {
        lobby
            .saves
            .as_ref()
            .ok_or(Status::UNAUTHORIZED)?
            .check_device(player, id)
            .await?;
    }
    Ok(())
}

async fn authorized<'a>(
    lobby: &'a Lobby,
    token: &str,
) -> Result<tokio::sync::MutexGuard<'a, Store>, Status> {
    let (player, access) = lobby.store.lock().await.identity(token, seconds()?)?;
    active(lobby, &player, &access).await?;
    let store = lobby.store.lock().await;
    if store.player(token, seconds()?)? != player {
        return Err(Status::UNAUTHORIZED);
    }
    Ok(store)
}

// A concurrent login retires the previous session, including calls which
// were awaiting an upstream response. Never hold the store lock over I/O.
async fn confirm<'a>(
    lobby: &'a Lobby,
    token: &str,
    room: &str,
) -> Result<tokio::sync::MutexGuard<'a, Store>, Status> {
    let mut store = authorized(lobby, token).await?;
    let now = seconds()?;
    store.expire(now);
    let player = store.player(token, now)?;
    store.seat(&player, room)?;
    Ok(store)
}

// Session rotation and saves for one player are ordered without blocking other accounts
// on PostgreSQL. Recheck the token after waiting, before starting any database operation.
async fn account(
    lobby: &Lobby,
    action: &str,
    proof: &str,
    bytes: &[u8],
) -> Result<Json<Value>, Status> {
    if action == "claimDevice" {
        parse::<Empty>(bytes)?;
        let saves = lobby.saves.as_ref().ok_or(Status::NOT_FOUND)?;
        return saves
            .claim_for(proof, |player| lobby.accounts.active(player))
            .await
            .map(Json);
    }
    let (player, access) = if action == "claimLogin" {
        parse::<Empty>(bytes)?;
        let player = lobby.logins.lock().await.claim(proof, seconds()?)?;
        if !lobby.accounts.active(&player) {
            return Err(Status::UNAUTHORIZED);
        }
        (player, Access::Configured)
    } else if action == "login" {
        parse::<Empty>(bytes)?;
        if let Some(identity) = lobby.accounts.verify(proof) {
            identity
        } else {
            let saves = lobby.saves.as_ref().ok_or(Status::UNAUTHORIZED)?;
            let (player, id) = saves.identify_device(proof).await?;
            if !lobby.accounts.active(&player) {
                return Err(Status::UNAUTHORIZED);
            }
            (player, Access::Device(id))
        }
    } else {
        lobby.store.lock().await.identity(proof, seconds()?)?
    };
    let gate = lobby.store.lock().await.gate(&player);
    let _turn = timeout(Duration::from_secs(3), gate.lock())
        .await
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    active(lobby, &player, &access).await?;
    let mut store = lobby.store.lock().await;
    let now = seconds()?;
    store.expire(now);
    if matches!(action, "login" | "claimLogin") {
        return Ok(Json(store.login(&player, access, now)));
    }
    if store.player(proof, now)? != player {
        return Err(Status::UNAUTHORIZED);
    }
    if action == "logout" {
        parse::<Empty>(bytes)?;
        store.logout(proof);
        return Ok(Json(json!({"ok":true})));
    }
    drop(store);
    let saves = lobby.saves.as_ref().ok_or(Status::NOT_FOUND)?;
    if matches!(action, "linkDevice" | "devices" | "revokeDevice") {
        if access != Access::Primary {
            return Err(Status::FORBIDDEN);
        }
        if action == "revokeDevice" {
            let revoke: RevokeDevice = parse(bytes)?;
            saves.revoke_device(&player, &revoke.device_id).await?;
            return Ok(Json(json!({"ok":true})));
        }
        parse::<Empty>(bytes)?;
        return if action == "linkDevice" {
            saves.issue_link(&player).await.map(Json)
        } else {
            saves.devices(&player).await.map(Json)
        };
    }
    let device = match &access {
        Access::Device(id) => Some(id.as_str()),
        _ => None,
    };
    if Saves::player_action(action) {
        return saves
            .service(Some((&player, device)), action, bytes, &|id| {
                lobby.accounts.active(id)
            })
            .await
            .map(Json);
    }
    if action == "readSave" {
        let ReadSave { slot } = parse(bytes)?;
        return saves.read(device, &player, slot).await.map(Json);
    }
    let WriteSave {
        slot,
        version,
        data,
    } = parse(bytes)?;
    let expected = version.parse::<i64>().map_err(|_| Status::BAD_REQUEST)?;
    if expected < 0 || expected.to_string() != version {
        return Err(Status::BAD_REQUEST);
    }
    let value = match data {
        Value::Null => None,
        Value::Object(map) => Some(map),
        _ => return Err(Status::BAD_REQUEST),
    };
    saves
        .write_save(device, &player, slot, expected, value)
        .await
        .map(Json)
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
    let admin = action == "issueLogin" || Saves::admin_action(&action);
    let mut headers = head.headers.get_all(header::AUTHORIZATION).iter();
    let proof = headers
        .next()
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|key| {
            headers.next().is_none()
                && if admin {
                    lobby.egs.is_admin(key)
                } else {
                    matches!(key.len(), 32 | 64) && key.bytes().all(|b| b.is_ascii_hexdigit())
                }
        })
        .ok_or(Status::UNAUTHORIZED)?;
    let limit = if action == "writeSave" {
        16 * 1024
    } else {
        512
    };
    let bytes = timeout(Duration::from_secs(3), to_bytes(body, limit))
        .await
        .map_err(|_| Status::REQUEST_TIMEOUT)?
        .map_err(|_| Status::PAYLOAD_TOO_LARGE)?;
    if admin {
        if action == "issueLogin" {
            let identity = parse(&bytes)?;
            return lobby
                .logins
                .lock()
                .await
                .issue(&identity, seconds()?)
                .map(Json);
        }
        return lobby
            .saves
            .as_ref()
            .ok_or(Status::NOT_FOUND)?
            .service(None, &action, &bytes, &|id| lobby.accounts.active(id))
            .await
            .map(Json);
    }
    if Saves::player_action(&action)
        || matches!(
            action.as_str(),
            "login"
                | "claimLogin"
                | "logout"
                | "readSave"
                | "writeSave"
                | "linkDevice"
                | "claimDevice"
                | "devices"
                | "revokeDevice"
        )
    {
        return account(&lobby, &action, proof, &bytes).await;
    }
    let mut store = authorized(&lobby, proof).await?;
    let now = seconds()?;
    store.expire(now);
    let player = store.player(proof, now)?;
    if parties::ACTIONS.contains(&action.as_str()) {
        return lobby
            .parties
            .lock()
            .await
            .handle(&mut store, &player, &action, &bytes, now)
            .map(Json);
    }
    let value = match action.as_str() {
        "create" | "match" => {
            let req: Intent = parse(&bytes)?;
            let layout = req.resolve(lobby.egs.layout())?;
            let op = if action == "create" {
                Action::Create(layout)
            } else {
                Action::Match(layout)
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
            let (seat, layout) = store.seat(&player, &id)?;
            drop(store);
            let _slot = lobby
                .calls
                .try_acquire()
                .map_err(|_| Status::TOO_MANY_REQUESTS)?;
            let grant = lobby
                .egs
                .grant(&id, seat, layout)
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
            let (_, layout) = store.seat(&player, &id)?;
            if let Some(final_view) = store.result(&id, &match_id)? {
                return Ok(Json(final_view));
            }
            drop(store);
            let _slot = lobby
                .calls
                .try_acquire()
                .map_err(|_| Status::TOO_MANY_REQUESTS)?;
            let result = timeout(Duration::from_secs(4), lobby.egs.result(&id, layout))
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
    let logins = Logins::load(|id| accounts.active(id))?;
    let mut egs = Egs::new(env::var("EGS_PORT")?.parse()?, admin)?;
    if let Some(count) = env::var_os("EGS_LOBBY_PLAYERS") {
        egs.verify_layout(count.to_str().context("Invalid lobby size")?.parse()?)
            .await?;
    }
    let saves = match (
        env::var("EGS_LOBBY_DATABASE_URL"),
        env::var("EGS_LOBBY_NAMESPACE"),
    ) {
        (Err(env::VarError::NotPresent), Err(env::VarError::NotPresent)) => None,
        (Ok(url), Ok(namespace)) => Some(Saves::connect(&url, &namespace).await?),
        _ => anyhow::bail!("Set both lobby database URL and namespace, or omit both"),
    };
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
            parties: Mutex::new(Parties::new(egs.layout())),
            logins: Mutex::new(logins),
            accounts,
            saves,
            egs,
            store: Mutex::default(),
            calls: Semaphore::new(16),
        }));
    println!("{}", json!({"port":listener.local_addr()?.port()}));
    axum::serve(listener, app).await?;
    Ok(())
}
