// SPDX-License-Identifier: Apache-2.0
//! Only the owner can order a business ruling with joins, commands and ticks.
//! Durable tables recover accepted receipts from committed rule inputs.
//! Standalone receipts stay actor-local. Neither consumes a player's budget.
use super::*;

#[cfg(test)]
mod tests;

const MAX_RULINGS: usize = 4096;

// A fresh connection may reuse a committed frame before the referee has
// advanced the turn. Filter only the declared action in the outgoing copy.
// The rules still enforce the deadline and replay retains the original frame.
pub(super) fn expire_action(projection: &Value, now: u64, view: &mut Value) {
    if let Some(timer) = projection.get("timer")
        && let Some(due) = timer.get("dueMs").and_then(Value::as_u64)
        && now >= due
        && let Some(expired) = timer.get("expiresAction").and_then(Value::as_str)
        && let Some(actions) = view.get_mut("actions").and_then(Value::as_array_mut)
    {
        actions.retain(|item| item.as_str() != Some(expired));
    }
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(
    tag = "op",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(crate) enum Action {
    Read {},
    Resolve {
        request_id: String,
        expected_seq: String,
        intent_seq: String,
        choice: u8,
    },
    // Project rules validate application data and construct the projections.
    // Raw envelopes are never merged into the socket protocol by the gateway.
    Publish {
        request_id: String,
        expected_seq: String,
        intent_seq: String,
        public: Value,
        #[serde(deserialize_with = "unique_recipients")]
        private: BTreeMap<String, Value>,
    },
    Timer {
        request_id: String,
        expected_seq: String,
        timer_id: String,
    },
}

// Reject duplicate seats before map insertion can silently replace a recipient.
fn unique_recipients<'de, D>(de: D) -> std::result::Result<BTreeMap<String, Value>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    use serde::de::{Error, MapAccess, Visitor};
    struct Recipients;
    impl<'de> Visitor<'de> for Recipients {
        type Value = BTreeMap<String, Value>;
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("one private object per player")
        }
        fn visit_map<A: MapAccess<'de>>(
            self,
            mut map: A,
        ) -> std::result::Result<Self::Value, A::Error> {
            let mut fields = BTreeMap::new();
            while let Some((seat, data)) = map.next_entry()? {
                if fields.insert(seat, data).is_some() {
                    return Err(A::Error::custom("duplicate seat"));
                }
            }
            Ok(fields)
        }
    }
    de.deserialize_map(Recipients)
}

// Leave headroom for the protocol and replay envelopes around a publication.
fn fits(value: &Value, remaining: usize) -> bool {
    match value {
        Value::Array(items) => remaining != 0 && items.iter().all(|item| fits(item, remaining - 1)),
        Value::Object(fields) => {
            remaining != 0 && fields.values().all(|item| fits(item, remaining - 1))
        }
        _ => true,
    }
}

// PostgreSQL JSONB cannot represent U+0000. Refuse it before binding a
// publication, so an invalid key or string cannot suspend a healthy table.
fn jsonb_compatible(value: &Value) -> bool {
    match value {
        Value::String(s) => !s.contains('\0'),
        Value::Array(items) => items.iter().all(jsonb_compatible),
        Value::Object(fields) => fields
            .iter()
            .all(|(k, v)| !k.contains('\0') && jsonb_compatible(v)),
        _ => true,
    }
}

impl Action {
    fn receipt(&self) -> Option<(&str, &str)> {
        match self {
            Self::Read {} => None,
            Self::Publish {
                request_id,
                expected_seq,
                ..
            }
            | Self::Resolve {
                request_id,
                expected_seq,
                ..
            }
            | Self::Timer {
                request_id,
                expected_seq,
                ..
            } => Some((request_id, expected_seq)),
        }
    }

    fn recipients_match(&self, players: &[&str]) -> bool {
        match self {
            Self::Publish { private, .. } => {
                private.len() == players.len() && players.iter().all(|s| private.contains_key(*s))
            }
            _ => true,
        }
    }

