// SPDX-License-Identifier: Apache-2.0
//! Real HTTP exchange on loopback with a synthetic identity provider only.
use super::super::{Accounts, Egs, Logins, Registry, no_store, route};
use super::*;
use axum::{Json, http::header, routing::post};
use reqwest::{Client, redirect::Policy};
use serde_json::{Value, json};
use tokio::{
    net::TcpListener,
    sync::{Mutex, Semaphore},
};

const ORIGIN: &str = "https://game.example.invalid";
const CLIENT_ID: &str = "unit-client";
const SECRET: &str = "private-test-only-secret";
const TOKEN: &str = "provider-only-token";

async fn listen(app: Router) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    base
}

async fn lobby(github: Option<GitHub>) -> String {
    let players = ["alice".to_string()].into_iter().collect();
    let logins = Logins::configured(
        r#"[{"provider":"github","subject":"42","playerId":"alice"}]"#,
        |_| true,
    )
    .unwrap();
    let state = Arc::new(Lobby {
        accounts: Box::new(Accounts {
            proofs: Default::default(),
            players,
        }),
        local: Some(Mutex::new(Registry::new(None, logins))),
        github,
        #[cfg(feature = "apple-services")]
        apple: None,
        #[cfg(feature = "apple-services")]
        storekit: None,
        live: None,
        gates: Mutex::default(),
        saves: None,
        egs: Egs::new(1, "x".repeat(64)).unwrap(),
        calls: Semaphore::new(16),
    });
    listen(
        routes(Router::new().route("/lobby/{action}", post(route)))
            .layer(axum::middleware::map_response(no_store))
            .with_state(state),
    )
    .await
}

fn client() -> Client {
    Client::builder()
        .redirect(Policy::none())
        .no_proxy()
        .build()
        .unwrap()
}

fn start(base: &str) -> reqwest::RequestBuilder {
    client()
        .post(format!("{base}/lobby/github/start"))
        .header(header::ORIGIN, ORIGIN)
        .json(&json!({}))
}

#[tokio::test]
async fn disabled_by_default_and_start_is_same_origin_only() {
    let disabled = lobby(None).await;
    assert_eq!(start(&disabled).send().await.unwrap().status(), 404);
    let origin = ORIGIN.to_owned();
    let config = GitHub::new(CLIENT_ID.into(), SECRET.into(), origin).unwrap();
    let base = lobby(Some(config)).await;
    let url = format!("{base}/lobby/github/start");
    for body in [json!({}), json!({"playerId":"alice"})] {
        let response = client()
            .post(&url)
            .header(header::ORIGIN, "https://other.example.invalid")
            .json(&body)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 403);
    }
    assert_eq!(start(&base).send().await.unwrap().status(), 200);
}

// SHA-256 PKCE conformance vector from RFC 7636, Appendix B.
#[test]
fn s256_and_callback_origin_are_canonical() {
    assert_eq!(
        challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
    );
    for host in [
        "http://game.example.invalid",
        "https://game.example.invalid/",
        "https://other@game.example.invalid",
        "https://game.example.invalid#target",
        "https://game.example.invalid?redirect=elsewhere",
    ] {
        assert!(GitHub::new(CLIENT_ID.into(), SECRET.into(), host.into()).is_err());
    }
}

#[derive(Default)]
struct Provider {
    expected: Mutex<String>,
    exchanges: std::sync::atomic::AtomicUsize,
    lookups: std::sync::atomic::AtomicUsize,
}

use std::sync::atomic::Ordering::SeqCst;

