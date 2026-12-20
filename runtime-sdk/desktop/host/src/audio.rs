// SPDX-License-Identifier: Apache-2.0
//! P0 placeholder mixer: it accepts the bridge contract and plays nothing.
//! One-shot voices end on the next host turn; looped voices last until stopped.
use std::collections::HashMap;

#[derive(Default)]
pub struct SilentAudio {
    next: i32,
    voices: HashMap<i32, bool>,
}

impl SilentAudio {
    pub fn play(&mut self, looped: bool) -> i32 {
        if self.voices.len() >= 64 {
            return 0;
        }
        self.next = self.next % 0x7fff_fff0 + 1;
        self.voices.insert(self.next, looped);
        self.next
    }
    pub fn alive(&self, voice: i32) -> bool {
        self.voices.contains_key(&voice)
    }
    pub fn stop(&mut self, voice: i32) -> bool {
        self.voices.remove(&voice).is_some()
    }
    /// Retire one-shot voices once the frame that started them has passed.
    pub fn settle(&mut self) {
        self.voices.retain(|_, looped| *looped);
    }
}
