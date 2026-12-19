// SPDX-License-Identifier: Apache-2.0
#[cfg(feature = "apple-services")]
#[path = "apple_login.rs"]
mod apple_login;
#[path = "live.rs"]
mod live;
#[path = "oauth.rs"]
mod oauth;
#[cfg(feature = "apple-services")]
#[path = "storekit.rs"]
mod storekit;
use crate::{
    egs::Egs,
    identity::{Identity, Logins},
    limits::{Admission, limit},
    parties,
    registry::{Auth, Key, Registry},
    saves::Saves,
    seats::{Layout, Request as RoomRequest, full_round_limit, provided},
    state::{Access, Action},
};
use anyhow::{Context, Result, ensure};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Path, Request, State},
    http::{HeaderValue, StatusCode as Status, header},
    response::Response,
    routing::{get, post},
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    env,
    io::Read,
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
        let count = limit("EGS_LOBBY_MAX_ACCOUNTS", 128, 2048)?;
        // Large credential lists can exceed a platform's single-variable limit.
        // Accept only one source. Never print the path, its contents or a proof.
        let raw = match (
            env::var_os("EGS_LOBBY_IDENTITIES"),
            env::var_os("EGS_LOBBY_IDENTITIES_FILE"),
        ) {
            (Some(value), None) => value
                .into_string()
                .map_err(|_| anyhow::anyhow!("Invalid lobby identities"))?
                .into_bytes(),
            (None, Some(path)) => {
                let file = std::fs::File::open(path).context("Cannot open lobby identities")?;
                ensure!(
                    file.metadata()?.is_file(),
                    "Expected a regular identities file"
                );
                let mut bytes = Vec::new();
                file.take(2_097_153).read_to_end(&mut bytes)?;
                bytes
            }
            _ => anyhow::bail!("Set exactly one lobby identities source"),
        };
        ensure!(raw.len() <= 2_097_152, "Lobby identities exceed 2 MiB");
        let accounts: Vec<Account> = serde_json::from_slice(&raw)
            .map_err(|_| anyhow::anyhow!("Invalid lobby account configuration"))?;
        ensure!(
            (1..=count).contains(&accounts.len()),
            "Expected 1 to {count} accounts"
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

pub(crate) struct Lobby {
    github: Option<oauth::GitHub>,
    #[cfg(feature = "apple-services")]
    apple: Option<apple_login::Apple>,
    #[cfg(feature = "apple-services")]
    storekit: Option<storekit::StoreKit>,
    live: Option<live::Live>,
    accounts: Box<dyn IdentityProvider>,
    local: Option<Mutex<Registry>>,
    gates: Mutex<HashMap<String, Arc<Mutex<()>>>>,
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

impl Lobby {
    // Every transition is synchronous with respect to the registry. No network
    // call to the gateway can hold either the local mutex or the database lock.
    async fn apply<T>(
        &self,
        auth: Auth<'_>,
        write: bool,
        op: impl FnOnce(&mut Registry, u64) -> Result<T, Status>,
    ) -> Result<T, Status> {
        let Some(local) = &self.local else {
            return self
                .saves
                .as_ref()
                .ok_or(Status::SERVICE_UNAVAILABLE)?
                .transition(auth, write, op)
                .await;
        };
        let mut state = local.lock().await;
        let mut now = seconds()?;
        if let Some((player, Access::Device(id))) = auth.resolve(&state, now)? {
            drop(state);
            self.saves
                .as_ref()
                .ok_or(Status::UNAUTHORIZED)?
                .check_device(&player, &id)
                .await?;
            state = local.lock().await;
            now = seconds()?;
            auth.resolve(&state, now)?;
        }
        state.expire(now);
        op(&mut state, now)
    }

    pub(crate) async fn check_session(&self, token: &str) -> Result<String, Status> {
        self.apply(Auth::Session(token), false, |state, now| {
            state.store.player(token, now)
        })
        .await
    }

    // Only a trusted backend may supply a verified provider and subject.
    pub(crate) async fn issue(&self, identity: &Identity) -> Result<Value, Status> {
        self.apply(Auth::Public, true, |state, now| {
            state.logins.issue(identity, now)
        })
        .await
    }

    async fn room(&self, token: &str, id: &str) -> Result<(String, Option<Layout>), Status> {
        self.apply(Auth::Session(token), false, |state, now| {
            state.store.grant(&state.store.player(token, now)?, id)
        })
        .await
    }
}

// Local ordering avoids competing requests from one account. Shared mode
// also checks the session inside every save and player-service transaction.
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
    let admission = match action {
        "claimLogin" => {
            parse::<Empty>(bytes)?;
            let who = lobby
                .apply(Auth::Public, false, |state, now| {
                    state.logins.peek(proof, now)
                })
                .await?;
            Some((who, Access::Configured))
        }
        "login" => {
            parse::<Empty>(bytes)?;
            if let Some(identity) = lobby.accounts.verify(proof) {
                Some(identity)
            } else {
                let saves = lobby.saves.as_ref().ok_or(Status::UNAUTHORIZED)?;
                let (who, id) = saves.identify_device(proof).await?;
                Some((who, Access::Device(id)))
            }
        }
        _ => None,
    };
    let player = match &admission {
        Some((who, _)) => who.clone(),
        None => lobby.check_session(proof).await?,
    };
    if !lobby.accounts.active(&player) {
        return Err(Status::UNAUTHORIZED);
    }
    let gate = lobby
        .gates
        .lock()
        .await
        .entry(player.clone())
        .or_default()
        .clone();
    let _turn = timeout(Duration::from_secs(3), gate.lock())
        .await
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    if let Some((_, access)) = admission {
        return lobby
            .apply(Auth::Login(&player, &access), true, |state, now| {
                if action == "claimLogin" && state.logins.claim(proof, now)? != player {
                    return Err(Status::UNAUTHORIZED);
                }
                Ok(Json(state.store.login(&player, access.clone(), now)))
            })
            .await;
    }
    if action == "logout" {
        parse::<Empty>(bytes)?;
        return lobby
            .apply(Auth::Session(proof), true, |state, _| {
                state.store.logout(proof);
                Ok(Json(json!({"ok":true})))
            })
            .await;
    }
    let (_, access) = lobby
        .apply(Auth::Session(proof), false, |state, now| {
            state.store.identity(proof, now)
        })
        .await?;
    let saves = lobby
        .saves
        .as_ref()
        .ok_or(Status::NOT_FOUND)?
        .for_session(proof, &player, &access);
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
            return lobby.issue(&identity).await.map(Json);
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
    if action == "grant" {
        let id = parse::<Room>(&bytes)?.room_id;
        let (seat, layout) = lobby.room(proof, &id).await?;
        let _slot = lobby
            .calls
            .try_acquire()
            .map_err(|_| Status::TOO_MANY_REQUESTS)?;
        let grant = lobby
            .egs
            .grant(&id, &seat, layout)
            .await
            .map_err(|_| Status::BAD_GATEWAY)?;
        // Suppress late replies if any peer rotated the session or revoked the device.
        if lobby.room(proof, &id).await? != (seat, layout) {
            return Err(Status::CONFLICT);
        }
        return Ok(Json(grant));
    }
    if action == "result" {
        let Query {
            room_id: id,
            match_id,
        } = parse(&bytes)?;
        let (layout, cached) = lobby
            .apply(Auth::Session(proof), false, |state, now| {
                let (_, layout) = state.store.seat(&state.store.player(proof, now)?, &id)?;
                Ok((layout, state.store.result(&id, &match_id)?))
            })
            .await?;
        if let Some(result) = cached {
            return Ok(Json(result));
        }
        let _slot = lobby
            .calls
            .try_acquire()
            .map_err(|_| Status::TOO_MANY_REQUESTS)?;
        let result = timeout(
            Duration::from_secs(4),
            lobby.egs.result(&id, &match_id, layout),
        )
        .await
        .map_err(|_| Status::GATEWAY_TIMEOUT)?
        .map_err(|_| Status::BAD_GATEWAY)?;
        if result["matchId"] != match_id {
            return Err(Status::CONFLICT);
        }
        return lobby
            .apply(Auth::Session(proof), true, |state, now| {
                state.store.seat(&state.store.player(proof, now)?, &id)?;
                state.store.finish(&id, result).map(Json)
            })
            .await;
    }
    lobby
        .apply(
            Auth::Session(proof),
            !matches!(action.as_str(), "partyStatus" | "roomDetails"),
            |state, now| {
                let store = &mut state.store;
                let player = store.player(proof, now)?;
                if parties::ACTIONS.contains(&action.as_str()) {
                    if lobby.egs.is_quest() {
                        return Err(Status::BAD_REQUEST);
                    }
                    return state
                        .parties
                        .handle(store, &player, &action, &bytes, now)
                        .map(Json);
                }
                let value = match action.as_str() {
                    "create" | "match" => {
                        let req: Intent = parse(&bytes)?;
                        let layout = req.resolve(lobby.egs.layout())?;
                        if lobby.egs.fixed_roster && layout != lobby.egs.layout() {
                            return Err(Status::BAD_REQUEST);
                        }
                        if lobby.egs.is_quest() && layout.is_some_and(|r| r.team_count != 0) {
                            return Err(Status::BAD_REQUEST);
                        }
                        // Check the effective layout before entering the queue,
                        // allocating a room ID or consuming a request receipt.
                        if let (Some(room), Some(limit)) = (layout, lobby.egs.full_round_limit()) {
                            full_round_limit(room.player_count, Some(limit))
                                .map_err(|_| Status::BAD_REQUEST)?;
                        }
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
                    "roomDetails" => store.details(&player, &parse::<Room>(&bytes)?.room_id)?,
                    "cancel" => store.cancel(&player, &parse::<Room>(&bytes)?.room_id, now)?,
                    _ => return Err(Status::NOT_FOUND),
                };
                Ok(Json(value))
            },
        )
        .await
}

async fn no_store(mut response: Response) -> Response {
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

pub async fn run() -> Result<()> {
    let admin = env::var("EGS_ADMIN_KEY")?;
    let admission = Admission::load()?;
    let streams = limit("EGS_LOBBY_MAX_STREAMS", 128, 2048)?;
    #[cfg(feature = "apple-services")]
    let apple = apple_login::Apple::load()?;
    let accounts = Box::new(Accounts::load(&admin)?);
    let logins = Logins::load(|id| accounts.active(id))?;
    let mut egs = Egs::new(env::var("EGS_PORT")?.parse()?, admin.clone())?;
    let verified = if let Some(count) = env::var_os("EGS_LOBBY_PLAYERS") {
        Some(
            egs.verify_layout(count.to_str().context("Invalid lobby size")?.parse()?)
                .await?,
        )
    } else {
        None
    };
    let mut saves = match (
        env::var("EGS_LOBBY_DATABASE_URL"),
        env::var("EGS_LOBBY_NAMESPACE"),
    ) {
        (Err(env::VarError::NotPresent), Err(env::VarError::NotPresent)) => None,
        (Ok(url), Ok(namespace)) => Some(Saves::connect(&url, &namespace).await?),
        _ => anyhow::bail!("Set both lobby database URL and namespace, or omit both"),
    };
    let mut registry = Registry::new(egs.layout(), logins);
    registry.store.limits = admission;
    let local = match env::var("EGS_LOBBY_SHARED").as_deref() {
        Err(env::VarError::NotPresent) | Ok("0") => Some(Mutex::new(registry)),
        Ok("1") => {
            let db = saves
                .as_mut()
                .context("Shared lobby requires PostgreSQL and a namespace")?;
            let proofs: BTreeMap<_, _> = accounts.proofs.iter().collect();
            let health = match verified {
                Some(value) => value,
                None => egs.health().await?,
            };
            egs.bind_game(health["game"].as_str().context("Missing game identity")?);
            let build = health["buildHash"]
                .as_str()
                .context("Missing gateway identity")?;
            ensure!(
                build.len() == 64 && build.bytes().all(|c| c.is_ascii_hexdigit()),
                "Invalid gateway identity"
            );
            ensure!(
                health["room"] == json!(egs.layout()),
                "Set EGS_LOBBY_PLAYERS for a configurable shared gateway"
            );
            // An older replica that ignores the limit cannot share this
            // registry. Preserve the original identity for unrestricted hosts.
            let scope = match egs.full_round_limit() {
                limit if egs.fixed_roster => {
                    json!({"buildHash":build,"fixedRoster":true,"fullRoundLimit":limit})
                }
                Some(limit) => json!({"buildHash":build,"fullRoundLimit":limit}),
                None => json!(build),
            };
            let config = (
                env::var("EGS_LOBBY_NAMESPACE")?,
                &health["game"],
                scope,
                egs.layout(),
                proofs,
                registry.logins.bindings(),
            );
            // Preserve the exact 0.4.1 signature for the original defaults.
            // Peers changing admission policy cannot read or overwrite each
            // other's reservations through a different quota.
            let key = if admission == Admission::default() {
                Key::derive(&admin, &config)?
            } else {
                Key::derive(&admin, &(&config, admission))?
            };
            #[cfg(feature = "apple-services")]
            let key = match &apple {
                Some(provider) => Key::derive(&admin, &(config, admission, provider.scope()))?,
                None => key,
            };
            db.enable_shared(key, &registry).await?;
            None
        }
        _ => anyhow::bail!("Expected EGS_LOBBY_SHARED=0 or 1"),
    };
    let port = env::var("EGS_LOBBY_PORT")
        .unwrap_or_else(|_| "0".into())
        .parse::<u16>()?;
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port))
        .await
        .context("Lobby bind")?;
    let live = saves
        .as_ref()
        .map(|s| live::Live::start(s.listener_config(), streams))
        .transpose()?;
    let app = oauth::routes(
        Router::new()
            .route("/lobby/live", get(live::upgrade))
            .route("/lobby/{action}", post(route)),
    );
    #[cfg(feature = "apple-services")]
    let storekit = storekit::StoreKit::load(saves.as_ref()).await?;
    #[cfg(feature = "apple-services")]
    let app = storekit::routes(apple_login::routes(app));
    let app = app
        .layer(axum::middleware::map_response(no_store))
        .with_state(Arc::new(Lobby {
            #[cfg(feature = "apple-services")]
            apple,
            #[cfg(feature = "apple-services")]
            storekit,
            live,
            github: oauth::GitHub::load()?,
            local,
            gates: Mutex::default(),
            accounts,
            saves,
            egs,
            calls: Semaphore::new(16),
        }));
    println!("{}", json!({"port":listener.local_addr()?.port()}));
    axum::serve(listener, app).await?;
    Ok(())
}
