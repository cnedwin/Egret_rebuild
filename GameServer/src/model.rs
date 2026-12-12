// SPDX-License-Identifier: Apache-2.0
//! Optional chat completions for two separate roles. Neither role can write code,
//! change room state or select the authority attached to a command.
use crate::runtime::Input;
use anyhow::{Context, Result, ensure};
#[cfg(feature = "model-http")]
use reqwest::{
    Client, Url,
    header::{AUTHORIZATION, HeaderMap, HeaderValue},
    redirect::Policy,
};
use serde::Deserialize;
#[cfg(feature = "model-http")]
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
#[cfg(feature = "model-http")]
use std::{sync::Arc, time::Duration};
#[cfg(feature = "model-http")]
use tokio::sync::Semaphore;

#[cfg(test)]
mod tests;

const AUTHOR: &str = "EGS_AUTHOR";
const PLAYER: &str = "EGS_BOT";
#[cfg(feature = "model-http")]
const MAX_RESPONSE: usize = 16 * 1024;
#[cfg(feature = "model-http")]
const SELECT_TEMPLATE: &str = r#"Select one Egret game template. Return only one JSON object with this shape:
{"game":"dribble"} for cooperative dribbling, or
{"game":"buzzer","targetScore":5,"questionSeconds":10,"lockOnWrong":false} for a buzzer quiz.
Use integers 1..100 for score and 1..120 for seconds. The example gives defaults.
Set lockOnWrong to true if a wrong answer locks the player out for that round.
Return {} if neither template applies. Never emit code or file paths."#;
#[cfg(feature = "model-http")]
const PLAY: &str = r#"Play the indicated seat in a buzzer quiz. Select the single permitted action.
For buzz return {"type":"buzz"}. For answer calculate the sum and return {"type":"answer","choice":0}
with the zero-based index of the correct choice. Emit only JSON."#;

// Keep the same startup checks for both roles. A build without the HTTP
// client must never silently ignore a configured model or read its credentials.
#[cfg(not(feature = "model-http"))]
enum Endpoint {}

#[cfg(not(feature = "model-http"))]
impl Endpoint {
    fn read(prefix: &str, env: impl Fn(&str) -> Option<String>) -> Result<Option<Self>> {
        ensure!(
            env(&format!("{prefix}_URL")).is_none(),
            "{prefix}_URL requires EGS built with --features model-http"
        );
        Ok(None)
    }
}

#[cfg(feature = "model-http")]
#[derive(Clone)]
struct Endpoint {
    url: Url,
    model: String,
    client: Client,
}

#[cfg(feature = "model-http")]
impl Endpoint {
    // A general-purpose API key is never sufficient to enable network access.
    fn read(prefix: &str, env: impl Fn(&str) -> Option<String>) -> Result<Option<Self>> {
        let Some(url) = env(&format!("{prefix}_URL")) else {
            return Ok(None);
        };
        let url = Url::parse(&url).context("Invalid model URL")?;
        let local = matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
        ensure!(
            (url.scheme() == "https" || (url.scheme() == "http" && local))
                && url.username().is_empty()
                && url.password().is_none()
                && url.fragment().is_none()
                && url.query().is_none()
                && url.path().ends_with("/chat/completions"),
            "{prefix}_URL requires a chat/completions endpoint over HTTPS or loopback HTTP"
        );
        let model =
            env(&format!("{prefix}_MODEL")).with_context(|| format!("Missing {prefix}_MODEL"))?;
        ensure!(
            (1..=128).contains(&model.len()) && model.bytes().all(|b| b.is_ascii_graphic()),
            "Invalid model name"
        );
        let mut headers = HeaderMap::new();
        if let Some(key) = env(&format!("{prefix}_KEY")) {
            ensure!(
                (1..=1024).contains(&key.len()) && key.bytes().all(|b| b.is_ascii_graphic()),
                "Invalid model credential"
            );
            let mut bearer = HeaderValue::from_str(&format!("Bearer {key}"))?;
            bearer.set_sensitive(true);
            headers.insert(AUTHORIZATION, bearer);
        }
        let client = Client::builder()
            .default_headers(headers)
            .no_proxy()
            .redirect(Policy::none())
            .build()?;
        Ok(Some(Self { url, model, client }))
    }

