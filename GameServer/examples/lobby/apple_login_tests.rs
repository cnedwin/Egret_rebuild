// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::identity::Logins;

#[test]
fn challenges_are_single_use_and_bound_to_the_session_and_existing_identity() {
    let mut logins = Logins::configured(
        r#"[{"provider":"apple","subject":"subject","playerId":"alice"}]"#,
        |_| true,
    )
    .unwrap();
    let start = logins.apple_start(Some("alice-session"), 10).unwrap();
    let state = start["state"].as_str().unwrap();
    let snapshot = serde_json::to_string(&logins).unwrap();
    for secret in [state, start["nonce"].as_str().unwrap(), "alice-session"] {
        assert!(!snapshot.contains(secret));
    }
    assert!(logins.apple_take(state, Some("different"), 11).is_err());
    assert!(logins.apple_take(state, None, 11).is_err());
    let challenge = logins.apple_take(state, Some("alice-session"), 11).unwrap();
    assert!(logins.apple_take(state, Some("alice-session"), 11).is_err());
    let who = Identity::new("apple".into(), "subject".into());
    let unknown = Identity::new("apple".into(), "other".into());
    assert!(logins.apple_player(&unknown, &challenge, 11).is_err());
    assert_eq!(logins.apple_player(&who, &challenge, 11).unwrap(), "alice");
    let code = logins.issue(&who, 12).unwrap();
    logins.apple_revoke("alice");
    assert!(
        logins
            .peek(code["loginCode"].as_str().unwrap(), 12)
            .is_err()
    );
    assert!(logins.apple_player(&who, &challenge, 12).is_err());
    let start = logins.apple_start(None, 12).unwrap();
    let old = logins
        .apple_take(start["state"].as_str().unwrap(), None, 13)
        .unwrap();
    assert!(logins.apple_player(&who, &old, 13).is_ok());
    assert!(
        logins
            .apple_player(&who, &old, start["expiresAt"].as_u64().unwrap())
            .is_err()
    );
}

#[test]
fn a_serialized_snapshot_preserves_challenges_and_limits_pending_logins() {
    let mut logins = Logins::default();
    let start = logins.apple_start(None, 10).unwrap();
    for _ in 1..256 {
        logins.apple_start(None, 10).unwrap();
    }
    assert_eq!(logins.apple_start(None, 11), Err(Status::TOO_MANY_REQUESTS));
    let snapshot = serde_json::to_vec(&logins).unwrap();
    let mut peer: Logins = serde_json::from_slice(&snapshot).unwrap();
    assert!(
        peer.apple_take(start["state"].as_str().unwrap(), None, 11)
            .is_ok()
    );
    let expiry = start["expiresAt"].as_u64().unwrap();
    peer.expire(expiry);
    assert!(peer.apple_start(None, expiry).is_ok());
}

