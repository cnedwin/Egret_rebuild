// SPDX-License-Identifier: Apache-2.0
//! Optional StoreKit service. A verified device receipt can initiate a lookup,
//! but only a new, independently authenticated Apple response can change state.
use super::*;
use ring::signature::EcdsaKeyPair;
use std::path::PathBuf;

#[path = "storekit_crypto.rs"]
mod crypto;
#[path = "storekit_ledger.rs"]
mod ledger;
#[cfg(test)]
#[path = "storekit_tests.rs"]
mod tests;

const CONSUMABLE: &str = "Consumable";
const UNLOCK: &str = "Non-Consumable";
const SUBSCRIPTION: &str = "Auto-Renewable Subscription";
const JWS_LIMIT: usize = 256 * 1024;
type Reply = Result<Value, Status>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Config {
    #[serde(rename = "issuerID")]
    issuer_id: String,
    #[serde(rename = "keyID")]
    key_id: String,
    #[serde(rename = "bundleID")]
    bundle_id: String,
    environment: String,
    root_certificate_file: PathBuf,
    private_key_file: PathBuf,
    products: BTreeMap<String, String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Lookup {
    #[serde(rename = "transactionID")]
    transaction: String,
    #[serde(rename = "productID")]
    product: String,
    #[serde(default, deserialize_with = "provided")]
    jws: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Spend {
    #[serde(rename = "productID")]
    product: String,
    #[serde(rename = "requestID")]
    request: String,
    quantity: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Purchase {
    transaction_id: String,
    original_transaction_id: String,
    app_account_token: String,
    bundle_id: String,
    environment: String,
    product_id: String,
    #[serde(rename = "type")]
    kind: String,
    in_app_ownership_type: String,
    quantity: i32,
    purchase_date: i64,
    signed_date: i64,
    expires_date: Option<i64>,
    revocation_date: Option<i64>,
    revocation_reason: Option<i32>,
    #[serde(default)]
    is_upgraded: bool,
}

impl Purchase {
    fn matches(&self, cfg: &Config, lookup: &Lookup, token: &str) -> bool {
        self.transaction_id == lookup.transaction
            && self.product_id == lookup.product
            && cfg.products.get(&self.product_id) == Some(&self.kind)
            && self.bundle_id == cfg.bundle_id
            && self.environment == cfg.environment
            && self.app_account_token.eq_ignore_ascii_case(token)
            && self.in_app_ownership_type == "PURCHASED"
            && transaction_id(&self.original_transaction_id)
            && self.purchase_date > 0
            && self.purchase_date <= self.signed_date
            && match self.kind.as_str() {
                CONSUMABLE => {
                    self.transaction_id == self.original_transaction_id
                        && (1..=10).contains(&self.quantity)
                        && self.expires_date.is_none()
                }
                UNLOCK => self.quantity == 1 && self.expires_date.is_none(),
                SUBSCRIPTION => {
                    self.quantity == 1 && self.expires_date.is_some_and(|d| d > self.purchase_date)
                }
                _ => false,
            }
    }

    fn revoked(&self) -> bool {
        self.is_upgraded || self.revocation_date.is_some() || self.revocation_reason.is_some()
    }
}

fn transaction_id(value: &str) -> bool {
    !value.starts_with('0')
        && value.bytes().all(|c| c.is_ascii_digit())
        && value.parse::<u64>().is_ok()
}

fn read(path: &std::path::Path) -> Result<Vec<u8>> {
    ensure!(
        path.is_absolute() && path.symlink_metadata()?.is_file(),
        "Expected a local StoreKit file"
    );
    let mut bytes = Vec::new();
    std::fs::File::open(path)?
        .take(65537)
        .read_to_end(&mut bytes)?;
    ensure!(
        !bytes.is_empty() && bytes.len() <= 65536,
        "Invalid StoreKit file size"
    );
    Ok(bytes)
}

impl Config {
    fn validate(&self) -> Result<()> {
        let issuer = self.issuer_id.as_bytes();
        ensure!(
            issuer.len() == 36
                && issuer.iter().enumerate().all(|(i, b)| {
                    if matches!(i, 8 | 13 | 18 | 23) {
                        *b == b'-'
                    } else {
                        b.is_ascii_hexdigit()
                    }
                })
                && self.key_id.len() == 10
                && self.key_id.bytes().all(|b| b.is_ascii_alphanumeric()),
            "Invalid App Store Connect issuer or key ID"
        );
        ensure!(
            matches!(self.environment.as_str(), "Sandbox" | "Production")
                && self.bundle_id.len() <= 255
                && self.bundle_id.contains('.')
                && self
                    .bundle_id
                    .split('.')
                    .all(|s| !s.is_empty()
                        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')),
            "Invalid StoreKit environment or bundle"
        );
        ensure!(
            (1..=100).contains(&self.products.len())
                && self
                    .products
                    .iter()
                    .all(|(id, kind)| (1..=100).contains(&id.len())
                        && id.as_bytes()[0].is_ascii_alphanumeric()
                        && id
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
                        && matches!(kind.as_str(), CONSUMABLE | UNLOCK | SUBSCRIPTION)),
            "Invalid StoreKit catalog"
        );
        Ok(())
    }

    fn endpoint(&self, id: &str) -> Option<String> {
        let host = match self.environment.as_str() {
            "Sandbox" => "api.storekit-sandbox.apple.com",
            "Production" => "api.storekit.apple.com",
            _ => return None,
        };
        transaction_id(id).then(|| format!("https://{host}/inApps/v1/transactions/{id}"))
    }
}

pub(super) struct StoreKit {
    cfg: Config,
    key: EcdsaKeyPair,
    root: Vec<u8>,
    http: reqwest::Client,
    namespace: String,
    scope: String,
    slots: Semaphore,
}

impl StoreKit {
    pub(super) async fn load(saves: Option<&Saves>) -> Result<Option<Self>> {
        let Some(file) = env::var_os("EGS_STOREKIT_CONFIG_FILE") else {
            return Ok(None);
        };
        let cfg: Config = serde_json::from_slice(&read(&PathBuf::from(file))?)
            .map_err(|_| anyhow::anyhow!("Invalid StoreKit settings"))?;
        cfg.validate()?;
        let root = read(&cfg.root_certificate_file)?;
        crypto::check_root(&root)?;
        let key =
            crypto::key(&read(&cfg.private_key_file)?).context("Invalid StoreKit signing key")?;
        let http = reqwest::Client::builder()
            .https_only(true)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8))
            .build()?;
        let namespace = env::var("EGS_LOBBY_NAMESPACE")?;
        let scope = format!("{namespace}:{}:{}", cfg.bundle_id, cfg.environment);
        ledger::initialize(saves.context("StoreKit requires lobby PostgreSQL")?).await?;
        Ok(Some(Self {
            cfg,
            key,
            root,
            http,
            namespace,
            scope,
            slots: Semaphore::new(4),
        }))
    }

    async fn lookup(&self, request: &Lookup, token: &str) -> Result<Purchase, Status> {
        let _permit = self
            .slots
            .try_acquire()
            .map_err(|_| Status::TOO_MANY_REQUESTS)?;
        let now = seconds()?;
        let device = if let Some(jws) = &request.jws {
            Some(
                crypto::verify(jws, &self.root, now as i64 * 1000, false)
                    .filter(|p| p.matches(&self.cfg, request, token))
                    .ok_or(Status::FORBIDDEN)?,
            )
        } else {
            None
        };
        let url = self
            .cfg
            .endpoint(&request.transaction)
            .ok_or(Status::BAD_REQUEST)?;
        let jwt = crypto::jwt(&self.cfg, &self.key, now).ok_or(Status::SERVICE_UNAVAILABLE)?;
        let mut response = self
            .http
            .get(url)
            .bearer_auth(jwt)
            .send()
            .await
            .map_err(|_| Status::BAD_GATEWAY)?;
        if response.status() != Status::OK {
            return Err(Status::BAD_GATEWAY);
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| Status::BAD_GATEWAY)? {
            if bytes.len() + chunk.len() > JWS_LIMIT + 1024 {
                return Err(Status::BAD_GATEWAY);
            }
            bytes.extend_from_slice(&chunk);
        }
        #[derive(Deserialize)]
        struct ServerReply {
            #[serde(rename = "signedTransactionInfo")]
            signed: String,
        }
        let reply: ServerReply = serde_json::from_slice(&bytes).map_err(|_| Status::BAD_GATEWAY)?;
        let record = crypto::verify(&reply.signed, &self.root, seconds()? as i64 * 1000, true)
            .ok_or(Status::BAD_GATEWAY)?;
        if !record.matches(&self.cfg, request, token)
            || device.is_some_and(|d| {
                d.original_transaction_id != record.original_transaction_id
                    || d.quantity != record.quantity
            })
        {
            return Err(Status::FORBIDDEN);
        }
        Ok(record)
    }
}

pub(super) fn routes(app: Router<Arc<Lobby>>) -> Router<Arc<Lobby>> {
    app.route("/lobby/storekit/{action}", post(handle))
}

enum Action {
    Account,
    List,
    Consume(Spend),
    Record(Purchase),
}

async fn handle(
    State(lobby): State<Arc<Lobby>>,
    Path(action): Path<String>,
    req: Request,
) -> Result<Json<Value>, Status> {
    let store = lobby.storekit.as_ref().ok_or(Status::NOT_FOUND)?;
    let saves = lobby.saves.as_ref().ok_or(Status::SERVICE_UNAVAILABLE)?;
    if req.uri().query().is_some() {
        return Err(Status::BAD_REQUEST);
    }
    let admin = action == "refresh";
    let (head, body) = req.into_parts();
    let mut auth = head.headers.get_all(header::AUTHORIZATION).iter();
    let proof = auth
        .next()
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "))
        .filter(|key| {
            auth.next().is_none()
                && if admin {
                    lobby.egs.is_admin(key)
                } else {
                    key.len() == 32
                        && key
                            .bytes()
                            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
                }
        })
        .ok_or(Status::UNAUTHORIZED)?;
    let limit = if action == "confirm" {
        JWS_LIMIT + 1024
    } else {
        512
    };
    let body = timeout(Duration::from_secs(3), to_bytes(body, limit))
        .await
        .map_err(|_| Status::REQUEST_TIMEOUT)?
        .map_err(|_| Status::PAYLOAD_TOO_LARGE)?;
    let mut player = if admin {
        String::new()
    } else {
        lobby.check_session(proof).await?
    };
    if !admin && !lobby.accounts.active(&player) {
        return Err(Status::UNAUTHORIZED);
    }
    let op = match action.as_str() {
        "account" | "entitlements" => {
            parse::<Empty>(&body)?;
            if action == "account" {
                Action::Account
            } else {
                Action::List
            }
        }
        "consume" => {
            let spend: Spend = parse(&body)?;
            if store.cfg.products.get(&spend.product).map(String::as_str) != Some(CONSUMABLE)
                || !(1..=1_000_000).contains(&spend.quantity)
                || !(1..=64).contains(&spend.request.len())
                || !spend
                    .request
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            {
                return Err(Status::BAD_REQUEST);
            }
            Action::Consume(spend)
        }
        "confirm" | "reconcile" | "refresh" => {
            let order: Lookup = parse(&body)?;
            if !transaction_id(&order.transaction)
                || !store.cfg.products.contains_key(&order.product)
                || (action == "confirm") != order.jws.is_some()
                || order
                    .jws
                    .as_ref()
                    .is_some_and(|j| j.is_empty() || j.len() > JWS_LIMIT)
            {
                return Err(Status::BAD_REQUEST);
            }
            let (owner, token) = ledger::owner(
                saves,
                &store.scope,
                (!admin).then_some(player.as_str()),
                &order,
            )
            .await?;
            player = owner;
            Action::Record(store.lookup(&order, &token).await?)
        }
        _ => return Err(Status::NOT_FOUND),
    };
    // Never hold the account gate or a database connection across Apple's API.
    // Fence session rotation and device revocation again at the actual write.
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
    let mut device = None;
    let db = if admin {
        saves.clone()
    } else {
        let (who, access) = lobby
            .apply(Auth::Session(proof), false, |state, now| {
                state.store.identity(proof, now)
            })
            .await?;
        if who != player {
            return Err(Status::UNAUTHORIZED);
        }
        if let Access::Device(id) = &access {
            device = Some(id.clone());
        }
        saves.for_session(proof, &player, &access)
    };
    ledger::apply(
        &db,
        &store.namespace,
        &store.scope,
        &store.cfg,
        &player,
        device.as_deref(),
        op,
    )
    .await
    .map(Json)
}
