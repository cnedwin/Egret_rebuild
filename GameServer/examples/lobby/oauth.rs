// SPDX-License-Identifier: Apache-2.0
//! Optional GitHub.com OAuth App login. The callback and the waiting game
//! must present the same host-only cookie. Only the game holds the poll key.
use super::Lobby;
use crate::identity::Identity;
use anyhow::{Result, ensure};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode as Status, header},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post},
};
use reqwest::{Client, Url, redirect::Policy};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    env,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{
    sync::{Mutex, Semaphore},
    time::timeout,
};

const COOKIE: &str = "__Host-egs-github";
const CALLBACK: &str = "/lobby/github/callback";
const COMPLETE: &str = "/lobby/github/complete";
const LIFETIME: u64 = 300;
const LIMIT: usize = 256;

pub(super) fn routes(app: Router<Arc<Lobby>>) -> Router<Arc<Lobby>> {
    let github = Router::new()
        .route("/lobby/github/start", post(begin))
        .route(CALLBACK, get(callback))
        .route(COMPLETE, get(complete))
        .route("/lobby/github/finish", post(finish))
        .layer(axum::middleware::map_response(protect));
    app.merge(github)
}

async fn protect(mut response: Response) -> Response {
    let h = response.headers_mut();
    h.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    h.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; frame-ancestors 'none'"),
    );
    h.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}

enum Step {
    Pending(String),
    Checking,
    Verified(Identity),
    Denied,
}

struct Flow {
    cookie: [u8; 32],
    poll: [u8; 32],
    deadline: Instant,
    step: Step,
}

pub(super) struct GitHub {
    client_id: String,
    secret: String,
    origin: String,
    client: Client,
    flows: Mutex<HashMap<String, Flow>>,
    slots: Semaphore,
    #[cfg(test)]
    mock: Option<String>,
}

fn random() -> String {
    let [a, b]: [u128; 2] = rand::random();
    format!("{a:032x}{b:032x}")
}

fn digest(text: &str) -> [u8; 32] {
    Sha256::digest(text.as_bytes()).into()
}

// RFC 7636 S256. A 32-byte digest always ends with four remaining bits.
fn challenge(verifier: &str) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::with_capacity(43);
    let (mut data, mut bits) = (0u16, 0);
    for byte in digest(verifier) {
        data = (data << 8) | u16::from(byte);
        bits += 8;
        while bits >= 6 {
            bits -= 6;
            out.push(ALPHABET[usize::from((data >> bits) & 63)] as char);
        }
    }
    out.push(ALPHABET[usize::from((data << 2) & 63)] as char);
    out
}

impl GitHub {
    pub(super) fn load() -> Result<Option<Self>> {
        let read = |suffix: &str| env::var(format!("EGS_LOBBY_GITHUB_{suffix}"));
        use env::VarError::NotPresent;
        match (read("CLIENT_ID"), read("CLIENT_SECRET"), read("ORIGIN")) {
            (Err(NotPresent), Err(NotPresent), Err(NotPresent)) => Ok(None),
            (Ok(id), Ok(secret), Ok(origin)) => Self::new(id, secret, origin).map(Some),
            _ => anyhow::bail!("Set the GitHub client ID, secret and origin together"),
        }
    }

