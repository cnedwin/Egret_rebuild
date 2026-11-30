# RSDK built-in native Water3D

English | [简体中文](../../Cns/docs/rsdk-native-composable-water.md)

The optional E3DB WAT1 profile carries the engine-authored `Water3D` material, not arbitrary transmission hooks. Require `world3d.composableWater` (compositor revision 19) along with the composable path; the source profile must be negotiated against the actual native host. Reflection, lighting, fog, environment and post-processing are separately negotiated.

```js
const water = new Water3D({width:32,depth:24,segments:64,
  color:0x3f9fb8,deepColor:0x1f5f7a,amplitude:.06,wavelength:7,clarity:.7,
  reflectionSize:512});
water.reflection.interval = 3;
scene.addChild(water);
const world = createPortableWorld3D(() => ({
  scene,camera,reflection:{mirror:water.reflection,plane:[0,1,0,0],hidden:[water]}
}), {composableWorld3D:true,residentGeometry:true,streamGeometry:true,
  composableReflection:true,composableWater:true});
```

WAT1 explicitly carries the 160-byte camera, inherited mirror-tone and opaque-prefix descriptor and up to eight 104-byte rows of actual built-in water parameters. Material admission checks the exact Egret-authored shader sources and uniform shape, not just a shader key. A row is a rigid, indexed, double-sided, opacity-one standard water surface, with no skin, instance group, cast-shadow policy or arbitrary material maps. Generic scene-sampling custom shaders, other transmission/softness materials, billboard/custom-hook opaque depth differences and self-sampling mirrors are refused, not silently changed. The legacy profiles retain their previous wire format and behavior.

The engine keeps the authored transparent-list sorting even though built-in Water3D outputs opaque alpha and writes depth. After opaque drawing (including a supported background) and before the entire late list, GLES copies the opaque color and depth once into independent matching-format textures. Water samples those immutable planes, not a live writable target or earlier ordinary transparent draws. The shader uses the original wave displacement, normal, Fresnel/specular, Beer-Lambert attenuation, depth-derived shoreline foam and underwater caustic formulas. That opaque-depth snapshot is admitted only for equivalent depth-producing draws. The ordinary alpha/additive state resumes for the subsequent late draw; geometry and draw ordering do not move across the snapshot.

The auxiliary color/depth charge is 8 bytes per scene pixel (sRGB8 + depth24 logical allocation) or 12 bytes for scene-linear RGBA16F HDR. It shares the existing 64 MiB target budget; incompatible dimensions, excessive targets and unsupported materials fail rather than reduce quality. The copy is a GPU blit with no CPU pixel readback. It is owner-local, resized with the scene target and retired on closure or no-water use. Recovery uses the complete original captured scene. REF1 remains wire-compatible: WAT1 carries the actual mirror's inherited ACES/Reinhard or explicit no-tone policy and exposure, included in the mirror reuse key. A tone change invalidates reuse; interval-based steady mirror reuse remains valid.

### Evidence and boundaries

The independent 144×96 procedural fixture follows the pinned Rally lake's material parameters and uses self-authored geometry without shipping any original game asset. Windows RTX 5090 Laptop / ANGLE D3D11 GLES3 hardware rendered 13 states and five fresh-context recoveries byte-identically. A steady reused mirror changed zero pixels; animated water changed 4,132 of 13,824 pixels; hidden earlier transparent color changed zero while an opaque-color replacement changed 5,599. Front transparency, mirror tone change, HDR and clearing also changed pixels as expected. The initial private fixture generated invalid recovery ancestry and then used the wrong geometry dimensions; those failures were retained and fixed in the fixture, not relabeled as renderer passes. The actual result is [recorded here](../../../verification/devices/rsdk-native-water-gles-20261130.json).

This result proves the admitted GLES shader, copied resource boundary and recovery, not the full Rally game, browser-native exact-color parity, sustained power or Apple physical-device support. The Metal implementation and actual platform runs have separate source/host/build/physical records. Neither the source profile nor a commercial unsigned HAP implies physical acceptance.
