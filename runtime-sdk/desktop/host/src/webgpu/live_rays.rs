// SPDX-License-Identifier: Apache-2.0
//! Optional DXR companion to the canvas device. A page owns at most one scene.
//! The native API is synchronous and never keeps a pointer into V8.
use super::{answer, Reply, WebGpu};
use std::ffi::{c_char, c_void};
use std::ptr::NonNull;
use v8::{FunctionCallbackArguments as Args, PinScope, ReturnValue};

// See desktop/ray-query/live/live.h. The linker resolves this ABI only in an
// explicitly enabled x64 Windows build.
unsafe extern "C" {
    fn egret_live_probe(luid: u64, info: *mut u64, error: *mut c_char, capacity: u32) -> i32;
    fn egret_live_create(
        positions: *const f32, albedo: *const f32, triangles: u32, width: u32, height: u32,
        luid: u64, out: *mut *mut c_void, info: *mut u64, error: *mut c_char, capacity: u32,
    ) -> i32;
    fn egret_live_frame(
        scene: *mut c_void, params: *const f32, out: *mut u8, bytes: u32, gpu_ms: *mut f64,
        error: *mut c_char, capacity: u32,
    ) -> i32;
    fn egret_live_destroy(scene: *mut c_void);
}

struct Adapter {
    name: String,
    luid: u64,
}

impl Adapter {
    fn read(device: &wgpu::Device) -> Result<Self, String> {
        let info = device.adapter_info();
        if info.backend != wgpu::Backend::Dx12 || info.device_type == wgpu::DeviceType::Cpu {
            return Err("live rays require a hardware D3D12 WebGPU device".into());
        }
        // SAFETY: borrow under the HAL guard for a read-only identity query.
        // No COM handle escapes and the device stays owned by wgpu throughout.
        let id = unsafe {
            device.as_hal::<wgpu::hal::api::Dx12>()
                .ok_or("the D3D12 WebGPU device is unavailable")?
                .raw_device().GetAdapterLuid()
        };
        let luid = ((id.HighPart as u32 as u64) << 32) | id.LowPart as u64;
        // Zero has special meaning to the native library: search all adapters.
        // The page must never start DXR on a different GPU.
        if luid == 0 {
            return Err("the WebGPU device has no adapter LUID".into());
        }
        Ok(Self { name: info.name, luid })
    }
}

struct Scene {
    handle: NonNull<c_void>,
    device: u32,
    bytes: usize,
}

impl Drop for Scene {
    fn drop(&mut self) {
        // SAFETY: this unique handle came from a successful create on this
        // page's thread. No frame can be in flight on the synchronous bridge.
        unsafe { egret_live_destroy(self.handle.as_ptr()) };
    }
}

pub(super) struct State {
    initial: Result<Adapter, String>,
    scene: Option<Scene>,
}

impl State {
    pub(super) fn new(device: &wgpu::Device) -> Self {
        Self { initial: Adapter::read(device), scene: None }
    }

    pub(super) fn keep_device(&mut self, device: Option<u32>) {
        if self.scene.as_ref().is_some_and(|scene| Some(scene.device) != device) {
            self.scene = None;
        }
    }

    pub(super) fn retire(&mut self, device: u32) {
        if self.scene.as_ref().is_some_and(|scene| scene.device == device) {
            self.scene = None;
        }
    }
}

fn canvas_device(gpu: &WebGpu) -> Result<u32, String> {
    let id = gpu.canvases.first().and_then(|canvas| canvas.device)
        .ok_or("configure the main WebGPU canvas before opening live rays")?;
    if gpu.device(id as i64)?.is_lost() {
        return Err("the canvas device was lost".into());
    }
    Ok(id)
}

fn failure(status: i32, buffer: &[u8]) -> String {
    let length = buffer.iter().position(|&byte| byte == 0).unwrap_or(buffer.len());
    format!("live rays ({status}): {}", String::from_utf8_lossy(&buffer[..length]))
}

