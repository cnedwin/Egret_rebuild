// SPDX-License-Identifier: Apache-2.0
//! Admission uses physical attachment bytes before any GLES allocation or draw.
use crate::frame::{Batch, ProjectEffect, EFFECT_ENTER, EFFECT_EXIT};

/// Render-target bytes one frame may hold at once. Phone hosts keep 64 MiB.
/// The desktop host, whose stage may be supersampled to several times the
/// window, admits up to 1 GiB; its renderer still allocates only the planes a
/// frame needs.
#[cfg(not(feature = "desktop"))]
const WORKING_SET_BYTES: u64 = 64 * 1024 * 1024;
#[cfg(feature = "desktop")]
const WORKING_SET_BYTES: u64 = 1024 * 1024 * 1024;

/// Try the requested resolution first, then find the largest admitted uniform
/// scale in 1/64 steps. The existing byte checks remain the sole authority.
/// Avoid unbounded retries or shrinking past a quarter of either dimension.
pub(crate) fn fit_target<T>(physical: [u32; 2], admit: impl Fn([u32; 2]) -> Option<T>) -> Option<([u32; 2], T)> {
    if !physical.iter().all(|v| (1..=crate::frame::MAX_DIMENSION).contains(v)) { return None; }
    if let Some(plan) = admit(physical) { return Some((physical, plan)); }
    let mut best = None;
    let (mut low, mut high) = (16, 63);
    while low <= high {
        let step = (low + high) / 2;
        let extent = physical.map(|value| (value * step / 64).max(1));
        if let Some(plan) = admit(extent) {
            best = Some((extent, plan));
            low = step + 1;
        } else {
            high = step - 1;
        }
    }
    best
}

/// Return the required and maximum cacheable auxiliary color planes. After the last
/// child has finished, its slot can be reused as scratch for the enclosing group.
#[cfg(test)]
fn capacity(
    physical: [u32; 2],
    world_depth: bool,
    effects: &[ProjectEffect],
    batches: &[Batch],
) -> Option<(usize, usize)> {
    capacity_with_shadow(physical, world_depth, 0, effects, batches)
}

pub(crate) fn capacity_with_shadow(
    physical: [u32; 2], world_depth: bool, shadow_size: u32, effects: &[ProjectEffect], batches: &[Batch],
) -> Option<(usize, usize)> {
    capacity_with_world_targets(physical, world_depth, shadow_size, None, effects, batches)
}

/// Charge every persistent world attachment before admitting transient 2D targets.
/// The initial mirror profile owns one RGBA8 color and one depth24 plane.
pub(crate) fn capacity_with_world_targets(
    physical: [u32; 2], world_depth: bool, shadow_size: u32, reflection: Option<[u32; 2]>,
    effects: &[ProjectEffect], batches: &[Batch],
) -> Option<(usize, usize)> {
    capacity_with_post_targets(physical,world_depth,shadow_size,reflection,None,effects,batches)
}

pub(crate) fn capacity_with_post_targets(
    physical:[u32;2], world_depth:bool, shadow_size:u32, reflection:Option<[u32;2]>, post:Option<&crate::world_post::WorldPost>,
    effects:&[ProjectEffect], batches:&[Batch],
)->Option<(usize,usize)>{
    capacity_with_depth_post_targets(physical,world_depth,shadow_size,reflection,post,false,effects,batches)
}

pub(crate) fn capacity_with_depth_post_targets(
    physical:[u32;2], world_depth:bool, shadow_size:u32, reflection:Option<[u32;2]>, post:Option<&crate::world_post::WorldPost>,
    ssao:bool,effects:&[ProjectEffect], batches:&[Batch],
)->Option<(usize,usize)>{
    capacity_with_scene_scale(physical,physical,world_depth,shadow_size,reflection,post,ssao,effects,batches)
}