    fn new(client_id: String, secret: String, origin: String) -> Result<Self> {
        ensure!(
            (1..=128).contains(&client_id.len())
                && client_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                && (16..=256).contains(&secret.len())
                && secret.bytes().all(|b| b.is_ascii_graphic())
                && secret != client_id
                && origin.len() <= 280
                && Url::parse(&origin).is_ok_and(|u| u.scheme() == "https"
                    && u.host_str().is_some()
                    && u.origin().ascii_serialization() == origin),
            "Invalid GitHub OAuth configuration"
        );
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(5))
            .user_agent("Egret-Game-Server")
            .build()?;
        Ok(Self {
            client_id,
            secret,
            origin,
            client,
            flows: Mutex::default(),
            slots: Semaphore::new(8),
            #[cfg(test)]
            mock: None,
        })
    }

    fn authorize(&self, state: &str, verifier: &str) -> Url {
        let mut url = Url::parse("https://github.com/login/oauth/authorize").unwrap();
        url.query_pairs_mut()
            .append_pair("client_id", &self.client_id)
            .append_pair("redirect_uri", &format!("{}{CALLBACK}", self.origin))
            .append_pair("scope", "")
            .append_pair("prompt", "select_account")
            .append_pair("state", state)
            .append_pair("code_challenge", &challenge(verifier))
            .append_pair("code_challenge_method", "S256");
        url
    }

    async fn verify(&self, code: &str, verifier: &str) -> Option<Identity> {
        #[derive(Deserialize)]
        struct Grant {
            access_token: String,
            token_type: String,
            scope: String,
            error: Option<String>,
        }
        #[derive(Deserialize)]
        struct Account {
            id: u64,
            r#type: String,
        }

        let token_url = "https://github.com/login/oauth/access_token";
        let user_url = "https://api.github.com/user";
        #[cfg(test)]
        let (token_url, user_url) = match &self.mock {
            Some(base) => (
                format!("{base}/login/oauth/access_token"),
                format!("{base}/user"),
            ),
            None => (token_url.into(), user_url.into()),
        };
        let grant: Grant = fetch(
            self.client
                .post(token_url)
                .header(header::ACCEPT, "application/json")
                .form(&[
                    ("client_id", self.client_id.as_str()),
                    ("client_secret", &self.secret),
                    ("code", code),
                    ("redirect_uri", &format!("{}{CALLBACK}", self.origin)),
                    ("code_verifier", verifier),
                ]),
        )
        .await?;
        // A dedicated login app must never carry previous repository scopes.
        if grant.error.is_some()
            || !grant.scope.is_empty()
            || !grant.token_type.eq_ignore_ascii_case("bearer")
            || !(1..=1024).contains(&grant.access_token.len())
            || !grant.access_token.bytes().all(|b| b.is_ascii_graphic())
        {
            return None;
        }
        let user: Account = fetch(
            self.client
                .get(user_url)
                .header(header::ACCEPT, "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2026-03-10")
                .bearer_auth(&grant.access_token),
        )
        .await?;
        (user.id != 0 && user.r#type == "User")
            .then(|| Identity::new("github".into(), user.id.to_string()))
    }
}

// Do not return provider errors, response bodies or credentials to the browser.
async fn fetch<T: DeserializeOwned>(request: reqwest::RequestBuilder) -> Option<T> {
    let mut response = request.send().await.ok()?;
    if response.status() != Status::OK {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > 32 * 1024 {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    if bytes.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

fn single(headers: &HeaderMap, key: header::HeaderName) -> Option<&str> {
    let mut values = headers.get_all(key).iter();
    let value = values.next()?.to_str().ok()?;
    values.next().is_none().then_some(value)
}

fn cookie(headers: &HeaderMap) -> Option<(&str, [u8; 32])> {
    let mut cookies = single(headers, header::COOKIE)?
        .split(';')
        .filter_map(|part| {
            let (name, value) = part.trim().split_once('=')?;
            (name == COOKIE).then_some(value)
        });
    let value = cookies.next()?;
    let (state, secret) = value.split_once('.')?;
    if cookies.next().is_some()
        || state.len() != 64
        || secret.len() != 64
        || !state
            .bytes()
            .chain(secret.bytes())
            .all(|b| b.is_ascii_hexdigit())
    {
        return None;
    }
    Some((state, digest(value)))
}

async fn check(gh: &GitHub, request: Request) -> Result<HeaderMap, Status> {
    let (parts, body) = request.into_parts();
    if single(&parts.headers, header::ORIGIN) != Some(gh.origin.as_str()) {
        return Err(Status::FORBIDDEN);
    }
    let bytes = timeout(Duration::from_secs(3), to_bytes(body, 32))
        .await
        .map_err(|_| Status::REQUEST_TIMEOUT)?
        .map_err(|_| Status::BAD_REQUEST)?;
    if parts.uri.query().is_some()
        || serde_json::from_slice::<serde_json::Value>(&bytes).ok() != Some(json!({}))
    {
        return Err(Status::BAD_REQUEST);
    }
    Ok(parts.headers)
}

async fn begin(State(lobby): State<Arc<Lobby>>, request: Request) -> Result<Response, Status> {
    let gh = lobby.github.as_ref().ok_or(Status::NOT_FOUND)?;
    let headers = check(gh, request).await?;
    let mut flows = gh.flows.lock().await;
    let now = Instant::now();
    flows.retain(|_, f| now < f.deadline);
    if let Some((id, key)) = cookie(&headers)
        && flows.get(id).is_some_and(|f| f.cookie == key)
    {
        flows.remove(id);
    }
    if flows.len() >= LIMIT {
        return Err(Status::TOO_MANY_REQUESTS);
    }
    let state = random();
    let binding = format!("{state}.{}", random());
    let poll = random();
    let verifier = random();
    let auth = gh.authorize(&state, &verifier);
    let expiry = super::seconds()? + LIFETIME;
    flows.insert(
        state,
        Flow {
            cookie: digest(&binding),
            poll: digest(&poll),
            deadline: now + Duration::from_secs(LIFETIME),
            step: Step::Pending(verifier),
        },
    );
    let cookie =
        format!("{COOKIE}={binding}; Path=/; Max-Age={LIFETIME}; Secure; HttpOnly; SameSite=Lax");
    Ok((
        [(header::SET_COOKIE, cookie)],
        Json(json!({"authorizeUrl":auth.as_str(),"flowId":poll,"expiresAt":expiry})),
    )
        .into_response())
}

// Accept a single canonical GitHub callback. A callback with a different
// browser binding cannot consume or substitute another player's state.
fn callback_code<'a>(query: &'a str, expected: &str) -> Result<Option<&'a str>, Status> {
    if query.len() > 2048 {
        return Err(Status::BAD_REQUEST);
    }
    let (mut state, mut code, mut error) = (None, None, None);
    for pair in query.split('&') {
        let (k, v) = pair.split_once('=').ok_or(Status::BAD_REQUEST)?;
        match k {
            "state" if state.is_none() => state = Some(v),
            "code"
                if code.is_none()
                    && (1..=256).contains(&v.len())
                    && v.bytes().all(|b| {
                        b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b'~')
                    }) =>
            {
                code = Some(v)
            }
            "error" if error.is_none() => error = Some(v),
            "error_description" | "error_uri" => (),
            _ => return Err(Status::BAD_REQUEST),
        }
    }
    if state != Some(expected) {
        return Err(Status::FORBIDDEN);
    }
    if code.is_some() == error.is_some() {
        return Err(Status::BAD_REQUEST);
    }
    Ok(code)
}

