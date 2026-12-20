// SPDX-License-Identifier: Apache-2.0
//! Private child process transport. The supervisor never forwards its admin key.
use super::*;
use hyper::client::conn::http1;
use hyper_util::rt::TokioIo;
use std::process::Stdio;
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    net::TcpStream,
    process::{Child, Command},
};

pub(super) async fn rpc(
    port: u16,
    key: &str,
    path: &'static str,
    data: Option<Bytes>,
    child: Option<&Process>,
) -> Result<(StatusCode, Value)> {
    let deadline = if path == SCALE {
        Duration::from_secs(60)
    } else if child.is_some() && matches!(path, CAPACITY | "/v1/admin/drain") {
        Duration::from_millis(700)
    } else {
        DEADLINE
    };
    timeout(deadline, async {
        let io = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port)).await?;
        // A dead child may have lost its port to a new listener. Check after connecting.
        if let Some(p) = child {
            ensure!(p.alive().await, "Node exited");
        }
        let (mut tx, connection) = http1::handshake(TokioIo::new(io)).await?;
        tokio::spawn(connection);
        let request = Request::builder()
            .method(if data.is_some() { "POST" } else { "GET" })
            .uri(path)
            .header(header::HOST, format!("127.0.0.1:{port}"))
            .header(header::AUTHORIZATION, format!("Bearer {key}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(data.unwrap_or_default()))?;
        let response = tx.send_request(request).await?;
        let status = response.status();
        // Referee conflicts and refusals include the authoritative sequence.
        // Other RPCs retain their original status-only failure contract.
        if !status.is_success() && path != tables::REFEREE {
            return Ok((status, Value::Null));
        }
        let bytes = to_bytes(Body::new(response.into_body()), crate::wire::VIEW_LIMIT).await?;
        if bytes.is_empty() && !status.is_success() {
            return Ok((status, Value::Null));
        }
        Ok((status, serde_json::from_slice(&bytes)?))
    })
    .await?
}

pub(super) struct Process {
    pub id: String,
    pub port: u16,
    pub key: String,
    child: Mutex<Child>,
}
impl Process {
    pub async fn alive(&self) -> bool {
        matches!(self.child.lock().await.try_wait(), Ok(None))
    }
    pub async fn stop(&self) {
        let mut child = self.child.lock().await;
        // EOF is the managed child's normal shutdown signal, including on Windows.
        drop(child.stdin.take());
        if !matches!(
            timeout(Duration::from_secs(2), child.wait()).await,
            Ok(Ok(_))
        ) {
            let _ = child.kill().await;
            let _ = child.wait().await;
        }
    }
    pub(super) async fn sample(&self, drain: Option<bool>) -> Result<Value> {
        let payload = drain.map(|b| Bytes::from(json!({"draining":b}).to_string()));
        let (code, data) = rpc(
            self.port,
            &self.key,
            if drain.is_some() {
                "/v1/admin/drain"
            } else {
                CAPACITY
            },
            payload,
            Some(self),
        )
        .await?;
        ensure!(
            code == StatusCode::OK && data["nodeId"] == self.id && data["managedRoutes"].is_array(),
            "Missing node sample"
        );
        Ok(data)
    }
}