    pub(crate) fn valid(&self) -> bool {
        let sequence = |s: &str| s.parse::<u64>().is_ok_and(|n| n > 0 && n.to_string() == s);
        match self {
            Self::Read {} => true,
            Self::Publish {
                request_id,
                expected_seq,
                intent_seq,
                public,
                private,
            } => {
                valid_id(request_id)
                    && sequence(expected_seq)
                    && sequence(intent_seq)
                    && public.is_object()
                    && fits(public, 16)
                    && !private.is_empty()
                    && private.iter().all(|(seat, fields)| {
                        crate::seats::PLAYERS.contains(&seat.as_str())
                            && fields.is_object()
                            && fits(fields, 16)
                    })
            }
            Self::Resolve {
                request_id,
                expected_seq,
                intent_seq,
                ..
            } => valid_id(request_id) && sequence(expected_seq) && sequence(intent_seq),
            Self::Timer {
                request_id,
                expected_seq,
                timer_id,
            } => valid_id(request_id) && sequence(expected_seq) && valid_id(timer_id),
        }
    }
}

pub(crate) struct Call {
    pub arrival: Option<crate::timings::Arrival>,
    pub room_id: String,
    pub generation: String,
    pub action: Action,
    pub reply: oneshot::Sender<Reply>,
}

#[derive(Debug)]
pub(crate) enum Reply {
    Ok(Value),
    Conflict(Value),
    Refused(Value),
    Fault(Value),
}

#[derive(Default)]
pub(super) struct Ledger {
    // Never evict an accepted id and let a late retry become a fresh decision.
    accepted: BTreeMap<String, (String, u64)>,
}

impl Ledger {
    // Build a private candidate before serving even the first join. One bad
    // event discards the entire ledger. Never include payloads in diagnostics.
    pub(super) async fn restore(
        db: &Cluster,
        room: &str,
        through: u64,
        settings: &Settings,
    ) -> Result<Self> {
        let mut ledger = Self::default();
        let layout = settings.layout()?;
        let eligible = settings.profile()?.kind == crate::games::Kind::Quest
            && settings.turn_action_v1.is_none();
        db.table_rulings(room, through, MAX_RULINGS, |seq, input, hash| {
            ensure!(eligible, "Unexpected referee event");
            let players = layout.context("Missing referee roster")?.players();
            ledger.recover(seq, input, hash, players)
        })
        .await?;
        Ok(ledger)
    }

    fn recover(&mut self, seq: u64, input: Value, hash: String, players: &[&str]) -> Result<()> {
        let input: Input =
            serde_json::from_value(input).map_err(|_| anyhow::anyhow!("Invalid referee input"))?;
        ensure!(
            input.seat == "system" && input.r#type == "referee",
            "Invalid referee source"
        );
        let action: Action = serde_json::from_value(input.payload)
            .map_err(|_| anyhow::anyhow!("Invalid referee action"))?;
        let (id, expected) = action
            .receipt()
            .context("Unexpected committed referee read")?;
        ensure!(
            action.valid()
                && action.recipients_match(players)
                && expected.parse::<u64>()?.checked_add(1) == Some(seq),
            "Inconsistent referee action"
        );
        ensure!(self.accepted.len() < MAX_RULINGS, "Referee budget exceeded");
        ensure!(!self.accepted.contains_key(id), "Duplicate referee request");
        self.accepted.insert(id.to_owned(), (hash, seq));
        Ok(())
    }

    pub(super) async fn handle(&mut self, room: &mut Room<'_>, mut call: Call) -> Result<()> {
        if let Some(arrival) = call.arrival.take() {
            let (op, linked) = match &call.action {
                Action::Read {} => ("read", None),
                Action::Timer { .. } => ("timer", None),
                Action::Resolve { intent_seq, .. } => ("resolve", intent_seq.parse().ok()),
                Action::Publish { intent_seq, .. } => ("publish", intent_seq.parse().ok()),
            };
            let generation = room.snapshot.match_id.clone();
            crate::timings::track(
                Some(arrival),
                &generation,
                op,
                linked,
                self.respond(room, call),
            )
            .await
        } else {
            self.respond(room, call).await
        }
    }

