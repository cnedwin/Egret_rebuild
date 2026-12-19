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
{"game":"dribble"} for cooperative dribbling,
{"game":"firefly","length":7,"maxStep":3,"noRepeat":false,"misere":false,"strategy":"highest","palette":"lagoon"} for a turn-based firefly relay (萤火接力), or
{"game":"buzzer","targetScore":5,"questionSeconds":10,"lockOnWrong":false} for a buzzer quiz.
For firefly: length = 5..48 lights (格), maxStep = 2..4 per turn (步), noRepeat means no repeats (禁重复), misere means last loses (最后点亮者输). Always include every field as in the example. Use strategy highest by default. Only change strategy if the user asks for lowest (取最少) or winning (求胜). Use palette lagoon by default or violet (紫色). The last light rule never changes strategy.
Use integers 1..100 for score and 1..120 for seconds. The example gives defaults.
Set lockOnWrong to true if a wrong answer locks the player out for that round.
Return {} if no template applies. Never emit code or file paths."#;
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
        let content = self.content(prompt, input, tokens, timeout, 512).await?;
        serde_json::from_str(&content)
            .map_err(|_| anyhow::anyhow!("Model reply did not match the expected schema"))
    }

    async fn content(
        &self,
        prompt: &str,
        input: &str,
        tokens: u16,
        timeout: Duration,
        limit: usize,
    ) -> Result<String> {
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
            content.len() <= limit,
            "Model content exceeds the byte budget"
        );
        Ok(content.to_owned())
    }
}

#[derive(Clone, Copy, Default, Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Strategy {
    #[default]
    Highest,
    Lowest,
    Winning,
}
#[derive(Clone, Copy, Default, Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Palette {
    #[default]
    Lagoon,
    Violet,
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
    Firefly {
        length: u16,
        max_step: u16,
        no_repeat: bool,
        misere: bool,
        #[serde(default)]
        strategy: Strategy,
        #[serde(default)]
        palette: Palette,
    },
    Buzzer {
        target_score: u16,
        question_seconds: u16,
        lock_on_wrong: bool,
    },
}

pub struct Design {
    pub manifest: Value,
    pub style: Option<Value>,
}

impl Template {
    fn design(self) -> Result<Design> {
        let style = match &self {
            Self::Firefly {
                strategy, palette, ..
            } => Some(json!({ "strategy":strategy, "palette":palette })),
            _ => None,
        };
        Ok(Design {
            manifest: self.manifest()?,
            style,
        })
    }

