# Trusted composable GLES shader hooks

[简体中文](../../Cns/docs/rsdk-native-glsl-hooks.md)

Android and HarmonyOS GLES3 can integrate explicitly declared, trusted project GLSL hooks with the resident E3DB rendering profile. This is an independent capability, `world3d.composableGlslHooks`; it requires `world3d.composable`, but not a higher numbered common rendering revision. Native GLES must report `worldComposableGlslHooksVersion() >= 1`. Metal does not compile GLSL and refuses the feature at both shared-game preflight and the native decoder. The reference browser admits it only on WebGL2.

## Prepare and use

```js
const shader = createCustomShader3D({
  key: 'wave',
  glslVertex: `vec3 customVertex(vec3 p, vec3 local, vec3 n, vec2 uv, vec4 color) {
    return p + vec3(uCustom[0].x * uv.y, 0.0, 0.0);
  }`
});
material.shader = shader;
const world = createPortableWorld3D(view, {
  composableWorld3D: true,
  residentGeometry: true,
  streamGeometry: true,
  composableGlslHooks: [{ shader, variants: [0, 2] }]
});
shader.uniforms[0] = 0.4;
```

Declare both capabilities in the shared game. List the exact GLSL hooks used by the title before first presentation; the first source-bearing frame compiles every declared variant and relevant shadow program. Variant 0 is ordinary/no extended lighting, 1 ordinary/LIT1, 2 rigid instances/no LIT1, 3 rigid instances/LIT1. The ordinary geometry variant also carries the existing optional skin palette. Omit `variants` to declare all four. Prepare the catalog during loading, not the first interactive change. A failed compile returns renderer status 5 (distinct from malformed data, stale residency and device loss), logging program ID, declared variant and failed compiler stage; no source text is emitted. A failed candidate does not install partial programs. There is no draw-time fallback to a newly linked hook.

`HKS1` contains dense immutable source IDs with fragment, normal and vertex source lengths and variant masks. `HKD1` contains sparse actual ordered draw IDs and sixteen finite float32 uniform values. `WFX1` owns both; earlier material, shadow and reflectors retain their own sections. A source ID cannot change during a device generation. Every full recovery restores exact captured uniform bytes and the original source catalog. Existing E3D8 legacy fragment-only registry and earlier E3DB packets remain unchanged.

The vertex hook runs after model, instance or bone transforms; directional shadow geometry uses the exact same deformation and uniform snapshot. The normal hook refines the Standard surface normal before lighting. Fragment output runs after emission and before fog/tone mapping, as in World3D WebGL2; `discard` is admitted only inside `customFragment`, never vertex/normal or helper code. The browser's depth-only path does not run the custom fragment/normal hooks, so fragment discard alone does not cut the shadow; Standard alpha-mask depth behavior is preserved. Normal and fragment hooks share a compilation unit, letting normal code reuse a helper defined in the fragment source. Standard and Unlit materials use the existing material/alpha modes; bounded hooked RGB radiance up to 16 is admitted (ordinary unhooked albedo stays in [0,1]).

Explicit limits: at most sixteen distinct source sets, thirty-two color variants, 8,192 ASCII bytes in each stage, sixteen finite uniforms, shared frame/auxiliary and geometry budgets. Preprocessor directives, graphics resources, external sampling/entry declarations and nonmatching stage signatures refuse. These structural checks are **not** a GLSL security sandbox; package only trusted project source. WGSL or Metal equivalents are not inferred or translated. Other unadmitted engine features remain refused independently.

## Evidence — November 30, 2026

```sh
node --test runtime-sdk/project/world3d-glsl-hooks.test.mjs runtime-sdk/project/world3d-reflection.test.mjs
cargo test --offline --locked --manifest-path runtime-sdk/native/Cargo.toml
```

Actual Windows RTX 5090 Laptop, ANGLE D3D11 GLES3: the original SnowTemple project's seven exact shader source sets (ground, flagstone, reeds, surface, FX, dot and spear dissolve) were privately extracted from their authored strings, attributed and compiled in all 28 declared color variants plus two vertex shadow variants. A deliberately invalid GLSL fragment passed structural validation, was rejected by the actual compiler with distinct status 5, and a valid source catalog then succeeded in the same context. This is compiler admission, not whole-game native gameplay parity; original shader source is not duplicated in this repository.

The self-authored three-state fixture changed 1,696 pixels when enabling fragment discard/green output, a cross-source normal helper and instance vertex displacement. Five coordinate probes verified the expected red/green/black and moved blue pixel values. Clearing the hooks and full recovery were byte-exact; uniform-only changes uploaded zero geometry or instance bytes. Four separate shadow states confirmed moving geometry by the shader uniform produced exactly the same frame as direct instance translation; restoration returned the baseline exactly without geometry/instance retransmission. Native resource retirement returned the stores to zero. Java transport and shared Rust validation passed; Android and OpenHarmony ARM64 cross-target checks passed. Actual Android/HarmonyOS mobile gameplay, thermal/power and Metal execution are not established by this desktop fixture.
