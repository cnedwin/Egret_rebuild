// SPDX-License-Identifier: Apache-2.0
//! The RSDK player network on the desktop: HTTPS and WSS to the origins that
//! a prepared scene lists in `network-profile.json`, with the limits, replies
//! and error codes of the Android and HarmonyOS providers.
//!
//! The protocol state lives on the scene thread, so a packet that is already
//! queued is offered in the same pump as the read that asks for it. One
//! background thread performs the I/O on a single-threaded Tokio runtime and
//! reports what happened as events.
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::time::{Duration, Instant};

use data_encoding::BASE64;

use crate::json::{self, Value};

const HTTP_LIMIT: usize = 4 * 1024 * 1024;
const WS_LIMIT: usize = 1024 * 1024;
const WS_TEXT_LIMIT: usize = 256 * 1024;
const WS_QUEUE_LIMIT: usize = 64;
const MAX_SOCKETS: usize = 4;
const MAX_HTTP: usize = 4;
const MAX_CLOSE_WAITERS: usize = 32;
const TIMEOUT: Duration = Duration::from_secs(12);
const CLOSE_TIMEOUT: Duration = Duration::from_secs(2);
const HEADER_VALUE_LIMIT: usize = 2048;
const HEADER_TOTAL_LIMIT: usize = 4096;
const MAX_ID: f64 = 2_147_483_647.0;
const METHODS: [&str; 6] = ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"];
const REQUEST_HEADERS: [&str; 10] = ["accept", "accept-language", "authorization", "cache-control", "if-match",
    "if-none-match", "if-modified-since", "if-unmodified-since", "x-request-id", "x-api-key"];
const FORBIDDEN_CUSTOM_HEADERS: [&str; 5] =
    ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "x-real-ip"];
const RESPONSE_HEADERS: [&str; 9] = ["content-type", "content-length", "content-language", "etag", "last-modified",
    "cache-control", "location", "retry-after", "www-authenticate"];
/// The Android provider's report. A WSS handshake that answers with anything
/// but 101 fails, so no redirect is ever followed.
const CAPABILITIES: &str = concat!(
    r#"{"httpMethods":["GET","HEAD","POST","PUT","DELETE","OPTIONS"],"httpHeaders":true,"webSocket":true,"#,
    r#""webSocketRedirects":"reject","maxHttpBytes":4194304,"maxWebSocketBytes":1048576,"maxConcurrentSockets":4}"#
);

/// The error texts the scene receives, shared with the other native players.
mod code {
    pub const INVALID_REQUEST: &str = "NETWORK_INVALID_REQUEST";
    pub const TIMEOUT: &str = "NETWORK_TIMEOUT";
    pub const CONNECT_FAILED: &str = "NETWORK_CONNECT_FAILED";
    pub const SOCKET_FAILED: &str = "NETWORK_SOCKET_FAILED";
    pub const BINARY_REQUIRED: &str = "NETWORK_BINARY_REQUIRED";
    pub const BACKPRESSURE: &str = "NETWORK_BACKPRESSURE";
    pub const SOCKET_CLOSED: &str = "NETWORK_SOCKET_CLOSED";
    pub const READ_PENDING: &str = "NETWORK_READ_PENDING";
    pub const STALE_PACKET: &str = "NETWORK_STALE_PACKET";
    pub const STALE_SOCKET: &str = "NETWORK_STALE_SOCKET";
    pub const SOCKET_BUSY: &str = "NETWORK_SOCKET_BUSY";
    pub const CANCELED: &str = "NETWORK_CANCELED";
    pub const SESSION_CLOSED: &str = "NETWORK_SESSION_CLOSED";
    pub const HTTP_FAILED: &str = "NETWORK_HTTP_FAILED";
    pub const UNKNOWN_OPERATION: &str = "NETWORK_UNKNOWN_OPERATION";
    pub const CLOSE_TIMEOUT: &str = "NETWORK_CLOSE_TIMEOUT";
    pub const CLOSE_FAILED: &str = "NETWORK_CLOSE_FAILED";
}

/// The origins a prepared scene may reach, each as `scheme://host:port`.
#[derive(Clone, Debug)]
pub struct Profile {
    origins: Vec<String>,
}

impl Profile {
    /// The scene's `network-profile.json`, or none: then the scene has no network.
    pub fn read(scene: &Path) -> Result<Option<Profile>, String> {
        let text = match std::fs::read_to_string(scene.join("network-profile.json")) {
            Ok(text) => text,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(format!("network-profile.json: {error}")),
        };
        Profile::parse(&text).map(Some).map_err(|error| format!("network-profile.json: {error}"))
    }

    /// The profile the desktop prepare step writes: schema version 2, with
    /// 1 to 32 canonical HTTPS or WSS origins and no WSS redirects.
    fn parse(text: &str) -> Result<Profile, String> {
        let value = json::parse(text)?;
        let Value::Object(fields) = &value else { return Err("expected an object".into()) };
        if fields.len() != 3
            || value.get("schemaVersion").and_then(Value::as_f64) != Some(2.0)
            || value.get("webSocketRedirects").and_then(Value::as_str) != Some("reject")
        {
            return Err("expected schema version 2 with webSocketRedirects \"reject\"".into());
        }
        let list = value.get("origins").and_then(Value::as_array).filter(|list| (1..=32).contains(&list.len()))
            .ok_or("expected 1 to 32 origins")?;
        let mut origins = Vec::new();
        for item in list {
            let text = item.as_str().ok_or("expected origin strings")?;
            let scheme = if text.starts_with("https://") { "https" } else { "wss" };
            let target = parse_url(text, scheme)
                .filter(|target| target.path == "/" && format!("{scheme}://{}", target.authority) == text)
                .ok_or_else(|| format!("{text} is not a canonical HTTPS or WSS origin"))?;
            origins.push(target.origin);
        }
        Ok(Profile { origins })
    }
}

/// A checked HTTPS or WSS address.
#[derive(Clone, Debug)]
pub struct Target {
    /// `scheme://host:port`, as the profile lists it.
    origin: String,
    /// The name or address to dial, an IPv6 address without brackets.
    host: String,
    port: u16,
    /// The Host header: the host, and the port unless it is 443.
    authority: String,
    /// The request target in origin form.
    path: String,
}

/// Parse an absolute `scheme://` URL without user information, a fragment,
/// port 0, spaces, control characters, backslashes or non-ASCII text.
fn parse_url(value: &str, scheme: &str) -> Option<Target> {
    if value.len() > 2048 || value.bytes().any(|b| b <= 0x20 || b >= 0x7f || b == b'\\' || b == b'#') {
        return None;
    }
    let rest = value.strip_prefix(scheme)?.strip_prefix("://")?;
    let end = rest.find(['/', '?']).unwrap_or(rest.len());
    let (authority, tail) = rest.split_at(end);
    if authority.contains('@') {
        return None;
    }
    let (host, shown, port_text) = if let Some(inner) = authority.strip_prefix('[') {
        let close = inner.find(']')?;
        let host = inner[..close].to_ascii_lowercase();
        if !host.contains(':') || !host.bytes().all(|b| b.is_ascii_hexdigit() || b == b':' || b == b'.') {
            return None;
        }
        let shown = format!("[{host}]");
        (host, shown, &inner[close + 1..])
    } else {
        let colon = authority.find(':').unwrap_or(authority.len());
        let host = authority[..colon].to_ascii_lowercase();
        if host.is_empty() || !host.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.') {
            return None;
        }
        (host.clone(), host, &authority[colon..])
    };
    let port = if port_text.is_empty() {
        443
    } else {
        let digits = port_text.strip_prefix(':')?;
        if digits.is_empty() || digits.len() > 5 || !digits.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        u16::try_from(digits.parse::<u32>().ok()?).ok().filter(|port| *port != 0)?
    };
    let path = match tail.as_bytes().first() {
        None => "/".to_string(),
        Some(b'?') => format!("/{tail}"),
        Some(_) => tail.to_string(),
    };
    // The same request-target grammar the HTTP and WebSocket clients accept.
    hyper::http::uri::PathAndQuery::try_from(path.as_str()).ok()?;
    let authority = if port == 443 { shown.clone() } else { format!("{shown}:{port}") };
    Some(Target { origin: format!("{scheme}://{shown}:{port}"), host, port, authority, path })
}

fn endpoint(value: Option<&Value>, scheme: &str, origins: &[String]) -> Option<Target> {
    parse_url(value?.as_str()?, scheme).filter(|target| origins.contains(&target.origin))
}

/// Base64 that decodes to at most `limit` bytes.
fn decode(value: Option<&Value>, limit: usize) -> Option<Vec<u8>> {
    let text = value?.as_str()?;
    if text.len() > 4 * limit.div_ceil(3) {
        return None;
    }
    BASE64.decode(text.as_bytes()).ok().filter(|bytes| bytes.len() <= limit)
}

/// `type/subtype` with optional `; name=value` parameters, at most 128 bytes.
fn valid_mime(value: &str) -> bool {
    let token = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_alphanumeric() || b".+-".contains(&b));
    let mut parts = value.split(';');
    let Some((kind, sub)) = parts.next().and_then(|head| head.split_once('/')) else { return false };
    value.len() <= 128 && token(kind) && token(sub) && parts.all(|parameter| {
        parameter.trim_start_matches(' ').split_once('=').is_some_and(|(name, value)| token(name) && token(value))
    })
}

fn allowed_request_header(name: &str) -> bool {
    REQUEST_HEADERS.contains(&name)
        || (name.len() > 2 && name.len() <= 64 && name.starts_with("x-")
            && name[2..].bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            && !FORBIDDEN_CUSTOM_HEADERS.contains(&name))
}

fn printable(text: &str) -> bool {
    text.len() <= HEADER_VALUE_LIMIT && text.bytes().all(|b| (0x20..=0x7e).contains(&b))
}

/// The application headers a game may send, lowercase and bounded.
fn request_headers(value: Option<&Value>) -> Option<Vec<(String, String)>> {
    let Some(value) = value else { return Some(Vec::new()) };
    let Value::Object(fields) = value else { return None };
    let mut headers: Vec<(String, String)> = Vec::new();
    let mut total = 0;
    for (field, text) in fields {
        let name = field.to_ascii_lowercase();
        let text = text.as_str().filter(|text| printable(text))?;
        if !allowed_request_header(&name) || headers.iter().any(|(seen, _)| *seen == name) {
            return None;
        }
        total += name.len() + text.len();
        if total > HEADER_TOTAL_LIMIT {
            return None;
        }
        headers.push((name, text.to_string()));
    }
    Some(headers)
}

/// A whole number, as Java's `longValue() == doubleValue()` admits it.
fn whole(value: &Value) -> Option<f64> {
    value.as_f64().filter(|n| n.is_finite() && n.fract() == 0.0)
}

fn request_id(value: Option<&Value>) -> Option<u32> {
    value.and_then(whole).filter(|n| (1.0..=MAX_ID).contains(n)).map(|n| n as u32)
}

pub type Reply = (u32, bool, String);

/// One HTTP exchange for the I/O thread.
pub struct HttpRequest {
    id: u32,
    target: Target,
    method: &'static str,
    headers: Vec<(String, String)>,
    /// The body and its content type: only POST and PUT carry one.
    body: Option<(Vec<u8>, String)>,
}

enum Outgoing {
    Text(String),
    Binary(Vec<u8>),
    /// A normal (1000) close handshake.
    Close,
}

