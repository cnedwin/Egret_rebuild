// SPDX-License-Identifier: Apache-2.0
//! Native Sign in with Apple. Only the EGS login code reaches the game.
//! Existing accounts belong to the operator, including account deletion.
#[path = "apple_tokens.rs"]
mod provider;
use super::{Auth, Empty, Identity, Lobby, parse};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Request, State},
    http::{StatusCode as Status, header},
    routing::post,
};
pub(super) use provider::Apple;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};
use tokio::time::timeout;

pub(super) fn routes(app: Router<Arc<Lobby>>) -> Router<Arc<Lobby>> {
    app.route("/lobby/apple/start", post(start))
        .route("/lobby/apple/finish", post(finish))
        .route("/lobby/apple/account", post(account))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Start {
    action: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Proof {
    state: String,
    identity_token: String,
    authorization_code: String,
}

type Reply = Result<Json<Value>, Status>;

fn hex(value: &str, length: usize) -> bool {
    value.len() == length
        && value
            .bytes()
            .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

// The RSDK HTTPS provider sends JSON as raw bytes. Credentials and assertions
// never appear in the URL. A revoke challenge and finish use the same session.
async fn read<T: serde::de::DeserializeOwned>(
    request: Request,
    max: usize,
) -> Result<(T, Option<String>), Status> {
    if request.uri().query().is_some() {
        return Err(Status::BAD_REQUEST);
    }
    let session = {
        let mut values = request.headers().get_all(header::AUTHORIZATION).iter();
        match values.next() {
            None => None,
            Some(first) => Some(
                first
                    .to_str()
                    .ok()
                    .and_then(|h| h.strip_prefix("Bearer "))
                    .filter(|token| values.next().is_none() && hex(token, 32))
                    .ok_or(Status::UNAUTHORIZED)?
                    .to_owned(),
            ),
        }
    };
    let bytes = timeout(Duration::from_secs(3), to_bytes(request.into_body(), max))
        .await
        .map_err(|_| Status::REQUEST_TIMEOUT)?
        .map_err(|_| Status::PAYLOAD_TOO_LARGE)?;
    Ok((parse(&bytes)?, session))
}

async fn account(State(lobby): State<Arc<Lobby>>, request: Request) -> Reply {
    let apple = lobby.apple.as_ref().ok_or(Status::NOT_FOUND)?;
    let _guard = lobby
        .calls
        .try_acquire()
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    let (_, session) = read::<Empty>(request, 64).await?;
    lobby
        .check_session(&session.ok_or(Status::UNAUTHORIZED)?)
        .await?;
    Ok(Json(json!({"deletionURL":apple.deletion_url})))
}

async fn start(State(lobby): State<Arc<Lobby>>, request: Request) -> Reply {
    let apple = lobby.apple.as_ref().ok_or(Status::NOT_FOUND)?;
    let _guard = apple
        .slots
        .try_acquire()
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    let (start, session) = read::<Start>(request, 128).await?;
    let auth = match (start.action.as_str(), session.as_deref()) {
        ("login", None) => Auth::Public,
        ("revoke", Some(token)) => Auth::Session(token),
        ("revoke", None) => return Err(Status::UNAUTHORIZED),
        _ => return Err(Status::BAD_REQUEST),
    };
    lobby
        .apply(auth, true, |state, now| {
            state.logins.apple_start(session.as_deref(), now)
        })
        .await
        .map(Json)
}

async fn finish(State(lobby): State<Arc<Lobby>>, request: Request) -> Reply {
    let apple = lobby.apple.as_ref().ok_or(Status::NOT_FOUND)?;
    let _guard = apple
        .slots
        .try_acquire()
        .map_err(|_| Status::TOO_MANY_REQUESTS)?;
    let (proof, session) = read::<Proof>(request, 16 * 1024).await?;
    if !hex(&proof.state, 64)
        || !(1..=2048).contains(&proof.authorization_code.len())
        || !proof
            .authorization_code
            .bytes()
            .all(|byte| byte.is_ascii_graphic())
        || !(1..=12288).contains(&proof.identity_token.len())
    {
        return Err(Status::BAD_REQUEST);
    }
    let auth = session.as_deref().map_or(Auth::Public, Auth::Session);
    // Consume once, before any external calls, without holding a database lock.
    let challenge = lobby
        .apply(auth, true, |state, now| {
            state
                .logins
                .apple_take(&proof.state, session.as_deref(), now)
        })
        .await?;
    let subject = apple
        .verify(&proof.identity_token, &proof.authorization_code, &challenge)
        .await?;
    let who = Identity::new("apple".into(), subject.clone());
    let player = lobby
        .apply(auth, false, |state, now| {
            let player = state.logins.apple_player(&who, &challenge, now)?;
            if let Some(token) = &session
                && state.store.player(token, now)? != player
            {
                return Err(Status::FORBIDDEN);
            }
            Ok(player)
        })
        .await?;
    if !lobby.accounts.active(&player) {
        return Err(Status::FORBIDDEN);
    }
    let refresh = apple
        .exchange(&proof.authorization_code, &subject, &challenge)
        .await?;
    if let Some(token) = session {
        // Recheck and retire local access in one transaction before the external
        // operation. A timeout cannot leave an old session usable after revocation.
        let gate = lobby
            .gates
            .lock()
            .await
            .entry(player.clone())
            .or_default()
            .clone();
        let turn = timeout(Duration::from_secs(3), gate.lock())
            .await
            .map_err(|_| Status::TOO_MANY_REQUESTS)?;
        lobby
            .apply(Auth::Session(&token), true, |state, now| {
                if state.logins.apple_player(&who, &challenge, now)?
                    != state.store.player(&token, now)?
                {
                    return Err(Status::FORBIDDEN);
                }
                state.logins.apple_revoke(&player);
                state.store.revoke_sessions(&player);
                Ok(())
            })
            .await?;
        drop(turn);
        apple.revoke(&refresh).await?;
        Ok(Json(json!({"revoked":true})))
    } else {
        lobby
            .apply(Auth::Public, true, |state, now| {
                state.logins.apple_player(&who, &challenge, now)?;
                state.logins.issue(&who, now).map(Json)
            })
            .await
    }
}

#[cfg(test)]
#[path = "apple_login_tests.rs"]
mod tests;
