// SPDX-License-Identifier: Apache-2.0
//! Verify Sign in with Apple assertions before accepting an existing player.
//! https://appleid.apple.com/.well-known/openid-configuration
//! https://developer.apple.com/documentation/signinwithapple/verifying-a-user
//! https://developer.apple.com/documentation/signinwithapplerestapi/revoke-tokens
use super::super::seconds;
use crate::identity::AppleChallenge;
use anyhow::{Result, ensure};
use axum::http::StatusCode as Status;
use base64::{
    Engine as _,
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD as URL64},
};
use reqwest::{Client, RequestBuilder, Url, redirect::Policy};
use ring::{
    rand::SystemRandom,
    signature::{
        ECDSA_P256_SHA256_FIXED_SIGNING as ES256, EcdsaKeyPair,
        RSA_PKCS1_2048_8192_SHA256 as RS256, RsaPublicKeyComponents,
    },
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    path::Path,
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, Semaphore};

const ISSUER: &str = "https://appleid.apple.com";
const UNAVAILABLE: Status = Status::SERVICE_UNAVAILABLE;
const DENIED: Status = Status::UNAUTHORIZED;

pub(crate) struct Apple {
    client: String,
    team: String,
    kid: String,
    signing: EcdsaKeyPair,
    http: Client,
    keys: Mutex<Cache>,
    pub(super) slots: Semaphore,
    pub(super) deletion_url: Option<String>,
    #[cfg(test)]
    pub(super) mock: Option<String>,
}

#[derive(Deserialize)]
struct Key {
    kid: String,
    kty: String,
    alg: String,
    r#use: String,
    n: String,
    e: String,
}
#[derive(Deserialize)]
struct KeySet {
    keys: Vec<Key>,
}

#[derive(Default)]
struct Cache {
    fetched: Option<Instant>,
    attempted: Option<Instant>,
    keys: Vec<Key>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Header {
    kid: String,
    alg: String,
    typ: Option<String>,
}
#[derive(Deserialize)]
struct Claims {
    iss: String,
    aud: String,
    sub: String,
    exp: u64,
    iat: u64,
    nonce: String,
    #[serde(default, deserialize_with = "present_string")]
    c_hash: Option<String>,
}

fn present_string<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    String::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
struct Grant {
    id_token: String,
    refresh_token: String,
}

fn id(value: &str) -> bool {
    value.len() == 10
        && value
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

fn deletion_page(url: &str) -> bool {
    url.len() <= 1024
        && url.bytes().all(|b| b.is_ascii_graphic())
        && Url::parse(url).is_ok_and(|u| {
            u.scheme() == "https"
                && u.username().is_empty()
                && u.password().is_none()
                && u.domain().is_some_and(|d| d.contains('.'))
                && u.query().is_none()
                && u.fragment().is_none()
                && u.path() != "/"
                && u.as_str() == url
        })
}

fn signing_key(path: &Path) -> Option<EcdsaKeyPair> {
    let metadata = fs::symlink_metadata(path).ok()?;
    if !path.is_absolute() || !metadata.is_file() || metadata.len() > 16384 {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if metadata.mode() & 0o077 != 0 || metadata.nlink() != 1 {
            return None;
        }
    }
    let pem = fs::read_to_string(path).ok()?;
    let body = pem
        .trim()
        .strip_prefix("-----BEGIN PRIVATE KEY-----")?
        .strip_suffix("-----END PRIVATE KEY-----")?;
    let der = STANDARD.decode(body.lines().collect::<String>()).ok()?;
    EcdsaKeyPair::from_pkcs8(&ES256, &der, &SystemRandom::new()).ok()
}

// Only a fixed Apple endpoint is ever contacted. Do not log provider bodies,
// key paths, authorization codes, tokens or client-secret JWTs.
async fn fetch<T: DeserializeOwned>(request: RequestBuilder) -> Result<T, Status> {
    let mut response = request.send().await.map_err(|_| UNAVAILABLE)?;
    if response.status() != Status::OK {
        return Err(if response.status() == Status::BAD_REQUEST {
            DENIED
        } else {
            UNAVAILABLE
        });
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| UNAVAILABLE)? {
        if data.len() + chunk.len() > 32768 {
            return Err(UNAVAILABLE);
        }
        data.extend_from_slice(&chunk);
    }
    if data.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(UNAVAILABLE);
    }
    serde_json::from_slice(&data).map_err(|_| UNAVAILABLE)
}

fn decode<T: DeserializeOwned>(text: &str) -> Result<T, Status> {
    let data = URL64.decode(text).map_err(|_| DENIED)?;
    if data.iter().find(|b| !b.is_ascii_whitespace()) != Some(&b'{') {
        return Err(DENIED);
    }
    serde_json::from_slice(&data).map_err(|_| DENIED)
}

impl Apple {
    pub(crate) fn load() -> Result<Option<Self>> {
        let read = |suffix: &str| env::var_os(format!("EGS_LOBBY_APPLE_{suffix}"));
        let settings = ["CLIENT_ID", "TEAM_ID", "KEY_ID", "KEY_FILE", "DELETION_URL"].map(read);
        if settings.iter().all(Option::is_none) {
            return Ok(None);
        }
        let [client, team, kid, path, deletion] = settings;
        let (Some(client), Some(team), Some(kid), Some(path)) = (client, team, kid, path) else {
            anyhow::bail!("Set all Apple sign-in credentials together");
        };
        let utf8 = |s: std::ffi::OsString| {
            s.into_string()
                .map_err(|_| anyhow::anyhow!("Invalid Apple sign-in configuration"))
        };
        let signing = signing_key(Path::new(&path))
            .ok_or_else(|| anyhow::anyhow!("Expected a private Apple sign-in key file"))?;
        Self::new(
            utf8(client)?,
            utf8(team)?,
            utf8(kid)?,
            signing,
            deletion.map(utf8).transpose()?,
        )
        .map(Some)
    }

