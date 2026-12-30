// SPDX-License-Identifier: Apache-2.0
//! Dedicated isolates for self-contained navigation workers. Only serialized
//! V8 values cross threads. The page's inbox also wakes a sleeping window.
use super::{text_of, throw, Event, Inbox};
use std::collections::HashMap;
use std::sync::mpsc;
use std::thread;
use v8::{ValueDeserializerHelper, ValueSerializerHelper};

struct Codec;
impl v8::ValueSerializerImpl for Codec {
    fn throw_data_clone_error<'s>(&self, scope: &mut v8::PinScope<'s, '_>, message: v8::Local<'s, v8::String>) {
        let error = v8::Exception::type_error(scope, message);
        scope.throw_exception(error);
    }
}
impl v8::ValueDeserializerImpl for Codec {}

fn encode(scope: &mut v8::PinScope, args: &v8::FunctionCallbackArguments, at: i32) -> Option<Vec<u8>> {
    let Ok(list) = v8::Local::<v8::Array>::try_from(args.get(at + 1)) else {
        throw(scope, "Expected an ArrayBuffer transfer list");
        return None;
    };
    let mut transfers = Vec::new();
    for index in 0..list.length() {
        let item = list.get_index(scope, index)?;
        let Ok(buffer) = v8::Local::<v8::ArrayBuffer>::try_from(item) else {
            throw(scope, "Only ArrayBuffers can be transferred");
            return None;
        };
        if !buffer.is_detachable() || buffer.was_detached() || transfers.contains(&buffer) {
            throw(scope, "Invalid or duplicate ArrayBuffer in transfer list");
            return None;
        }
        transfers.push(buffer);
    }
    // A transferred buffer travels in the serialized bytes too. Detach only
    // after a successful clone, including any getters called by the clone.
    let writer = v8::ValueSerializer::new(scope, Box::new(Codec));
    writer.write_header();
    writer.write_value(scope.get_current_context(), args.get(at))?;
    if transfers.iter().any(|buffer| buffer.was_detached()) {
        throw(scope, "ArrayBuffer was detached while cloning");
        return None;
    }
    for buffer in transfers {
        if buffer.detach(None) != Some(true) {
            throw(scope, "ArrayBuffer could not be detached");
            return None;
        }
    }
    Some(writer.release())
}

fn decode<'s>(scope: &mut v8::PinScope<'s, '_>, bytes: &[u8]) -> Option<v8::Local<'s, v8::Value>> {
    let reader = v8::ValueDeserializer::new(scope, Box::new(Codec), bytes);
    let context = scope.get_current_context();
    reader.read_header(context)?;
    reader.read_value(context)
}

enum Command {
    Message(Vec<u8>),
    Immediate,
    Stop,
}

/// This slot only exists on the worker's isolate.
struct Port {
    id: u32,
    inbox: Inbox,
    tasks: mpsc::Sender<Command>,
}

fn reply(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    if let Some(data) = encode(scope, &args, 0) {
        let port = scope.get_slot::<Port>().unwrap();
        port.inbox.push(Event::Worker { id: port.id, result: Ok(data) });
    }
}

fn schedule(scope: &mut v8::PinScope, _: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    let _ = scope.get_slot::<Port>().unwrap().tasks.send(Command::Immediate);
}

