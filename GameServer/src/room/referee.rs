// SPDX-License-Identifier: Apache-2.0
//! Only the owner can order a business ruling with joins, commands and ticks.
//! A receipt lives exactly as long as this in-memory actor, never in a player's budget.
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

impl Action {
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
        if room.hub.database.is_some()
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
        let (id, expected) = match &call.action {
            Action::Read {} => {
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
            }
            Action::Publish {
                request_id,
                expected_seq,
                private,
                ..
            } => {
                let players = room.settings.layout()?.context("No roster")?;
                if private.len() != players.players().len()
                    || !players.players().iter().all(|s| private.contains_key(*s))
                {
                    return Ok(Reply::Refused(failure("INVALID_RECIPIENTS")));
                }
                (request_id, expected_seq)
            }
            Action::Resolve {
                request_id,
                expected_seq,
                ..
            }
            | Action::Timer {
                request_id,
                expected_seq,
                ..
            } => (request_id, expected_seq),
        };
        let ack = |n: u64| {
            Reply::Ok(json!({"roomId":call.room_id,"generation":call.generation,
            "requestId":id,"accepted":true,"seq":n.to_string()}))
        };
        let hash = digest(serde_json::to_vec(&call.action)?);
        // Retry lookup precedes CAS, even after other commits or a terminal ruling.
        if let Some((old, committed)) = self.accepted.get(id) {
            return Ok(if *old == hash {
                ack(*committed)
            } else {
                Reply::Conflict(failure("REQUEST_CONFLICT"))
            });
        }
        if expected != &seq {
            return Ok(Reply::Conflict(failure("STALE_SEQ")));
        }
        if !projection.is_object() {
            return Ok(Reply::Conflict(failure("REFEREE_UNAVAILABLE")));
        }
        if self.accepted.len() >= MAX_RULINGS {
            return Ok(Reply::Conflict(failure("REFEREE_LIMIT")));
        }
        let input = Input::new("system", "referee", serde_json::to_value(&call.action)?);
        match room.apply(input, None).await {
            Ok(None) => {
                self.accepted.insert(id.clone(), (hash, room.seq));
                Ok(ack(room.seq))
            }
            Ok(Some(code)) => Ok(Reply::Refused(failure(&code))),
            Err(e) if e.is::<RulesFault>() => Ok(Reply::Fault(failure("RULES_FAILED"))),
            // A failed write or broken worker must still suspend the actor.
            Err(e) => Err(e),
        }
    }
}