    pub(super) fn new(
        client: String,
        team: String,
        kid: String,
        signing: EcdsaKeyPair,
        deletion_url: Option<String>,
    ) -> Result<Self> {
        ensure!(
            client.len() <= 255
                && client.contains('.')
                && client.split('.').all(|part| !part.is_empty()
                    && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
                && id(&team)
                && id(&kid)
                && deletion_url.as_deref().is_none_or(deletion_page),
            "Invalid Apple sign-in configuration"
        );
        let http = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .timeout(Duration::from_secs(5))
            .user_agent("Egret-Game-Server")
            .build()?;
        Ok(Self {
            client,
            team,
            kid,
            signing,
            deletion_url,
            http,
            keys: Mutex::default(),
            slots: Semaphore::new(8),
            #[cfg(test)]
            mock: None,
        })
    }

    pub(crate) fn scope(&self) -> (&str, &str) {
        (&self.team, &self.client)
    }

    fn endpoint(&self, path: &str) -> String {
        #[cfg(test)]
        if let Some(base) = &self.mock {
            return format!("{base}{path}");
        }
        format!("{ISSUER}{path}")
    }

    // Serialize key rotation. Unknown key IDs cannot cause one fetch per request.
    async fn key(&self, kid: &str) -> Result<RsaPublicKeyComponents<Vec<u8>>, Status> {
        let mut cache = self.keys.lock().await;
        let stale = cache
            .fetched
            .is_none_or(|t| t.elapsed() >= Duration::from_secs(3600));
        if (stale || !cache.keys.iter().any(|k| k.kid == kid))
            && cache
                .attempted
                .is_none_or(|t| t.elapsed() >= Duration::from_secs(30))
        {
            cache.attempted = Some(Instant::now());
            let response: KeySet = fetch(self.http.get(self.endpoint("/auth/keys"))).await?;
            if !(1..=32).contains(&response.keys.len()) {
                return Err(UNAVAILABLE);
            }
            cache.keys = response.keys;
            cache.fetched = Some(Instant::now());
        }
        if cache
            .fetched
            .is_none_or(|t| t.elapsed() >= Duration::from_secs(3600))
        {
            return Err(UNAVAILABLE);
        }
        let mut keys = cache.keys.iter().filter(|k| k.kid == kid);
        let key = keys.next().ok_or(DENIED)?;
        if keys.next().is_some() || key.kty != "RSA" || key.alg != "RS256" || key.r#use != "sig" {
            return Err(DENIED);
        }
        Ok(RsaPublicKeyComponents {
            n: URL64.decode(&key.n).map_err(|_| DENIED)?,
            e: URL64.decode(&key.e).map_err(|_| DENIED)?,
        })
    }

    pub(super) async fn verify(
        &self,
        token: &str,
        code: &str,
        challenge: &AppleChallenge,
    ) -> Result<String, Status> {
        self.id_token(token, code, challenge, true).await
    }

