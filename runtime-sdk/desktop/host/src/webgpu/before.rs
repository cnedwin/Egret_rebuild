// SPDX-License-Identifier: Apache-2.0
//! Work between animation callbacks. Keep raw start-to-start intervals.
//! Only --report runs without an interactive control loop collect this data.
use super::{Measure, Work};

const KEEP: usize = 16;
const TIMERS: usize = 8;

#[derive(Default, Clone, Copy)]
pub(super) struct Turns {
    pub pump_ms: f64,
    pub page_ms: f64,
    pub sleep_ms: f64,
    pub dispatch: Option<super::dispatch::Dispatch>,
    pub before_sleep_id: Option<i32>,
    timers: u64,
    timer_ms: f64,
    longest_ms: f64,
    longest_id: Option<i32>,
    // Sequential callback tokens and elapsed times only. Do not inspect game data.
    samples: [(i32, f64); TIMERS],
}

impl Turns {
    pub fn timer(&mut self, id: i32, ms: f64) {
        if self.timers < TIMERS as u64 {
            self.samples[self.timers as usize] = (id, ms);
        }
        if self.longest_id.is_none() || ms > self.longest_ms {
            self.longest_id = Some(id);
            self.longest_ms = ms;
        }
        self.timers += 1;
        self.timer_ms += ms;
    }

