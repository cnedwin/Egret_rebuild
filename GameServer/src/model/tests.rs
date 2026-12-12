// SPDX-License-Identifier: Apache-2.0
use super::*;

async fn generate_with(description: &str, endpoint: Option<&Endpoint>) -> Result<Value> {
    Ok(select(description, endpoint).await?.manifest)
}

#[cfg(feature = "model-http")]
use axum::{Json, Router, http::HeaderMap, routing::post};
#[cfg(feature = "model-http")]
use tokio::{net::TcpListener, sync::mpsc};

#[cfg(feature = "model-http")]
fn fixture(url: &str, prefix: &str) -> Result<Endpoint> {
    let endpoint = Endpoint::read(prefix, |name| match name {
        "EGS_BOT_URL" | "EGS_AUTHOR_URL" => Some(url.into()),
        "EGS_BOT_MODEL" => Some("player".into()),
        "EGS_AUTHOR_MODEL" => Some("creator".into()),
        "EGS_BOT_KEY" => Some("test-player".into()),
        "EGS_AUTHOR_KEY" => Some("test-creator".into()),
        _ => None,
    })?;
    endpoint.context("missing endpoint")
}

#[cfg(feature = "model-http")]
async fn mock(
    prefix: &str,
    content: &str,
    delay: Duration,
) -> (Endpoint, mpsc::UnboundedReceiver<(HeaderMap, Value)>) {
    let (tx, rx) = mpsc::unbounded_channel();
    let content = json!({"choices":[{"message":{"content":content}}]}).to_string();
    let app = Router::new().route(
        "/v1/chat/completions",
        post(
            move |headers: HeaderMap, Json(data): Json<Value>| async move {
                tx.send((headers, data)).unwrap();
                tokio::time::sleep(delay).await;
                content
            },
        ),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!(
        "http://{}/v1/chat/completions",
        listener.local_addr().unwrap()
    );
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    (fixture(&url, prefix).unwrap(), rx)
}

#[cfg(feature = "model-http")]
fn view(answer: bool) -> Value {
    json!({
        "game":"buzzer","phase":"playing","seat":"p3","bots":["p3","p4"],
        "question":"21 + 9 = ?","choices":[29,30,31,32],
        "holder":if answer {Some("p3")} else {None},
        "actions":[if answer {"answer"} else {"buzz"}],
        "nowMs":100,"deadlineMs":10100,"round":2,
        "private":"must-not-leave","state":{"seed":42},"lastChoices":{"p1":2},
    })
}

#[tokio::test]
async fn offline_generation_is_editable_and_bounded() {
    let expected = json!({"version":1,"game":"buzzer","config":{
        "targetScore":7,"questionMs":12000,"lockOnWrong":true,"botDelayMs":4800
    }});
    for text in [
        "四人抢答，每题 12 秒，答错锁定，先得 7 分。",
        "Buzzer quiz, 12 seconds, 7 points, lock on wrong",
    ] {
        assert_eq!(generate_with(text, None).await.unwrap(), expected);
    }
    let basic = generate_with("抢答游戏", None).await.unwrap();
    assert_eq!(basic["config"]["targetScore"], 5);
    assert_eq!(basic["config"]["questionMs"], 10000);
    assert_eq!(basic["config"]["lockOnWrong"], false);
    for text in ["协作运球", "co-op dribble"] {
        assert_eq!(
            generate_with(text, None).await.unwrap(),
            json!({"version":1,"game":"dribble","config":{}})
        );
    }
    for text in [
        "",
        "a space adventure",
        "抢答和运球",
        "quiz 0 points",
        "抢答 200 秒",
        "quiz -5 seconds",
        "quiz 1.5 points",
        "抢答 5 分 6 分",
    ] {
        assert!(generate_with(text, None).await.is_err(), "{text}");
    }
    assert!(generate_with(&"quiz".repeat(2000), None).await.is_err());
    for text in [
        "萤火接力 取最多 取最少",
        "firefly violet lagoon",
        "firefly -7 lights",
        "萤火 4 格",
        "firefly quiz",
    ] {
        assert!(select(text, None).await.is_err());
    }
}

#[cfg(feature = "model-http")]
#[test]
fn model_connections_require_an_explicit_endpoint_and_safe_transport() {
    assert!(Endpoint::read("EGS_BOT", |_| None).unwrap().is_none());
    assert!(
        Endpoint::read("EGS_BOT", |name| (name == "EGS_BOT_URL")
            .then(|| "https://example.org/v1/chat/completions".into()))
        .is_err()
    );
    for invalid in [
        "http://example.org/v1/chat/completions",
        "https://user:pass@example.org/v1/chat/completions",
        "https://example.org/v1/chat/completions?key=secret",
        "https://example.org/v1/other",
        "file:///tmp/chat/completions",
    ] {
        assert!(fixture(invalid, "EGS_BOT").is_err(), "{invalid}");
    }
}

#[cfg(feature = "model-http")]
#[tokio::test]
async fn generator_accepts_only_a_closed_template_schema() {
    let (endpoint, mut requests) = mock(
        "EGS_AUTHOR",
        r#"{"game":"buzzer","targetScore":8,"questionSeconds":6,"lockOnWrong":false}"#,
        Duration::ZERO,
    )
    .await;
    let generated = generate_with("A short quiz", Some(&endpoint))
        .await
        .unwrap();
    assert_eq!(generated["config"]["targetScore"], 8);
    assert_eq!(generated["config"]["questionMs"], 6000);
    let (headers, body) = requests.recv().await.unwrap();
    assert_eq!(headers["authorization"], "Bearer test-creator");
    assert_eq!(body["model"], "creator");
    assert_eq!(body["messages"][1]["content"], "A short quiz");
    assert_eq!(body["max_completion_tokens"], 160);
    for bad in [
        r#"{"game":"dribble","files":["unexpected"]}"#,
        r#"{"game":"buzzer","targetScore":0,"questionSeconds":3,"lockOnWrong":false}"#,
        r#"{"game":"firefly","length":49,"maxStep":3,"noRepeat":false,"misere":false}"#,
        r#"{"game":"firefly","length":8,"maxStep":3,"noRepeat":false,"misere":true,"strategy":"script"}"#,
        r#"{"game":"firefly","length":8,"maxStep":3,"noRepeat":false,"misere":true,"palette":"path"}"#,
        r#"{"game":"unknown"}"#,
        "not valid JSON",
    ] {
        let (endpoint, _requests) = mock("EGS_AUTHOR", bad, Duration::ZERO).await;
        assert!(
            generate_with("A short quiz", Some(&endpoint))
                .await
                .is_err(),
            "{bad}"
        );
    }
}

#[cfg(feature = "model-http")]
#[tokio::test]
async fn only_the_current_player_action_and_visible_question_can_cross_the_boundary() {
    for (answer, reply, expected) in [
        (
            false,
            r#"{"type":"buzz"}"#,
            Input::new("p3", "buzz", json!({})),
        ),
        (
            true,
            r#"{"type":"answer","choice":1}"#,
            Input::new("p3", "answer", json!({"choice":1})),
        ),
    ] {
        let (endpoint, mut requests) = mock("EGS_BOT", reply, Duration::ZERO).await;
        let bot = BotAdapter::new(endpoint, "p3");
        for (key, value) in [
            ("seat", json!("p2")),
            ("game", json!("dribble")),
            ("phase", json!("finished")),
            ("actions", json!([])),
            ("deadlineMs", json!(100)),
        ] {
            let mut invalid = view(answer);
            invalid[key] = value;
            assert!(bot.decide(&invalid).await.is_none());
        }
        assert!(requests.try_recv().is_err());
        assert_eq!(bot.decide(&view(answer)).await, Some(expected));
        let (headers, body) = requests.recv().await.unwrap();
        assert_eq!(headers["authorization"], "Bearer test-player");
        assert_eq!(body["model"], "player");
        assert_eq!(body["max_completion_tokens"], 64);
        let public: Value =
            serde_json::from_str(body["messages"][1]["content"].as_str().unwrap()).unwrap();
        assert_eq!(
            public,
            json!({
                "seat":"p3","actions":view(answer)["actions"],"question":"21 + 9 = ?","choices":[29,30,31,32]
            })
        );
        assert!(!body.to_string().contains("must-not-leave"));
    }
}

#[cfg(feature = "model-http")]
#[tokio::test]
async fn refusal_timeout_and_budget_exhaustion_leave_the_rule_bot_in_control() {
    for bad in [
        r#"{"type":"answer","choice":4}"#,
        r#"{"type":"answer","choice":1,"seat":"p2"}"#,
        r#"{"type":"buzz"}"#,
        r#"{"type":"answer","choice":1,"choice":0}"#,
        "not JSON",
        &"x".repeat(20000),
    ] {
        let (endpoint, _requests) = mock("EGS_BOT", bad, Duration::ZERO).await;
        assert!(
            BotAdapter::new(endpoint, "p3")
                .decide(&view(true))
                .await
                .is_none()
        );
    }
    let (endpoint, mut requests) =
        mock("EGS_BOT", r#"{"type":"buzz"}"#, Duration::from_millis(1000)).await;
    let bot = BotAdapter::new(endpoint, "p3");
    let held = bot.slots.try_acquire_many(4).unwrap();
    assert!(bot.clone().decide(&view(false)).await.is_none());
    assert!(requests.try_recv().is_err());
    drop(held);
    assert!(bot.decide(&view(false)).await.is_none());
    assert!(requests.try_recv().is_ok());

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let endpoint = fixture(
        &format!(
            "http://{}/v1/chat/completions",
            listener.local_addr().unwrap()
        ),
        "EGS_BOT",
    )
    .unwrap();
    drop(listener);
    assert!(
        BotAdapter::new(endpoint, "p3")
            .decide(&view(false))
            .await
            .is_none()
    );
}

#[cfg(not(feature = "model-http"))]
#[test]
fn offline_build_refuses_model_urls_without_reading_credentials() {
    for role in [AUTHOR, PLAYER] {
        let key = format!("{role}_URL");
        assert!(Endpoint::read(role, |_| None).unwrap().is_none());
        let error = Endpoint::read(role, |name| {
            assert_eq!(name, key);
            Some("https://example.invalid/v1/chat/completions".into())
        })
        .err()
        .expect("configured endpoint must not be ignored")
        .to_string();
        assert!(error.contains(&key) && error.contains("--features model-http"));
        assert!(!error.contains("example.invalid"));
    }
}