async fn grant(
    State(mock): State<Arc<Provider>>,
    headers: HeaderMap,
    axum::Form(fields): axum::Form<HashMap<String, String>>,
) -> Response {
    mock.exchanges.fetch_add(1, SeqCst);
    assert_eq!(headers[header::ACCEPT], "application/json");
    assert_eq!(fields.len(), 5);
    assert_eq!(fields["client_id"], CLIENT_ID);
    assert!(fields["client_secret"] == SECRET);
    assert_eq!(fields["redirect_uri"], format!("{ORIGIN}{CALLBACK}"));
    let verifier = &fields["code_verifier"];
    assert_eq!(verifier.len(), 64);
    if challenge(verifier) != *mock.expected.lock().await {
        return Status::FORBIDDEN.into_response();
    }
    let code = &fields["code"];
    match code.as_str() {
   "redirect"=>Redirect::temporary("/user").into_response(),
   "failure"=>Json(json!({"error":"bad_verification_code","error_description":SECRET})).into_response(),
   "excess"=>Json(json!({"access_token":TOKEN,"token_type":"bearer","scope":"repo"})).into_response(),
   "oversized"=>"x".repeat(32769).into_response(),
   "ok"|"unmapped"|"bot"=>Json(json!({"access_token":format!("{TOKEN}-{code}"),"token_type":"bearer","scope":"","refresh_token":"never-expose"})).into_response(),
   _=>Status::BAD_REQUEST.into_response(),
 }
}

async fn profile(State(mock): State<Arc<Provider>>, headers: HeaderMap) -> Json<Value> {
    mock.lookups.fetch_add(1, SeqCst);
    assert_eq!(headers[header::ACCEPT], "application/vnd.github+json");
    assert_eq!(headers["x-github-api-version"], "2026-03-10");
    assert!(headers.contains_key(header::USER_AGENT));
    let token = headers[header::AUTHORIZATION].to_str().unwrap();
    assert!(token.starts_with(&format!("Bearer {TOKEN}-")));
    // A mutable login that looks like a configured player is not proof of identity.
    Json(json!({"id":if token.ends_with("unmapped"){99}else{42},
 "login":"alice","type":if token.ends_with("bot"){"Bot"}else{"User"}}))
}

async fn setup() -> (String, Arc<Provider>) {
    let mock = Arc::new(Provider::default());
    let issuer = listen(
        Router::new()
            .route("/login/oauth/access_token", post(grant))
            .route("/user", get(profile))
            .with_state(mock.clone()),
    )
    .await;
    let mut gh = GitHub::new(CLIENT_ID.into(), SECRET.into(), ORIGIN.into()).unwrap();
    gh.mock = Some(issuer);
    (lobby(Some(gh)).await, mock)
}

struct Attempt {
    base: String,
    state: String,
    key: String,
    cookie: String,
}
impl Attempt {
    async fn new(base: &str, mock: &Provider) -> Self {
        let response = start(base).send().await.unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
        let raw = response.headers()[header::SET_COOKIE].to_str().unwrap();
        for flag in [
            "Path=/",
            "Secure",
            "HttpOnly",
            "SameSite=Lax",
            "Max-Age=300",
        ] {
            assert!(raw.contains(flag))
        }
        assert!(!raw.contains("Domain="));
        let cookie = raw.split(';').next().unwrap().to_owned();
        let result: Value = response.json().await.unwrap();
        assert_eq!(result.as_object().unwrap().len(), 3);
        assert!(!result.to_string().contains(SECRET));
        let key = result["flowId"].as_str().unwrap().to_owned();
        let url = Url::parse(result["authorizeUrl"].as_str().unwrap()).unwrap();
        assert_eq!(url.origin().ascii_serialization(), "https://github.com");
        assert_eq!(url.path(), "/login/oauth/authorize");
        assert!(!url.as_str().contains(&key));
        let query: HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(query["code_challenge_method"], "S256");
        assert_eq!(query["client_id"], CLIENT_ID);
        assert_eq!(query["scope"], "");
        assert_eq!(query["redirect_uri"], format!("{ORIGIN}{CALLBACK}"));
        *mock.expected.lock().await = query["code_challenge"].clone();
        Self {
            base: base.into(),
            key,
            cookie,
            state: query["state"].clone(),
        }
    }
    fn callback(&self, code: &str) -> reqwest::RequestBuilder {
        client()
            .get(format!(
                "{}{CALLBACK}?state={}&{code}",
                self.base, self.state
            ))
            .header(header::COOKIE, &self.cookie)
    }
    fn poll(&self, key: &str) -> reqwest::RequestBuilder {
        client()
            .post(format!("{}/lobby/github/finish", self.base))
            .header(header::COOKIE, &self.cookie)
            .header(header::ORIGIN, ORIGIN)
            .bearer_auth(key)
            .json(&json!({}))
    }
}