    fn timer_json(&self) -> String {
        let count = self.timers.min(TIMERS as u64) as usize;
        let samples: Vec<_> = self.samples[..count].iter()
            .map(|(id, ms)| format!(r#"{{"id":{id},"ms":{ms:.4}}}"#)).collect();
        let longest = self.longest_id.map_or_else(|| "null".to_string(), |id| id.to_string());
        let early = self.before_sleep_id.map_or_else(|| "null".to_string(), |id| id.to_string());
        format!(r#""beforeSleepTimerId":{early},"timers":{},"timerMs":{:.4},"longestTimerId":{},"longestTimerMs":{:.4},"timerSamples":[{}]"#,
            self.timers, self.timer_ms, longest, self.longest_ms, samples.join(","))
    }
}

#[derive(Clone, Copy, Default)]
struct Sample {
    frame: u32,
    interval_index: Option<usize>,
    gap: f64,
    shown: Option<bool>,
    crossed_show: bool,
    previous_capture: Option<f64>,
    previous_wait: Option<f64>,
    turns: Turns,
    work: Work,
    pipeline_ms: f64,
}

impl Sample {
    fn json(&self) -> String {
        let w = self.work;
        let t = self.turns;
        let number = |n: Option<f64>| n.map_or_else(|| "null".into(), |x| format!("{x:.4}"));
        let index = self.interval_index.map_or_else(|| "null".to_string(), |i| i.to_string());
        let shown = self.shown.map_or("null", |v| if v { "true" } else { "false" });
        format!(concat!(r#"{{"frame":{},"intervalIndex":{},"intervalMs":{},"previousCaptureMs":{},"previousGpuWaitMs":{},"#,
            r#""showWindowReturned":{},"crossedShowWindow":{},"pacedSleepMs":{:.4},"pumpMs":{:.4},"pageTurnMs":{:.4},{},"#,
            r#""nativeMs":{:.4},"writeMs":{:.4},"writtenBytes":{},"draws":{},"submits":{},"pipelineWaitMs":{:.4}{}}}"#),
            self.frame, index, number(self.interval_index.map(|_| self.gap)), number(self.previous_capture),
            number(self.previous_wait), shown, self.crossed_show, t.sleep_ms, t.pump_ms, t.page_ms, t.timer_json(),
            w.native_ms, w.write_ms, w.written, w.draws, w.submits, self.pipeline_ms, t.dispatch.map_or_else(String::new, |d| format!(r#","dispatch":{}"#, d.json())))
    }
}

#[derive(Default)]
pub(super) struct BeforeFrames {
    pub pending: Turns,
    pub pipeline_start: f64,
    first: Option<Sample>,
    reveal: Option<Sample>,
    largest_upload: Option<Sample>,
    last_shown: Option<bool>,
    slow: Vec<Sample>,
    key_frames: Vec<Sample>,
    key_count: u64,
    worst_key: Option<Sample>,
    count: u64,
    written: u64,
    last_len: usize,
}

impl BeforeFrames {
    pub fn ready(&mut self, pipeline_now: f64) {
        // The first measured window interval can start at an uncounted
        // loading draw. Preserve the previous show state for that interval.
        self.pending = Turns::default();
        self.pipeline_start = pipeline_now;
    }

    pub fn record(&mut self, m: &Measure, work: Work, pipeline_now: f64, shown: Option<bool>) {
        let turns = std::mem::take(&mut self.pending);
        let pipeline_ms = pipeline_now - self.pipeline_start;
        self.pipeline_start = pipeline_now;
        let previous_shown = std::mem::replace(&mut self.last_shown, shown);
        if m.ready_ms.is_none() { return; }
        let interval_index = (m.interval.len() > self.last_len).then(|| m.interval.len() - 1);
        self.last_len = m.interval.len();
        let item = Sample {
            frame: m.frames, interval_index, gap: interval_index.map_or(0.0, |i| m.interval[i]),
            shown, crossed_show: interval_index.is_some() && previous_shown == Some(false) && shown == Some(true),
            previous_capture: m.capture.last().copied().filter(|_| self.count > 0),
            previous_wait: m.gpu.last().copied().filter(|_| self.count > 0),
            turns, work, pipeline_ms,
        };
        self.count += 1;
        self.written = self.written.saturating_add(work.written);
        self.first.get_or_insert(item);
        if let Some(d) = turns.dispatch.filter(|d| d.downs > 0 || d.ups > 0) {
            self.key_count += 1;
            if self.key_frames.len() < 256 { self.key_frames.push(item); }
            if self.worst_key.is_none_or(|old| old.turns.dispatch.is_none_or(|v| d.key_ms > v.key_ms)) {
                self.worst_key = Some(item);
            }
        }
        if item.crossed_show { self.reveal = Some(item); }
        if work.written > self.largest_upload.map_or(0, |x| x.work.written) {
            self.largest_upload = Some(item);
        }
        if interval_index.is_none() { return; }
        let pos = self.slow.partition_point(|v| v.gap >= item.gap);
        if pos < KEEP {
            if self.slow.len() == KEEP { self.slow.pop(); }
            self.slow.insert(pos, item);
        }
    }

    pub fn json(&self) -> String {
        let sample = |x: Option<Sample>| x.map_or_else(|| "null".into(), |s| s.json());
        let slow: Vec<_> = self.slow.iter().map(Sample::json).collect();
        let keys = if self.key_count == 0 { String::new() } else {
            let rows = self.key_frames.iter().map(Sample::json).collect::<Vec<_>>();
            format!(r#","keyFrameCount":{},"keyFrames":[{}],"longestKey":{}"#,
                self.key_count, rows.join(","), sample(self.worst_key))
        };
        format!(r#","beforeFrame":{{"count":{},"writtenBytes":{},"first":{},"revealInterval":{},"largestUpload":{},"slowIntervals":[{}]{}}}"#,
            self.count, self.written, sample(self.first), sample(self.reveal), sample(self.largest_upload), slow.join(","), keys)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json;

    #[test]
    fn before_frame_excludes_loading_and_keeps_the_preceding_gap_and_distinct_upload_peak() {
        let mut log = BeforeFrames::default();
        let mut m = Measure::default();
        log.pending.timer(1, 8.0);
        log.ready(6.0);
        m.ready_ms = Some(1.0);
        log.record(&m, Work::default(), 7.0, None);
        let first = log.first.unwrap();
        assert_eq!(first.turns.timers, 0);
        assert_eq!(first.interval_index, None);
        assert_eq!(first.pipeline_ms, 1.0);
        assert_eq!(json::parse(&first.json()).unwrap().get("showWindowReturned"), Some(&json::Value::Null));
        // Waiting inside the draw belongs to that draw, not to the next pre-frame sample.
        log.pipeline_start = 11.0;
        for i in 1..=40 {
            m.frames = i;
            m.interval.push(i as f64);
            m.capture.push(i as f64 / 10.0);
            m.gpu.push(i as f64 / 20.0);
            log.pending.timer(i as i32, 0.125);
            log.record(&m, Work { written: if i == 3 { 123 } else { 0 }, ..Work::default() }, 11.0, None);
        }
        let peak = log.slow[0];
        assert_eq!((peak.frame, peak.interval_index), (40, Some(39)));
        assert_eq!(peak.previous_capture, Some(4.0));
        assert_eq!(peak.previous_wait, Some(2.0));
        assert_eq!(peak.turns.timers, 1);
        assert_eq!(log.largest_upload.unwrap().frame, 3);
        assert_eq!((log.slow.len(), log.count, log.written), (KEEP, 41, 123));
        assert!(log.slow.iter().all(|item| item.pipeline_ms == 0.0));
        let report = json::parse(&format!("{{\"devices\":1{}}}", log.json())).unwrap();
        let before = report.get("beforeFrame").unwrap();
        assert_eq!(before.get("revealInterval"), Some(&json::Value::Null));
        let slow = before.get("slowIntervals").unwrap().as_array().unwrap();
        assert_eq!(slow[0].get("intervalIndex").unwrap().as_f64(), Some(39.0));
        assert_eq!(slow[0].get("intervalMs").unwrap().as_f64(), Some(40.0));
    }

    #[test]
    fn window_first_counted_frame_can_close_an_interval_from_a_loading_draw() {
        let mut log = BeforeFrames::default();
        let mut m = Measure::default();
        log.record(&m, Work { written: 900, ..Work::default() }, 3.0, Some(false));
        m.capture.push(7.0);
        log.pending.timer(5, 4.0);
        log.ready(9.0);
        m.ready_ms = Some(15.0);
        m.interval.push(76.0);
        log.record(&m, Work::default(), 9.0, Some(true));
        let first = log.first.unwrap();
        assert_eq!((first.frame, first.interval_index, first.gap), (0, Some(0), 76.0));
        assert!(first.crossed_show);
        assert_eq!(first.previous_capture, None);
        assert_eq!((first.pipeline_ms, first.turns.timers, log.written), (0.0, 0, 0));
        m.frames = 1;
        m.capture.push(1.0);
        m.interval.push(16.0);
        log.record(&m, Work::default(), 9.0, Some(true));
        assert!(!log.slow[1].crossed_show);
        assert_eq!(log.slow[1].previous_capture, Some(1.0));
        assert_eq!(log.slow[1].previous_wait, None);
        assert_eq!(log.reveal.unwrap().interval_index, Some(0));
    }

    #[test]
    fn window_reveal_is_retained_even_when_not_slow_but_never_inferred_before_first_draw() {
        for already_shown in [true, false] {
            let mut log = BeforeFrames::default();
            let mut m = Measure { ready_ms: Some(0.0), ..Measure::default() };
            log.record(&m, Work::default(), 0.0, Some(already_shown));
            for i in 1..=20 {
                m.frames = i;
                m.interval.push(i as f64);
                log.record(&m, Work::default(), 0.0, Some(true));
            }
            assert_eq!(log.reveal.is_some(), !already_shown);
            if let Some(sample) = log.reveal {
                assert_eq!((sample.frame, sample.interval_index), (1, Some(0)));
            }
            assert!(log.slow.iter().all(|s| !s.crossed_show));
        }
    }

    #[test]
    fn timer_details_are_bounded_without_losing_the_total_or_a_late_peak() {
        let mut turns = Turns { before_sleep_id: Some(1), ..Turns::default() };
        for id in 1..=12 { turns.timer(id, id as f64 * 0.25); }
        let record = json::parse(&Sample { turns, ..Sample::default() }.json()).unwrap();
        assert_eq!(record.get("beforeSleepTimerId").unwrap().as_f64(), Some(1.0));
        assert_eq!(record.get("timers").unwrap().as_f64(), Some(12.0));
        assert_eq!(record.get("timerMs").unwrap().as_f64(), Some(19.5));
        assert_eq!(record.get("longestTimerId").unwrap().as_f64(), Some(12.0));
        assert_eq!(record.get("longestTimerMs").unwrap().as_f64(), Some(3.0));
        let rows = record.get("timerSamples").unwrap().as_array().unwrap();
        assert_eq!(rows.len(), TIMERS);
        assert_eq!(rows[0].get("id").unwrap().as_f64(), Some(1.0));
        assert_eq!(rows[0].get("ms").unwrap().as_f64(), Some(0.25));
    }

    #[test]
    fn key_report_is_bounded_and_retains_the_late_peak_and_the_original_gap() {
        let mut log = BeforeFrames::default();
        let mut m = Measure { ready_ms: Some(0.0), ..Measure::default() };
        log.record(&m, Work::default(), 0.0, None);
        for frame in 1..=260 {
            m.frames = frame;
            m.interval.push(30.0);
            let d = log.pending.dispatch.get_or_insert_default();
            d.downs = 1;
            d.ups = 1;
            d.input_ms = 20.0;
            d.key_ms = if frame == 259 { 18.0 } else { 1.0 };
            d.storage.write.count = 1;
            d.storage.write.ms = 0.9;
            d.storage.sync_ms = 0.8;
            d.audio_ms = 0.25;
            log.record(&m, Work::default(), 0.0, None);
            assert!(log.pending.dispatch.is_none());
        }
        let value = json::parse(&format!("{{\"devices\":1{}}}", log.json())).unwrap();
        let report = value.get("beforeFrame").unwrap();
        assert_eq!(report.get("keyFrameCount").unwrap().as_f64(), Some(260.0));
        let rows = report.get("keyFrames").unwrap().as_array().unwrap();
        assert_eq!(rows.len(), 256);
        let peak = report.get("longestKey").unwrap();
        assert_eq!(peak.get("intervalIndex").unwrap().as_f64(), Some(258.0));
        assert_eq!(peak.get("intervalMs").unwrap().as_f64(), Some(30.0));
        let d = peak.get("dispatch").unwrap();
        assert_eq!(d.get("keyDispatchMs").unwrap().as_f64(), Some(18.0));
        assert_eq!(d.get("audioAdvanceMs").unwrap().as_f64(), Some(0.25));
        assert_eq!(d.get("syncMs").unwrap().as_f64(), Some(0.8));
        assert_eq!(d.get("saveWrite").unwrap().get("calls").unwrap().as_f64(), Some(1.0));
    }

    #[test]
    fn no_key_trace_in_an_uninstrumented_window_sample() {
        let mut log = BeforeFrames::default();
        let m = Measure { ready_ms: Some(0.0), ..Measure::default() };
        log.record(&m, Work::default(), 0.0, Some(true));
        assert!(!log.json().contains("keyFrames"));
        assert!(!log.json().contains("dispatch"));
    }
}