enum Command {
    Waker(Box<dyn Fn() + Send>),
    Http(HttpRequest),
    CancelHttp(u32),
    Open(u32, Target),
    Send(u32, Outgoing),
    Close(u32),
    /// Drop the connection without a close handshake.
    Stop(u32),
    Shutdown,
}

/// What the I/O thread reports. Sockets are named by their game socket ID,
/// which a session never reuses.
enum Event {
    Http(u32, Result<String, &'static str>),
    Opened(u32),
    Text(u32, String),
    Binary(u32, Vec<u8>),
    Sent(u32, bool),
    /// The peer completed or began a close handshake with this code.
    Closed(u32, u16),
    Failed(u32, &'static str),
    /// The connection is gone; it no longer counts as a live transport.
    Retired(u32),
}

/// What cancelling a request undoes.
#[derive(Clone, Copy, Debug)]
enum Cancel {
    Nothing,
    Http,
    Open(u32),
    Read(u32),
    Close(u32),
}

/// Requests waiting for a reply, the replies for the scene and the commands
/// for the I/O thread.
#[derive(Default)]
struct Out {
    pending: HashMap<u32, Cancel>,
    replies: VecDeque<Reply>,
    commands: Vec<Command>,
    closed: bool,
    /// The failures the scene was answered with, by code, for the run report.
    failures: BTreeMap<&'static str, u32>,
}

impl Out {
    /// Answer a request once; a canceled request, or any after close, gets
    /// nothing. Returns whether the scene is answered.
    fn finish(&mut self, id: u32, ok: bool, text: impl Into<String>) -> bool {
        let answered = self.pending.remove(&id).is_some() && !self.closed;
        if answered {
            self.replies.push_back((id, ok, text.into()));
        }
        answered
    }

    fn fail(&mut self, id: u32, code: &'static str) {
        if self.finish(id, false, code) {
            *self.failures.entry(code).or_default() += 1;
        }
    }
}

/// What the network did in a run, for the run report.
#[derive(Default)]
struct Stats {
    http_requests: u32,
    http_responses: u32,
    sockets_opened: u32,
    packets_received: u32,
    packets_sent: u32,
    close_codes: BTreeMap<u16, u32>,
}

enum Packet {
    Text(String),
    Binary(Vec<u8>),
}

/// One game socket: the Android provider's state, with HarmonyOS's single
/// write in flight that is answered once it is written.
struct Socket {
    id: u32,
    allow_text: bool,
    queue: VecDeque<Packet>,
    opening: Option<u32>,
    open_deadline: Option<Instant>,
    reader: Option<u32>,
    sender: Option<u32>,
    close_waiters: Vec<u32>,
    close_deadline: Option<Instant>,
    text_offered: bool,
    ended: bool,
    connected: bool,
    closing: bool,
    explicitly_closed: bool,
    /// The provider forgets this socket after the current operation.
    detached: bool,
    close_code: u16,
    head: u64,
    failure: Option<&'static str>,
}

impl Socket {
    fn new(id: u32, allow_text: bool, opening: u32, now: Instant) -> Self {
        Self {
            id, allow_text, queue: VecDeque::new(), opening: Some(opening), open_deadline: Some(now + TIMEOUT),
            reader: None, sender: None, close_waiters: Vec::new(), close_deadline: None, text_offered: false,
            ended: false, connected: false, closing: false, explicitly_closed: false, detached: false,
            close_code: 1006, head: 1, failure: None,
        }
    }

    /// Offer the head packet to a waiting reader; it stays queued until acknowledged.
    fn offer_head(&mut self, out: &mut Out) {
        let (Some(reader), Some(head)) = (self.reader, self.queue.front()) else { return };
        let text = match head {
            Packet::Text(text) => {
                self.text_offered = true;
                format!("{{\"done\":false,\"sequence\":{},\"text\":{},\"ackNext\":true}}", self.head, json::quote(text))
            }
            Packet::Binary(bytes) => {
                format!("{{\"done\":false,\"sequence\":{},\"body\":\"{}\"}}", self.head, BASE64.encode(bytes))
            }
        };
        self.reader = None;
        out.finish(reader, true, text);
    }

    /// Retire the head packet. Repeating the last acknowledgement is harmless;
    /// a combined acknowledgement retires only a text the reader was offered.
    fn acknowledge(&mut self, sequence: f64, combined: bool) -> bool {
        if sequence > 0.0 && sequence == (self.head - 1) as f64 {
            return true;
        }
        if sequence != self.head as f64 || self.queue.is_empty() || (combined && !self.text_offered) {
            return false;
        }
        self.queue.pop_front();
        self.text_offered = false;
        self.head += 1;
        true
    }

    fn finish_reader(&mut self, out: &mut Out) {
        let Some(reader) = self.reader else { return };
        if !self.queue.is_empty() {
            return self.offer_head(out);
        }
        self.reader = None;
        match self.failure {
            None => _ = out.finish(reader, true, format!("{{\"done\":true,\"code\":{}}}", self.close_code)),
            Some(failure) => out.fail(reader, failure),
        }
    }

    fn finish_sender(&mut self, out: &mut Out, error: Option<&'static str>) {
        if let Some(sender) = self.sender.take() {
            match error {
                None => _ = out.finish(sender, true, "null"),
                Some(error) => out.fail(sender, error),
            }
        }
    }

    fn finish_close(&mut self, out: &mut Out, error: Option<&'static str>) {
        self.close_deadline = None;
        self.detached = true;
        for waiter in std::mem::take(&mut self.close_waiters) {
            match error {
                None => _ = out.finish(waiter, true, "null"),
                Some(error) => out.fail(waiter, error),
            }
        }
    }

    /// End the socket for `reason` and drop its connection. Packets already
    /// admitted stay readable only after an established connection failed.
    fn release(&mut self, out: &mut Out, reason: &'static str) {
        if self.ended && self.failure.is_some() {
            return;
        }
        let drain = self.opening.is_none() && !self.closing && reason == code::SOCKET_FAILED;
        self.ended = true;
        self.connected = false;
        self.failure = Some(reason);
        self.open_deadline = None;
        if let Some(opening) = self.opening.take() {
            out.fail(opening, reason);
        }
        if self.closing {
            self.finish_close(out, Some(reason));
        }
        if !drain {
            self.queue.clear();
        }
        self.finish_reader(out);
        self.finish_sender(out, Some(reason));
        out.commands.push(Command::Stop(self.id));
    }

    fn on_opened(&mut self, out: &mut Out) -> bool {
        let Some(opening) = self.opening.take().filter(|_| !self.ended) else { return false };
        self.connected = true;
        self.open_deadline = None;
        out.finish(opening, true, "null");
        true
    }

    fn on_packet(&mut self, out: &mut Out, packet: Packet) {
        if self.ended || self.closing {
            return;
        }
        let size = match &packet {
            Packet::Text(_) if !self.allow_text => return self.release(out, code::BINARY_REQUIRED),
            Packet::Text(text) => (text.len(), WS_TEXT_LIMIT),
            Packet::Binary(bytes) => (bytes.len(), WS_LIMIT),
        };
        if size.0 > size.1 || self.queue.len() >= WS_QUEUE_LIMIT {
            return self.release(out, code::BACKPRESSURE);
        }
        self.queue.push_back(packet);
        self.offer_head(out);
    }

    fn on_closed(&mut self, out: &mut Out, close_code: u16) {
        if self.ended {
            return;
        }
        self.ended = true;
        self.connected = false;
        self.close_code = close_code;
        self.open_deadline = None;
        if let Some(opening) = self.opening.take() {
            out.fail(opening, code::CONNECT_FAILED);
        }
        if self.closing {
            self.finish_close(out, (close_code != 1000).then_some(code::CLOSE_FAILED));
        }
        self.finish_reader(out);
        self.finish_sender(out, Some(code::SOCKET_CLOSED));
    }

    fn receive(&mut self, out: &mut Out, id: u32, ack: Option<&Value>) {
        if self.closing {
            return out.fail(id, code::SOCKET_CLOSED);
        }
        if self.reader.is_some() {
            return out.fail(id, code::READ_PENDING);
        }
        // The acknowledgement and the new reader take effect together, before another packet arrives.
        if let Some(ack) = ack {
            if let (Some(failure), true) = (self.failure, self.queue.is_empty()) {
                return out.fail(id, failure);
            }
            let sequence = whole(ack).filter(|_| self.allow_text);
            if !sequence.is_some_and(|sequence| self.acknowledge(sequence, true)) {
                return out.fail(id, code::STALE_PACKET);
            }
        }
        self.reader = Some(id);
        out.pending.insert(id, Cancel::Read(self.id));
        if !self.queue.is_empty() {
            self.offer_head(out);
        } else if self.ended {
            self.finish_reader(out);
        }
    }

    fn send(&mut self, out: &mut Out, id: u32, message: Outgoing) {
        if self.ended || self.closing || !self.connected {
            return out.fail(id, code::SOCKET_CLOSED);
        }
        if self.sender.is_some() {
            return out.fail(id, code::BACKPRESSURE);
        }
        self.sender = Some(id);
        out.commands.push(Command::Send(self.id, message));
    }

    fn close_explicitly(&mut self, out: &mut Out, id: u32, now: Instant) {
        if !self.closing && !self.connected {
            // Before its handshake completes, a close is a forced retirement.
            self.explicitly_closed = true;
            self.detached = true;
            self.release(out, code::SOCKET_CLOSED);
            out.finish(id, true, "null");
            return;
        }
        if self.close_waiters.len() >= MAX_CLOSE_WAITERS {
            return out.fail(id, code::BACKPRESSURE);
        }
        self.close_waiters.push(id);
        out.pending.insert(id, Cancel::Close(self.id));
        if !self.closing {
            self.closing = true;
            self.explicitly_closed = true;
            self.failure = Some(code::SOCKET_CLOSED);
            self.queue.clear();
            self.finish_reader(out);
            self.close_deadline = Some(now + CLOSE_TIMEOUT);
            out.commands.push(Command::Close(self.id));
        }
    }

    fn tick(&mut self, out: &mut Out, now: Instant) {
        if self.opening.is_some() && self.open_deadline.is_some_and(|due| now >= due) {
            self.release(out, code::TIMEOUT);
        } else if self.closing && !self.ended && self.close_deadline.is_some_and(|due| now >= due) {
            self.release(out, code::CLOSE_TIMEOUT);
        }
    }
}

/// The request rules of the Android provider, on the scene thread.
struct Provider {
    origins: Vec<String>,
    sockets: BTreeMap<u32, Socket>,
    /// Sockets whose connection the I/O thread has not retired yet.
    live: HashSet<u32>,
    http: HashSet<u32>,
    last_socket: u32,
    out: Out,
    stats: Stats,
}

impl Provider {
    fn new(origins: Vec<String>) -> Self {
        Self { origins, sockets: BTreeMap::new(), live: HashSet::new(), http: HashSet::new(), last_socket: 0,
            out: Out::default(), stats: Stats::default() }
    }

    /// The scene's mailbox: at most eight requests or cancellations.
    fn dispatch(&mut self, jobs: &str, now: Instant) -> Result<(), String> {
        if self.out.closed {
            return Ok(());
        }
        let value = json::parse(jobs)?;
        let jobs = value.as_array().filter(|jobs| jobs.len() <= 8).ok_or("expected at most eight network jobs")?;
        for job in jobs {
            let id = request_id(job.get("id")).ok_or("invalid network request id")?;
            if job.get("cancel").and_then(Value::as_bool) == Some(true) {
                self.cancel(id);
            } else {
                let json = job.get("json").and_then(Value::as_str).ok_or("missing network request")?;
                self.start(id, json, now);
            }
        }
        Ok(())
    }

    fn start(&mut self, id: u32, json: &str, now: Instant) {
        if self.out.closed || self.out.pending.contains_key(&id) {
            return;
        }
        self.out.pending.insert(id, Cancel::Nothing);
        if let Err(error) = self.begin(id, json, now) {
            self.out.fail(id, error);
        }
        self.sweep();
    }

    fn begin(&mut self, id: u32, json: &str, now: Instant) -> Result<(), &'static str> {
        let value = json::parse(json).map_err(|_| code::INVALID_REQUEST)?;
        let op = value.get("op").and_then(Value::as_str).ok_or(code::INVALID_REQUEST)?;
        if op == "capabilities" {
            _ = self.out.finish(id, true, CAPABILITIES);
            return Ok(());
        }
        if op == "http" {
            return self.http(id, &value);
        }
        let socket = request_id(value.get("id")).ok_or(code::INVALID_REQUEST)?;
        if op == "open" {
            return self.open(id, socket, &value, now);
        }
        if op == "close" {
            match self.sockets.get_mut(&socket) {
                Some(current) if !current.ended => current.close_explicitly(&mut self.out, id, now),
                _ => {
                    self.sockets.remove(&socket);
                    _ = self.out.finish(id, true, "null");
                }
            }
            return Ok(());
        }
        let Some(current) = self.sockets.get_mut(&socket).filter(|current| !current.explicitly_closed) else {
            return Ok(self.out.fail(id, code::STALE_SOCKET));
        };
        match op {
            "receive" => current.receive(&mut self.out, id, value.get("ackSequence")),
            "ack" => {
                let sequence = value.get("sequence").and_then(whole).ok_or(code::INVALID_REQUEST)?;
                match current.acknowledge(sequence, false) {
                    true => _ = self.out.finish(id, true, "null"),
                    false => self.out.fail(id, code::STALE_PACKET),
                }
            }
            "send" => {
                let body = decode(value.get("body"), WS_LIMIT).ok_or(code::INVALID_REQUEST)?;
                current.send(&mut self.out, id, Outgoing::Binary(body));
            }
            "sendText" => {
                let text = value.get("text").and_then(Value::as_str)
                    .filter(|text| current.allow_text && text.len() <= WS_TEXT_LIMIT).ok_or(code::INVALID_REQUEST)?;
                current.send(&mut self.out, id, Outgoing::Text(text.to_string()));
            }
            _ => self.out.fail(id, code::UNKNOWN_OPERATION),
        }
        Ok(())
    }

    fn http(&mut self, id: u32, value: &Value) -> Result<(), &'static str> {
        let target = endpoint(value.get("url"), "https", &self.origins).ok_or(code::INVALID_REQUEST)?;
        let method = match value.get("method") {
            None => "GET",
            Some(method) => METHODS.into_iter().find(|known| Some(*known) == method.as_str()).ok_or(code::INVALID_REQUEST)?,
        };
        let body = match value.get("body") {
            None => None,
            Some(body) => Some(decode(Some(body), HTTP_LIMIT).ok_or(code::INVALID_REQUEST)?),
        };
        if body.is_some() && method != "POST" && method != "PUT" {
            return Err(code::INVALID_REQUEST);
        }
        let mime = match value.get("contentType") {
            None => "application/octet-stream",
            Some(mime) => mime.as_str().ok_or(code::INVALID_REQUEST)?,
        };
        if !valid_mime(mime) {
            return Err(code::INVALID_REQUEST);
        }
        let headers = request_headers(value.get("headers")).ok_or(code::INVALID_REQUEST)?;
        if self.http.len() >= MAX_HTTP {
            return Ok(self.out.fail(id, code::BACKPRESSURE));
        }
        self.http.insert(id);
        self.stats.http_requests += 1;
        self.out.pending.insert(id, Cancel::Http);
        let body = body.map(|body| (body, mime.to_string()));
        self.out.commands.push(Command::Http(HttpRequest { id, target, method, headers, body }));
        Ok(())
    }

