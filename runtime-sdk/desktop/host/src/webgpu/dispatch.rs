// SPDX-License-Identifier: Apache-2.0
//! Timings between the last turn and the start of an offscreen frame.
use egret_runtime_native::save_timing::{Cost, Sample};

#[derive(Default, Clone, Copy)]
pub(super) struct Dispatch {
    pub input_ms: f64,
    pub audio_ms: f64,
    pub downs: u32,
    pub ups: u32,
    pub key_ms: f64,
    pub log_ms: f64,
    pub storage: Sample,
}

impl Dispatch {
    pub fn json(&self) -> String {
        let s = self.storage;
        let cost = |c: Cost| format!(r#"{{"calls":{},"totalMs":{:.4},"maxMs":{:.4}}}"#, c.count, c.ms, c.max_ms);
        format!(concat!(r#"{{"inputMs":{:.4},"audioAdvanceMs":{:.4},"downs":{},"ups":{},"keyDispatchMs":{:.4},"keyLogMs":{:.4},"#,
            r#""checkpointMs":{:.4},"saveRead":{},"saveWrite":{},"saveRemove":{},"lockMs":{:.4},"findMs":{:.4},"#,
            r#""createMs":{:.4},"dataMs":{:.4},"syncMs":{:.4},"closeMs":{:.4},"renameMs":{:.4}}}"#),
            self.input_ms, self.audio_ms, self.downs, self.ups, self.key_ms, self.log_ms, s.checkpoint_ms,
            cost(s.read), cost(s.write), cost(s.remove), s.lock_ms, s.find_ms, s.create_ms,
            s.data_ms, s.sync_ms, s.close_ms, s.rename_ms)
    }
}