    async fn complete<T: DeserializeOwned>(
        &self,
        prompt: &str,
        input: &str,
        tokens: u16,
        timeout: Duration,
    ) -> Result<T> {
        let mut response = self
            .client
            .post(self.url.clone())
            .timeout(timeout)
            .json(&json!({
                "model": self.model,
                "max_completion_tokens": tokens,
                "messages": [
                    {"role":"system","content":prompt},
                    {"role":"user","content":input}
                ],
                "stream": false
            }))
            .send()
            .await
            .map_err(|_| anyhow::anyhow!("Model connection failed"))?;
        ensure!(response.status().is_success(), "Model request refused");
        let mut body = Vec::new();
        while let Some(part) = response
            .chunk()
            .await
            .map_err(|_| anyhow::anyhow!("Model response incomplete"))?
        {
            ensure!(
                part.len() <= MAX_RESPONSE - body.len(),
                "Model response exceeds the byte budget"
            );
            body.extend_from_slice(&part);
        }
        let reply: Value = serde_json::from_slice(&body).context("Expected a chat response")?;
        let content = reply["choices"][0]["message"]["content"]
            .as_str()
            .context("Missing model reply")?;
        ensure!(
            content.len() <= 512,
            "Model content exceeds the byte budget"
        );
        serde_json::from_str(content)
            .map_err(|_| anyhow::anyhow!("Model reply did not match the expected schema"))
    }
}

#[derive(Deserialize)]
#[serde(
    tag = "game",
    rename_all = "lowercase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Template {
    Dribble {},
    Buzzer {
        target_score: u16,
        question_seconds: u16,
        lock_on_wrong: bool,
    },
}

impl Template {
    fn manifest(self) -> Result<Value> {
        match self {
            Template::Dribble {} => Ok(json!({"version":1,"game":"dribble","config":{}})),
            Template::Buzzer {
                target_score,
                question_seconds,
                lock_on_wrong,
            } => {
                ensure!(
                    (1..=100).contains(&target_score),
                    "Score must be between 1 and 100"
                );
                ensure!(
                    (1..=120).contains(&question_seconds),
                    "Question duration must be 1 to 120 seconds"
                );
                Ok(json!({"version":1,"game":"buzzer","config":{
                    "targetScore":target_score,"questionMs":u32::from(question_seconds)*1000,
                    "lockOnWrong":lock_on_wrong,"botDelayMs":u32::from(question_seconds)*400
                }}))
            }
        }
    }
}

// The offline grammar takes an integer before a named unit. Do not treat a
// player count or the fractional part of a duration as a score.
fn amount(text: &str, units: &[&str], default: u16) -> Result<u16> {
    let mut selected = None;
    for unit in units {
        for (i, _) in text.match_indices(unit) {
            let before = text[..i].trim_end();
            let prefix = before.trim_end_matches(|c: char| c.is_ascii_digit());
            let digits = &before[prefix.len()..];
            if digits.is_empty() {
                continue;
            }
            ensure!(
                !prefix.ends_with(['-', '+', '.', '−']) && !text[i..].starts_with("分钟"),
                "Use whole numbers and seconds"
            );
            ensure!(selected.is_none(), "Specify only one value per unit");
            selected = Some(
                digits
                    .parse::<u16>()
                    .context("Template number out of range")?,
            );
        }
    }
    Ok(selected.unwrap_or(default))
}

fn offline(description: &str) -> Result<Template> {
    let text = description.to_ascii_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| text.contains(word));
    let dribble = has(&["运球", "dribble", "dribbling"]);
    let quiz = has(&["抢答", "答题", "quiz", "buzzer", "trivia"]);
    ensure!(
        dribble != quiz,
        "Select one template: buzzer quiz or cooperative dribble"
    );
    if dribble {
        return Ok(Template::Dribble {});
    }
    let lock_on_wrong = has(&[
        "锁定",
        "禁止再抢",
        "不能再抢",
        "lock on wrong",
        "lock after",
        "lock wrong",
    ]) && !has(&["不锁定", "可再抢", "可以再抢", "allow retry", "do not lock"]);
    Ok(Template::Buzzer {
        target_score: amount(&text, &["分", "point"], 5)?,
        question_seconds: amount(&text, &["秒", "second"], 10)?,
        lock_on_wrong,
    })
}

