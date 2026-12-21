// SPDX-License-Identifier: Apache-2.0
//! Named packaged assets. The same bounded protocol as the iOS AssetReads:
//! 256 KiB whole reads, 64 KiB chunks, at most eight live requests, and
//! completions delivered on a later turn of the host loop.
use std::collections::{HashMap, VecDeque};
use std::fs::File;
use std::path::{Path, PathBuf};

const WHOLE_MAXIMUM: u64 = 256 * 1024;
const CHUNK_MAXIMUM: u64 = 64 * 1024;
const PENDING_MAXIMUM: usize = 8;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Format {
    Text,
    Bytes,
    Chunks,
}

struct Request {
    path: Option<PathBuf>,
    format: Format,
    offset: u64,
    end: u64,
    text: Option<String>,
    bytes: Option<Vec<u8>>,
    running: bool,
}

pub struct Assets {
    root: PathBuf,
    manifest: HashMap<String, (String, u64)>,
    requests: HashMap<i32, Request>,
    completions: VecDeque<(i32, String)>,
}

fn safe_resource(name: &str) -> bool {
    name.len() == 75 && name.starts_with("asset-") && name.ends_with(".data")
        && name[6..70].bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

impl Assets {
    pub fn open(root: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(root.join("assets.json")).unwrap_or_else(|_| "{}".into());
        let manifest = parse_manifest(&text)?;
        Ok(Self { root: root.to_path_buf(), manifest, requests: HashMap::new(), completions: VecDeque::new() })
    }

    pub fn contains(&self, path: &str) -> bool {
        self.manifest.contains_key(path)
    }

    fn resolve(&self, path: &str) -> Option<(PathBuf, u64)> {
        let (resource, bytes) = self.manifest.get(path)?;
        if !safe_resource(resource) {
            return None;
        }
        let file = self.root.join(resource);
        let actual = std::fs::metadata(&file).ok()?;
        (actual.is_file() && actual.len() == *bytes).then_some((file, *bytes))
    }

    pub fn start(&mut self, id: i32, path: &str, format: &str, range: Option<(i64, i64)>) -> bool {
        let format = match format {
            "text" => Format::Text,
            "bytes" => Format::Bytes,
            "chunks" => Format::Chunks,
            _ => return false,
        };
        if id < 1 || self.requests.contains_key(&id) || self.requests.len() >= PENDING_MAXIMUM || path.len() > 1024 {
            return false;
        }
        if let Some((offset, length)) = range {
            if offset < 0 || !(1..=64 * 1024 * 1024).contains(&length) || offset + length > i32::MAX as i64 {
                return false;
            }
        }
        let resolved = self.resolve(path);
        let size = resolved.as_ref().map_or(0, |(_, bytes)| *bytes);
        let (offset, end) = match range {
            Some((offset, length)) => {
                if resolved.is_some() && offset as u64 + length as u64 > size {
                    return false;
                }
                (offset as u64, offset as u64 + length as u64)
            }
            None => (0, size),
        };
        self.requests.insert(id, Request {
            path: resolved.map(|(file, _)| file), format, offset, end, text: None, bytes: None, running: false,
        });
        self.begin(id)
    }

    fn begin(&mut self, id: i32) -> bool {
        let Some(request) = self.requests.get_mut(&id) else { return false };
        if request.running || request.text.is_some() || request.bytes.is_some() {
            return false;
        }
        request.running = true;
        let chunks = request.format == Format::Chunks;
        let size = request.end;
        let status;
        if !chunks && size > WHOLE_MAXIMUM {
            status = "RangeError".to_string();
        } else if request.path.is_none() {
            status = "NotFoundError".to_string();
        } else if chunks && request.offset == size {
            status = "eof".to_string();
        } else {
            let wanted = (size - request.offset).min(if chunks { CHUNK_MAXIMUM } else { WHOLE_MAXIMUM });
            match read_at(request.path.as_ref().unwrap(), request.offset, wanted as usize) {
                Some(bytes) => {
                    if request.format == Format::Text {
                        match String::from_utf8(bytes) {
                            Ok(text) => {
                                request.text = Some(text);
                                status = String::new();
                            }
                            Err(_) => status = "TypeError".to_string(),
                        }
                    } else {
                        request.bytes = Some(bytes);
                        status = String::new();
                    }
                    if status.is_empty() {
                        request.offset += wanted;
                    }
                }
                None => status = "NotReadableError".to_string(),
            }
        }
        request.running = false;
        if !status.is_empty() {
            self.requests.remove(&id);
        }
        self.completions.push_back((id, status));
        true
    }

    pub fn next(&mut self, id: i32) -> bool {
        match self.requests.get(&id) {
            Some(request) if request.format == Format::Chunks => self.begin(id),
            _ => false,
        }
    }

    pub fn take_text(&mut self, id: i32) -> Option<String> {
        let request = self.requests.get_mut(&id)?;
        if let Some(bytes) = request.bytes.take() {
            // Older packaged scenes request binary results through the text channel.
            if request.format != Format::Chunks {
                self.requests.remove(&id);
            }
            return Some(base64(&bytes));
        }
        let text = request.text.take()?;
        self.requests.remove(&id);
        Some(text)
    }

    pub fn take_bytes(&mut self, id: i32) -> Option<Vec<u8>> {
        let request = self.requests.get_mut(&id)?;
        let bytes = request.bytes.take()?;
        if request.format != Format::Chunks {
            self.requests.remove(&id);
        }
        Some(bytes)
    }

    pub fn cancel(&mut self, id: i32) {
        self.requests.remove(&id);
        self.completions.retain(|(pending, _)| *pending != id);
    }

    pub fn next_completion(&mut self) -> Option<(i32, String)> {
        self.completions.pop_front()
    }

    /// The file of a packaged asset and its size, for the sound worker.
    pub fn locate(&self, path: &str) -> Option<(PathBuf, u64)> {
        self.resolve(path)
    }

    pub fn has_completions(&self) -> bool {
        !self.completions.is_empty()
    }

    /// Read one whole packaged asset by logical name, for host-side tools.
    #[allow(dead_code)]
    pub fn read_all(&self, path: &str) -> Option<Vec<u8>> {
        let (file, _) = self.resolve(path)?;
        std::fs::read(file).ok()
    }
}

fn read_at(path: &Path, offset: u64, length: usize) -> Option<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let mut file = File::open(path).ok()?;
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut bytes = vec![0u8; length];
    file.read_exact(&mut bytes).ok()?;
    Some(bytes)
}

fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

/// A small reader for the flat `{"name": {"resource", "bytes", ...}}` manifest.
fn parse_manifest(text: &str) -> Result<HashMap<String, (String, u64)>, String> {
    let value = crate::json::parse(text).map_err(|error| format!("assets.json: {error}"))?;
    let mut manifest = HashMap::new();
    let crate::json::Value::Object(entries) = value else { return Err("assets.json is not an object".into()) };
    for (name, entry) in entries {
        let crate::json::Value::Object(fields) = entry else { continue };
        let mut resource = None;
        let mut bytes = None;
        for (key, value) in fields {
            match (key.as_str(), value) {
                ("resource", crate::json::Value::String(text)) => resource = Some(text),
                ("bytes", crate::json::Value::Number(n)) if n >= 0.0 && n.fract() == 0.0 => bytes = Some(n as u64),
                _ => {}
            }
        }
        if let (Some(resource), Some(bytes)) = (resource, bytes) {
            manifest.insert(name, (resource, bytes));
        }
    }
    Ok(manifest)
}
