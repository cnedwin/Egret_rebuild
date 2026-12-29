// SPDX-License-Identifier: Apache-2.0
//! Work beside the frames: the pipelines that a script asks for, the files it
//! reads and the pictures it decodes.
use std::sync::{mpsc, Arc, Mutex};

type Job = Box<dyn FnOnce() + Send>;

pub struct Jobs {
    sender: Option<mpsc::Sender<Job>>,
}

impl Jobs {
    /// Threads start with the first job. Two processors stay with the frames
    /// and the system.
    pub fn new() -> Self {
        Self { sender: None }
    }

    pub fn run(&mut self, job: impl FnOnce() + Send + 'static) {
        let sender = self.sender.get_or_insert_with(|| {
            let (sender, receiver) = mpsc::channel::<Job>();
            let receiver = Arc::new(Mutex::new(receiver));
            let count = std::thread::available_parallelism().map_or(2, |count| count.get()).saturating_sub(2).clamp(1, 8);
            for index in 0..count {
                let receiver = receiver.clone();
                let work = move || loop {
                    let job = receiver.lock().ok().and_then(|receiver| receiver.recv().ok());
                    match job {
                        Some(job) => job(),
                        None => break,
                    }
                };
                let started = std::thread::Builder::new().name(format!("egret-webgpu-{index}")).spawn(work);
                started.expect("a thread for WebGPU work");
            }
            sender
        });
        // The receiver lives as long as its threads, which end with the sender.
        let _ = sender.send(Box::new(job));
    }
}