fn run(source: &str, port: Port, commands: mpsc::Receiver<Command>, handle: mpsc::Sender<v8::IsolateHandle>) -> Result<(), String> {
    let mut isolate = v8::Isolate::new(Default::default());
    isolate.set_slot(port);
    if handle.send(isolate.thread_safe_handle()).is_err() {
        return Ok(());
    }
    v8::scope!(let scope, &mut isolate);
    let context = v8::Context::new(scope, Default::default());
    let scope = &mut v8::ContextScope::new(scope, context);
    let global = context.global(scope);
    for (name, function) in [
        ("postMessage", v8::Function::new(scope, reply)),
        ("setImmediate", v8::Function::new(scope, schedule)),
    ] {
        let key = text_of(scope, name);
        global.set(scope, key, function.ok_or("Worker stopped")?.into());
    }
    let dispatch = {
        v8::tc_scope!(let tc, scope);
        let prelude = v8::String::new(tc, include_str!("worker.js")).ok_or("Worker stopped")?;
        let dispatch = v8::Script::compile(tc, prelude, None).and_then(|script| script.run(tc))
            .and_then(|value| v8::Local::<v8::Function>::try_from(value).ok()).ok_or("Worker stopped")?;
        let code = v8::String::new(tc, source).ok_or("Worker script too large")?;
        if v8::Script::compile(tc, code, None).and_then(|script| script.run(tc)).is_none() {
            return Err(tc.exception().map_or_else(|| "Worker stopped".into(), |v| v.to_rust_string_lossy(tc)));
        }
        v8::Global::new(tc, dispatch)
    };
    while let Ok(command) = commands.recv() {
        v8::scope!(let local, scope);
        v8::tc_scope!(let tc, local);
        let callback = v8::Local::new(tc, &dispatch);
        let result = match command {
            Command::Stop => break,
            Command::Immediate => callback.call(tc, global.into(), &[]),
            Command::Message(bytes) => {
                let data = decode(tc, &bytes).ok_or("Worker message could not be read")?;
                callback.call(tc, global.into(), &[data])
            }
        };
        if result.is_none() {
            return Err(tc.exception().map_or_else(|| "Worker stopped".into(), |v| v.to_rust_string_lossy(tc)));
        }
    }
    Ok(())
}

struct Worker {
    commands: mpsc::Sender<Command>,
    handle: mpsc::Receiver<v8::IsolateHandle>,
    thread: Option<thread::JoinHandle<()>>,
}