    fn open(&mut self, id: u32, socket: u32, value: &Value, now: Instant) -> Result<(), &'static str> {
        let target = endpoint(value.get("url"), "wss", &self.origins).ok_or(code::INVALID_REQUEST)?;
        let allow_text = match value.get("allowText") {
            None => false,
            Some(flag) => flag.as_bool().ok_or(code::INVALID_REQUEST)?,
        };
        let active = self.sockets.values().filter(|current| !current.ended).count();
        if socket <= self.last_socket || self.sockets.contains_key(&socket) || active >= MAX_SOCKETS {
            return Ok(self.out.fail(id, code::SOCKET_BUSY));
        }
        if self.live.len() >= MAX_SOCKETS * 2 {
            return Ok(self.out.fail(id, code::BACKPRESSURE));
        }
        // Forget ended sockets once sixteen are remembered.
        let ended: Vec<u32> = self.sockets.iter().filter(|(_, current)| current.ended).map(|(key, _)| *key).collect();
        for key in ended {
            if self.sockets.len() < 16 {
                break;
            }
            self.sockets.remove(&key);
        }
        self.last_socket = socket;
        self.sockets.insert(socket, Socket::new(socket, allow_text, id, now));
        self.live.insert(socket);
        self.out.pending.insert(id, Cancel::Open(socket));
        self.out.commands.push(Command::Open(socket, target));
        Ok(())
    }

    fn cancel(&mut self, id: u32) {
        let Some(cancel) = self.out.pending.remove(&id) else { return };
        match cancel {
            Cancel::Nothing => {}
            Cancel::Http => {
                self.http.remove(&id);
                self.out.commands.push(Command::CancelHttp(id));
            }
            Cancel::Open(socket) => {
                if let Some(mut current) = self.sockets.remove(&socket) {
                    current.release(&mut self.out, code::CANCELED);
                }
            }
            Cancel::Read(socket) => {
                if let Some(current) = self.sockets.get_mut(&socket).filter(|current| current.reader == Some(id)) {
                    current.reader = None;
                }
            }
            Cancel::Close(socket) => {
                if let Some(current) = self.sockets.get_mut(&socket) {
                    current.close_waiters.retain(|waiter| *waiter != id);
                }
            }
        }
    }

    fn event(&mut self, event: Event) {
        let out = &mut self.out;
        let stats = &mut self.stats;
        match event {
            Event::Http(id, result) => {
                self.http.remove(&id);
                match result {
                    Ok(text) => {
                        stats.http_responses += 1;
                        _ = out.finish(id, true, text);
                    }
                    Err(error) => out.fail(id, error),
                }
            }
            Event::Opened(socket) => {
                if self.sockets.get_mut(&socket).is_some_and(|current| current.on_opened(out)) {
                    stats.sockets_opened += 1;
                } else {
                    out.commands.push(Command::Stop(socket));
                }
            }
            Event::Text(socket, text) => {
                stats.packets_received += 1;
                if let Some(current) = self.sockets.get_mut(&socket) {
                    current.on_packet(out, Packet::Text(text));
                }
            }
            Event::Binary(socket, bytes) => {
                stats.packets_received += 1;
                if let Some(current) = self.sockets.get_mut(&socket) {
                    current.on_packet(out, Packet::Binary(bytes));
                }
            }
            Event::Sent(socket, ok) => {
                stats.packets_sent += u32::from(ok);
                if let Some(current) = self.sockets.get_mut(&socket) {
                    current.finish_sender(out, (!ok).then_some(code::SOCKET_FAILED));
                }
            }
            Event::Closed(socket, close_code) => {
                *stats.close_codes.entry(close_code).or_default() += 1;
                if let Some(current) = self.sockets.get_mut(&socket) {
                    current.on_closed(out, close_code);
                }
            }
            Event::Failed(socket, reason) => {
                if let Some(current) = self.sockets.get_mut(&socket).filter(|current| !current.ended) {
                    current.release(out, reason);
                }
            }
            Event::Retired(socket) => {
                self.live.remove(&socket);
            }
        }
        self.sweep();
    }

    fn tick(&mut self, now: Instant) {
        for current in self.sockets.values_mut() {
            current.tick(&mut self.out, now);
        }
        self.sweep();
    }

    fn sweep(&mut self) {
        self.sockets.retain(|_, current| !current.detached);
    }

    fn close(&mut self) {
        if self.out.closed {
            return;
        }
        self.out.closed = true;
        for current in self.sockets.values_mut() {
            current.release(&mut self.out, code::SESSION_CLOSED);
        }
        self.sockets.clear();
        for id in self.http.drain() {
            self.out.commands.push(Command::CancelHttp(id));
        }
        self.out.pending.clear();
        self.out.replies.clear();
    }
}

/// How the I/O thread secures a connection.
pub enum Tls {
    /// rustls on ring. Every server is checked against the system's trust,
    /// or, when that is unavailable, fails for the reason given; with a
    /// test authority, loopback servers are checked against it alone.
    Rustls { system: Result<tokio_rustls::TlsConnector, String>, loopback: Option<tokio_rustls::TlsConnector> },
    /// Tests only: plain TCP to a loopback server.
    #[cfg(test)]
    Plain,
}

impl Tls {
    /// The system's trust, through the platform verifier: the certificate
    /// store and revocation checks of Windows and macOS, and the system's
    /// root certificates on Linux. `test_ca` names a PEM file of authorities
    /// for development servers on this machine; it never applies to another
    /// host, and nothing is added to the system's trust.
    pub fn new(test_ca: Option<&Path>) -> Result<Tls, String> {
        use rustls::pki_types::{pem::PemObject, CertificateDer};
        use rustls_platform_verifier::BuilderVerifierExt;
        let provider = crypto_provider();
        let builder = || rustls::ClientConfig::builder_with_provider(provider.clone()).with_safe_default_protocol_versions();
        let loopback = match test_ca {
            None => None,
            Some(path) => {
                let failed = |error: &dyn std::fmt::Display| format!("{}: {error}", path.display());
                let bytes = std::fs::read(path).map_err(|error| failed(&error))?;
                let mut roots = rustls::RootCertStore::empty();
                for certificate in CertificateDer::pem_slice_iter(&bytes) {
                    roots.add(certificate.map_err(|error| failed(&error))?).map_err(|error| failed(&error))?;
                }
                if roots.is_empty() {
                    return Err(failed(&"no certificate"));
                }
                let config = builder().map_err(|error| format!("TLS: {error}"))?
                    .with_root_certificates(roots).with_no_client_auth();
                Some(tokio_rustls::TlsConnector::from(Arc::new(config)))
            }
        };
        let system = builder().and_then(BuilderVerifierExt::with_platform_verifier)
            .map(|builder| tokio_rustls::TlsConnector::from(Arc::new(builder.with_no_client_auth())))
            .map_err(|error| format!("the system's trust is unavailable: {error}"));
        Ok(Tls::Rustls { system, loopback })
    }

    /// The run report's name for this layer, and why it is missing.
    fn describe(&self) -> (&'static str, Option<String>) {
        match self {
            Tls::Rustls { system: Ok(_), loopback: None } => ("system", None),
            Tls::Rustls { system: Ok(_), loopback: Some(_) } => ("system+test-ca", None),
            Tls::Rustls { system: Err(reason), loopback: None } => ("unavailable", Some(reason.clone())),
            Tls::Rustls { system: Err(reason), loopback: Some(_) } => ("test-ca", Some(reason.clone())),
            #[cfg(test)]
            Tls::Plain => ("plain", None),
        }
    }
}