/// A scaled 3D post pipeline still owns a physical-resolution HUD and output.
pub(crate) fn capacity_with_scene_scale(
    physical:[u32;2],scene:[u32;2],world_depth:bool,shadow_size:u32,reflection:Option<[u32;2]>,
    post:Option<&crate::world_post::WorldPost>,ssao:bool,effects:&[ProjectEffect],batches:&[Batch],
)->Option<(usize,usize)>{
    capacity_with_scene_scale_extra(physical,scene,world_depth,shadow_size,reflection,post,ssao,effects,batches,0)
}
/// The coded HUD owns one separate physical RGBA8 plane on GLES, and
/// optionally a readable world plane on Metal. Charge before any allocation.
pub(crate) fn capacity_with_scene_scale_extra(
    physical:[u32;2],scene:[u32;2],world_depth:bool,shadow_size:u32,reflection:Option<[u32;2]>,
    post:Option<&crate::world_post::WorldPost>,ssao:bool,effects:&[ProjectEffect],batches:&[Batch],extra_planes:usize,
)->Option<(usize,usize)>{
    capacity_with_scene_readback(physical,scene,world_depth,shadow_size,reflection,post,ssao,effects,batches,extra_planes,0)
}
/// The water profile adds immutable physical scene color and depth copies, not free scratch planes.
pub(crate) fn capacity_with_scene_readback(
    physical:[u32;2],scene:[u32;2],world_depth:bool,shadow_size:u32,reflection:Option<[u32;2]>,
    post:Option<&crate::world_post::WorldPost>,ssao:bool,effects:&[ProjectEffect],batches:&[Batch],extra_planes:usize,readback_bytes:u64,
)->Option<(usize,usize)>{
    if post.is_some()&&!world_depth || ssao&&post.is_none() || scene!=physical&&post.is_none(){return None;}
    if scene[0]==0||scene[1]==0||scene[0]>physical[0]||scene[1]>physical[1]{return None;}
    let depth_bytes = u64::from(shadow_size).checked_mul(u64::from(shadow_size))?.checked_mul(4)?;
    let mirror_bytes = match reflection {
        Some([w,h]) if world_depth && (1..=2048).contains(&w) && (1..=2048).contains(&h) => {
            u64::from(w).checked_mul(u64::from(h))?.checked_mul(8)?
        }
        Some(_) => return None,
        None => 0,
    };
    let post_bytes=match post {Some(value)=>value.target_bytes(scene)?,None=>0};
    let ao_bytes=if ssao {u64::from(scene[0]).checked_mul(u64::from(scene[1]))?.checked_mul(4)?}else{0};
    let scale_bytes=if scene!=physical{u64::from(scene[0]).checked_mul(u64::from(scene[1]))?.checked_mul(4)?}else{0};
    let reserved = depth_bytes.checked_add(mirror_bytes)?.checked_add(post_bytes)?.checked_add(ao_bytes)?.checked_add(scale_bytes)?.checked_add(readback_bytes)?;
    let plane_bytes = u64::from(physical[0])
        .checked_mul(u64::from(physical[1]))?
        .checked_mul(4)?;
    let available = (WORKING_SET_BYTES.checked_sub(reserved)?.checked_div(plane_bytes)? as usize)
        .checked_sub(1 + usize::from(world_depth && post.is_none()) + extra_planes)?;
    let (mut active, mut needed) = (0usize, 0usize);
    if !effects.is_empty() {
        for batch in batches {
            match batch.policy {
                EFFECT_ENTER => {
                    let effect = effects.get(batch.first as usize)?;
                    active += 1;
                    needed =
                        needed.max(active + usize::from(effect.blur > 0. || effect.glow.is_some() || !effect.shaders.is_empty()));
                }
                EFFECT_EXIT => active = active.checked_sub(1)?,
                _ => {}
            }
        }
    }
    if active == 0 && needed <= available {
        Some((needed, available))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scene_target_fit_keeps_the_full_hud_and_charges_hdr_water_and_shadows() {
        let post = crate::world_post::WorldPost {
            flags: 3, levels: 4, exposure: 1., threshold: 0.8, knee: 0.5, intensity: 1.,
            vignette: 0., brightness: 0., contrast: 1., saturation: 1.,
        };
        let screen = [2400, 1200];
        for keep_hud in [false, true] {
            let admit = |scene: [u32; 2]| {
                let screen = if keep_hud { screen } else { scene };
                let readback = 12 * u64::from(scene[0]) * u64::from(scene[1]);
                capacity_with_scene_readback(screen, scene, true, 2048, Some([512, 512]),
                    Some(&post), true, &[], &[], 0, readback)
            };
            assert!(admit(screen).is_none());
            let (extent, plan) = fit_target(screen, admit).unwrap();
            assert_eq!(admit(extent), Some(plan));
            assert!(extent[0] < screen[0] && extent[0] >= screen[0] / 4);
            assert!(extent[0].abs_diff(extent[1] * 2) <= 1);
            assert_eq!(fit_target(extent, admit), Some((extent, plan)));
        }
        assert!(fit_target([0, 1], |_| Some(())).is_none());
        assert!(fit_target(screen, |_| None::<()>).is_none());
    }

    #[test]
    fn water_readback_is_charged_against_the_same_64_mib_limit(){
        let size=[2200,2200];
        assert!(capacity_with_scene_scale_extra(size,size,true,0,None,None,false,&[],&[],0).is_some());
        assert!(capacity_with_scene_readback(size,size,true,0,None,None,false,&[],&[],0,8*2200*2200).is_none());
        let small=[144,96];assert!(capacity_with_scene_readback(small,small,true,0,None,None,false,&[],&[],0,8*144*96).is_some());
    }

    #[test]
    fn coded_planes_charge_the_actual_physical_working_set() {
        assert_eq!(capacity_with_scene_scale_extra([2048,2048],[2048,2048],true,0,None,None,false,&[],&[],2), Some((0,0)));
        assert_eq!(capacity_with_scene_scale_extra([2048,2048],[2048,2048],true,0,None,None,false,&[],&[],3), None);
        assert_eq!(capacity_with_scene_scale_extra([4096,4096],[4096,4096],false,0,None,None,false,&[],&[],0), Some((0,0)));
        assert_eq!(capacity_with_scene_scale_extra([4096,4096],[4096,4096],false,0,None,None,false,&[],&[],1), None);
    }

    fn marker(policy: u32, first: i32) -> Batch {
        Batch {
            policy,
            first,
            page: 0,
            opacity: 1.,
            clip: [0.; 4],
            clip_id:0,tint:None,shader:None,
            region: [0.; 4],
            mapping: None,
            indexed: false,
            count: 0,
        }
    }
    fn effect(blur: f32) -> ProjectEffect {
        ProjectEffect {
            clip: [0., 0., 1., 1.],
            clip_id:0,
            shaders: alloc::vec::Vec::new(),
            matrix: None,
            blur,
            glow: None,
            mask: None,
        }
    }
    #[test]
    fn siblings_reuse_targets_and_outer_blur_borrows_the_ended_child() {
        let groups = [effect(1.), effect(0.), effect(0.)];
        let batches = [
            marker(EFFECT_ENTER, 0),
            marker(EFFECT_ENTER, 1),
            marker(EFFECT_EXIT, 1),
            marker(EFFECT_ENTER, 2),
            marker(EFFECT_EXIT, 2),
            marker(EFFECT_EXIT, 0),
        ];
        assert_eq!(
            capacity([2048, 2048], true, &groups, &batches),
            Some((2, 2))
        );
        let inside_blurred = [effect(1.), effect(1.), effect(0.)];
        assert_eq!(
            capacity([2048, 2048], true, &inside_blurred, &batches),
            None
        );
        assert_eq!(
            capacity([2048, 2048], false, &inside_blurred, &batches),
            Some((3, 3))
        );
    }
    #[test]
    fn directional_shadow_reserves_depth_before_admitting_targets() {
        assert_eq!(capacity_with_shadow([2048,2048], true, 2048, &[], &[]), Some((0,1)));
        assert_eq!(capacity_with_shadow([4096,2048], true, 64, &[], &[]), None);
    }
    #[test]
    fn ordinary_frames_and_zero_surfaces_keep_the_original_limits() {
        assert_eq!(capacity([4096, 4096], false, &[], &[]), Some((0, 0)));
        assert_eq!(capacity([4096, 4096], true, &[], &[]), None);
        assert_eq!(capacity([4097, 4096], false, &[], &[]), None);
        assert_eq!(capacity([0, 10], false, &[], &[]), None);
    }
    #[test]
    fn reflection_charges_both_attachments_before_effect_targets() {
        // Main 2048² color/depth consume 32 MiB; a 2048² mirror consumes
        // the remaining 32 MiB. No scratch plane or shadow may fit.
        assert_eq!(capacity_with_world_targets([2048,2048], true, 0, Some([2048,2048]), &[], &[]), Some((0,0)));
        assert_eq!(capacity_with_world_targets([2048,2048], true, 64, Some([2048,2048]), &[], &[]), None);
        assert_eq!(capacity_with_world_targets([2048,2048], false, 0, Some([512,512]), &[], &[]), None);
        assert_eq!(capacity_with_world_targets([1024,1024], true, 0, Some([0,512]), &[], &[]), None);
        assert_eq!(capacity_with_world_targets([1024,1024], true, 0, Some([2049,512]), &[], &[]), None);
        assert_eq!(capacity_with_world_targets([1024,1024], true, 0, Some([640,360]), &[], &[]), Some((0,13)));
    }
    #[test]
    fn combined_shadow_mirror_hdr_fxaa_and_hud_never_exceed_one_working_set() {
        let post=crate::world_post::WorldPost{flags:3,levels:3,exposure:1.,threshold:1.,knee:0.25,intensity:0.5,
            vignette:0.,brightness:1.,contrast:1.,saturation:1.};
        // Main final color 4 MiB + HDR/depth 12 MiB + FXAA 4 MiB + bloom 2.625 MiB,
        // mirror 8 MiB + shadow 4 MiB. Only seven full size HUD planes remain.
        let physical=[1024,1024];
        let mut batches=Vec::new();let mut groups=Vec::new();
        for i in 0..7 {batches.push(marker(EFFECT_ENTER,i));groups.push(effect(0.));}
        for i in (0..7).rev(){batches.push(marker(EFFECT_EXIT,i));}
        assert_eq!(capacity_with_post_targets(physical,true,1024,Some(physical),Some(&post),&groups,&batches),Some((7,7)));
        // The full-size RGBA8 SSAO visibility plane consumes another 4 MiB.
        assert_eq!(capacity_with_depth_post_targets(physical,true,1024,Some(physical),Some(&post),true,&[],&[]),Some((0,6)));
        assert_eq!(capacity_with_depth_post_targets(physical,true,1024,Some(physical),Some(&post),true,&groups,&batches),None);
        assert_eq!(capacity_with_post_targets(physical,true,1024,Some([2048,2048]),Some(&post),&groups,&batches),None);
        // Adding blur to the deepest live group would require an eighth plane.
        groups[6]=effect(1.);
        assert_eq!(capacity_with_post_targets(physical,true,1024,Some(physical),Some(&post),&groups,&batches),None);
    }
    #[test]
    fn scaled_post_charges_scene_local_targets_and_full_hud_planes() {
        let post=crate::world_post::WorldPost{flags:3,levels:3,exposure:1.,threshold:1.,knee:0.25,intensity:0.5,
            vignette:0.,brightness:1.,contrast:1.,saturation:1.};
        let physical=[2048,1024];let scene=[1024,512];
        // The resolve target is distinct from the encoded FXAA input and AO.
        let charged=post.target_bytes(scene).unwrap()+u64::from(scene[0])*u64::from(scene[1])*8;
        let plane=u64::from(physical[0])*u64::from(physical[1])*4;
        let max=((64*1024*1024-charged)/plane)as usize-1;
        assert_eq!(capacity_with_scene_scale(physical,scene,true,0,None,Some(&post),true,&[],&[]),Some((0,max)));
        assert_eq!(capacity_with_scene_scale(physical,scene,true,0,None,None,false,&[],&[]),None);
        assert_eq!(capacity_with_scene_scale(physical,[4096,2048],true,0,None,Some(&post),true,&[],&[]),None);
    }
}