async fn callback(State(lobby): State<Arc<Lobby>>, request: Request) -> Result<Redirect, Status> {
    let gh = lobby.github.as_ref().ok_or(Status::NOT_FOUND)?;
    if request.method() != Method::GET {
        return Err(Status::METHOD_NOT_ALLOWED);
    }
    let (id, key) = cookie(request.headers()).ok_or(Status::FORBIDDEN)?;
    let code = callback_code(request.uri().query().ok_or(Status::BAD_REQUEST)?, id)?;
    let _permit = gh
        .slots
        .try_acquire()
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    let verifier = {
        let mut flows = gh.flows.lock().await;
        let flow = flows
            .get_mut(id)
            .filter(|f| f.cookie == key && Instant::now() < f.deadline)
            .ok_or(Status::FORBIDDEN)?;
        if !matches!(flow.step, Step::Pending(_)) {
            return Err(Status::FORBIDDEN);
        }
        let Step::Pending(verifier) = std::mem::replace(&mut flow.step, Step::Checking) else {
            unreachable!()
        };
        verifier
    };
    let identity = match code {
        Some(value) => gh.verify(value, &verifier).await,
        None => None,
    };
    let mut flows = gh.flows.lock().await;
    let flow = flows
        .get_mut(id)
        .filter(|f| f.cookie == key && Instant::now() < f.deadline)
        .ok_or(Status::FORBIDDEN)?;
    flow.step = identity.map_or(Step::Denied, Step::Verified);
    Ok(Redirect::to(COMPLETE))
}

async fn complete(State(lobby): State<Arc<Lobby>>) -> Result<&'static str, Status> {
    lobby.github.as_ref().ok_or(Status::NOT_FOUND)?;
    Ok("Return to the game to finish signing in. You can close this tab.")
}

async fn finish(State(lobby): State<Arc<Lobby>>, request: Request) -> Result<Response, Status> {
    let gh = lobby.github.as_ref().ok_or(Status::NOT_FOUND)?;
    let headers = check(gh, request).await?;
    let (id, key) = cookie(&headers).ok_or(Status::FORBIDDEN)?;
    let poll = single(&headers, header::AUTHORIZATION)
        .and_then(|v| v.strip_prefix("Bearer "))
        .ok_or(Status::UNAUTHORIZED)?;
    let step = {
        let mut flows = gh.flows.lock().await;
        let flow = flows
            .get(id)
            .filter(|f| f.cookie == key && f.poll == digest(poll) && Instant::now() < f.deadline)
            .ok_or(Status::FORBIDDEN)?;
        if matches!(flow.step, Step::Pending(_) | Step::Checking) {
            return Ok(Status::ACCEPTED.into_response());
        }
        flows.remove(id).expect("checked flow").step
    };
    let Step::Verified(identity) = step else {
        return Err(Status::FORBIDDEN);
    };
    let code = lobby
        .issue(&identity)
        .await
        .map_err(|status| match status {
            Status::NOT_FOUND => Status::FORBIDDEN,
            other => other,
        })?;
    // A delayed response must not erase a subsequent attempt's cookie.
    Ok(Json(code).into_response())
}

#[cfg(test)]
#[path = "oauth_tests.rs"]
mod tests;