/// rustls on ring. rustls marks this provider deprecated since 0.23.48
/// because ring has no post-quantum key exchange; its X25519 and NIST
/// curve exchanges remain supported. aws-lc-rs, which has the hybrid
/// exchange, would add a C library to the build, a separate decision.
#[allow(deprecated)]
fn crypto_provider() -> Arc<rustls::crypto::CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

/// 127.0.0.0/8, ::1 and localhost: the only hosts a test authority vouches for.
fn is_loopback(host: &str) -> bool {
    host == "localhost" || host.parse::<std::net::IpAddr>().is_ok_and(|address| address.is_loopback())
}

/// One scene's network: the request rules here, the I/O on its own thread.
pub struct Network {
    provider: Provider,
    commands: tokio::sync::mpsc::UnboundedSender<Command>,
    events: mpsc::Receiver<Event>,
    signalled: Arc<AtomicBool>,
    tls: (&'static str, Option<String>),
}

impl Network {
    pub fn start(profile: Profile, tls: Tls) -> Result<Network, String> {
        let described = tls.describe();
        if let Some(reason) = &described.1 {
            eprintln!("egret: network: {reason}");
        }
        let (commands, receiver) = tokio::sync::mpsc::unbounded_channel();
        let (sender, events) = mpsc::channel();
        let signalled = Arc::new(AtomicBool::new(false));
        let flag = signalled.clone();
        std::thread::Builder::new().name("egret-network".into())
            .spawn(move || io::run(receiver, sender, flag, tls))
            .map_err(|error| format!("network thread: {error}"))?;
        Ok(Network { provider: Provider::new(profile.origins), commands, events, signalled, tls: described })
    }

    /// The run report's `network`: the TLS layer and what the scene did.
    pub fn report(&self) -> String {
        let stats = &self.provider.stats;
        let counts = |pairs: Vec<(String, u32)>| {
            let fields: Vec<String> = pairs.into_iter().map(|(key, count)| format!("{}:{count}", json::quote(&key))).collect();
            format!("{{{}}}", fields.join(","))
        };
        format!("{{\"origins\":{},\"tls\":\"{}\",\"tlsReason\":{},\"httpRequests\":{},\"httpResponses\":{},\
            \"socketsOpened\":{},\"packetsReceived\":{},\"packetsSent\":{},\"closeCodes\":{},\"failures\":{}}}",
            self.provider.origins.len(), self.tls.0, self.tls.1.as_deref().map_or("null".into(), json::quote),
            stats.http_requests, stats.http_responses, stats.sockets_opened, stats.packets_received, stats.packets_sent,
            counts(stats.close_codes.iter().map(|(code, count)| (code.to_string(), *count)).collect()),
            counts(self.provider.out.failures.iter().map(|(code, count)| (code.to_string(), *count)).collect()))
    }

    /// Wake the scene thread when an event arrives while it waits.
    pub fn set_waker(&self, wake: Box<dyn Fn() + Send>) {
        let _ = self.commands.send(Command::Waker(wake));
    }

    /// Start or cancel the requests the scene's mailbox returned.
    pub fn dispatch(&mut self, jobs: &str) -> Result<(), String> {
        let result = self.provider.dispatch(jobs, Instant::now());
        self.flush();
        result
    }

    /// Apply the events the I/O thread reported and the deadlines that passed.
    pub fn poll(&mut self) {
        self.signalled.store(false, Ordering::Release);
        while let Ok(event) = self.events.try_recv() {
            self.provider.event(event);
        }
        self.provider.tick(Instant::now());
        self.flush();
    }

    pub fn take_replies(&mut self) -> Vec<Reply> {
        self.provider.out.replies.drain(..).collect()
    }

    /// The scene closed: retire every socket and request, and answer nothing more.
    pub fn close(&mut self) {
        self.provider.close();
        self.flush();
    }

    /// A request still waits for the network or a deadline.
    pub fn busy(&self) -> bool {
        !self.provider.out.pending.is_empty()
    }

    fn flush(&mut self) {
        for command in self.provider.out.commands.drain(..) {
            let _ = self.commands.send(command);
        }
    }
}

impl Drop for Network {
    fn drop(&mut self) {
        let _ = self.commands.send(Command::Shutdown);
    }
}

/// The I/O thread: connections, exchanges and frames, nothing of the rules.
mod io {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use std::rc::Rc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{mpsc, Arc};

    use bytes::Bytes;
    use data_encoding::BASE64;
    use futures_util::{SinkExt, StreamExt};
    use http_body_util::{BodyExt, Full};
    use hyper::header::{CONTENT_TYPE, HOST, USER_AGENT};
    use hyper_util::rt::TokioIo;
    use rustls::pki_types::ServerName;
    use tokio::io::{AsyncRead, AsyncWrite};
    use tokio::net::TcpStream;
    use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};
    use tokio::task::{spawn_local, JoinHandle};
    use tokio::time::timeout;
    use tokio_tungstenite::tungstenite::client::IntoClientRequest;
    use tokio_tungstenite::tungstenite::error::ProtocolError;
    use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
    use tokio_tungstenite::tungstenite::protocol::{CloseFrame, WebSocketConfig};
    use tokio_tungstenite::tungstenite::{Error as WsError, Message};
    use tokio_tungstenite::WebSocketStream;

    use super::{code, json, Command, Event, HttpRequest, Outgoing, Target, Tls};
    use super::{HEADER_TOTAL_LIMIT, HTTP_LIMIT, RESPONSE_HEADERS, TIMEOUT, WS_LIMIT};

    const AGENT: &str = "EgretDesktop/1";

    pub trait Io: AsyncRead + AsyncWrite + Unpin {}
    impl<T: AsyncRead + AsyncWrite + Unpin> Io for T {}

    struct Outbox {
        events: mpsc::Sender<Event>,
        signalled: Arc<AtomicBool>,
        waker: RefCell<Option<Box<dyn Fn() + Send>>>,
    }

    impl Outbox {
        /// Report an event, and wake the scene thread once until it polls.
        fn post(&self, event: Event) {
            if self.events.send(event).is_ok() && !self.signalled.swap(true, Ordering::AcqRel) {
                if let Some(wake) = self.waker.borrow().as_ref() {
                    wake();
                }
            }
        }
    }

    /// Reported when a connection's task ends, however it ends.
    struct Retired {
        socket: u32,
        outbox: Rc<Outbox>,
    }

    impl Drop for Retired {
        fn drop(&mut self) {
            self.outbox.post(Event::Retired(self.socket));
        }
    }

    struct AbortOnDrop(JoinHandle<()>);

    impl Drop for AbortOnDrop {
        fn drop(&mut self) {
            self.0.abort();
        }
    }

    pub(super) fn run(commands: UnboundedReceiver<Command>, events: mpsc::Sender<Event>, signalled: Arc<AtomicBool>,
        tls: Tls) {
        let outbox = Rc::new(Outbox { events, signalled, waker: RefCell::new(None) });
        match tokio::runtime::Builder::new_current_thread().enable_all().build() {
            Ok(runtime) => tokio::task::LocalSet::new().block_on(&runtime, serve(commands, outbox, Rc::new(tls))),
            Err(error) => {
                eprintln!("egret: network runtime: {error}");
                refuse(commands, &outbox);
            }
        }
    }

    /// Without a runtime, answer every request with a failure.
    fn refuse(mut commands: UnboundedReceiver<Command>, outbox: &Outbox) {
        while let Some(command) = commands.blocking_recv() {
            match command {
                Command::Waker(wake) => *outbox.waker.borrow_mut() = Some(wake),
                Command::Http(request) => outbox.post(Event::Http(request.id, Err(code::HTTP_FAILED))),
                Command::Open(socket, _) => {
                    outbox.post(Event::Failed(socket, code::CONNECT_FAILED));
                    outbox.post(Event::Retired(socket));
                }
                Command::Send(socket, _) => outbox.post(Event::Sent(socket, false)),
                Command::Shutdown => return,
                _ => {}
            }
        }
    }

    async fn serve(mut commands: UnboundedReceiver<Command>, outbox: Rc<Outbox>, tls: Rc<Tls>) {
        let mut requests: HashMap<u32, JoinHandle<()>> = HashMap::new();
        let mut sockets: HashMap<u32, (UnboundedSender<Outgoing>, JoinHandle<()>)> = HashMap::new();
        while let Some(command) = commands.recv().await {
            match command {
                Command::Waker(wake) => *outbox.waker.borrow_mut() = Some(wake),
                Command::Http(request) => {
                    let id = request.id;
                    requests.insert(id, spawn_local(exchange(request, outbox.clone(), tls.clone())));
                }
                Command::CancelHttp(id) => {
                    if let Some(task) = requests.remove(&id) {
                        task.abort();
                    }
                }
                Command::Open(socket, target) => {
                    let (sender, receiver) = unbounded_channel();
                    let task = spawn_local(connection(socket, target, receiver, outbox.clone(), tls.clone()));
                    sockets.insert(socket, (sender, task));
                }
                Command::Send(socket, message) => {
                    if !sockets.get(&socket).is_some_and(|(sender, _)| sender.send(message).is_ok()) {
                        outbox.post(Event::Sent(socket, false));
                    }
                }
                Command::Close(socket) => {
                    if let Some((sender, _)) = sockets.get(&socket) {
                        let _ = sender.send(Outgoing::Close);
                    }
                }
                Command::Stop(socket) => {
                    if let Some((_, task)) = sockets.remove(&socket) {
                        task.abort();
                    }
                }
                Command::Shutdown => return,
            }
            if requests.len() > 16 {
                requests.retain(|_, task| !task.is_finished());
            }
            if sockets.len() > 16 {
                sockets.retain(|_, (_, task)| !task.is_finished());
            }
        }
    }

    async fn dial(target: &Target, tls: &Tls) -> std::io::Result<Box<dyn Io>> {
        let secure = match tls {
            Tls::Rustls { system, loopback } => {
                let connector = match loopback.as_ref().filter(|_| super::is_loopback(&target.host)) {
                    Some(connector) => connector,
                    None => system.as_ref().map_err(|reason| std::io::Error::other(reason.clone()))?,
                };
                // An address is checked against the certificate's IP names and sends no SNI.
                let name = ServerName::try_from(target.host.clone()).map_err(std::io::Error::other)?;
                Some((connector.clone(), name))
            }
            #[cfg(test)]
            Tls::Plain => None,
        };
        let tcp = TcpStream::connect((target.host.as_str(), target.port)).await?;
        let _ = tcp.set_nodelay(true);
        match secure {
            Some((connector, name)) => Ok(Box::new(connector.connect(name, tcp).await?)),
            None => Ok(Box::new(tcp)),
        }
    }

    async fn exchange(request: HttpRequest, outbox: Rc<Outbox>, tls: Rc<Tls>) {
        let id = request.id;
        let result = fetch(request, &tls).await.ok_or(code::HTTP_FAILED);
        outbox.post(Event::Http(id, result));
    }

