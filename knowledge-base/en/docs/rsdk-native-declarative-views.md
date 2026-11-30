# Native declarative views

English | [简体中文](../../Cns/docs/rsdk-native-declarative-views.md)

The RSDK can share a real authored UI description with Play, rather than emulating a DOM or rebuilding two game UI systems. The existing view planner, painting, bindings, semantic tree, focus, modal state and scroll controller have one host-independent owner. The browser retains its existing `game.show` and `@egret/engine/web/view` API, including the same function/object identities. The existing `@egret/engine/ui` runtime import-map entry provides a frozen grouped compatibility seam; raw ESM Play games do not need new import-map entries. The optional shared `@egret/engine/ui/view` and `/ui/view-session` entries keep the native host independent from BrowserPlay.

## Shared game use

Declare the capability explicitly; it requires the existing asset, input, UI and whole-run raster services plus an actual image decoder. The exporter reports its target source profile, while `openSharedGame` checks the actual host before setup.

```js
import { defineSharedGame, openSharedGame } from '@egret/native-game';

const definition = defineSharedGame({
  width: 720, height: 480,
  requires: ['ui', 'ui.text', 'ui.views', 'assets', 'input.touch'],
  create({ views }) {
    const count = { value: 0 };
    const market = views.show({ root: {
      type: 'panel', width: 300, height: 160, layout: 'column', scroll: 'vertical',
      children: [{ type: 'button', name: 'buy', width: 260, height: 42, text: '购买 Buy' }]
    } }, { state: count, bind: {
      buy: { text: s => '购买 Buy ' + s.value, tap: () => { count.value++; } }
    } });
    return { close() { market.close(); } };
  }
});
export const openGame = (host, options) => openSharedGame(definition, host, options);
```

The view supports the established declarative panel/text/button/toggle/bar/image vocabulary, dynamic bindings, named row replacement, scroll offset/focus, clipped hit and semantic bounds, and modal focus restitution. A shared view owns a contact beginning on its interactive subtree or active modal until that contact ends; other complete contacts still go to gameplay. Pointer gesture cancellation, pause, resize and scope disposal retain their existing ownership rules. The direct host also offers logical wheel/pad/key adapter methods and an optional editor factory; physical keyboard, gamepad, native editor and OS accessibility routing depend on the actual platform. Logical semantic objects are not spoken screen-reader output.

## Texture ownership, text and cancellation

Short labels use existing native packed immutable atlas pages. Hidden or fully clipped labels suspend raster ownership, not the semantic definition. Rich readonly paragraphs use the actual platform whole-run raster result, publish only captured sources and share the image page table. Single-family LTR requests and the bounded native paragraph provider are admitted; bidi/caret geometry and unrestricted fallback or font-set support remain separate contracts. Image requests use existing asset leases, declared relative paths, bounded chunk reads and host decoding. Superseded/closed nodes cannot attach late content. Browser decoding accepts the engine's structural cancellation signals, closes late-created ImageBitmap objects, and uses its own alphabetic ascent metric for drawing instead of Canvas em-box top.

When `ui.views` is opted into, project/HUD pages use slots 1–191, owned native-view images/paragraphs 192–223, and the existing text atlas 224–255. Images and paragraphs share the 24 MiB budget; text atlas packing keeps 16 active packed pages with staging capacity. World3D page tables must still use disjoint slots and one source identity per accepted table; conflicts refuse before publication. Old non-view projects retain their original 255-page namespace and behavior. View closure, page retirement and capture retry do not move gameplay to a later tick.

## Reproduction and actual evidence

