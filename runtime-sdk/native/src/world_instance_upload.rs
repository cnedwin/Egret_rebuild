// SPDX-License-Identifier: Apache-2.0
//! Plan a transactional instance-stream replacement without touching GLES names.
use std::ops::Range;

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct StreamPlan {
    pub reuse: bool,
    pub bytes: usize,
    pub upload: Range<usize>,
    pub copies: [Range<usize>; 2],
}

pub(crate) fn plan_stream(prior_rows: Option<usize>, rows: usize, start: usize, count: usize, stride: usize) -> Option<StreamPlan> {
    let end = start.checked_add(count)?;
    if rows == 0 || stride == 0 || end > rows || (count == 0 && start != 0) { return None; }
    let bytes = rows.checked_mul(stride)?;
    let prior = prior_rows.unwrap_or(0);
    // A replacement can copy only previously admitted rows. Every newly active
    // row must arrive in the update, including after a count shrink or reset.
    if rows > prior && (start > prior || end != rows) { return None; }
    if prior_rows == Some(rows) && count == 0 {
        return Some(StreamPlan { reuse:true, bytes, upload:0..0, copies:[0..0,0..0] });
    }
    let overlap = rows.min(prior);
    let left = if count == 0 { overlap } else { start.min(overlap) };
    let right = if count != 0 && end < overlap { end*stride..overlap*stride } else { 0..0 };
    Some(StreamPlan { reuse:false, bytes, upload:start*stride..end*stride, copies:[0..left*stride,right] })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unchanged_stream_reuses_the_committed_store() {
        assert_eq!(plan_stream(Some(4),4,0,0,64),Some(StreamPlan{reuse:true,bytes:256,upload:0..0,copies:[0..0,0..0]}));
    }
    #[test]
    fn first_and_changed_ranges_only_upload_their_owned_rows() {
        assert_eq!(plan_stream(None,4,0,4,64),Some(StreamPlan{reuse:false,bytes:256,upload:0..256,copies:[0..0,0..0]}));
        assert_eq!(plan_stream(Some(4),4,1,2,16),Some(StreamPlan{reuse:false,bytes:64,upload:16..48,copies:[0..16,48..64]}));
    }
    #[test]
    fn count_growth_requires_new_suffix_and_shrink_retires_unused_capacity() {
        assert_eq!(plan_stream(Some(2),4,2,2,64),Some(StreamPlan{reuse:false,bytes:256,upload:128..256,copies:[0..128,0..0]}));
        assert_eq!(plan_stream(Some(4),2,0,0,16),Some(StreamPlan{reuse:false,bytes:32,upload:0..0,copies:[0..32,0..0]}));
        assert_eq!(plan_stream(Some(2),4,3,1,64),None);
        assert_eq!(plan_stream(None,4,1,3,64),None);
        assert_eq!(plan_stream(Some(4),4,0,5,16),None);
    }
}