    /// One HTTP/1.1 exchange that follows no redirect. Connecting, the
    /// response head and each part of the body may take 12 seconds.
    async fn fetch(request: HttpRequest, tls: &Tls) -> Option<String> {
        let HttpRequest { target, method, headers, body, .. } = request;
        let stream = timeout(TIMEOUT, dial(&target, tls)).await.ok()?.ok()?;
        let (mut sender, connection) =
            timeout(TIMEOUT, hyper::client::conn::http1::handshake(TokioIo::new(stream))).await.ok()?.ok()?;
        let _driver = AbortOnDrop(spawn_local(async move {
            let _ = connection.await;
        }));
        let mut builder = hyper::Request::builder().method(method).uri(target.path.as_str())
            .header(HOST, target.authority.as_str()).header(USER_AGENT, AGENT);
        for (name, value) in &headers {
            builder = builder.header(name.as_str(), value.as_str());
        }
        let bytes = match body {
            Some((bytes, mime)) => {
                builder = builder.header(CONTENT_TYPE, mime);
                Bytes::from(bytes)
            }
            None => Bytes::new(),
        };
        let request = builder.body(Full::new(bytes)).ok()?;
        let response = timeout(TIMEOUT, sender.send_request(request)).await.ok()?.ok()?;
        let status = response.status().as_u16();
        if !(100..=599).contains(&status) {
            return None;
        }
        let headers = response_headers(response.headers())?;
        let mut data = Vec::new();
        if method != "HEAD" && status != 204 && status != 304 {
            let mut body = response.into_body();
            while let Some(frame) = timeout(TIMEOUT, body.frame()).await.ok()? {
                if let Ok(chunk) = frame.ok()?.into_data() {
                    if data.len() + chunk.len() > HTTP_LIMIT {
                        return None;
                    }
                    data.extend_from_slice(&chunk);
                }
            }
        }
        Some(format!("{{\"status\":{status},\"body\":\"{}\",\"headers\":{headers}}}", BASE64.encode(&data)))
    }

    /// The response headers a game may read, as a JSON object.
    fn response_headers(map: &hyper::HeaderMap) -> Option<String> {
        let mut out = String::from("{");
        let mut total = 0;
        for name in RESPONSE_HEADERS {
            let mut joined = String::new();
            for value in map.get_all(name) {
                if !joined.is_empty() {
                    joined.push_str(", ");
                }
                joined.push_str(value.to_str().ok()?);
            }
            if joined.is_empty() && !map.contains_key(name) {
                continue;
            }
            if !super::printable(&joined) {
                return None;
            }
            total += name.len() + joined.len();
            if total > HEADER_TOTAL_LIMIT {
                return None;
            }
            if out.len() > 1 {
                out.push(',');
            }
            out.push_str(&json::quote(name));
            out.push(':');
            out.push_str(&json::quote(&joined));
        }
        out.push('}');
        Some(out)
    }

    async fn handshake(target: &Target, tls: &Tls) -> Option<WebSocketStream<Box<dyn Io>>> {
        let stream = dial(target, tls).await.ok()?;
        let request = format!("wss://{}{}", target.authority, target.path).into_client_request().ok()?;
        let config = WebSocketConfig::default().max_message_size(Some(WS_LIMIT)).max_frame_size(Some(WS_LIMIT));
        // Only 101 Switching Protocols admits a socket: a redirect is a failure.
        let (socket, _) = tokio_tungstenite::client_async_with_config(request, stream, Some(config)).await.ok()?;
        Some(socket)
    }