pub(super) fn probe(scope: &mut PinScope, _args: Args, rv: ReturnValue) {
    answer(scope, rv, |_, gpu| {
        // A launch-time capability check may precede the first canvas. Open
        // always checks the actual canvas again before allocating a scene.
        let selected;
        let adapter = if gpu.canvases.first().and_then(|c| c.device).is_some() {
            selected = Adapter::read(&gpu.device(canvas_device(gpu)? as i64)?.device)?;
            &selected
        } else {
            gpu.live_rays.initial.as_ref().map_err(Clone::clone)?
        };
        let mut info = [0u64; 4];
        let mut error = [0u8; 512];
        // SAFETY: both outputs have the size required by the synchronous ABI.
        let status = unsafe {
            egret_live_probe(adapter.luid, info.as_mut_ptr(), error.as_mut_ptr().cast(), error.len() as u32)
        };
        if status != 0 {
            return Err(failure(status, &error));
        }
        if info[0] != adapter.luid {
            return Err("DXR probe returned a different adapter LUID".into());
        }
        // A LUID can exceed the exact integer range of a JS number.
        Ok(Reply::Texts(vec![
            adapter.name.clone(), format!("{:016x}", info[0]), info[1].to_string(),
            if info[2] == u64::MAX { String::new() } else { info[2].to_string() },
            info[3].to_string(),
        ]))
    });
}

// Pin each backing store for the whole call, including subarrays. No other
// thread can mutate a borrowed span or grow its backing store while DXR reads it.
struct Span {
    _store: v8::SharedRef<v8::BackingStore>,
    data: *mut u8,
    bytes: usize,
}

fn span(value: v8::Local<v8::Value>, floats: bool) -> Result<Span, String> {
    if (floats && !value.is_float32_array()) || (!floats && !value.is_uint8_array()) {
        return Err("live rays require Float32Array inputs and Uint8Array output".into());
    }
    let view = v8::Local::<v8::ArrayBufferView>::try_from(value).map_err(|_| "expected a typed array")?;
    let store = view.get_backing_store().ok_or("missing typed array storage")?;
    let offset = view.byte_offset();
    let bytes = view.byte_length();
    if store.is_shared() || store.is_resizable_by_user_javascript() || bytes == 0 ||
        offset.checked_add(bytes).is_none_or(|end| end > store.byte_length()) {
        return Err("live rays require nonempty fixed, unshared arrays".into());
    }
    let base = store.data().ok_or("detached live rays buffer")?;
    // SAFETY: checked the subarray bounds above. The strong reference keeps
    // this allocation alive across subsequent V8 and native calls.
    let data = unsafe { base.as_ptr().cast::<u8>().add(offset) };
    if floats && !data.cast::<f32>().is_aligned() {
        return Err("unaligned live rays data".into());
    }
    Ok(Span { _store: store, data, bytes })
}

pub(super) fn open(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |scope, gpu| {
        if gpu.live_rays.scene.is_some() {
            return Err("close the previous live rays scene first".into());
        }
        let id = canvas_device(gpu)?;
        let adapter = Adapter::read(&gpu.device(id as i64)?.device)?;
        let positions = span(args.get(0), true)?;
        let albedo = span(args.get(1), true)?;
        let triangles = positions.bytes / 36;
        if !(1..=4_194_304).contains(&triangles) || positions.bytes != triangles * 36 || albedo.bytes != triangles * 12 {
            return Err("expected nine positions and three albedo components per triangle".into());
        }
        let dimension = |index, limit| {
            let arg = args.get(index);
            arg.is_uint32().then(|| arg.uint32_value(scope)).flatten()
                .filter(|value| (1..=limit).contains(value)).ok_or("invalid live rays image dimensions")
        };
        let (width, height) = (dimension(2, 640)?, dimension(3, 400)?);
        let mut info = [0u64; 4];
        let mut error = [0u8; 512];
        let mut handle = std::ptr::null_mut();
        // SAFETY: lengths, alignment and output sizes were checked. The two
        // borrowed spans are read-only and the library copies them before returning.
        let status = unsafe {
            egret_live_create(
                positions.data.cast(), albedo.data.cast(), triangles as u32, width, height, adapter.luid,
                &mut handle, info.as_mut_ptr(), error.as_mut_ptr().cast(), error.len() as u32,
            )
        };
        if status != 0 {
            return Err(failure(status, &error));
        }
        let scene = Scene {
            handle: NonNull::new(handle).ok_or("missing DXR scene")?,
            device: id,
            bytes: (width * height * 4) as usize,
        };
        if info[0] != adapter.luid {
            return Err("DXR scene returned a different adapter LUID".into());
        }
        gpu.live_rays.scene = Some(scene);
        Ok(Reply::Nothing)
    });
}

