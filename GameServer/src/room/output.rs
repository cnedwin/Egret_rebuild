// SPDX-License-Identifier: Apache-2.0
//! A single writer and a single reader. Only adjacent, replaceable views
//! may share a queue position. The first view and every receipt are barriers.
use serde_json::Value;
use std::sync::{Arc, Mutex, Weak};
use tokio::sync::mpsc;

type Slot = Mutex<Option<Value>>;
enum Item {
    Fixed(Value),
    Latest(Arc<Slot>),
}

impl Item {
    fn take(self) -> Value {
        match self {
            Self::Fixed(value) => value,
            Self::Latest(slot) => slot.lock().unwrap().take().unwrap(),
        }
    }
}

pub struct Output {
    sender: mpsc::Sender<Item>,
    last: Weak<Slot>,
}

pub struct Reader(mpsc::Receiver<Item>);

pub fn channel() -> (Output, Reader) {
    // Keep one position for a terminal error after normal capacity is exhausted.
    let (sender, reader) = mpsc::channel(33);
    (
        Output {
            sender,
            last: Weak::new(),
        },
        Reader(reader),
    )
}

impl Reader {
    pub async fn recv(&mut self) -> Option<Value> {
        self.0.recv().await.map(Item::take)
    }

    #[cfg(test)]
    pub fn try_recv(&mut self) -> Result<Value, mpsc::error::TryRecvError> {
        self.0.try_recv().map(Item::take)
    }
}

impl Output {
    pub fn is_closed(&self) -> bool {
        self.sender.is_closed()
    }

    pub fn send(&mut self, value: Value, replaceable: bool) -> bool {
        if self.is_closed() {
            return false;
        }
        if replaceable
            && self.sender.capacity() <= 9
            && let Some(slot) = self.last.upgrade()
        {
            let mut current = slot.lock().unwrap();
            if current.is_some() {
                *current = Some(value);
                return true;
            }
        }
        self.last = Weak::new();
        if self.sender.capacity() <= 1 && value["type"] != "error" {
            let _ = self
                .sender
                .try_send(Item::Fixed(super::error("SLOW_CLIENT")));
            return false;
        }
        let item = if replaceable {
            let slot = Arc::new(Mutex::new(Some(value)));
            self.last = Arc::downgrade(&slot);
            Item::Latest(slot)
        } else {
            Item::Fixed(value)
        };
        self.sender.try_send(item).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn slow_reader_keeps_bootstrap_receipts_final_view_and_terminal_error_in_order() {
        let (mut out, mut reader) = channel();
        assert!(out.send(json!({"type":"view","seq":0}), false));
        for i in 1..=800 {
            assert!(out.send(json!({"type":"view","seq":i}), true));
        }
        assert!(out.send(json!({"type":"receipt","seq":800}), false));
        for i in 801..=950 {
            assert!(out.send(json!({"type":"view","seq":i}), true));
        }
        assert!(out.send(json!({"type":"view","seq":951,"winner":"p2"}), false));
        assert!(out.send(super::super::error("SESSION_REPLACED"), false));
        drop(out);
        let mut rows = Vec::new();
        while let Some(row) = reader.recv().await {
            rows.push(row);
        }
        assert!(rows.len() < 32);
        assert_eq!(rows[0]["seq"], 0);
        let tail = &rows[rows.len() - 5..];
        assert_eq!(tail[0]["seq"], 800);
        assert_eq!(tail[1]["type"], "receipt");
        assert_eq!(tail[2]["seq"], 950);
        assert_eq!(tail[3]["winner"], "p2");
        assert_eq!(tail[4]["error"], "SESSION_REPLACED");
    }

    #[tokio::test]
    async fn saturated_receipts_get_a_terminal_signal_instead_of_overwriting_an_ack() {
        let (mut out, mut reader) = channel();
        for i in 0..32 {
            assert!(out.send(json!({"type":"receipt","seq":i}), false));
        }
        assert!(!out.send(json!({"type":"receipt"}), false));
        for i in 0..32 {
            assert_eq!(reader.recv().await.unwrap()["seq"], i);
        }
        assert_eq!(reader.recv().await.unwrap()["error"], "SLOW_CLIENT");
    }
}
