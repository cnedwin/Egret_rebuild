# Automatic distant levels for static GLB models

English | [简体中文](../../Cns/docs/world3d-offline-lod.md)

A prop can fill the screen in one shot and cover a few pixels in the next. Wing preview, single-page HTML export and the RSDK portable model builder can now prepare a smaller triangle list for the second shot. Keep using the same model slots and build commands. The original GLB, credits and license stay in place. Games do no mesh simplification at runtime.

## Which models qualify

The builder considers a local GLB 2.0 up to 2 MiB with one scene, one mesh node and one indexed triangle primitive. It expects 2,048–32,768 triangles, up to 16,384 vertices, tightly packed float positions and normals, optional float UV0, and 16-bit or 32-bit indices. The material can use an embedded PNG or JPEG for its base color with the default sampler. Existing image decoding requirements still apply.

The mesh must be static, connected, opaque and single-sided. Authored levels, extra metadata, transforms, animation, skinning, morph targets, custom shading, cutouts, extra material maps, sharp edges and thin shapes can all keep a model at full detail. General [World3D loading and authored levels](world3d.md) work as before.

## When the builder accepts a level

The builder tries one candidate with `simplifyGeometry3D`, targeting 40% of the triangles. It requires at least 50% savings and limits the simplifier's error to 0.2% of the longest bounding-box span. The new indices refer to the original vertex attributes. All directed open edges, including split UV seams, must survive. The index bytes plus 512 bytes of allowance must fit within 18% of the input size.

The builder also samples both meshes in four 64 × 64 views, along three axes and a diagonal. Each view needs at least 500 covered pixels in the union. Coverage disagreement may reach 1% of the union, depth error 3% of the longest span and normal-vector difference 0.1. For textured meshes, UV differences must average at most 0.001 per view and peak at most 0.02. These checks sample a limited set of views. Fine texture detail or an unusual camera angle may still show a difference.

A process keeps up to 24 results keyed by the SHA-256 of the original bytes, recipe version, simplification settings and target format. Missing support, preparation failure or a failed comparison leaves the ordinary model path in charge. Invalid source assets still go through normal validation.

## Playback and compatibility

- Wing prepares up to six candidates per page with a 512 KiB limit on extra level data. It keeps the original URL or inline GLB and checks the loaded vertex and index data with SHA-256. Where Web Crypto is unavailable, such as some offline and local-network phone previews, Wing uses the same byte hash as Egret’s atlas builder. A mismatched digest always keeps the original mesh. A compatible `Lod3D` on a displayed copy uses a 5% screen-height threshold with the engine's normal hysteresis and detail policy. Copies share the original material and one additional index buffer. Registering `onTap` on the slot's stand-in keeps or restores its original mesh. Engines without screen-based level selection display the original mesh.
- RSDK adds an optional `ELD1` chunk only within the existing 8 MiB model limit. The checksum detects accidental damage. Compatible composable frames with resident geometry can select the smaller batch at 4.75% projected height and return above 5.25%. The public scene and picking still use the source mesh. Older profiles, native reflection, explicit shadows, shared draws and edited geometry retain the original. The batch still carries vertex data, so triangle savings do not translate directly to memory or frame-time savings.

## Reproduce the checks

After building the SDK and installing Wing's development dependencies, run the following command.

```sh
node --test Wing/tests/model-lod.test.mjs runtime-sdk/project/portable-model-lod.test.mjs
```

A generated two-color textured sphere in the tests went from 9,600 to 3,840 triangles. In a local Edge 159 WebGL2 run at 960 × 540, the Wing preview and exported page matched at each distance. Compared with the same page without the extra indices, the near image was identical and 14 far pixels changed by at most 2 out of 255 per channel. The extra inline data cost 31,154 bytes. The first preview build took 106 ms and the cached build 1.2 ms. The near model appeared after 269 ms in preview and 148 ms in the exported page. These single observations describe this fixture and environment only.
