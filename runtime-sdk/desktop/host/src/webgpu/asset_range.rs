// SPDX-License-Identifier: Apache-2.0
//! A single byte range of a packaged file. Resolve against the size verified
//! by Assets::locate. An empty body denotes a range that cannot be served.
use std::io::{self, Read, Seek, SeekFrom};

fn decimal(value: &str) -> Option<u64> {
    // A bound too large for any file can still be a valid last byte.
    if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    Some(value.parse().unwrap_or(u64::MAX))
}

fn bounds(header: &str, size: u64) -> Option<(u64, u64)> {
    let (unit, range) = header.trim().split_once('=')?;
    if !unit.eq_ignore_ascii_case("bytes") {
        return None;
    }
    let (first, last) = range.split_once('-')?;
    let (start, end) = if first.is_empty() {
        (size.saturating_sub(decimal(last)?), size)
    } else {
        let end = if last.is_empty() { size } else { decimal(last)?.saturating_add(1).min(size) };
        (decimal(first)?, end)
    };
    (start < end).then_some((start, end))
}

pub(super) fn read(mut file: impl Read + Seek, size: u64, header: &str) -> io::Result<(u64, Vec<u8>)> {
    let Some((start, end)) = bounds(header, size) else { return Ok((0, Vec::new())) };
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    file.take(end - start).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != end - start {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok((start, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn single_byte_ranges_clip_without_wrapping_or_falling_back_to_a_whole_read() {
        assert_eq!(bounds(" bytes=0-0 ", 8), Some((0, 1)));
        assert_eq!(bounds("BYTES=4-", 8), Some((4, 8)));
        assert_eq!(bounds("bytes=-2", 8), Some((6, 8)));
        assert_eq!(bounds("bytes=-15", 8), Some((0, 8)));
        assert_eq!(bounds("bytes=3-999999999999999999999999", 8), Some((3, 8)));
        assert_eq!(bounds("bytes=0-", 0), None);
        for range in ["bytes=-", "bytes=8-", "bytes=3-2", "bytes=-0", "bits=1-2", "bytes=1-2,4-5",
                      "bytes=+1-3", "bytes=0-x", "bytes=18446744073709551616-"] {
            let mut file = Cursor::new(b"abcdefgh");
            assert_eq!(read(&mut file, 8, range).unwrap(), (0, Vec::new()), "{range}");
            assert_eq!(file.position(), 0);
        }
    }

    #[test]
    fn a_texture_read_seeks_to_the_mip_and_stops_at_its_last_byte() {
        let mut file = Cursor::new(b"0123456789abcdef");
        assert_eq!(read(&mut file, 16, "bytes=9-12").unwrap(), (9, b"9abc".to_vec()));
        assert_eq!(file.position(), 13);
        assert_eq!(read(&mut file, 16, "bytes=0-2").unwrap(), (0, b"012".to_vec()));
        assert_eq!(file.position(), 3);
        assert_eq!(read(file, 18, "bytes=12-17").unwrap_err().kind(), io::ErrorKind::UnexpectedEof);
    }
}