// Generate in-memory test-only SIWA credentials. The RSA issuer uses the
// system openssl on Unix, with its temporary key removed on Drop.
#[cfg(unix)]
mod local {
    use super::super::super::{Accounts, Egs, Registry, no_store, route, seconds};
    use super::*;
    use axum::{Form, routing::get};
    use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD as B64};
    use reqwest::Client;
    use ring::{
        rand::SystemRandom,
        signature::{self, KeyPair},
    };
    use sha2::{Digest, Sha256};
    use std::{
        collections::HashMap,
        io::Write,
        process::{Command, Stdio},
        sync::atomic::{AtomicUsize, Ordering::SeqCst},
    };
    use tokio::{
        net::TcpListener,
        sync::{Mutex, Semaphore},
    };

    const ID: &str = "dev.egret.test";
    const DELETE: &str = "https://studio.example.invalid/account/delete";
    const CODE: &str = "one-use-code";

    struct Mock {
        key: tempfile::NamedTempFile,
        jwk: Value,
        client_key: Vec<u8>,
        token: Mutex<String>,
        requests: AtomicUsize,
        exchanges: AtomicUsize,
        revocations: AtomicUsize,
        fail_revoke: std::sync::atomic::AtomicBool,
    }

    impl Mock {
        fn new(client_key: Vec<u8>) -> Self {
            let key = tempfile::NamedTempFile::new().unwrap();
            let status = Command::new("openssl")
                .args(["genrsa", "-out"])
                .arg(key.path())
                .arg("2048")
                .output()
                .unwrap()
                .status;
            assert!(status.success());
            let result = Command::new("openssl")
                .args(["rsa", "-noout", "-modulus", "-in"])
                .arg(key.path())
                .output()
                .unwrap();
            assert!(result.status.success());
            let raw = String::from_utf8(result.stdout).unwrap();
            let hex = raw.trim().strip_prefix("Modulus=").unwrap();
            let n: Vec<u8> = (0..hex.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
                .collect();
            Self {
                key,
                client_key,
                jwk: json!({"kid":"local","alg":"RS256","kty":"RSA","use":"sig","n":B64.encode(n),"e":"AQAB"}),
                token: Mutex::default(),
                requests: AtomicUsize::default(),
                exchanges: AtomicUsize::default(),
                revocations: AtomicUsize::default(),
                fail_revoke: Default::default(),
            }
        }

        fn token(&self, nonce: &Value, subject: &str, overrides: Value) -> String {
            let now = seconds().unwrap();
            let mut claims = json!({"iss":"https://appleid.apple.com","aud":ID,"exp":now+120,"iat":now,
          "nonce":nonce,"sub":subject,"c_hash":B64.encode(&Sha256::digest(CODE.as_bytes())[..16])});
            for (field, value) in overrides.as_object().unwrap() {
                if value.is_null() {
                    claims.as_object_mut().unwrap().remove(field);
                } else {
                    claims[field] = value.clone();
                }
            }
            let header = json!({"kid":"local","alg":"RS256","typ":"JWT"});
            let message = format!(
                "{}.{}",
                B64.encode(header.to_string()),
                B64.encode(claims.to_string())
            );
            let mut signer = Command::new("openssl")
                .args(["dgst", "-sha256", "-sign"])
                .arg(self.key.path())
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            signer
                .stdin
                .take()
                .unwrap()
                .write_all(message.as_bytes())
                .unwrap();
            let output = signer.wait_with_output().unwrap();
            assert!(output.status.success());
            format!("{message}.{}", B64.encode(output.stdout))
        }

        fn check_client(&self, fields: &HashMap<String, String>) {
            assert_eq!(fields["client_id"], ID);
            let (message, sig) = fields["client_secret"].rsplit_once('.').unwrap();
            signature::UnparsedPublicKey::new(
                &signature::ECDSA_P256_SHA256_FIXED,
                &self.client_key,
            )
            .verify(message.as_bytes(), &B64.decode(sig).unwrap())
            .unwrap();
            let (head, body) = message.split_once('.').unwrap();
            let json =
                |value: &str| serde_json::from_slice::<Value>(&B64.decode(value).unwrap()).unwrap();
            assert_eq!(json(head), json!({"alg":"ES256","kid":"AAAAA00001"}));
            let claims = json(body);
            assert_eq!(claims["iss"], "TEAM123456");
            assert_eq!(claims["aud"], "https://appleid.apple.com");
            assert_eq!(claims["sub"], ID);
            assert_eq!(
                claims["exp"].as_u64().unwrap() - claims["iat"].as_u64().unwrap(),
                300
            );
        }
    }

    async fn keys(State(mock): State<Arc<Mock>>) -> Json<Value> {
        mock.requests.fetch_add(1, SeqCst);
        Json(json!({"keys":[mock.jwk]}))
    }
    async fn exchange(
        State(mock): State<Arc<Mock>>,
        Form(fields): Form<HashMap<String, String>>,
    ) -> Json<Value> {
        mock.check_client(&fields);
        assert_eq!(fields["grant_type"], "authorization_code");
        assert_eq!(fields["code"], CODE);
        mock.exchanges.fetch_add(1, SeqCst);
        Json(json!({"id_token":mock.token.lock().await.clone(),"refresh_token":"only-on-server"}))
    }
    async fn revoke(
        State(mock): State<Arc<Mock>>,
        Form(fields): Form<HashMap<String, String>>,
    ) -> Status {
        mock.check_client(&fields);
        assert_eq!(fields["token_type_hint"], "refresh_token");
        assert_eq!(fields["token"], "only-on-server");
        mock.revocations.fetch_add(1, SeqCst);
        if mock.fail_revoke.load(SeqCst) {
            return Status::BAD_GATEWAY;
        }
        Status::OK
    }

    async fn listen(app: Router) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        address
    }

    struct Fixture {
        base: String,
        client: Client,
        mock: Arc<Mock>,
    }
    impl Fixture {
        async fn new() -> Self {
            let rng = SystemRandom::new();
            let algorithm = &signature::ECDSA_P256_SHA256_FIXED_SIGNING;
            let raw = signature::EcdsaKeyPair::generate_pkcs8(algorithm, &rng).unwrap();
            let key = signature::EcdsaKeyPair::from_pkcs8(algorithm, raw.as_ref(), &rng).unwrap();
            let mock = Arc::new(Mock::new(key.public_key().as_ref().to_vec()));
            let mut apple = Apple::new(
                ID.into(),
                "TEAM123456".into(),
                "AAAAA00001".into(),
                key,
                Some(DELETE.into()),
            )
            .unwrap();
            apple.mock = Some(
                listen(
                    Router::new()
                        .route("/auth/keys", get(keys))
                        .route("/auth/token", post(exchange))
                        .route("/auth/revoke", post(revoke))
                        .with_state(mock.clone()),
                )
                .await,
            );
            let logins=Logins::configured(r#"[{"provider":"apple","subject":"linked","playerId":"alice"},{"provider":"apple","subject":"second","playerId":"bob"}]"#, |_|true).unwrap();
            let state = Arc::new(Lobby {
                accounts: Box::new(Accounts {
                    proofs: Default::default(),
                    players: ["alice".to_string(), "bob".to_string()]
                        .into_iter()
                        .collect(),
                }),
                local: Some(Mutex::new(Registry::new(None, logins))),
                github: None,
                storekit: None,
                apple: Some(apple),
                live: None,
                gates: Mutex::default(),
                saves: None,
                egs: Egs::new(1, "x".repeat(64)).unwrap(),
                calls: Semaphore::new(16),
            });
            let base = listen(
                routes(Router::new().route("/lobby/{action}", post(route)))
                    .layer(axum::middleware::map_response(no_store))
                    .with_state(state),
            )
            .await;
            Self {
                base,
                client: Client::builder().no_proxy().build().unwrap(),
                mock,
            }
        }

        async fn call(&self, path: &str, data: Value, token: Option<&str>) -> (Status, Value) {
            let mut request = self
                .client
                .post(format!("{}/lobby/{path}", self.base))
                .body(data.to_string());
            if let Some(token) = token {
                request = request.bearer_auth(token);
            }
            let response = request.send().await.unwrap();
            assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
            let status = response.status();
            let bytes = response.bytes().await.unwrap();
            if status != Status::OK {
                assert!(bytes.is_empty());
                return (status, Value::Null);
            }
            assert!(!String::from_utf8_lossy(&bytes).contains("only-on-server"));
            (status, serde_json::from_slice(&bytes).unwrap())
        }

        async fn proof(&self, session: Option<&str>, subject: &str, changes: Value) -> Value {
            let action = if session.is_some() { "revoke" } else { "login" };
            let (status, reply) = self
                .call("apple/start", json!({"action":action}), session)
                .await;
            assert_eq!(status, Status::OK);
            let token = self.mock.token(&reply["nonce"], subject, changes);
            *self.mock.token.lock().await = token.clone();
            json!({"state":reply["state"],"authorizationCode":CODE,"identityToken":token})
        }
    }

    #[tokio::test]
    async fn real_signatures_one_challenge_one_exchange_claim_revocation_and_account_page() {
        let f = Fixture::new().await;
        let proof = f.proof(None, "linked", json!({})).await;
        let (one, two) = tokio::join!(
            f.call("apple/finish", proof.clone(), None),
            f.call("apple/finish", proof, None)
        );
        let (ok, deny) = if one.0 == Status::OK {
            (one, two)
        } else {
            (two, one)
        };
        assert_eq!((ok.0, deny.0), (Status::OK, Status::UNAUTHORIZED));
        assert_eq!(f.mock.exchanges.load(SeqCst), 1);
        let code = ok.1["loginCode"].as_str().unwrap();
        assert_eq!(code.len(), 64);
        let (status, login) = f.call("claimLogin", json!({}), Some(code)).await;
        assert_eq!(status, Status::OK);
        assert_eq!(login["playerId"], "alice");
        assert_eq!(
            f.call("claimLogin", json!({}), Some(code)).await.0,
            Status::UNAUTHORIZED
        );
        let session = login["session"].as_str();
        assert_eq!(
            f.call("apple/account", json!({}), session).await.1,
            json!({"deletionURL":DELETE})
        );
        let wrong = f.proof(session, "second", json!({})).await;
        assert_eq!(
            f.call("apple/finish", wrong, session).await.0,
            Status::FORBIDDEN
        );
        assert_eq!(f.mock.revocations.load(SeqCst), 0);
        let proof = f.proof(session, "linked", json!({})).await;
        assert_eq!(
            f.call("apple/finish", proof.clone(), None).await.0,
            Status::UNAUTHORIZED
        );
        assert_eq!(
            f.call("apple/finish", proof, session).await.1,
            json!({"revoked":true})
        );
        assert_eq!(f.mock.revocations.load(SeqCst), 1);
        assert_eq!(
            f.call("apple/account", json!({}), session).await.0,
            Status::UNAUTHORIZED
        );
        assert_eq!(f.mock.requests.load(SeqCst), 1);
    }

    #[tokio::test]
    async fn provider_failure_never_reports_revocation_or_keeps_the_old_session_live() {
        let f = Fixture::new().await;
        let proof = f.proof(None, "linked", json!({})).await;
        let login = f.call("apple/finish", proof, None).await.1;
        let signed = f
            .call("claimLogin", json!({}), login["loginCode"].as_str())
            .await
            .1;
        let session = signed["session"].as_str();
        f.mock.fail_revoke.store(true, SeqCst);
        let proof = f.proof(session, "linked", json!({})).await;
        assert_eq!(
            f.call("apple/finish", proof, session).await.0,
            Status::SERVICE_UNAVAILABLE
        );
        assert_eq!(
            f.call("apple/account", json!({}), session).await.0,
            Status::UNAUTHORIZED
        );
    }

    #[tokio::test]
    async fn exchanged_token_can_omit_code_hash_but_must_agree_with_the_first_token() {
        let f = Fixture::new().await;
        for (subject, change, expected) in [
            ("linked", json!({"c_hash":null}), Status::OK),
            (
                "linked",
                json!({"c_hash":"incorrect"}),
                Status::UNAUTHORIZED,
            ),
            ("second", json!({"c_hash":null}), Status::UNAUTHORIZED),
            ("linked", json!({"nonce":null}), Status::UNAUTHORIZED),
        ] {
            let (_, challenge) = f.call("apple/start", json!({"action":"login"}), None).await;
            let native = f.mock.token(&challenge["nonce"], "linked", json!({}));
            *f.mock.token.lock().await = f.mock.token(&challenge["nonce"], subject, change);
            let proof =
                json!({"state":challenge["state"],"authorizationCode":CODE,"identityToken":native});
            assert_eq!(f.call("apple/finish", proof, None).await.0, expected);
        }
    }

    #[tokio::test]
    async fn rejected_proofs_never_grant_session_or_transmit_unverified_codes() {
        let f = Fixture::new().await;
        assert_eq!(
            f.call("apple/start", json!({"action":"revoke"}), None)
                .await
                .0,
            Status::UNAUTHORIZED
        );
        assert_eq!(
            f.call("apple/account", json!({}), None).await.0,
            Status::UNAUTHORIZED
        );
        assert_eq!(
            f.call("apple/start?token=a", json!({"action":"login"}), None)
                .await
                .0,
            Status::BAD_REQUEST
        );
        assert_eq!(
            f.call(
                "apple/start",
                json!({"action":"login","playerId":"alice"}),
                None
            )
            .await
            .0,
            Status::BAD_REQUEST
        );
        assert_eq!(
            f.call("apple/finish", json!({"value":"x".repeat(18000)}), None)
                .await
                .0,
            Status::PAYLOAD_TOO_LARGE
        );
        let now = seconds().unwrap();
        for change in [
            json!({"aud":"wrong"}),
            json!({"iss":"http://appleid.apple.com"}),
            json!({"exp":now}),
            json!({"iat":now+600}),
            json!({"iat":now-361}),
            json!({"c_hash":"wrong"}),
            json!({"c_hash":null}),
            json!({"nonce":"wrong"}),
            json!({"sub":""}),
        ] {
            let proof = f.proof(None, "linked", change).await;
            assert_eq!(
                f.call("apple/finish", proof, None).await.0,
                Status::UNAUTHORIZED
            );
        }
        let mut proof = f.proof(None, "linked", json!({})).await;
        let (message, _) = proof["identityToken"]
            .as_str()
            .unwrap()
            .rsplit_once('.')
            .unwrap();
        proof["identityToken"] = json!(format!("{message}.{}", B64.encode([0u8; 256])));
        assert_eq!(
            f.call("apple/finish", proof, None).await.0,
            Status::UNAUTHORIZED
        );
        let proof = f.proof(None, "unknown", json!({})).await;
        assert_eq!(
            f.call("apple/finish", proof, None).await.0,
            Status::FORBIDDEN
        );
        assert_eq!(f.mock.exchanges.load(SeqCst), 0);
        let proof = f.proof(None, "linked", json!({})).await;
        let _different = f.proof(None, "second", json!({})).await;
        assert_eq!(
            f.call("apple/finish", proof, None).await.0,
            Status::UNAUTHORIZED
        );
        assert_eq!(f.mock.exchanges.load(SeqCst), 1);
        assert_eq!(f.mock.requests.load(SeqCst), 1);
    }
}