    async fn respond(&mut self, room: &mut Room<'_>, call: Call) -> Result<()> {
        if call.reply.is_closed() {
            return Ok(());
        }
        let reply = self.execute(room, &call).await?;
        if matches!(reply, Reply::Ok(_)) && room.hub.table_database().is_some() {
            // A connected referee may finish a pending turn with all seats offline.
            room.idle_since = Instant::now();
        }
        // A lost response after commit is recoverable by resending the same request.
        if let Some(at) = crate::timings::measure() {
            let (seq, accepted) = match &reply {
                Reply::Ok(data) => (data["seq"].as_str().and_then(|s| s.parse().ok()), true),
                _ => (None, false),
            };
            let sent = call.reply.send(reply).is_ok();
            crate::timings::delivered(at, false, sent);
            crate::timings::answer(seq, accepted, sent);
        } else {
            let _ = call.reply.send(reply);
        }
        Ok(())
    }

    async fn execute(&mut self, room: &mut Room<'_>, call: &Call) -> Result<Reply> {
        let seq = room.seq.to_string();
        let failure = |code: &str| json!({"error":code,"seq":seq});
        if call.room_id != room.id || call.generation != room.snapshot.match_id {
            return Ok(Reply::Conflict(json!({"error":"STALE_GENERATION"})));
        }
        let table = room.hub.table_database();
        if (room.hub.database.is_some() && table.is_none())
            || room.profile.kind != crate::games::Kind::Quest
            || room.settings.turn_action_v1.is_some()
            || room.settings.layout()?.is_none()
        {
            return Ok(Reply::Conflict(failure("REFEREE_UNAVAILABLE")));
        }
        let frame = room
            .snapshot
            .frame
            .as_ref()
            .context("Missing committed frame")?;
        let projection = &frame.state["refereeV1"];
        let Some((id, expected)) = call.action.receipt() else {
            if let Some(db) = table {
                db.table_fence(room.id, room.epoch, room.seq, None).await?;
            }
            if !projection.is_object() {
                return Ok(Reply::Conflict(failure("REFEREE_UNAVAILABLE")));
            }
            // Only explicit projections, never the rest of the private rule state.
            let now = room.now_ms();
            let mut data = json!({"roomId":room.id,"generation":call.generation,"seq":seq,
                    "serverNowMs":now,"referee":projection,"views":frame.views,
                    "rulingBudget":{"limit":MAX_RULINGS,"remaining":MAX_RULINGS-self.accepted.len()}});
            if let Some(views) = data["views"].as_object_mut() {
                for view in views.values_mut() {
                    expire_action(projection, now, view);
                }
            }
            if serde_json::to_vec(&data)?.len() > crate::wire::VIEW_LIMIT {
                return Ok(Reply::Refused(failure("VIEW_TOO_LARGE")));
            }
            return Ok(Reply::Ok(data));
        };
        let players = room.settings.layout()?.context("No roster")?.players();
        if !call.action.recipients_match(players) {
            return Ok(Reply::Refused(failure("INVALID_RECIPIENTS")));
        }
        let ack = |n: u64| {
            Reply::Ok(json!({"roomId":call.room_id,"generation":call.generation,
            "requestId":id,"accepted":true,"seq":n.to_string()}))
        };
        let payload = serde_json::to_value(&call.action)?;
        let hash = if let Some(db) = table {
            if !call.action.valid() || !jsonb_compatible(&payload) {
                return Ok(Reply::Refused(failure("INVALID_INPUT")));
            }
            // Match the persisted JSONB value, including its numeric encoding.
            db.table_fence(room.id, room.epoch, room.seq, Some(&payload))
                .await?
                .context("Missing ruling digest")?
        } else {
            digest(serde_json::to_vec(&call.action)?)
        };
        // Retry lookup precedes CAS, even after other commits or a terminal ruling.
        if let Some((old, committed)) = self.accepted.get(id) {
            return Ok(if *old == hash {
                ack(*committed)
            } else {
                Reply::Conflict(failure("REQUEST_CONFLICT"))
            });
        }
        if expected != seq {
            return Ok(Reply::Conflict(failure("STALE_SEQ")));
        }
        if !projection.is_object() {
            return Ok(Reply::Conflict(failure("REFEREE_UNAVAILABLE")));
        }
        if self.accepted.len() >= MAX_RULINGS {
            return Ok(Reply::Conflict(failure("REFEREE_LIMIT")));
        }
        let input = Input::new("system", "referee", payload);
        match room.apply(input, None).await {
            Ok(None) => {
                self.accepted.insert(id.to_owned(), (hash, room.seq));
                Ok(ack(room.seq))
            }
            Ok(Some(code)) => Ok(Reply::Refused(failure(&code))),
            Err(e) if e.is::<RulesFault>() => Ok(Reply::Fault(failure("RULES_FAILED"))),
            // A failed write or broken worker must still suspend the actor.
            Err(e) => Err(e),
        }
    }
}