pub(super) fn frame(scope: &mut PinScope, args: Args, rv: ReturnValue) {
    answer(scope, rv, |_, gpu| {
        let device = canvas_device(gpu);
        gpu.live_rays.keep_device(device.as_ref().ok().copied());
        device?;
        let scene = gpu.live_rays.scene.as_ref().ok_or("open a live rays scene first")?;
        let params = span(args.get(0), true)?;
        let out = span(args.get(1), false)?;
        if params.bytes != 24 * 4 || out.bytes != scene.bytes {
            return Err("expected 24 frame parameters and width * height * 4 bytes of output".into());
        }
        let mut error = [0u8; 512];
        let mut ms = -1.0;
        // SAFETY: copy the small parameter block first, even when both
        // subarrays share one allocation. Only the output remains borrowed.
        let status = unsafe {
            let block = params.data.cast::<[f32; 24]>().read();
            egret_live_frame(
                scene.handle.as_ptr(), block.as_ptr(), out.data, out.bytes as u32,
                &mut ms, error.as_mut_ptr().cast(), error.len() as u32,
            )
        };
        if status != 0 {
            // Bad arguments are recoverable. Release a failed device immediately.
            if status != 3 {
                gpu.live_rays.scene = None;
            }
            return Err(failure(status, &error));
        }
        Ok(if ms.is_finite() && ms >= 0.0 { Reply::GpuMs(ms) } else { Reply::Null })
    });
}

pub(super) fn close(scope: &mut PinScope, _args: Args, rv: ReturnValue) {
    answer(scope, rv, |_, gpu| {
        gpu.live_rays.scene = None;
        Ok(Reply::Nothing)
    });
}

#[cfg(test)]
mod tests {
    use super::span;

    // No adapter or D3D12 device. Exercise the real V8 views the synchronous
    // ABI receives, including offsets and backing stores that can move.
    #[test]
    fn typed_arrays_keep_their_ranges_and_reject_shared_or_growable_storage() {
        crate::js::initialize_v8(None);
        let mut isolate = v8::Isolate::new(Default::default());
        v8::scope!(let scope, &mut isolate);
        let context = v8::Context::new(scope, Default::default());
        let scope = &mut v8::ContextScope::new(scope, context);
        let script = v8::String::new(scope, r#"[
            new Float32Array([1,2,3,4]).subarray(1, 3), new Uint8Array([7,8,9]).subarray(2),
            new Float64Array(4), new Uint8Array(0),
            new Float32Array(new ArrayBuffer(16, {maxByteLength: 32})),
            new Uint8Array(new SharedArrayBuffer(16))
        ]"#).unwrap();
        let views = v8::Script::compile(scope, script, None).unwrap().run(scope).unwrap();
        let views = v8::Local::<v8::Array>::try_from(views).unwrap();
        let inputs = span(views.get_index(scope, 0).unwrap(), true).unwrap();
        let output = span(views.get_index(scope, 1).unwrap(), false).unwrap();
        assert_eq!((inputs.bytes, output.bytes), (8, 1));
        // SAFETY: the fixed spans above keep these exact byte ranges alive.
        unsafe {
            assert_eq!(inputs.data.cast::<[f32; 2]>().read(), [2.0, 3.0]);
            assert_eq!(output.data.read(), 9);
        }
        for (i, floats) in [(0, false), (1, true), (2, true), (3, false), (4, true), (5, false)] {
            assert!(span(views.get_index(scope, i).unwrap(), floats).is_err());
        }
    }

    #[test]
    fn page_propagates_failure_and_preserves_a_full_width_adapter_identifier() {
        crate::js::initialize_v8(None);
        let mut isolate = v8::Isolate::new(Default::default());
        v8::scope!(let scope, &mut isolate);
        let context = v8::Context::new(scope, Default::default());
        let scope = &mut v8::ContextScope::new(scope, context);
        for source in [
            r#"globalThis.EgretDesktop = {};
               globalThis.EgretWebGPUHost = {
                 liveProbe() { throw TypeError('unsupported'); },
                 liveOpen() {}, liveFrame() { return null; }, liveClose() {}
               }; true"#,
            include_str!("live_rays.js"),
            r#"const api = EgretDesktop.liveRays;
               if (api.probe().available || api.probe().reason !== 'unsupported') throw Error();
               EgretWebGPUHost.liveProbe = () => ['card','f123456789abcdef','4194304','','100'];
               const info = api.probe();
               info.available && info.adapterLuid === 'f123456789abcdef' && info.dedicatedMiB === 4 &&
                 info.localUsageMiB === null && api.frame().gpuMs === null"#,
        ] {
            let script = v8::String::new(scope, source).unwrap();
            let result = v8::Script::compile(scope, script, None).unwrap().run(scope).unwrap();
            assert!(result.is_undefined() || result.is_true());
        }
    }
}