    /// One WebSocket: its handshake, then frames both ways until it ends.
    /// The scene thread bounds the handshake and the close with deadlines.
    async fn connection(socket: u32, target: Target, mut outgoing: UnboundedReceiver<Outgoing>, outbox: Rc<Outbox>,
        tls: Rc<Tls>) {
        let _retired = Retired { socket, outbox: outbox.clone() };
        let Some(mut stream) = handshake(&target, &tls).await else {
            return outbox.post(Event::Failed(socket, code::CONNECT_FAILED));
        };
        outbox.post(Event::Opened(socket));
        let mut close_code = None;
        loop {
            tokio::select! {
                message = stream.next() => match message {
                    Some(Ok(Message::Text(text))) => outbox.post(Event::Text(socket, text.as_str().to_string())),
                    Some(Ok(Message::Binary(bytes))) => outbox.post(Event::Binary(socket, bytes.to_vec())),
                    Some(Ok(Message::Close(frame))) => {
                        close_code = Some(frame.map_or(1005, |frame| u16::from(frame.code)));
                    }
                    Some(Ok(_)) => {}
                    Some(Err(WsError::Capacity(_))) => return outbox.post(Event::Failed(socket, code::BACKPRESSURE)),
                    // A connection that ends without a close frame closed abnormally (1006);
                    // over TLS one that ends without close_notify reads as an unexpected end.
                    Some(Err(WsError::Protocol(ProtocolError::ResetWithoutClosingHandshake))) => {
                        return outbox.post(Event::Closed(socket, close_code.unwrap_or(1006)));
                    }
                    Some(Err(WsError::Io(error))) if error.kind() == std::io::ErrorKind::UnexpectedEof => {
                        return outbox.post(Event::Closed(socket, close_code.unwrap_or(1006)));
                    }
                    None | Some(Err(WsError::ConnectionClosed | WsError::AlreadyClosed)) => {
                        return outbox.post(Event::Closed(socket, close_code.unwrap_or(1006)));
                    }
                    Some(Err(_)) => {
                        return outbox.post(match close_code {
                            Some(close_code) => Event::Closed(socket, close_code),
                            None => Event::Failed(socket, code::SOCKET_FAILED),
                        });
                    }
                },
                next = outgoing.recv() => {
                    let message = match next {
                        None => return,
                        Some(Outgoing::Text(text)) => Message::text(text),
                        Some(Outgoing::Binary(bytes)) => Message::binary(bytes),
                        Some(Outgoing::Close) => {
                            let frame = CloseFrame { code: CloseCode::Normal, reason: "".into() };
                            if stream.close(Some(frame)).await.is_err() {
                                return outbox.post(Event::Failed(socket, code::SOCKET_FAILED));
                            }
                            continue;
                        }
                    };
                    let sent = stream.send(message).await.is_ok();
                    outbox.post(Event::Sent(socket, sent));
                    if !sent {
                        return outbox.post(Event::Failed(socket, code::SOCKET_FAILED));
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGINS: &str = r#"{"schemaVersion":2,"origins":["https://game.example.invalid","wss://game.example.invalid","https://localhost:8443"],"webSocketRedirects":"reject"}"#;

    fn provider() -> Provider {
        Provider::new(Profile::parse(ORIGINS).unwrap().origins)
    }

    fn start(p: &mut Provider, id: u32, json: &str) {
        p.start(id, json, Instant::now());
    }

    fn reply(p: &mut Provider, id: u32) -> Option<(bool, String)> {
        let at = p.out.replies.iter().position(|(reply, _, _)| *reply == id)?;
        p.out.replies.remove(at).map(|(_, ok, text)| (ok, text))
    }

    fn failed(p: &mut Provider, id: u32) -> String {
        match reply(p, id) {
            Some((false, text)) => text,
            other => panic!("request {id}: expected a failure, got {other:?}"),
        }
    }

    fn succeeded(p: &mut Provider, id: u32) -> String {
        match reply(p, id) {
            Some((true, text)) => text,
            other => panic!("request {id}: expected a reply, got {other:?}"),
        }
    }

    /// An open socket 1 that may read text.
    fn opened(p: &mut Provider) {
        start(p, 1, r#"{"op":"open","id":1,"url":"wss://game.example.invalid/v1/socket","allowText":true}"#);
        assert!(matches!(p.out.commands.pop(), Some(Command::Open(1, _))));
        p.event(Event::Opened(1));
        assert_eq!(succeeded(p, 1), "null");
    }

    #[test]
    fn the_profile_lists_canonical_origins_only() {
        let p = provider();
        assert_eq!(p.origins, ["https://game.example.invalid:443", "wss://game.example.invalid:443",
            "https://localhost:8443"]);
        for bad in [r#"{"schemaVersion":1,"origins":["https://a.example"]}"#,
            r#"{"schemaVersion":2,"origins":["https://a.example/"],"webSocketRedirects":"reject"}"#,
            r#"{"schemaVersion":2,"origins":["https://A.example"],"webSocketRedirects":"reject"}"#,
            r#"{"schemaVersion":2,"origins":["https://a.example:443"],"webSocketRedirects":"reject"}"#,
            r#"{"schemaVersion":2,"origins":["http://a.example"],"webSocketRedirects":"reject"}"#,
            r#"{"schemaVersion":2,"origins":[],"webSocketRedirects":"reject"}"#] {
            assert!(Profile::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn a_request_reaches_only_a_listed_origin_by_a_plain_url() {
        let origins = provider().origins;
        let check = |url: &str, scheme| parse_url(url, scheme).filter(|t| origins.contains(&t.origin));
        let target = check("https://GAME.example.invalid:443/v1/session?x=1", "https").unwrap();
        assert_eq!((target.authority.as_str(), target.path.as_str()), ("game.example.invalid", "/v1/session?x=1"));
        assert_eq!(check("https://localhost:8443?q", "https").unwrap().path, "/?q");
        for bad in ["https://game.example.invalid:8443/", "https://user@game.example.invalid/", "https://game.example.invalid/#x",
            "https://game.example.invalid:0/", "https://game.example.invalid:/", "https://game.example.invalid/a b",
            "https://game.example.invalid/a\\b", "http://game.example.invalid/", "https://other.example/",
            "https://game.example.invalid/\u{e9}"] {
            assert!(check(bad, "https").is_none(), "{bad}");
        }
        assert!(check("wss://game.example.invalid/", "https").is_none());
        let v6 = parse_url("wss://[::1]:9000/s", "wss").unwrap();
        assert_eq!((v6.host.as_str(), v6.authority.as_str(), v6.origin.as_str()), ("::1", "[::1]:9000", "wss://[::1]:9000"));
    }

    #[test]
    fn capabilities_report_a_strict_websocket() {
        let mut p = provider();
        start(&mut p, 7, r#"{"op":"capabilities"}"#);
        let report = json::parse(&succeeded(&mut p, 7)).unwrap();
        assert_eq!(report.get("webSocketRedirects").and_then(Value::as_str), Some("reject"));
        assert_eq!(report.get("maxConcurrentSockets").and_then(Value::as_f64), Some(4.0));
        start(&mut p, 8, r#"{"op":"teleport"}"#);
        assert_eq!(failed(&mut p, 8), code::INVALID_REQUEST);
        start(&mut p, 9, "not json");
        assert_eq!(failed(&mut p, 9), code::INVALID_REQUEST);
    }

    #[test]
    fn http_requests_are_checked_bounded_and_cancelable() {
        let mut p = provider();
        for (id, bad) in [(1, r#"{"op":"http","url":"https://game.example.invalid/","method":"GET","body":"AA=="}"#),
            (2, r#"{"op":"http","url":"https://game.example.invalid/","method":"PATCH"}"#),
            (3, r#"{"op":"http","url":"https://game.example.invalid/","method":"POST","body":"AA==","contentType":"text"}"#),
            (4, r#"{"op":"http","url":"https://game.example.invalid/","headers":{"host":"x"}}"#),
            (5, r#"{"op":"http","url":"https://game.example.invalid/","headers":{"Accept":"a","accept":"b"}}"#),
            (6, r#"{"op":"http","url":"https://game.example.invalid/","headers":{"x-forwarded-for":"1"}}"#),
            (7, r#"{"op":"http","url":"https://game.example.invalid/","method":"POST","body":"not base64!"}"#),
            (8, r#"{"op":"http","url":"wss://game.example.invalid/"}"#)] {
            start(&mut p, id, bad);
            assert_eq!(failed(&mut p, id), code::INVALID_REQUEST, "{bad}");
        }
        assert!(p.out.commands.is_empty());
        for id in 10..14 {
            start(&mut p, id, r#"{"op":"http","url":"https://game.example.invalid/v1/session","method":"POST","body":"e30=","contentType":"application/json; charset=utf-8","headers":{"Authorization":"Bearer g","x-trace-1":"t"}}"#);
        }
        assert_eq!(p.out.commands.len(), 4);
        let Some(Command::Http(request)) = p.out.commands.first() else { panic!("expected an exchange") };
        assert_eq!((request.method, request.headers.len()), ("POST", 2));
        assert_eq!(request.body.as_ref().map(|(bytes, mime)| (bytes.as_slice(), mime.as_str())),
            Some((&b"{}"[..], "application/json; charset=utf-8")));
        start(&mut p, 14, r#"{"op":"http","url":"https://game.example.invalid/"}"#);
        assert_eq!(failed(&mut p, 14), code::BACKPRESSURE);
        p.dispatch(r#"[{"id":10,"cancel":true}]"#, Instant::now()).unwrap();
        assert!(matches!(p.out.commands.last(), Some(Command::CancelHttp(10))));
        p.event(Event::Http(10, Ok("{}".into())));
        assert!(reply(&mut p, 10).is_none(), "a canceled exchange answers nothing");
        p.event(Event::Http(11, Err(code::HTTP_FAILED)));
        assert_eq!(failed(&mut p, 11), code::HTTP_FAILED);
        start(&mut p, 15, r#"{"op":"http","url":"https://game.example.invalid/"}"#);
        assert!(reply(&mut p, 15).is_none(), "two exchanges ended, so a third starts");
    }

    #[test]
    fn a_text_packet_is_offered_until_the_next_read_acknowledges_it() {
        let mut p = provider();
        opened(&mut p);
        p.event(Event::Text(1, "one \"1\"".into()));
        p.event(Event::Text(1, "two".into()));
        start(&mut p, 2, r#"{"op":"receive","id":1}"#);
        assert_eq!(succeeded(&mut p, 2), r#"{"done":false,"sequence":1,"text":"one \"1\"","ackNext":true}"#);
        start(&mut p, 3, r#"{"op":"receive","id":1,"ackSequence":1}"#);
        assert_eq!(succeeded(&mut p, 3), r#"{"done":false,"sequence":2,"text":"two","ackNext":true}"#);
        // A repeated acknowledgement is harmless; one ahead of the head is stale.
        start(&mut p, 4, r#"{"op":"ack","id":1,"sequence":1}"#);
        assert_eq!(succeeded(&mut p, 4), "null");
        start(&mut p, 5, r#"{"op":"receive","id":1,"ackSequence":3}"#);
        assert_eq!(failed(&mut p, 5), code::STALE_PACKET);
        start(&mut p, 6, r#"{"op":"receive","id":1,"ackSequence":2}"#);
        assert!(reply(&mut p, 6).is_none(), "the queue is empty, so the read waits");
        start(&mut p, 7, r#"{"op":"receive","id":1}"#);
        assert_eq!(failed(&mut p, 7), code::READ_PENDING);
        p.event(Event::Binary(1, vec![1, 2, 3]));
        assert_eq!(succeeded(&mut p, 6), r#"{"done":false,"sequence":3,"body":"AQID"}"#);
        // A binary packet is acknowledged on its own, never by the next read.
        start(&mut p, 8, r#"{"op":"receive","id":1,"ackSequence":3}"#);
        assert_eq!(failed(&mut p, 8), code::STALE_PACKET);
        start(&mut p, 9, r#"{"op":"ack","id":1,"sequence":3}"#);
        assert_eq!(succeeded(&mut p, 9), "null");
        // A canceled read lets the next one in.
        start(&mut p, 10, r#"{"op":"receive","id":1}"#);
        p.dispatch(r#"[{"id":10,"cancel":true}]"#, Instant::now()).unwrap();
        start(&mut p, 11, r#"{"op":"receive","id":1}"#);
        p.event(Event::Closed(1, 4000));
        assert_eq!(succeeded(&mut p, 11), r#"{"done":true,"code":4000}"#);
        assert!(reply(&mut p, 10).is_none());
    }

    #[test]
    fn a_binary_socket_refuses_text_and_a_full_queue_is_backpressure() {
        let mut p = provider();
        start(&mut p, 1, r#"{"op":"open","id":1,"url":"wss://game.example.invalid/"}"#);
        p.event(Event::Opened(1));
        p.event(Event::Text(1, "hi".into()));
        start(&mut p, 2, r#"{"op":"receive","id":1}"#);
        assert_eq!(failed(&mut p, 2), code::BINARY_REQUIRED);
        start(&mut p, 3, r#"{"op":"sendText","id":1,"text":"x"}"#);
        assert_eq!(failed(&mut p, 3), code::INVALID_REQUEST);

        start(&mut p, 4, r#"{"op":"open","id":2,"url":"wss://game.example.invalid/"}"#);
        p.event(Event::Opened(2));
        for _ in 0..=WS_QUEUE_LIMIT {
            p.event(Event::Binary(2, vec![0]));
        }
        start(&mut p, 5, r#"{"op":"receive","id":2}"#);
        assert_eq!(failed(&mut p, 5), code::BACKPRESSURE);
        start(&mut p, 6, r#"{"op":"open","id":3,"url":"wss://game.example.invalid/"}"#);
        p.event(Event::Opened(3));
        p.event(Event::Binary(3, vec![0; WS_LIMIT + 1]));
        start(&mut p, 7, r#"{"op":"receive","id":3}"#);
        assert_eq!(failed(&mut p, 7), code::BACKPRESSURE);
    }

    #[test]
    fn sockets_are_new_ids_and_at_most_four_at_a_time() {
        let mut p = provider();
        for socket in 1..=4 {
            start(&mut p, socket, &format!(r#"{{"op":"open","id":{socket},"url":"wss://game.example.invalid/"}}"#));
        }
        start(&mut p, 5, r#"{"op":"open","id":5,"url":"wss://game.example.invalid/"}"#);
        assert_eq!(failed(&mut p, 5), code::SOCKET_BUSY);
        p.event(Event::Failed(4, code::CONNECT_FAILED));
        assert_eq!(failed(&mut p, 4), code::CONNECT_FAILED);
        start(&mut p, 6, r#"{"op":"open","id":4,"url":"wss://game.example.invalid/"}"#);
        assert_eq!(failed(&mut p, 6), code::SOCKET_BUSY, "an ID is never reused");
        start(&mut p, 7, r#"{"op":"open","id":6,"url":"wss://game.example.invalid/","allowText":1}"#);
        assert_eq!(failed(&mut p, 7), code::INVALID_REQUEST);
        start(&mut p, 8, r#"{"op":"open","id":6,"url":"wss://game.example.invalid/"}"#);
        assert!(reply(&mut p, 8).is_none());
        // Eight connections not yet retired by the I/O thread hold off a ninth.
        for socket in [1, 2, 3, 6] {
            p.event(Event::Failed(socket, code::CONNECT_FAILED));
        }
        for socket in 7..=9 {
            start(&mut p, 100 + socket, &format!(r#"{{"op":"open","id":{socket},"url":"wss://game.example.invalid/"}}"#));
        }
        start(&mut p, 110, r#"{"op":"open","id":10,"url":"wss://game.example.invalid/"}"#);
        assert_eq!(failed(&mut p, 110), code::BACKPRESSURE);
        p.event(Event::Retired(1));
        start(&mut p, 111, r#"{"op":"open","id":11,"url":"wss://game.example.invalid/"}"#);
        assert!(reply(&mut p, 111).is_none());
        start(&mut p, 112, r#"{"op":"receive","id":99}"#);
        assert_eq!(failed(&mut p, 112), code::STALE_SOCKET);
    }

    #[test]
    fn an_open_that_takes_twelve_seconds_times_out_and_a_canceled_one_is_dropped() {
        let mut p = provider();
        let now = Instant::now();
        p.start(1, r#"{"op":"open","id":1,"url":"wss://game.example.invalid/"}"#, now);
        p.tick(now + Duration::from_secs(11));
        assert!(reply(&mut p, 1).is_none());
        p.tick(now + TIMEOUT);
        assert_eq!(failed(&mut p, 1), code::TIMEOUT);
        assert!(matches!(p.out.commands.last(), Some(Command::Stop(1))));
        start(&mut p, 2, r#"{"op":"open","id":2,"url":"wss://game.example.invalid/"}"#);
        p.dispatch(r#"[{"id":2,"cancel":true}]"#, now).unwrap();
        assert!(matches!(p.out.commands.last(), Some(Command::Stop(2))));
        p.event(Event::Opened(2));
        assert!(reply(&mut p, 2).is_none());
        assert!(matches!(p.out.commands.last(), Some(Command::Stop(2))), "a late handshake is dropped");
    }

    #[test]
    fn one_write_is_in_flight_and_answered_when_written() {
        let mut p = provider();
        opened(&mut p);
        start(&mut p, 2, r#"{"op":"sendText","id":1,"text":"a"}"#);
        start(&mut p, 3, r#"{"op":"send","id":1,"body":"AQ=="}"#);
        assert_eq!(failed(&mut p, 3), code::BACKPRESSURE);
        assert!(reply(&mut p, 2).is_none());
        p.event(Event::Sent(1, true));
        assert_eq!(succeeded(&mut p, 2), "null");
        start(&mut p, 4, r#"{"op":"send","id":1,"body":"AQ=="}"#);
        p.event(Event::Sent(1, false));
        assert_eq!(failed(&mut p, 4), code::SOCKET_FAILED);
    }

    #[test]
    fn a_failed_connection_still_delivers_what_it_admitted() {
        let mut p = provider();
        opened(&mut p);
        p.event(Event::Text(1, "last".into()));
        p.event(Event::Failed(1, code::SOCKET_FAILED));
        start(&mut p, 2, r#"{"op":"receive","id":1}"#);
        assert!(succeeded(&mut p, 2).contains("last"));
        start(&mut p, 3, r#"{"op":"receive","id":1,"ackSequence":1}"#);
        assert_eq!(failed(&mut p, 3), code::SOCKET_FAILED);
    }

    #[test]
    fn an_explicit_close_waits_for_the_peer_or_two_seconds() {
        let mut p = provider();
        opened(&mut p);
        start(&mut p, 2, r#"{"op":"receive","id":1}"#);
        let now = Instant::now();
        p.start(3, r#"{"op":"close","id":1}"#, now);
        assert_eq!(failed(&mut p, 2), code::SOCKET_CLOSED);
        assert!(matches!(p.out.commands.last(), Some(Command::Close(1))));
        start(&mut p, 4, r#"{"op":"receive","id":1}"#);
        assert_eq!(failed(&mut p, 4), code::STALE_SOCKET);
        p.start(5, r#"{"op":"close","id":1}"#, now);
        p.event(Event::Closed(1, 1000));
        assert_eq!(succeeded(&mut p, 3), "null");
        assert_eq!(succeeded(&mut p, 5), "null");
        start(&mut p, 6, r#"{"op":"close","id":1}"#);
        assert_eq!(succeeded(&mut p, 6), "null", "closing a forgotten socket is harmless");

        start(&mut p, 7, r#"{"op":"open","id":2,"url":"wss://game.example.invalid/"}"#);
        p.event(Event::Opened(2));
        p.start(8, r#"{"op":"close","id":2}"#, now);
        p.tick(now + CLOSE_TIMEOUT);
        assert_eq!(failed(&mut p, 8), code::CLOSE_TIMEOUT);

        start(&mut p, 9, r#"{"op":"open","id":3,"url":"wss://game.example.invalid/"}"#);
        start(&mut p, 10, r#"{"op":"close","id":3}"#);
        assert_eq!(succeeded(&mut p, 10), "null");
        assert_eq!(failed(&mut p, 9), code::SOCKET_CLOSED, "closing before the handshake retires the socket");
    }

    #[test]
    fn a_closed_session_answers_nothing_more() {
        let mut p = provider();
        opened(&mut p);
        start(&mut p, 2, r#"{"op":"receive","id":1}"#);
        start(&mut p, 3, r#"{"op":"http","url":"https://game.example.invalid/"}"#);
        p.close();
        assert!(p.out.replies.is_empty());
        assert!(p.out.commands.iter().any(|command| matches!(command, Command::Stop(1))));
        assert!(p.out.commands.iter().any(|command| matches!(command, Command::CancelHttp(3))));
        start(&mut p, 4, r#"{"op":"capabilities"}"#);
        p.event(Event::Http(3, Ok("{}".into())));
        assert!(p.out.replies.is_empty());
    }

    #[test]
    fn mime_types_and_custom_headers_follow_the_shared_patterns() {
        for good in ["application/json", "text/plain; charset=utf-8", "a/b;c=d;  e=f", "application/vnd.x+json"] {
            assert!(valid_mime(good), "{good}");
        }
        for bad in ["text", "text/", "/x", "a/b/c", "a/b;", "a/b; c", "a/b; c=d ", "a b/c"] {
            assert!(!valid_mime(bad), "{bad}");
        }
        assert!(allowed_request_header("x-egret-1") && allowed_request_header("authorization"));
        assert!(!allowed_request_header("x-") && !allowed_request_header("x-Up") && !allowed_request_header("x-real-ip"));
        assert!(!allowed_request_header("cookie"));
    }

    /// The I/O thread, through plain TCP to servers on this machine.
    mod loopback {
        use super::super::*;
        use std::io::{Read, Write};
        use std::net::TcpListener;

        fn network(port: u16) -> Network {
            let text = format!(r#"{{"schemaVersion":2,"origins":["https://127.0.0.1:{port}","wss://127.0.0.1:{port}"],"webSocketRedirects":"reject"}}"#);
            Network::start(Profile::parse(&text).unwrap(), Tls::Plain).unwrap()
        }

        fn ask(network: &mut Network, id: u32, json: &str) -> (bool, String) {
            network.dispatch(&format!(r#"[{{"id":{id},"json":{}}}]"#, json::quote(json))).unwrap();
            wait(network, id)
        }

        fn wait(network: &mut Network, id: u32) -> (bool, String) {
            let deadline = Instant::now() + Duration::from_secs(10);
            let mut held = Vec::new();
            while Instant::now() < deadline {
                network.poll();
                held.extend(network.take_replies());
                if let Some(at) = held.iter().position(|(reply, _, _)| *reply == id) {
                    let (_, ok, text) = held.remove(at);
                    return (ok, text);
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            panic!("request {id} was not answered");
        }

        /// Serve one canned HTTP response and return the request it read,
        /// body included, then wait for the client to hang up.
        fn serve_once(response: Vec<u8>) -> (u16, std::thread::JoinHandle<String>) {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            let thread = std::thread::spawn(move || {
                let (mut stream, _) = listener.accept().unwrap();
                stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
                let mut request = Vec::new();
                let mut buffer = [0u8; 4096];
                let complete = |request: &[u8]| {
                    let Some(end) = request.windows(4).position(|w| w == b"\r\n\r\n") else { return false };
                    let head = String::from_utf8_lossy(&request[..end]).to_ascii_lowercase();
                    let length = head.lines().find_map(|line| line.strip_prefix("content-length: "))
                        .and_then(|value| value.trim().parse::<usize>().ok()).unwrap_or(0);
                    request.len() >= end + 4 + length
                };
                while !complete(&request) {
                    let read = stream.read(&mut buffer).unwrap();
                    assert!(read > 0, "the client hung up before its request ended");
                    request.extend_from_slice(&buffer[..read]);
                }
                let _ = stream.write_all(&response);
                let _ = stream.shutdown(std::net::Shutdown::Write);
                while matches!(stream.read(&mut buffer), Ok(read) if read > 0) {}
                String::from_utf8_lossy(&request).into_owned()
            });
            (port, thread)
        }

        #[test]
        fn an_exchange_returns_the_status_the_body_and_the_allowed_headers() {
            let body = b"{\"ticket\":1}";
            let mut response = format!("HTTP/1.1 201 Created\r\ncontent-type: application/json\r\nset-cookie: a=b\r\n\
                x-secret: 1\r\nETag: \"v1\"\r\ncontent-length: {}\r\n\r\n", body.len()).into_bytes();
            response.extend_from_slice(body);
            let (port, server) = serve_once(response);
            let mut network = network(port);
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"http","url":"https://127.0.0.1:{port}/v1/session?room=a","method":"POST","body":"e30=","contentType":"application/json","headers":{{"Authorization":"Bearer grant"}}}}"#));
            assert!(ok, "{text}");
            let value = json::parse(&text).unwrap();
            assert_eq!(value.get("status").and_then(Value::as_f64), Some(201.0));
            assert_eq!(BASE64.decode(value.get("body").and_then(Value::as_str).unwrap().as_bytes()).unwrap(), body);
            let headers = value.get("headers").unwrap();
            assert_eq!(headers.get("etag").and_then(Value::as_str), Some("\"v1\""));
            assert!(headers.get("set-cookie").is_none() && headers.get("x-secret").is_none());
            let request = server.join().unwrap().to_ascii_lowercase();
            assert!(request.starts_with("post /v1/session?room=a http/1.1\r\n"), "{request}");
            assert!(request.contains(&format!("host: 127.0.0.1:{port}\r\n")) && request.contains("authorization: bearer grant\r\n"));
            assert!(request.contains("content-type: application/json\r\n") && request.contains("content-length: 2\r\n"));
        }

        #[test]
        fn a_redirect_is_returned_not_followed() {
            let (port, server) = serve_once(b"HTTP/1.1 302 Found\r\nlocation: https://elsewhere.example/\r\ncontent-length: 0\r\n\r\n".to_vec());
            let mut network = network(port);
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"http","url":"https://127.0.0.1:{port}/","method":"GET"}}"#));
            assert!(ok, "{text}");
            assert!(text.contains(r#""status":302"#) && text.contains(r#""location":"https://elsewhere.example/""#), "{text}");
            server.join().unwrap();
        }

        #[test]
        fn a_body_over_four_mebibytes_fails_the_exchange() {
            let size = HTTP_LIMIT + 1;
            let mut response = format!("HTTP/1.1 200 OK\r\ncontent-length: {size}\r\n\r\n").into_bytes();
            response.resize(response.len() + size, b'x');
            let (port, server) = serve_once(response);
            let mut network = network(port);
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"http","url":"https://127.0.0.1:{port}/"}}"#));
            assert_eq!((ok, text.as_str()), (false, code::HTTP_FAILED));
            let _ = server.join();
        }

        #[test]
        fn a_handshake_answered_with_a_redirect_fails_to_connect() {
            let (port, server) = serve_once(b"HTTP/1.1 302 Found\r\nlocation: wss://elsewhere.example/\r\ncontent-length: 0\r\n\r\n".to_vec());
            let mut network = network(port);
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"open","id":1,"url":"wss://127.0.0.1:{port}/socket"}}"#));
            assert_eq!((ok, text.as_str()), (false, code::CONNECT_FAILED));
            server.join().unwrap();
        }

        #[test]
        fn a_websocket_echoes_text_and_closes_normally() {
            use futures_util::{SinkExt, StreamExt};
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            listener.set_nonblocking(true).unwrap();
            let server = std::thread::spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
                runtime.block_on(async move {
                    let listener = tokio::net::TcpListener::from_std(listener).unwrap();
                    let (stream, _) = listener.accept().await.unwrap();
                    let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
                    while let Some(Ok(message)) = socket.next().await {
                        match message {
                            tokio_tungstenite::tungstenite::Message::Text(text) => {
                                let reply = format!("echo {}", text.as_str());
                                socket.send(tokio_tungstenite::tungstenite::Message::text(reply)).await.unwrap();
                            }
                            tokio_tungstenite::tungstenite::Message::Close(_) => break,
                            _ => {}
                        }
                    }
                    // Let the server's close reply reach the client before the stream drops.
                    let _ = socket.flush().await;
                });
            });
            let mut network = network(port);
            let url = format!("wss://127.0.0.1:{port}/v1/socket");
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"open","id":1,"url":"{url}","allowText":true}}"#));
            assert!(ok, "{text}");
            assert_eq!(ask(&mut network, 2, r#"{"op":"sendText","id":1,"text":"hello 星"}"#), (true, "null".into()));
            let (ok, text) = ask(&mut network, 3, r#"{"op":"receive","id":1}"#);
            assert!(ok && text.contains(r#""text":"echo hello 星""#) && text.contains(r#""ackNext":true"#), "{text}");
            assert_eq!(ask(&mut network, 4, r#"{"op":"close","id":1}"#), (true, "null".into()));
            server.join().unwrap();
        }
    }

    /// The TLS layer against rustls servers on this machine, with an
    /// authority and a server certificate the test makes for itself.
    mod secure {
        use super::super::*;
        use ring::rand::SystemRandom;
        use ring::signature::{EcdsaKeyPair, KeyPair, ECDSA_P256_SHA256_ASN1_SIGNING};
        use rustls::pki_types::{CertificateDer, PrivateKeyDer, PrivatePkcs8KeyDer};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};

        fn tlv(tag: u8, body: &[u8]) -> Vec<u8> {
            let mut out = vec![tag];
            match body.len() {
                n if n < 0x80 => out.push(n as u8),
                n if n < 0x100 => out.extend([0x81, n as u8]),
                n => out.extend([0x82, (n >> 8) as u8, n as u8]),
            }
            out.extend_from_slice(body);
            out
        }

        fn seq(parts: &[&[u8]]) -> Vec<u8> {
            tlv(0x30, &parts.concat())
        }

        fn oid(arcs: &[u64]) -> Vec<u8> {
            let mut body = vec![(arcs[0] * 40 + arcs[1]) as u8];
            for &arc in &arcs[2..] {
                let mut bytes = vec![(arc & 0x7f) as u8];
                let mut rest = arc >> 7;
                while rest > 0 {
                    bytes.push(0x80 | (rest & 0x7f) as u8);
                    rest >>= 7;
                }
                bytes.reverse();
                body.extend(bytes);
            }
            tlv(0x06, &body)
        }

        fn name(common: &str) -> Vec<u8> {
            seq(&[&tlv(0x31, &seq(&[&oid(&[2, 5, 4, 3]), &tlv(0x0c, common.as_bytes())]))])
        }

        fn extension(id: &[u64], critical: bool, value: &[u8]) -> Vec<u8> {
            let flag = if critical { tlv(0x01, &[0xff]) } else { Vec::new() };
            seq(&[&oid(id), &flag, &tlv(0x04, value)])
        }

        /// UTCTime, `offset` seconds from now.
        fn time(offset: i64) -> Vec<u8> {
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64 + offset;
            let (days, seconds) = (now.div_euclid(86_400), now.rem_euclid(86_400));
            // The civil date of a day count since 1970-01-01.
            let z = days + 719_468;
            let era = z.div_euclid(146_097);
            let doe = z - era * 146_097;
            let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
            let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
            let mp = (5 * doy + 2) / 153;
            let day = doy - (153 * mp + 2) / 5 + 1;
            let month = if mp < 10 { mp + 3 } else { mp - 9 };
            let year = yoe + era * 400 + i64::from(month <= 2);
            let text = format!("{:02}{month:02}{day:02}{:02}{:02}{:02}Z", year % 100, seconds / 3600, seconds / 60 % 60, seconds % 60);
            tlv(0x17, text.as_bytes())
        }

        struct Issued {
            der: Vec<u8>,
            pkcs8: Vec<u8>,
            key: EcdsaKeyPair,
        }

        /// A version 3 certificate for a new P-256 key, signed by `issuer` or by itself.
        fn issue(subject: &str, serial: u8, issuer: Option<(&str, &EcdsaKeyPair)>, extensions: &[Vec<u8>]) -> Issued {
            let rng = SystemRandom::new();
            let pkcs8 = EcdsaKeyPair::generate_pkcs8(&ECDSA_P256_SHA256_ASN1_SIGNING, &rng).unwrap();
            let key = EcdsaKeyPair::from_pkcs8(&ECDSA_P256_SHA256_ASN1_SIGNING, pkcs8.as_ref(), &rng).unwrap();
            let algorithm = seq(&[&oid(&[1, 2, 840, 10045, 4, 3, 2])]);
            let point = [&[0u8][..], key.public_key().as_ref()].concat();
            let spki = seq(&[&seq(&[&oid(&[1, 2, 840, 10045, 2, 1]), &oid(&[1, 2, 840, 10045, 3, 1, 7])]), &tlv(0x03, &point)]);
            let (issuer_name, signer) = issuer.unwrap_or((subject, &key));
            let extensions: Vec<&[u8]> = extensions.iter().map(Vec::as_slice).collect();
            let tbs = seq(&[&tlv(0xa0, &tlv(0x02, &[2])), &tlv(0x02, &[serial]), &algorithm, &name(issuer_name),
                &seq(&[&time(-86_400), &time(86_400)]), &name(subject), &spki, &tlv(0xa3, &seq(&extensions))]);
            let signature = signer.sign(&rng, &tbs).unwrap();
            let der = seq(&[&tbs, &algorithm, &tlv(0x03, &[&[0u8][..], signature.as_ref()].concat())]);
            Issued { der, pkcs8: pkcs8.as_ref().to_vec(), key }
        }

        /// The subject alternative names a server certificate carries.
        const LOOPBACK_ADDRESS: &[u8] = &[0x87, 4, 127, 0, 0, 1];
        const LOCALHOST_NAME: &[u8] = b"\x82\x09localhost";

        fn authority() -> Issued {
            issue("Egret test authority", 1, None, &[
                extension(&[2, 5, 29, 19], true, &seq(&[&tlv(0x01, &[0xff])])),
                extension(&[2, 5, 29, 15], true, &tlv(0x03, &[0x01, 0x06])),
            ])
        }

        /// A server certificate the authority signs for one name.
        fn certificate_for(authority: &Issued, name: &[u8]) -> Issued {
            issue("Egret test server", 2, Some(("Egret test authority", &authority.key)), &[
                extension(&[2, 5, 29, 15], true, &tlv(0x03, &[0x07, 0x80])),
                extension(&[2, 5, 29, 37], false, &seq(&[&oid(&[1, 3, 6, 1, 5, 5, 7, 3, 1])])),
                extension(&[2, 5, 29, 17], false, &seq(&[name])),
            ])
        }

        /// The authority as a PEM file, removed when dropped.
        struct Pem(std::path::PathBuf);

        impl Pem {
            fn write(authority: &Issued, label: &str) -> Pem {
                let path = std::env::temp_dir().join(format!("egret-test-ca-{}-{label}.pem", std::process::id()));
                let lines: Vec<String> = BASE64.encode(&authority.der).as_bytes().chunks(64)
                    .map(|line| String::from_utf8(line.to_vec()).unwrap()).collect();
                std::fs::write(&path, format!("-----BEGIN CERTIFICATE-----\n{}\n-----END CERTIFICATE-----\n", lines.join("\n"))).unwrap();
                Pem(path)
            }
        }

        impl Drop for Pem {
            fn drop(&mut self) {
                let _ = std::fs::remove_file(&self.0);
            }
        }

        /// Serve one TLS connection: answer an HTTP request with `response`,
        /// or with `echo`, answer one WebSocket text message and then drop
        /// the connection without a close frame or close_notify. Returns
        /// whether a client completed the TLS handshake within twenty seconds.
        fn serve(server: &Issued, response: &'static [u8], echo: bool) -> (u16, std::thread::JoinHandle<bool>) {
            let provider = crypto_provider();
            let key = PrivateKeyDer::Pkcs8(PrivatePkcs8KeyDer::from(server.pkcs8.clone()));
            let config = rustls::ServerConfig::builder_with_provider(provider).with_safe_default_protocol_versions().unwrap()
                .with_no_client_auth().with_single_cert(vec![CertificateDer::from(server.der.clone())], key).unwrap();
            let acceptor = tokio_rustls::TlsAcceptor::from(Arc::new(config));
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let port = listener.local_addr().unwrap().port();
            listener.set_nonblocking(true).unwrap();
            let thread = std::thread::spawn(move || {
                let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
                runtime.block_on(async move {
                    let listener = tokio::net::TcpListener::from_std(listener).unwrap();
                    let Ok(Ok((tcp, _))) = tokio::time::timeout(Duration::from_secs(20), listener.accept()).await else {
                        return false;
                    };
                    let Ok(stream) = acceptor.accept(tcp).await else { return false };
                    if echo {
                        use futures_util::{SinkExt, StreamExt};
                        use tokio_tungstenite::tungstenite::Message;
                        let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
                        if let Some(Ok(Message::Text(text))) = socket.next().await {
                            socket.send(Message::text(format!("echo {}", text.as_str()))).await.unwrap();
                        }
                        // Gone without a close frame: the client sees an abnormal close.
                        let (tcp, _) = socket.into_inner().into_inner();
                        drop(tcp);
                        return true;
                    }
                    let mut stream = stream;
                    let mut request = Vec::new();
                    let mut buffer = [0u8; 4096];
                    while !request.windows(4).any(|w| w == b"\r\n\r\n") {
                        match stream.read(&mut buffer).await {
                            Ok(read) if read > 0 => request.extend_from_slice(&buffer[..read]),
                            _ => return true,
                        }
                    }
                    stream.write_all(response).await.unwrap();
                    let _ = stream.shutdown().await;
                    true
                })
            });
            (port, thread)
        }

        fn network_for(origins: &[String], tls: Tls) -> Network {
            let list: Vec<String> = origins.iter().map(|origin| json::quote(origin)).collect();
            let text = format!(r#"{{"schemaVersion":2,"origins":[{}],"webSocketRedirects":"reject"}}"#, list.join(","));
            Network::start(Profile::parse(&text).unwrap(), tls).unwrap()
        }

        /// Longer than the host's 12 s HTTP deadline, which bounds a platform
        /// verifier that consults the network about an unknown authority.
        fn ask(network: &mut Network, id: u32, json: &str) -> (bool, String) {
            network.dispatch(&format!(r#"[{{"id":{id},"json":{}}}]"#, json::quote(json))).unwrap();
            let deadline = Instant::now() + Duration::from_secs(20);
            while Instant::now() < deadline {
                network.poll();
                if let Some((_, ok, text)) = network.take_replies().into_iter().find(|(reply, _, _)| *reply == id) {
                    return (ok, text);
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            panic!("request {id} was not answered");
        }

        const OK: &[u8] = b"HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\ncontent-length: 2\r\n\r\nok";

        #[test]
        fn a_test_authority_vouches_for_loopback_servers() {
            let authority = authority();
            let server = certificate_for(&authority, LOOPBACK_ADDRESS);
            let pem = Pem::write(&authority, "vouches");
            let (port, thread) = serve(&server, OK, false);
            let mut network = network_for(&[format!("https://127.0.0.1:{port}")], Tls::new(Some(&pem.0)).unwrap());
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"http","url":"https://127.0.0.1:{port}/v1/session"}}"#));
            assert!(ok && text.contains(r#""status":200"#) && text.contains(r#""body":"b2s=""#), "{text}");
            assert!(thread.join().unwrap());
            assert!(network.report().contains(r#""tls":"system+test-ca""#), "{}", network.report());
        }

        #[test]
        fn the_system_does_not_trust_a_test_authority_nor_a_name_it_did_not_sign() {
            let authority = authority();
            let server = certificate_for(&authority, LOOPBACK_ADDRESS);
            let (port, thread) = serve(&server, OK, false);
            let mut network = network_for(&[format!("https://127.0.0.1:{port}")], Tls::new(None).unwrap());
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"http","url":"https://127.0.0.1:{port}/"}}"#));
            assert_eq!((ok, text.as_str()), (false, code::HTTP_FAILED));
            assert!(!thread.join().unwrap());
            // Even with the authority, a certificate that names only localhost does not admit 127.0.0.1.
            let pem = Pem::write(&authority, "names");
            let elsewhere = certificate_for(&authority, LOCALHOST_NAME);
            let (port, thread) = serve(&elsewhere, OK, false);
            let mut network = network_for(&[format!("https://127.0.0.1:{port}")], Tls::new(Some(&pem.0)).unwrap());
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"http","url":"https://127.0.0.1:{port}/"}}"#));
            assert_eq!((ok, text.as_str()), (false, code::HTTP_FAILED));
            assert!(!thread.join().unwrap());
            assert!(Tls::new(Some(Path::new("/nonexistent/egret-test-ca.pem"))).is_err());
        }

        #[test]
        fn a_secure_socket_ends_abnormally_when_the_server_vanishes() {
            let authority = authority();
            let server = certificate_for(&authority, LOOPBACK_ADDRESS);
            let pem = Pem::write(&authority, "socket");
            let (port, thread) = serve(&server, OK, true);
            let mut network = network_for(&[format!("wss://127.0.0.1:{port}")], Tls::new(Some(&pem.0)).unwrap());
            let (ok, text) = ask(&mut network, 1, &format!(r#"{{"op":"open","id":1,"url":"wss://127.0.0.1:{port}/v1/socket","allowText":true}}"#));
            assert!(ok, "{text}");
            assert_eq!(ask(&mut network, 2, r#"{"op":"sendText","id":1,"text":"hello"}"#), (true, "null".into()));
            let (ok, text) = ask(&mut network, 3, r#"{"op":"receive","id":1}"#);
            assert!(ok && text.contains(r#""text":"echo hello""#), "{text}");
            assert!(thread.join().unwrap());
            let (ok, text) = ask(&mut network, 4, r#"{"op":"receive","id":1,"ackSequence":1}"#);
            assert_eq!((ok, text.as_str()), (true, r#"{"done":true,"code":1006}"#));
            let report = network.report();
            assert!(report.contains(r#""socketsOpened":1"#) && report.contains(r#""closeCodes":{"1006":1}"#), "{report}");
        }
    }
}