    fn manifest(self) -> Result<Value> {
        match self {
            Self::Firefly {
                length,
                max_step,
                no_repeat,
                misere,
                ..
            } => {
                ensure!((5..=48).contains(&length), "Firefly length must be 5 to 48");
                ensure!(
                    (2..=4).contains(&max_step),
                    "Firefly maxStep must be 2 to 4"
                );
                Ok(json!({"version":1,"game":"firefly","config":{
                    "length":length,"maxStep":max_step,"noRepeat":no_repeat,"misere":misere
                }}))
            }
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
    let firefly = has(&["萤火", "firefly", "fireflies"]);
    ensure!(
        [dribble, quiz, firefly].into_iter().filter(|x| *x).count() == 1,
        "Select one template: buzzer quiz, cooperative dribble or firefly relay"
    );
    if firefly {
        let lowest = has(&["取最少", "lowest"]);
        let winning = has(&["求胜", "winning"]);
        let highest = has(&["取最多", "highest"]);
        ensure!(
            [lowest, winning, highest]
                .into_iter()
                .filter(|x| *x)
                .count()
                <= 1,
            "Select one firefly strategy"
        );
        let violet = has(&["紫色", "violet"]);
        ensure!(
            !violet || !has(&["湖色", "lagoon"]),
            "Select one firefly palette"
        );
        return Ok(Template::Firefly {
            length: amount(&text, &["格", "light"], 7)?,
            max_step: amount(&text, &["步", "per turn"], 3)?,
            no_repeat: has(&["不重复", "禁重复", "禁止重复", "不能重复", "no repeat"]),
            misere: has(&["最后点亮者输", "最后输", "last loses", "misere"]),
            strategy: if lowest {
                Strategy::Lowest
            } else if winning {
                Strategy::Winning
            } else {
                Strategy::Highest
            },
            palette: if violet {
                Palette::Violet
            } else {
                Palette::Lagoon
            },
        });
    }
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

async fn select(description: &str, endpoint: Option<&Endpoint>) -> Result<Design> {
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
    template.design()
}

pub fn preset(name: &str) -> Result<Design> {
    ensure!(crate::games::find(name).is_some(), "Unknown game template");
    if name == "quest" {
        return Ok(Design {
            manifest: json!({"version":1,"game":"quest","config":{"playerCount":2,"targetScore":7,"fullRounds":true}}),
            style: None,
        });
    }
    offline(name)?.design()
}

pub async fn compose(brief: &str, _players: u8) -> Result<Design> {
    ensure!(
        (1..=2048).contains(&brief.trim().len()) && brief.len() <= 2048,
        "Provide a game brief up to 2048 bytes"
    );
    let endpoint = Endpoint::read(AUTHOR, |key| std::env::var(key).ok())?
        .context("Configure an author model or pass --design")?;
    #[cfg(not(feature = "model-http"))]
    match endpoint {}
    #[cfg(feature = "model-http")]
    {
        let mut prompt = String::from(
            r#"Create a turn-based game as one JSON object. Use exactly these keys
{"title":"海岛邮差","targetScore":7,"energy":2,"palette":"ocean","strategy":"greedy","scenes":[{"name":"灯塔","moves":[{"label":"扬帆","energy":-2,"points":3,"next":1},{"label":"补给","energy":2,"points":1,"next":0}]},{"name":"礁湾","moves":[{"label":"送信","energy":0,"points":2,"next":0},{"label":"抄近道","energy":-1,"points":4,"next":1}]}]}
Write original labels in the user's language, 1..24 characters. Use 1..8 uniquely named scenes, all reachable from index 0. Each scene offers 2..4 distinct moves. The acting player gains points (0..9) and changes their energy by -9..9 (capped at 9, negative balances forbidden). Include at least one nonnegative energy change per scene. next is a zero-based shared scene index. Initial energy 0..9, targetScore 1..100. Leave turnLimit to the host unless an explicit total was requested. Use ocean or ember for palette, greedy or reserve for strategy. Integers only. No code or extra keys."#,
        );
        prompt.push_str(&format!(
            " An explicit turnLimit must be a multiple of {_players} in 2..128."
        ));
        for attempt in 0..3 {
            let data = endpoint
                .content(&prompt, brief, 1600, Duration::from_secs(10), 4096)
                .await?;
            match crate::quest::parse(&data).and_then(|design| {
                let config = &design.manifest["config"];
                ensure!(config["fullRounds"] == true, "Invalid quest round policy");
                crate::layout::quest_limit(config, _players).context("Invalid quest budget")?;
                Ok(design)
            }) {
                Ok(design) => return Ok(design),
                Err(e) if attempt < 2 => {
                    prompt.push_str(&format!(
                        "\nGenerate a fresh complete object. Previous validation failed ({e})."
                    ));
                }
                Err(e) => return Err(e),
            }
        }
        unreachable!()
    }
}

pub async fn generate(description: &str) -> Result<Design> {
    let endpoint = Endpoint::read(AUTHOR, |key| std::env::var(key).ok())?;
    select(description, endpoint.as_ref()).await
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
        let seat = configured_seat()?;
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

// Readiness is a local check. Only the explicit CLI probe may issue a
// provider request. Never project URLs, credentials, model IDs or responses.
pub async fn capabilities(template: Option<&str>, probe: Option<&str>) -> Value {
    let bot_supported =
        template.is_none_or(|name| crate::games::find(name).is_some_and(|game| game.model));
    let author = role_status(AUTHOR, true, probe == Some("author")).await;
    let bot = role_status(PLAYER, bot_supported, probe == Some("bot")).await;
    // This describes where new --description sends data, not whether a probe succeeded.
    let description = if std::env::var_os("EGS_AUTHOR_URL").is_none() {
        "offline"
    } else if matches!(
        author["status"].as_str(),
        Some("ready" | "available" | "unavailable")
    ) {
        "online"
    } else {
        "blocked"
    };
    json!({
        "version": 1, "modelHttp": cfg!(feature = "model-http"),
        "template": template, "description": description,
        "author": author, "bot": bot
    })
}

async fn role_status(prefix: &str, supported: bool, probe: bool) -> Value {
    let enabled = std::env::var_os(format!("{prefix}_URL")).is_some();
    let configured = enabled && std::env::var_os(format!("{prefix}_MODEL")).is_some();
    let env = |key: &str| std::env::var(key).ok();
    let status = if !cfg!(feature = "model-http") {
        "featureMissing"
    } else if !enabled {
        "unconfigured"
    } else {
        match Endpoint::read(prefix, env) {
            Err(_) | Ok(None) => "invalid",
            #[cfg(not(feature = "model-http"))]
            Ok(Some(endpoint)) => match endpoint {},
            #[cfg(feature = "model-http")]
            Ok(Some(endpoint)) => {
                if prefix == PLAYER && configured_seat().is_err() {
                    "invalid"
                } else if probe && supported {
                    match endpoint
                        .content(
                            "Return only a JSON object.",
                            "Return {\"ok\":true}.",
                            32,
                            Duration::from_secs(5),
                            128,
                        )
                        .await
                    {
                        Ok(text)
                            if serde_json::from_str::<Value>(&text)
                                .is_ok_and(|value| value == json!({"ok":true})) =>
                        {
                            "available"
                        }
                        _ => "unavailable",
                    }
                } else {
                    "ready"
                }
            }
        }
    };
    #[cfg(not(feature = "model-http"))]
    let _ = probe;
    let next = if !supported {
        "chooseSupportedTemplate"
    } else {
        match status {
            "featureMissing" => "buildModelHttp",
            "unconfigured" => "configureRole",
            "invalid" => "checkSettings",
            "ready" => "probeExplicitly",
            "available" => "useConfiguredRole",
            _ => "checkService",
        }
    };
    json!({"configured":configured,"status":status,"next":next,"supported":supported})
}

#[cfg(feature = "model-http")]
fn configured_seat() -> Result<&'static str> {
    match std::env::var("EGS_BOT_SEAT").as_deref() {
        Ok("p1") => Ok("p1"),
        Ok("p2") => Ok("p2"),
        Ok("p3") | Err(std::env::VarError::NotPresent) => Ok("p3"),
        _ => anyhow::bail!("EGS_BOT_SEAT must be p1, p2 or p3"),
    }
}