#[tokio::test]
async fn one_browser_one_proof_one_claim() {
    let (base, mock) = setup().await;
    let other = Attempt::new(&base, &mock).await;
    let a = Attempt::new(&base, &mock).await;
    assert_eq!(a.poll(&a.key).send().await.unwrap().status(), 202);
    assert_eq!(a.poll(&other.key).send().await.unwrap().status(), 403);
    let target = format!("{base}{CALLBACK}?state={}&code=ok", a.state);
    assert_eq!(
        client()
            .get(&target)
            .header(header::COOKIE, &other.cookie)
            .send()
            .await
            .unwrap()
            .status(),
        403
    );
    assert_eq!(client().get(&target).send().await.unwrap().status(), 403);
    for payload in [
        "code=ok&state=again",
        "code=ok&code=ok",
        "code=ok&playerId=alice",
        "code=ok&error=denied",
    ] {
        assert_eq!(a.callback(payload).send().await.unwrap().status(), 400);
    }
    assert_eq!(mock.exchanges.load(SeqCst), 0);
    let (left, right) = tokio::join!(a.callback("code=ok").send(), a.callback("code=ok").send());
    let (left, right) = (left.unwrap(), right.unwrap());
    let (accepted, denied) = if left.status() == 303 {
        (left, right)
    } else {
        (right, left)
    };
    assert_eq!(accepted.status(), 303);
    assert_eq!(accepted.headers()[header::LOCATION], COMPLETE);
    assert_eq!(accepted.headers()[header::REFERRER_POLICY], "no-referrer");
    assert_eq!(denied.status(), 403);
    assert_eq!(mock.exchanges.load(SeqCst), 1);
    assert_eq!(mock.lookups.load(SeqCst), 1);
    let (one, two) = tokio::join!(a.poll(&a.key).send(), a.poll(&a.key).send());
    let (one, two) = (one.unwrap(), two.unwrap());
    let (valid, replayed) = if one.status() == 200 {
        (one, two)
    } else {
        (two, one)
    };
    assert_eq!(replayed.status(), 403);
    let body = valid.text().await.unwrap();
    for private in [SECRET, TOKEN, "never-expose", "alice"] {
        assert!(!body.contains(private));
    }
    let claim: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(claim.as_object().unwrap().len(), 2);
    let login = || {
        client()
            .post(format!("{base}/lobby/claimLogin"))
            .bearer_auth(claim["loginCode"].as_str().unwrap())
            .json(&json!({}))
    };
    let account: Value = login().send().await.unwrap().json().await.unwrap();
    assert_eq!(account["playerId"], "alice");
    assert_eq!(login().send().await.unwrap().status(), 401);
}

#[tokio::test]
async fn callback_refuses_unmapped_accounts_redirects_and_provider_errors() {
    let (base, mock) = setup().await;
    for input in [
        "error=access_denied",
        "code=redirect",
        "code=failure",
        "code=excess",
        "code=oversized",
        "code=unmapped",
        "code=bot",
    ] {
        let flow = Attempt::new(&base, &mock).await;
        let response = flow.callback(input).send().await.unwrap();
        assert_eq!(response.status(), 303);
        assert_eq!(response.headers()[header::LOCATION], COMPLETE);
        assert!(response.text().await.unwrap().is_empty());
        assert_eq!(flow.poll(&flow.key).send().await.unwrap().status(), 403);
        assert_eq!(flow.callback("code=ok").send().await.unwrap().status(), 403);
    }
    assert_eq!(mock.exchanges.load(SeqCst), 6);
    assert_eq!(mock.lookups.load(SeqCst), 2);
}

#[tokio::test]
async fn a_new_attempt_in_same_browser_invalidates_previous_state() {
    let (base, mock) = setup().await;
    let old = Attempt::new(&base, &mock).await;
    assert_eq!(
        start(&base)
            .header(header::COOKIE, &old.cookie)
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    assert_eq!(old.callback("code=ok").send().await.unwrap().status(), 403);
    assert_eq!(old.poll(&old.key).send().await.unwrap().status(), 403);
    assert_eq!(mock.exchanges.load(SeqCst), 0);
}
