// SPDX-License-Identifier: Apache-2.0
// Services required by the exported player bundle in a bare V8 isolate.
(() => {
    const native = globalThis.EgretNativePlayer;
    // Text jobs use named cancellation errors. Bare isolates have no DOM.
    if (typeof globalThis.DOMException === 'undefined') {
        globalThis.DOMException = class DOMException extends Error {
            constructor(message = '', name = 'Error') {
                super(String(message));
                this.name = String(name);
            }
        };
    }
    // The first line says what went wrong. Then come the calls that led to it, and its causes in the same way.
    function text(error, depth = 0) {
        let said;
        try { said = String(error); } catch { said = "An error that has no text"; }
        try {
            const stack = typeof error?.stack === "string" ? error.stack : "";
            const calls = stack.indexOf("\n    at ");
            if (calls >= 0) said += stack.slice(calls);
            const causes = [error?.cause, ...(Array.isArray(error?.errors) ? error.errors.slice(0, 8) : [])];
            if (depth < 4) for (const cause of causes)
                if (cause !== undefined && cause !== null) said += "\nCaused by: " + text(cause, depth + 1);
        } catch { /* What has been read so far is enough. */ }
        return said.slice(0, 16384);
    }
    // An error that leaves a script for Java loses its causes. Its text waits here until Java asks for it.
    let thrown;
    const watch = (project, names) => Object.freeze(Object.fromEntries(names.map(name => [name, (...args) => {
        try { return project[name](...args); }
        catch (error) { thrown = text(error); throw error; }
    }])));
    function take() {
        const value = thrown;
        thrown = undefined;
        return value;
    }
    // A bare isolate has a console that prints nowhere. A debug build writes these to the log of the app.
    function words(value) {
        try {
            if (value === null || typeof value !== "object") return String(value);
            if (value instanceof Error) return text(value);
            const plain = Array.isArray(value) || [Object.prototype, null].includes(Object.getPrototypeOf(value));
            return (plain && JSON.stringify(value)) || String(value);
        } catch { return Object.prototype.toString.call(value); }
    }
    function openConsole() {
        for (const level of ["debug", "log", "info", "warn", "error"])
            globalThis.console[level] = (...values) => native.log(level, values.map(words).join(" ").slice(0, 16384));
    }
    globalThis.EgretRuntimeErrors = Object.freeze({ text, watch, take, openConsole });
    const timers = new Map();
    let sequence = 0;
    globalThis.performance = Object.freeze({ now: () => native.now() });
    globalThis.setTimeout = (callback, delay = 0, ...args) => {
        if (typeof callback !== "function") throw new TypeError("A timer requires a callback");
        do { sequence = sequence % 0x7fffffff + 1; } while (timers.has(sequence));
        const id = sequence;
        timers.set(id, () => callback(...args));
        native.schedule(id, Math.min(0x7fffffff, Math.max(0, Math.trunc(Number(delay)) || 0)));
        return id;
    };
    globalThis.clearTimeout = id => {
        if (timers.delete(id)) native.cancel(id);
    };
    const groups = new Map();
    let scriptsClosed = false;
    const closedError = () => Object.assign(new Error("Project scripts closed"), {name: "AbortError"});
    globalThis.EgretRuntimeScripts = Object.freeze({
        loadGroup(name) {
            if (scriptsClosed) return Promise.reject(closedError());
            if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(name)) {
                return Promise.reject(new TypeError("Invalid script group name"));
            }
            const existing = groups.get(name);
            if (existing) return existing.promise;
            if (!native.requestScriptGroup(name)) return Promise.reject(new Error("Unknown script group: " + name));
            const record = {};
            record.promise = new Promise((resolve, reject) => Object.assign(record, {resolve, reject}));
            groups.set(name, record);
            return record.promise;
        },
    });
    globalThis.EgretRuntimeTasks = Object.freeze({
        scriptGroupResult(name, error) {
            const record = groups.get(name);
            if (!record || !record.resolve) return;
            if (error == null) record.resolve();
            else record.reject(new Error(error));
            // Keep the settled promise: retrying a partly executed classic script
            // in this isolate would repeat its global side effects.
            delete record.resolve;
            delete record.reject;
        },
        closeScripts() {
            scriptsClosed = true;
            for (const record of groups.values()) record.reject?.(closedError());
            groups.clear();
        },
        fire(id) {
            const callback = timers.get(id);
            if (callback) {
                timers.delete(id);
                callback();
            }
        },
    });
    globalThis.queueMicrotask = callback => Promise.resolve().then(callback).catch(e => native.failure(text(e)));
    // Cancellation only needs the signal contract used by the engine's resource scopes.
    const abort = Symbol("abort");
    class Signal {
        #aborted = false;
        #reason;
        #listeners = new Set();
        onabort = null;
        get aborted() { return this.#aborted; }
        get reason() { return this.#reason; }
        throwIfAborted() { if (this.#aborted) throw this.#reason; }
        addEventListener(type, listener) {
            if (type === "abort" && listener && !this.#aborted) this.#listeners.add(listener);
        }
        removeEventListener(type, listener) {
            if (type === "abort") this.#listeners.delete(listener);
        }
        [abort](reason) {
            if (this.#aborted) return;
            this.#aborted = true;
            this.#reason = reason === undefined
                ? Object.assign(new Error("The operation was aborted"), { name: "AbortError" }) : reason;
            const event = { type: "abort", target: this, currentTarget: this };
            for (const listener of [...this.#listeners]) {
                if (!this.#listeners.delete(listener)) continue;
                try {
                    if (typeof listener === "function") listener.call(this, event);
                    else listener.handleEvent(event);
                } catch (error) { native.failure(text(error)); }
            }
            if (typeof this.onabort === "function") this.onabort(event);
        }
    }
    globalThis.AbortController = class {
        #signal = new Signal();
        get signal() { return this.#signal; }
        abort(reason) { this.#signal[abort](reason); }
    };
})();