#[cfg(test)]
mod recovery_tests {
    use super::*;

    const PLAYERS: &[&str] = &["p1", "p2"];

    fn event(payload: Value) -> Value {
        json!({"seat":"system","type":"referee","payload":payload})
    }

    #[test]
    fn committed_rulings_keep_their_original_sequences_and_share_one_budget() -> Result<()> {
        let mut book = Ledger::default();
        let publish = event(
            json!({"op":"publish","requestId":"notice","expectedSeq":"6",
            "intentSeq":"4","public":{},"private":{"p1":{"card":1},"p2":{}}}),
        );
        book.recover(7, publish, "first".into(), PLAYERS)?;
        let timer =
            event(json!({"op":"timer","requestId":"bell","expectedSeq":"10","timerId":"t"}));
        book.recover(11, timer, "second".into(), PLAYERS)?;
        let duplicate = event(
            json!({"op":"resolve","requestId":"notice","expectedSeq":"11",
            "intentSeq":"9","choice":1}),
        );
        assert!(
            book.recover(12, duplicate, "changed".into(), PLAYERS)
                .is_err()
        );
        assert_eq!(book.accepted["notice"], ("first".to_owned(), 7));
        assert_eq!(book.accepted["bell"], ("second".to_owned(), 11));
        assert_eq!(book.accepted.len(), 2);
        Ok(())
    }

    #[test]
    fn inconsistent_inputs_never_create_receipts() {
        let mut book = Ledger::default();
        let timer = json!({"op":"timer","requestId":"bell","expectedSeq":"2","timerId":"t"});
        let mut player = event(timer.clone());
        player["seat"] = "p1".into();
        for input in [
            player,
            event(json!({"op":"read"})),
            event(json!({"op":"timer","requestId":"bell","expectedSeq":"3","timerId":"t"})),
            event(json!({"op":"publish","requestId":"id","expectedSeq":"2",
                "intentSeq":"1","public":{},"private":{"p1":{}}})),
        ] {
            assert!(book.recover(3, input, String::new(), PLAYERS).is_err());
        }
        assert!(book.accepted.is_empty());
        for n in 0..MAX_RULINGS {
            book.accepted.insert(n.to_string(), (String::new(), 1));
        }
        assert!(
            book.recover(3, event(timer), String::new(), PLAYERS)
                .is_err()
        );
        assert!(!jsonb_compatible(&json!({"p1":[{"a": "a\0b"}]})));
        assert!(!jsonb_compatible(&json!({"p1":{"a\0b": 1}})));
    }
}
