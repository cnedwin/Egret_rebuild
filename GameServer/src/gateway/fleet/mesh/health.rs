// SPDX-License-Identifier: Apache-2.0
//! Health is directional. A database heartbeat alone cannot tell us whether
//! this ingress can send a ticket to that particular peer incarnation.
use super::*;
use crate::cluster::fleet::Eligible;
use futures_util::stream::{self, StreamExt};

const FRESH: Duration = Duration::from_secs(4);
const INTERVAL: Duration = Duration::from_millis(900);
const PROBE: Duration = Duration::from_millis(750);

#[derive(Default)]
struct PeerHealth {
    checked: Option<Instant>,
    successes: u8,
}

impl PeerHealth {
    fn record(&mut self, now: Instant, healthy: bool) {
        if !healthy || !self.fresh(now) {
            self.successes = 0;
        }
        if healthy {
            self.successes = self.successes.saturating_add(1);
        }
        self.checked = Some(now);
    }

    fn fresh(&self, now: Instant) -> bool {
        self.checked
            .is_some_and(|time| now.duration_since(time) < FRESH)
    }

    fn weight(&self, now: Instant) -> u8 {
        if !self.fresh(now) || self.successes < 2 {
            0
        } else if self.successes < 5 {
            1
        } else {
            2
        }
    }
}

#[derive(Default)]
pub(super) struct Reachability {
    registered: Option<Instant>,
    peers: HashMap<String, PeerHealth>,
}

impl Reachability {
    pub(super) fn ready(&self) -> bool {
        self.registered.is_some_and(|t| t.elapsed() < FRESH)
    }

    pub(super) fn advertised(&mut self, ok: bool) {
        self.registered = ok.then(Instant::now);
    }

    pub(super) fn eligible(&self, local: &Destination) -> Eligible {
        let mut available = Eligible::default();
        if !self.ready() {
            return available;
        }
        available.ready.push(local.identity());
        let now = Instant::now();
        for (id, health) in &self.peers {
            match health.weight(now) {
                1 => available.warming.push(id.clone()),
                2 => available.ready.push(id.clone()),
                _ => {}
            }
        }
        available
    }
}

// Spend at most one batch on unknown and failing addresses per sweep.
// Established links and a first successful probe get priority, so a partition
// cannot stretch every sweep indefinitely. Round-robin the remaining peers.
fn schedule<'a>(
    peers: &HashMap<String, PeerHealth>,
    hosts: &'a [Destination],
    cursor: &mut usize,
    now: Instant,
) -> Vec<&'a Destination> {
    let (mut good, mut cold): (Vec<_>, Vec<_>) = hosts.iter().partition(|dst| {
        peers
            .get(&dst.identity())
            .is_some_and(|p| p.fresh(now) && p.successes > 0)
    });
    if !cold.is_empty() {
        let len = cold.len();
        cold.rotate_left(*cursor % len);
        *cursor = (*cursor + 16) % len;
        good.extend(cold.into_iter().take(16));
    }
    good
}

impl Mesh {
    async fn probe(&self, dst: &Destination) -> bool {
        let check = async {
            let mut socket = self.open(dst, "/v1/mesh-ready").await?;
            Ok::<_, anyhow::Error>(matches!(socket.next().await,Some(Ok(Peer::Text(v))) if v=="ok"))
        };
        matches!(timeout(PROBE, check).await, Ok(Ok(true)))
    }

    pub(super) async fn probe_loop(&self) {
        let mut cursor = 0;
        loop {
            if let Ok(hosts) = self.db.peers(&self.group, &self.local.boot).await {
                let batch = schedule(
                    &self.links.lock().await.peers,
                    &hosts,
                    &mut cursor,
                    Instant::now(),
                );
                let mut results = stream::iter(
                    batch
                        .into_iter()
                        .map(|host| async move { (host.identity(), self.probe(host).await) }),
                )
                .buffer_unordered(16);
                let keys = hosts
                    .iter()
                    .map(Destination::identity)
                    .collect::<std::collections::HashSet<_>>();
                self.links
                    .lock()
                    .await
                    .peers
                    .retain(|key, _| keys.contains(key));
                while let Some((id, healthy)) = results.next().await {
                    self.links
                        .lock()
                        .await
                        .peers
                        .entry(id)
                        .or_default()
                        .record(Instant::now(), healthy);
                }
            }
            tokio::time::sleep(INTERVAL).await;
        }
    }
}

#[cfg(test)]
#[test]
fn mesh_slow_peers_do_not_expire_the_healthy_route() {
    let hosts: Vec<_> = (0..66)
        .map(|i| Destination {
            host: i.to_string(),
            boot: i.to_string(),
            endpoint: "127.0.0.1:9".into(),
            fence: None,
        })
        .collect();
    let mut peers = HashMap::<String, PeerHealth>::new();
    let mut now = Instant::now();
    let mut cursor = 0;
    let current = hosts[65].identity();
    peers.entry(current.clone()).or_default().record(now, true);
    for _ in 0..5 {
        let batch = schedule(&peers, &hosts, &mut cursor, now);
        assert_eq!(batch[0].identity(), current);
        assert!(batch.len() <= 17);
        for dst in batch {
            let id = dst.identity();
            peers
                .entry(id.clone())
                .or_default()
                .record(now, id == current);
        }
        now += PROBE * 2 + INTERVAL;
        assert!(peers[&current].weight(now) > 0);
    }
    assert_eq!(peers.len(), hosts.len());
}

#[cfg(test)]
#[test]
fn mesh_failed_and_stale_links_must_requalify() {
    let mut link = PeerHealth::default();
    let mut now = Instant::now();
    for expected in [0, 1, 1, 1, 2] {
        link.record(now, true);
        assert_eq!(link.weight(now), expected);
        now += INTERVAL;
    }
    link.record(now, false);
    assert_eq!(link.weight(now), 0);
    link.record(now, true);
    assert_eq!(link.weight(now), 0);
    link.record(now, true);
    assert_eq!(link.weight(now), 1);
    now += FRESH;
    assert_eq!(link.weight(now), 0);
    link.record(now, true);
    assert_eq!(link.weight(now), 0);
}
