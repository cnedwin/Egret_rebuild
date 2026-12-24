# Native World3D pages and packed UI host primitives

English | [简体中文](../../Cns/docs/rsdk-native-ui-host.md)

These opt-in RSDK source modules supply native building blocks for reusing real scene, display and UI code. They do not emulate a browser canvas, import BrowserGame, substitute a game scene, or create another GPU renderer.

## Scene source ownership

Import createNativeWorldPageRegistry from @egret/native-world-pages. Call capture(scene) at the established immutable frame boundary. The registry traverses real Mesh3D material bindings, including instances, collects the base-color/emissive and normal/metallic-roughness/occlusion Texture3D sources and assigns stable slots to live CPU pixel identities. The same RGBA source can require both color and data GPU views; this still has one CPU page. A changed texture revision revalidates and snapshots its pixels, while an unchanged table returns the identical frozen page array. Old snapshot pixel bytes remain immutable for retry until retirement of the owning registry.

Defaults reserve slots 1 through 191 and 48 MiB; configure a disjoint range if needed. Source dimensions are limited to 4,096 per edge and each page to 16 MiB. A complete candidate exceeding the page/byte bound or containing an opaque/nonconforming source fails before registry state changes. The portable scene retains existing ownership of actual native upload, device recovery and draw admission; the registry also publishes bounded raw cube face pages for [opt-in environment IBL](rsdk-native-composable-ibl.md); the renderer retains the actual cubemap admission. Unsupported samplers, custom shaders, reflection targets, terrain maps and other unsupported features do not become admitted merely through page publication. Capture at the same game tick as the HUD and keep the captured scene/table until a refused frame is settled.

## Native overlay pieces

Import createNativeUiHost from @egret/native-ui-host. Supply an existing real Engine, a portable host (whole-run raster, package reads, and image decoder), and a logical screen plan obtained from the application host.

    const ui = createNativeUiHost({engine, host, screen});
    const {game} = ui;
    const label = await game.createAtlasLabel({text:'开始 Start',
      fontFamily:'sans-serif',fontSize:20,fontWeight:600,color:0xffcc88});
    await label.ready;
    game.stage.addChild(label.display);
    const icon = await game.loadTexture('assets/icon.png');

Original UI components can use game.engine, scope, stage, frame, screen, onScreenChange, pointer, keyboard, semantics, createAtlasLabel and loadTexture. Explicit logical contact delivery uses ui.input; viewport revisions cancel old contacts before relayout. dispatchKey supplies the actual core keyboard path when corresponding physical host input is available. In native touch-only contexts no mouse, hover, physical keyboard or OS accessibility is claimed. The semantic tree is genuine engine semantics, not an assertion that native platform assistive technology has projected/read it. The application owns focus, platform safe area, viewport negotiation, fullscreen, startup/reopen and render loop. ui.capture creates an ordinary shared transparent HUD frame, not a completed World3D host.

Native image paths are manifest-relative and chunk reads own cancellation and limits. Images occupy slots 192–223 by default, with a 24 MiB image bound. Leases share source identity and retire pages on last release. The label atlas defaults to slots 224–255 and at most 16 active packed pages, with the remaining staging slots reserved for atomic compaction; 512 label objects, 16 MiB of label pixels and 24 MiB of packed pages are bounded explicitly. Lines longer than a page is wide share pages as wide as the longest of them. When a batch of labels finds no room, its halves are tried in turn, so only the labels that do not fit are refused. The outer portable scene still enforces its existing aggregate page and total byte limits; the local budgets are not additive permission to exceed those limits.

Import createNativeAtlasLabels directly from @egret/native-atlas-labels when creating the overlay separately. It uses the engine's real TextRasterCache explicit-line plan and platform whole-run measurement/drawing, including font style/weight, fill, stroke, logical bounds and density. Prepared labels are packed into shared immutable image pages and use real cropped Bitmaps and engine texture leases; the old page/label remains until replacements are ready. Closing/hiding the owning Scope retires label ownership, and obsolete async revisions cannot return stale content. Compaction stages a new set before switching. Explicit non-LTR base direction is not yet admitted by this native explicit-line adapter; complete paragraph/IME/accessibility contracts are separate.

## Qualification boundary

Local Node regressions use real engine projection, asset lifetimes, input controls, semantic trees, Texture3D and draw capture with self-authored images and a deterministic whole-run raster service. The 64 multilingual styled/outlined simultaneous-label fixture packs labels into shared pages, including update, compaction, hidden ownership, stale revision and disposal. This measures the packing and engine behavior, not physical font appearance or native GPU timing.

A private read-only CPU check additionally executes the original game scenery/prop-map construction with real existing assets, using the same current engine API. Low/mid/high produce three stable texture pages (one color and two data views) at 1,179,648 / 4,718,592 / 4,718,592 bytes. These are only original prop maps and stock body fallback CPU construction, not full GLB, GPU, UI or gameplay acceptance. No original game asset/source is redistributed. No phone was used or final game APK generated.

Final local validation passed 24 relevant Node regressions and the new source-kit TypeScript declarations. All three portable source exporters assembled the self-authored UI fixture with the new module aliases. These are source preparation results, not signed builds or device validation.

The opt-in [native declarative views](rsdk-native-declarative-views.md) adapter reuses these primitives to render Play view descriptions through the same resource owner; physical and browser results remain separate.