    // OpenID Connect Core 3.3.2.11 and 3.3.3.6. Only the token endpoint
    // may omit c_hash when the original response included a code and ID token.
    async fn id_token(
        &self,
        token: &str,
        code: &str,
        challenge: &AppleChallenge,
        issued_with_code: bool,
    ) -> Result<String, Status> {
        let (message, signature) = token.rsplit_once('.').ok_or(DENIED)?;
        let (head, payload) = message.split_once('.').ok_or(DENIED)?;
        let header: Header = decode(head)?;
        if header.alg != "RS256"
            || header.typ.is_some_and(|t| t != "JWT")
            || !(1..=128).contains(&header.kid.len())
            || !header.kid.bytes().all(|b| b.is_ascii_graphic())
        {
            return Err(DENIED);
        }
        let signature = URL64.decode(signature).map_err(|_| DENIED)?;
        if !(256..=1024).contains(&signature.len()) {
            return Err(DENIED);
        }
        self.key(&header.kid)
            .await?
            .verify(&RS256, message.as_bytes(), &signature)
            .map_err(|_| DENIED)?;
        let claims: Claims = decode(payload)?;
        let now = seconds()?;
        if claims.iss != ISSUER
            || claims.aud != self.client
            || claims.exp <= now
            || claims.exp <= claims.iat
            || claims.iat > now + 60
            || claims.iat < now.saturating_sub(360)
            || !(1..=128).contains(&claims.sub.len())
            || !claims.sub.bytes().all(|b| b.is_ascii_graphic())
            || <[u8; 32]>::from(Sha256::digest(claims.nonce.as_bytes())) != challenge.nonce_hash
            || (issued_with_code && claims.c_hash.is_none())
            || claims
                .c_hash
                .is_some_and(|hash| hash != URL64.encode(&Sha256::digest(code.as_bytes())[..16]))
        {
            return Err(DENIED);
        }
        Ok(claims.sub)
    }

    fn secret(&self) -> Result<String, Status> {
        let now = seconds()?;
        let header = json!({"kid":self.kid,"alg":"ES256"});
        let claims =
            json!({"iss":self.team,"sub":self.client,"aud":ISSUER,"iat":now,"exp":now+300});
        let message = format!(
            "{}.{}",
            URL64.encode(header.to_string()),
            URL64.encode(claims.to_string())
        );
        let signature = self
            .signing
            .sign(&SystemRandom::new(), message.as_bytes())
            .map_err(|_| UNAVAILABLE)?;
        Ok(format!("{message}.{}", URL64.encode(signature.as_ref())))
    }

    pub(super) async fn exchange(
        &self,
        code: &str,
        subject: &str,
        challenge: &AppleChallenge,
    ) -> Result<String, Status> {
        let request = self.http.post(self.endpoint("/auth/token")).form(&[
            ("client_id", self.client.as_str()),
            ("client_secret", &self.secret()?),
            ("grant_type", "authorization_code"),
            ("code", code),
        ]);
        let reply: Grant = fetch(request).await?;
        if self
            .id_token(&reply.id_token, code, challenge, false)
            .await?
            != subject
            || !(1..=8192).contains(&reply.refresh_token.len())
            || !reply.refresh_token.bytes().all(|b| b.is_ascii_graphic())
        {
            return Err(DENIED);
        }
        Ok(reply.refresh_token)
    }

    pub(super) async fn revoke(&self, refresh: &str) -> Result<(), Status> {
        let response = self
            .http
            .post(self.endpoint("/auth/revoke"))
            .form(&[
                ("client_id", self.client.as_str()),
                ("client_secret", &self.secret()?),
                ("token_type_hint", "refresh_token"),
                ("token", refresh),
            ])
            .send()
            .await
            .map_err(|_| UNAVAILABLE)?;
        if response.status() != Status::OK {
            return Err(UNAVAILABLE);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deletion_links_must_open_a_canonical_https_page() {
        assert!(deletion_page("https://publisher.example.invalid/delete"));
        for url in [
            "https://publisher.example.invalid",
            "https://publisher.example.invalid/",
            "https://publisher.example.invalid/delete?token=visible",
            "http://publisher.example.invalid/delete",
            "https://user@publisher.example.invalid/delete",
            "https://publisher.example.invalid/delete#example",
            "https://127.0.0.1/delete",
            "https://publisher.example.invalid/../delete",
        ] {
            assert!(!deletion_page(url));
        }
    }

    #[cfg(unix)]
    #[test]
    fn only_a_private_regular_pkcs8_file_can_sign() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("temporary.p8");
        let raw = EcdsaKeyPair::generate_pkcs8(&ES256, &SystemRandom::new()).unwrap();
        fs::write(
            &path,
            format!(
                "-----BEGIN PRIVATE KEY-----\n{}\n-----END PRIVATE KEY-----\n",
                STANDARD.encode(raw.as_ref())
            ),
        )
        .unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        assert!(signing_key(&path).is_some());
        let link = folder.path().join("alias");
        symlink(&path, &link).unwrap();
        assert!(signing_key(&link).is_none());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o640)).unwrap();
        assert!(signing_key(&path).is_none());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        fs::write(&path, "invalid").unwrap();
        assert!(signing_key(&path).is_none());
    }
}