async fn generate_with(description: &str, endpoint: Option<&Endpoint>) -> Result<Value> {
    let description = description.trim();
    ensure!(
        (1..=2048).contains(&description.len()),
        "Provide a description up to 2048 bytes"
    );
    let template: Template = match endpoint {
        #[cfg(not(feature = "model-http"))]
        Some(model) => match *model {},
        #[cfg(feature = "model-http")]
        Some(model) => {
            model
                .complete(SELECT_TEMPLATE, description, 160, Duration::from_secs(10))
                .await?
        }
        None => offline(description)?,
    };
    template.manifest()
}

pub async fn generate(description: &str) -> Result<Value> {
    let endpoint = Endpoint::read(AUTHOR, |key| std::env::var(key).ok())?;
    generate_with(description, endpoint.as_ref()).await
}

#[cfg(feature = "model-http")]
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
enum Decision {
    Buzz {},
    Answer { choice: u8 },
}

#[derive(Clone)]
pub struct BotAdapter {
    pub seat: &'static str,
    #[cfg(feature = "model-http")]
    endpoint: Endpoint,
    #[cfg(feature = "model-http")]
    slots: Arc<Semaphore>,
}

#[cfg(not(feature = "model-http"))]
impl BotAdapter {
    pub fn from_env() -> Result<Option<Self>> {
        Endpoint::read(PLAYER, |key| std::env::var(key).ok())?;
        Ok(None)
    }

    pub async fn decide(&self, _view: &Value) -> Option<Input> {
        None
    }
}

#[cfg(feature = "model-http")]
impl BotAdapter {
    fn new(endpoint: Endpoint, seat: &'static str) -> Self {
        Self {
            seat,
            endpoint,
            slots: Arc::new(Semaphore::new(4)),
        }
    }

    pub fn from_env() -> Result<Option<Self>> {
        let Some(endpoint) = Endpoint::read(PLAYER, |key| std::env::var(key).ok())? else {
            return Ok(None);
        };
        let seat = match std::env::var("EGS_BOT_SEAT").as_deref() {
            Ok("p1") => "p1",
            Ok("p2") => "p2",
            Ok("p3") | Err(std::env::VarError::NotPresent) => "p3",
            _ => anyhow::bail!("EGS_BOT_SEAT must be p1, p2 or p3"),
        };
        Ok(Some(Self::new(endpoint, seat)))
    }

    /// The owner must still match the epoch, sequence and seat control before applying the input.
    /// On any refusal the normal timer remains responsible for the rule bot.
    pub async fn decide(&self, view: &Value) -> Option<Input> {
        let _slot = self.slots.try_acquire().ok()?;
        let remaining = view["deadlineMs"]
            .as_u64()?
            .checked_sub(view["nowMs"].as_u64()?)?;
        let question = view["question"].as_str()?;
        let choices = view["choices"].as_array()?;
        let seat = self.seat;
        if remaining == 0
            || view["seat"] != seat
            || view["game"] != "buzzer"
            || view["phase"] != "playing"
            || !view["bots"].as_array()?.iter().any(|bot| bot == seat)
            || question.len() > 64
            || choices.len() != 4
            || !choices.iter().all(Value::is_u64)
        {
            return None;
        }
        let actions = &view["actions"];
        let buzz = actions == &json!(["buzz"]) && view["holder"].is_null();
        let answer = actions == &json!(["answer"]) && view["holder"] == seat;
        if !buzz && !answer {
            return None;
        }

        // Build the message by inclusion. Never serialize the complete view or room.
        let input = json!({"seat":seat,"actions":actions,"question":question,"choices":choices});
        let timeout = Duration::from_millis(remaining.min(600));
        let decision: Decision = self
            .endpoint
            .complete(PLAY, &input.to_string(), 64, timeout)
            .await
            .ok()?;
        let (kind, mut payload) = match decision {
            Decision::Buzz {} if buzz => ("buzz", json!({})),
            Decision::Answer { choice } if answer && usize::from(choice) < choices.len() => {
                ("answer", json!({"choice":choice}))
            }
            _ => return None,
        };
        if seat == "p3" {
            return Some(Input::new(seat, kind, payload));
        }
        // A delegated action has a separate replay identity from a human command.
        payload["seat"] = seat.into();
        payload["type"] = kind.into();
        Some(Input::new("system", "bot", payload))
    }
}