pub(super) struct Node {
    pub process: Arc<Process>,
    pub sample: Value,
    pub ready: bool,
    // The router's newest drain decision, set when it is made. An answer never
    // changes it, so a late answer to an older change cannot undo a newer one.
    // What the child itself reports is `sample["draining"]`.
    pub retiring: bool,
    pub active: std::collections::HashSet<String>,
    pub sampled: u64,
}
impl Node {
    pub async fn spawn(root: &Path, opt: &Options) -> Result<Self> {
        let id = match &opt.incarnation {
            Some(boot) => format!("{boot}-{:016x}", rand::random::<u64>()),
            None => format!("egs-{:032x}", rand::random::<u128>()),
        };
        let key = format!(
            "{:032x}{:032x}",
            rand::random::<u128>(),
            rand::random::<u128>()
        );
        let mut cmd = Command::new(std::env::current_exe()?);
        cmd.arg("--project").arg(root).args([
            "serve",
            "--port",
            "0",
            "--node-id",
            &id,
            "--seed",
            &opt.game.seed.to_string(),
        ]);
        if let Some(name) = opt.game.game.as_deref() {
            cmd.args(["--game", name]);
        }
        let mut layout = json!({});
        opt.room.apply(&mut layout);
        for (field, arg) in [
            ("playerCount", "--players"),
            ("minPlayers", "--min-players"),
            ("teamCount", "--teams"),
        ] {
            if let Some(n) = layout[field].as_u64() {
                cmd.arg(arg).arg(n.to_string());
            }
        }
        if let Some(n) = opt.rule_workers {
            cmd.arg("--rule-workers").arg(n.to_string());
        }
        if let Some(count) = opt.turn_tables {
            let pin = opt
                .stateless_rules_sha256
                .as_deref()
                .context("--turn-tables requires --stateless-rules-sha256")?;
            cmd.arg("--turn-tables").arg(count.to_string());
            if let Some(mib) = opt.turn_memory_mib {
                cmd.arg("--turn-memory-mib").arg(mib.to_string());
            }
            cmd.arg("--stateless-rules-sha256").arg(pin);
        } else if opt.mesh.is_none() && std::env::var_os("EGS_DATABASE_URL").is_some() {
            cmd.arg("--discover");
        }
        let mut child = cmd
            .env("EGS_ADMIN_KEY", &key)
            .env("EGS_MANAGED_CHILD", "1")
            .env("EGS_MESH_CHILD", if opt.mesh.is_some() { "1" } else { "0" })
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()?;
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let line = timeout(Duration::from_secs(12), lines.next_line())
            .await??
            .context("Node failed to start")?;
        let ready: Value = serde_json::from_str(&line)?;
        ensure!(ready["nodeId"] == id, "Unexpected node");
        let port = u16::try_from(ready["port"].as_u64().context("Missing node port")?)?;
        let process = Arc::new(Process {
            id,
            port,
            key,
            child: Mutex::new(child),
        });
        let mut node = Self {
            process,
            sample: Value::Null,
            ready: false,
            retiring: false,
            active: Default::default(),
            sampled: 0,
        };
        node.update().await?;
        ensure!(
            node.sample["turnTables"].is_object() == opt.turn_tables.is_some(),
            "Unexpected child table profile"
        );
        Ok(node)
    }
    pub async fn update(&mut self) -> Result<()> {
        let sample = self.process.sample(None).await;
        self.apply(sample)
    }
    // Apply a sample read from this node's own process. A failed read leaves
    // the node out of routing until a later sample succeeds.
    pub fn apply(&mut self, sample: Result<Value>) -> Result<()> {
        self.ready = false;
        let mut sample = sample?;
        let ids = sample
            .as_object_mut()
            .unwrap()
            .remove("managedRoutes")
            .unwrap();
        self.active = serde_json::from_value(ids)?;
        for field in ["peers", "port"] {
            sample.as_object_mut().unwrap().remove(field);
        }
        self.sample = sample;
        self.ready = true;
        Ok(())
    }
    // Apply a numbered sample unless one that was requested later is applied
    // already. Either way report whether the child answered.
    pub fn record(&mut self, round: u64, sample: Result<Value>) -> Result<()> {
        if round < self.sampled {
            return sample.map(drop);
        }
        self.sampled = round;
        self.apply(sample)
    }
    pub fn draining(&self) -> bool {
        self.retiring || self.sample["draining"] == true
    }
    pub fn count(&self, name: &str) -> usize {
        self.sample[name].as_u64().unwrap_or(0) as usize
    }
}

#[cfg(test)]
impl Node {
    // A serving node for scheduling units. Its process record holds a child
    // that exits at once; the units never send it a request.
    pub fn fixture(id: &str) -> Result<Self> {
        let child = Command::new(std::env::current_exe()?)
            .arg("--list")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()?;
        let mut node = Self {
            process: Arc::new(Process {
                id: id.into(),
                port: 0,
                key: String::new(),
                child: Mutex::new(child),
            }),
            sample: Value::Null,
            ready: false,
            retiring: false,
            active: Default::default(),
            sampled: 0,
        };
        node.apply(Ok(json!({"nodeId":id,"managedRoutes":[],"draining":false})))?;
        Ok(node)
    }
}