impl Worker {
    fn start(id: u32, source: String, inbox: Inbox) -> std::io::Result<Self> {
        let (commands, receiver) = mpsc::channel();
        let (publish, handle) = mpsc::channel();
        let port = Port { id, inbox: inbox.clone(), tasks: commands.clone() };
        let thread = thread::Builder::new().name(format!("egret-worker-{id}")).spawn(move || {
            if let Err(message) = run(&source, port, receiver, publish) {
                inbox.push(Event::Worker { id, result: Err(message) });
            }
        })?;
        Ok(Self { commands, handle, thread: Some(thread) })
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        // Wake a sleeping worker and interrupt a busy one. The handle arrives
        // before the user's script starts even if terminate was immediate.
        let _ = self.commands.send(Command::Stop);
        if let Ok(handle) = self.handle.recv() {
            handle.terminate_execution();
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

struct Workers {
    inbox: Inbox,
    active: HashMap<u32, Worker>,
}

fn start(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    let id = args.get(0).uint32_value(scope).unwrap_or(0);
    let source = args.get(1).to_rust_string_lossy(scope);
    let workers = scope.get_slot_mut::<Workers>().unwrap();
    if workers.active.len() >= 8 {
        return throw(scope, "At most eight desktop workers can run at once");
    }
    match Worker::start(id, source, workers.inbox.clone()) {
        Ok(worker) => { workers.active.insert(id, worker); }
        Err(error) => throw(scope, &error.to_string()),
    }
}

fn post(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    let id = args.get(0).uint32_value(scope).unwrap_or(0);
    if let Some(data) = encode(scope, &args, 1) {
        if let Some(worker) = scope.get_slot::<Workers>().unwrap().active.get(&id) {
            let _ = worker.commands.send(Command::Message(data));
        }
    }
}

fn stop(scope: &mut v8::PinScope, args: v8::FunctionCallbackArguments, _: v8::ReturnValue) {
    let id = args.get(0).uint32_value(scope).unwrap_or(0);
    scope.get_slot_mut::<Workers>().unwrap().active.remove(&id);
}

pub(super) fn install(scope: &mut v8::PinScope, native: v8::Local<v8::Object>, inbox: Inbox) {
    scope.set_slot(Workers { inbox, active: HashMap::new() });
    for (name, function) in [
        ("startWorker", v8::Function::new(scope, start)),
        ("postWorker", v8::Function::new(scope, post)),
        ("stopWorker", v8::Function::new(scope, stop)),
    ] {
        let key = text_of(scope, name);
        native.set(scope, key, function.unwrap().into());
    }
}

pub(super) fn event<'s>(scope: &mut v8::PinScope<'s, '_>, id: u32, result: Result<Vec<u8>, String>)
    -> (i32, u32, v8::Local<'s, v8::Value>, v8::Local<'s, v8::Value>) {
    let value = result.and_then(|bytes| decode(scope, &bytes).ok_or_else(|| "Unreadable worker message".into()));
    let ok = v8::Boolean::new(scope, value.is_ok()).into();
    (3, id, ok, value.unwrap_or_else(|message| text_of(scope, &message)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    // Supply only the page's inbox and bytes bridge. No adapter or device is
    // needed to exercise the actual page, its event loop and each V8 thread.
    fn events(scope: &mut v8::PinScope, _: v8::FunctionCallbackArguments, mut rv: v8::ReturnValue) {
        let mut flat = Vec::new();
        for message in scope.get_slot::<Workers>().unwrap().inbox.take() {
            let Event::Worker { id, result } = message else { unreachable!() };
            let (kind, id, ok, data) = event(scope, id, result);
            flat.extend([v8::Integer::new(scope, kind).into(), v8::Integer::new_from_unsigned(scope, id).into(), ok, data]);
        }
        if !flat.is_empty() {
            rv.set(v8::Array::new_with_elements(scope, &flat).into());
        }
    }

    fn eval(scope: &mut v8::PinScope, code: &str) -> bool {
        v8::tc_scope!(let tc, scope);
        let source = v8::String::new(tc, code).unwrap();
        match v8::Script::compile(tc, source, None).and_then(|script| script.run(tc)) {
            Some(value) => value.is_true(),
            None => panic!("{}", tc.exception().unwrap().to_rust_string_lossy(tc)),
        }
    }

    fn page(test: &str) {
        crate::js::initialize_v8(None);
        let mut isolate = v8::Isolate::new(Default::default());
        v8::scope!(let scope, &mut isolate);
        let context = v8::Context::new(scope, Default::default());
        let scope = &mut v8::ContextScope::new(scope, context);
        let global = context.global(scope);
        let native = v8::Object::new(scope);
        install(scope, native, Inbox::default());
        for (name, function) in [
            ("events", v8::Function::new(scope, events)),
            ("utf8Decode", v8::Function::new(scope, super::super::call_utf8_decode)),
            ("utf8Encode", v8::Function::new(scope, super::super::call_utf8_encode)),
        ] {
            let key = text_of(scope, name);
            native.set(scope, key, function.unwrap().into());
        }
        let key = text_of(scope, "EgretWebGPUHost");
        global.set(scope, key, native.into());
        eval(scope, r#"
            globalThis.clearTimeout = () => {};
            globalThis.performance = {now: Date.now};
            globalThis.DOMException = Error;
            globalThis.AbortSignal = class AbortSignal {};
            globalThis.EgretDesktop = {languages: () => "en", fail: message => { throw Error(message); }};
            Object.assign(EgretWebGPUHost, {tables: {}, stream: () => new ArrayBuffer(4)});
        "#);
        eval(scope, super::super::PAGE);
        eval(scope, super::super::WEBGPU);
        eval(scope, r#"
            let done = false;
            function make(source) {
                const url = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
                const port = new Worker(url);
                URL.revokeObjectURL(url);
                return port;
            }
        "#);
        eval(scope, test);
        let deadline = Instant::now() + Duration::from_secs(5);
        while !eval(scope, "EgretPage.turn(); done") {
            assert!(Instant::now() < deadline, "worker did not answer");
            thread::sleep(Duration::from_millis(1));
        }
        eval(scope, "EgretPage.turn()");
        assert!(scope.get_slot::<Workers>().unwrap().active.is_empty());
    }

    #[test]
    fn dropping_the_page_joins_unterminated_workers() {
        crate::js::initialize_v8(None);
        let inbox = Inbox::default();
        {
            let mut isolate = v8::Isolate::new(Default::default());
            let worker = Worker::start(1, "onmessage = () => {}".into(), inbox.clone()).unwrap();
            isolate.set_slot(Workers { inbox: inbox.clone(), active: HashMap::from([(1, worker)]) });
        }
        assert_eq!(std::sync::Arc::strong_count(&inbox.events), 1);
    }

    #[test]
    fn worker_slices_clone_typed_arrays_and_transfer_buffers() {
        page(r#"
            const port = make(`
                if (typeof EgretDesktop !== 'undefined' || typeof window !== 'undefined') throw Error('wrong isolate');
                self.addEventListener('message', ({data}) => {
                    if (data.t === 'open') return self.postMessage({t: 'ready', id: data.id});
                    setImmediate(() => {
                        data.tile[0] += 2;
                        postMessage(data, [data.tile.buffer]);
                        postMessage(data.tile.byteLength);
                    });
                });
            `);
            const received = [];
            port.onerror = e => { throw e.error; };
            port.addEventListener('message', event => {
                received.push(event.data);
                if (received.length !== 3) return;
                const [first, second, detached] = received;
                if (first.t !== 'ready' || first.id !== 9 || detached !== 0 ||
                    !(second.tile instanceof Float32Array) || second.tile[0] !== 5 ||
                    second.tile.buffer !== second.alias || second.cells[0] !== 17) throw Error('bad message');
                port.terminate();
                done = true;
            });
            const tile = new Float32Array([3]), cells = new Uint32Array([17]);
            port.postMessage({t: 'open', id: 9});
            port.postMessage({tile, alias: tile.buffer, cells}, {transfer: [tile.buffer]});
            cells[0] = 0;
            if (tile.byteLength || received.length) throw Error('not asynchronous or buffer still attached');
        "#);
    }

    #[test]
    fn worker_error_stops_delivery_and_bad_clones_leave_the_sender_intact() {
        page(r#"
            const port = make("onmessage = () => { throw Error('bad tile'); }");
            const buffer = new ArrayBuffer(4);
            let refused = 0;
            try { port.postMessage({buffer}, [buffer, buffer]); } catch { refused++; }
            try { port.postMessage({buffer, f: () => {}}, [buffer]); } catch { refused++; }
            if (refused !== 2 || buffer.byteLength !== 4) throw Error('invalid clone was accepted');
            port.onerror = e => { done = e.message.includes('bad tile'); };
            port.postMessage(1);
        "#);
    }

    #[test]
    fn script_failure_reaches_the_page_and_other_urls_are_refused() {
        page(r#"
            const url = URL.createObjectURL(new Blob(['bad (']));
            const port = new Worker(url);
            URL.revokeObjectURL(url);
            let refused = 0;
            for (const address of [url, 'egret://game/other.js']) {
                try { new Worker(address); } catch { refused++; }
            }
            if (refused !== 2) throw Error('expected a live Blob URL');
            port.addEventListener('error', e => { done = e.message.includes('SyntaxError'); });
        "#);
    }

    #[test]
    fn terminate_interrupts_a_busy_isolate_and_discards_queued_messages() {
        page(r#"
            const port = make("postMessage('started'); postMessage('late'); for (;;) {}");
            port.onmessage = e => {
                if (e.data !== 'started') throw Error('late reply');
                port.terminate();
                port.terminate();
                done = true;
            };
        "#);
    }
}