The self-authored [native-market-views](https://github.com/cnedwin/Egret_rebuild/blob/main/runtime-sdk/examples/native-market-views/project.json) example uses no commercial-game assets. It contains 48 independent visible labels, a bilingual rich paragraph, icon, two-column scrollable market, buying, tabs and a modal inspector. Run the existing shared browser exporter:

```text
node runtime-sdk/examples/shared-game/prepare-browser.mjs --project runtime-sdk/examples/native-market-views --esbuild <pinned-esbuild-module> --out <new-directory>
```

Serve the new directory from a local HTTP server, choose `?backend=webgl2` or `?backend=webgpu`, and click Open. Follow Market → Buy → scroll → Gear → Next → Close → Close/Open. The same project declaration is accepted by the native exporters; follow the [native portable packaging guide](native-portable-project.md) for platform build/signing.

The retained earlier Fold7 Android 17 direct-host Release fixture (not the later public sample entry) reached all eight states with 49 dense labels, 77 market labels and 79 labels in the inspector. Initially three resident pages held text, paragraph and image; market cleared paragraph/image, inspector introduced four paragraphs, close released five pages (including the modal's own text page) and left eight. Context count advanced from one to two on background recovery, retaining purchase (price 6, buys 1), Gear, scroll and focus. The later signed public-sample APK uses the same EGR7 AAR and exact public project bytes. On Fold7 it independently completed the eight dense/market/purchase/scroll/Gear/inspector/modal-close/background-recovery states, with 49/77/79 labels, paragraph pages 4→0 on modal close and the same viewport hash after recovery. The first fresh-process reopen attempt did not complete because the ADB diagnostic call timed out; the batch's original failed status is preserved. The independently repeated reopen on the same installed APK passed: after 162 rendered frames, a new context had 49 dense labels, one text/paragraph/image page each, price 5, zero purchases and the Offers tab. This is process reopen, not in-process view recreation. The earlier HarmonyOS direct fixture built an unsigned HAP, not a physical-device acceptance.

The final public sample ran on Windows Edge 158.0.4370.45 using the RTX 5090 Laptop GPU (ANGLE D3D11 WebGL2 and Nvidia Blackwell WebGPU). All eight stages on each backend passed with injected gestures and zero page/console errors. Dense and reopened view each reported 49 labels and one text, paragraph and image page; inspector added four paragraph pages, returned them to zero on modal close and restored focus to Next, with the scroll offset retained. The first two failed browser attempts and subsequent top-glyph clipping counterexample are preserved; the final source fixes structural cancellation and aligns Canvas paint with measured ascent. The old 25-entry Play import map also imported the actual built modules in Chromium without either new UI alias. This is bounded functional/visual evidence, not a performance benchmark or full commercial-game acceptance. See the [source- and artifact-bound receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-declarative-views-20261130.json). Apple/Harmony physical input, platform accessibility, unrestricted text and long-run performance remain open.

## Confirmations and original UI source routes

Declare the independent `ui.confirm` capability with `ui.views` to call `await views.confirm(message, { yes, no, title, skin, noColor, initialFocus: 'no' })`. The default initial focus is `yes`; destructive game choices may explicitly focus `no`. Confirmation uses the same pure Play layout, the owning host's measured whole-run text and grapheme segmentation, its actual modal focus/scroll/input session, and a bounded FIFO of at most 32 questions. An invalid measurement refuses its own turn. Reflow keeps the previous dialog until the replacement is built, preserving focus and scroll where the new layout permits them. On game disposal, all pending questions resolve false and cannot attach later. An older capability profile refuses the operation. The native screen descriptor provides one view-to-logical-stage scale, not a second CSS/DP projection; confirmation converts it exactly once. The fixed logical native screen plan is not evidence of a physical touch-size guarantee. Direct native UI hosts opt in with `allowConfirm: true`.

The original source routes supplement the procedural example rather than replace it. At [PortedGamesEgret c278063a](https://github.com/cnedwin/PortedGamesEgret/tree/c278063ab478378f4cd9bcfd83439e41910195ec), eleven source modules were read and matched their Git blob identities. A private adapter used the actual Nezha market builder/business rules and the actual Peach inspector, unchanged county UI wrapper and original empty-lot builder/action slices, injecting host text measurement instead of DOM Canvas. No original game code or artwork is bundled here. In actual Windows RTX browser tests, both WebGL2 and WebGPU ran nine original market states per backend (67 labels, one atlas, lock/purchase, scroll 97 units, restock while retaining the locked offer, gear/details, next wave; pearls 120→101, labels 0, clean reopen). Both ran five Peach states per backend (112 labels/one atlas, scroll about 415.67 units and return, actual house construction action; coins 720→660, wood 200→188, one queued work, labels 0 and clean reopen). On the additional original Nezha sale route, both backends bought a second weapon (120→105 pearls), kept the original cancel-focused choice (70 labels including modal), canceled with unchanged state, then confirmed the original sale (one remaining weapon, 111 pearls, modal labels retired to 67) and reopened the game. Browser input was injected, not human. Separate trimmed-V8 Release APKs for the baseline market and inspector were built and signed; actual phone results, if captured, are recorded separately. No performance claim follows from this evidence. [Source-bound Windows/build receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-ui-windows-20261130.json). Original drag-and-drop, full occupied-plot architectural previews, full game scenarios and human/platform input remain outside the verified routes.
## Drag and drop

Declare `ui.dragAndDrop` together with `ui.views`. A native owner uses the existing routed PointerInput and owns exactly one source/contact. It accepts named view-part display nodes with authored hit areas. At drop time, the target must remain enabled, visible, in the active modal layer, within the stage and every transformed ancestor clip; the innermost accepting target wins. Releasing outside, cancelling, opening a conflicting modal, pausing, hiding/removing the source or closing the owning game retires the carry without dropping. Additional contacts cannot take or release its carry. The old browser `@egret/engine/web/gestures` function remains the same shared function reached through the existing root import. The public historical `DragAndDrop` contract remains unchanged; the native adapter adds its view policy, not a second pointer router.

```js
const drag = views.dragAndDrop();
const offSource = drag.source(market.get('item'), {
  data: () => selectedItem,
  ghost(item) {
    const sprite = views.sprite();
    views.text(item.name, { layer: sprite, size: 18, align: 'center' });
    return sprite;
  }
});
const offTarget = drag.target(market.get('slot'), {
  accepts: item => canMerge(item),
  drop: item => merge(item)
});
// When replacing the authored parts, remove their registrations; close retires the owner.
offSource(); offTarget(); drag.dispose();
```

The sprite is displayed above the UI without participating in hit testing. Native sprite/text helper roots own independent scopes; an adopted ghost detaches and stops raster activity on release/cancel. The owner retains one reusable helper: returning it again preserves object and text identity; returning a different helper or a borrowed display object retires the previous helper scope immediately. An abandoned freshly created helper is retired after reentrant cancellation. Borrowed external nodes are never disposed by the drag owner. A helper is bound to the adopting native owner, not shared by independent owners; callers wishing to own multiple alternating ghost nodes may provide their own externally owned display objects. The native host admits at most 16 active drag owners and 128 unretired helper roots (including loose game-created helpers), with 4096 source and target registrations per shared owner. An old/undeclared native profile refuses this API. This contract does not implement arbitrary DOM drag data, free-form scene targets or platform-native accessibility drag gestures.

The exact unmodified NezhaSea market UI at the previously pinned source revision (including its original drag registration, hover, ghost and merge rule) ran on the Windows Edge RTX WebGL2 and WebGPU backends: six states each, 67 base labels, genuine injected contact held with 68 labels and two matching rings, then release over the accepting slot produced one tier-2 ring (internal tier index 1), `merges=1`, pearls unchanged at 105; closing/reopening returned the seed to 120 pearls and one original ring. The final bundle was byte-identical after the type-only compatibility refinement. Screenshots were visually checked. See the [sanitized original-route receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-dnd-windows-20261130.json). This supplements the prior bounded sale/inspector evidence; physical mobile and full-game qualification are not implied.

The preceding six-state receipt is retained for the earlier reviewed candidate; the final lifetime correction uses a distinct [eight-state hardware receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-dnd-reuse-windows-20261130.json). Both real backends repeat the actual original cached ghost: first carry, cancellation with two untouched rings, second carry reusing the same label (68 total), and a tier-2 merge. The original market module remains byte-identical to its pinned Git blob. In deterministic behavior tests, 40 fresh helper drags retire each prior helper, then a cached helper survives repeat and cancellation, a reentrant orphan retires, a borrowed external object survives owner closure, and a target removed during acceptance cannot drop. Closure returns labels and resident pages to zero. Browser input remains injected; this is no physical mobile qualification.

## Original mobile routes

The later independent [physical Fold7 receipt](https://github.com/cnedwin/Egret_rebuild/blob/main/verification/devices/rsdk-native-original-ui-fold7-20261130.json) uses the exact source-derived Nezha market and Peach empty-plot inspector from PortedGamesEgret `c278063ab478378f4cd9bcfd83439e41910195ec`. The first trimmed Android builds rejected a Unicode property regex before any game frame; those failures remain in the receipt. With the [build-only Unicode preparation](rsdk-trimmed-unicode.md), the signed Release builds used the same native AAR as before and the original UI modules remained byte-identical. The generated scripts contained 33 regex literals each and no remaining Unicode property escape literals.

The Nezha route, running on actual native GLES3 and trimmed V8 rather than WebView, passed 15 captured states with injected touches: 67 baseline labels, purchase (120→105 pearls), genuine two-slot merge (one merge, 105 pearls), sale confirmation cancel and confirm (105→111 pearls) and process reopen (120 pearls). The post-merge and open-confirmation background recovery each advanced the rendering context and retained an exact captured surface hash; fresh reopen matched its initial market hash. The Peach route passed five states: 107 labels at open, scroll offset 415.744, return to the original house, original placement rule (720→660 coins, 200→188 wood, one change), zero labels and resident pages after placement, and fresh process reopen matching the returned inspector surface. Its 107 native labels versus 112 browser labels reflect differing font/layout rasterization, not a cross-platform pixel-equality claim. Captures were reviewed visually. These routes do not qualify full games or occupied-building artwork, OS accessibility, or human touch; physical Android checks do not qualify iOS/HarmonyOS. Nezha recorded complete controller cleanup; Peach's app assertions passed, but its controller close initially timed out; a subsequent independent readback confirmed the phone awake/unlocked, launcher restored and lease released without replaying the UI route.
