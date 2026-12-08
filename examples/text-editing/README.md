# Native editing in managed UI

English | [简体中文](README.zh-CN.md)

After pnpm setup:dev, run node examples/text-editing/serve.mjs and open the printed loopback URL. The server builds an immutable font manifest from the existing bundled Noto resources; source bytes/licenses stay unchanged. Choose WebGL2 or WebGPU through the page links.

Activate name or description to use a real input/textarea over the shared-rendered UI. Enter finishes the name and inserts a newline in the description; Tab/Shift+Tab follow existing row focus. Cancel discards provisional composition while retaining ordinary committed edits. Width, density, scroll and paired-font replacement reuse existing UI, paragraph, Scope and asset ownership. The native element returns to the readonly paragraph only after a matching publication. No new touch implementation is included.

Use the [SDK contract](../../knowledge-base/en/docs/native-text-editing.md) for integration: prepare/commit UI, sync native placement and schedule the existing capture path from onChange/onInvalidate. The default bundled fonts cover selected Latin/Arabic/CJK text, not all emoji. Missing-glyph publication keeps native text visible; supply a qualified font or explicitly change the source. The native/readonly engines can wrap differently.

Run node examples/text-editing/verify-browser.mjs <playwright-root> <new-output-directory-outside-checkout> with installed Playwright 1.62.1 or newer within 1.x and default Edge. It performs one finite WebGL2/WebGPU batch, saves actual source identities/screenshots/results, and retains original failures. [Recorded summary](verification-summary.json). Controlled composition/paste events are not physical IME/system clipboard evidence. Real IME, phones, accessibility, other hosts and performance remain separate requirements. The page's diagnostic state contains only local example data; product hosts must not persist personal text in logs.

Default preview fits the scene CSS width and caps startup DPR at 3. Add preset=verification to retain the fixed 800×480, ratio/density-1 fixture. True width changes end editing and replace only a separately scoped view; keyboard-only height changes keep the native session. Models, fonts and the visible stable-row anchor survive width changes. Reopen after an actual DPR change. The collector selects the fixed preset explicitly and also checks responsive behavior. See [Android native-input observations and limits](../../knowledge-base/en/docs/android-native-text-editing.md); the broader qualification requirements above remain open.

## Popup and modal flow

Append layers=1 to the existing URL to use profile details, a draft rename dialog and return to the list. Save changes the original name; Cancel leaves it intact. The same UI, fonts/cache and input channels are used. Overlay logical focus does not force a native keyboard; activate the dialog field explicitly. Default/fixed verification retains its separate profile. See the [layer contract](../../knowledge-base/en/docs/ui-layers.md) and [scoped summary](layer-verification-summary.json).

The current Android follow-up includes actual Samsung software-key composition, OS rotation and background/return. Rebuilding a view settles preedit before saving it; programmatic fallback focus keeps the native keyboard closed. These finite observations do not qualify all IMEs/devices.

## Editing a 50,000-row catalogue

Append `catalog=1` to the URL printed by `node examples/text-editing/serve.mjs`. The catalogue opens near its middle; click the name or description to edit it. **Reading theme** increases the type size and line height. **Replace fonts** swaps the bundled Noto Latin and CJK faces. The active field, row hit area and accessibility nodes all follow the list's committed layout.

To reproduce the desktop check, run the following from the repository root after setup. Use a new output directory outside the checkout.

```sh
node examples/text-editing/verify-catalog.mjs <playwright-root> <new-output-directory>
```

Windows Edge 158 produced the same geometry on WebGL2 and WebGPU. Changing the theme grew the single-line row from 48 to 62 logical units. Changing only the font rewrapped the same multiline value from three to four lines and grew its row from 154 to 200. Both retained the scroll anchor `note-24999` at offset 7 and the selection. The test compares the native input and ARIA bounds against the committed row, holds a real font request to test cancellation and HTTP failure, starts a controlled composition during a download, and closes the example with a request pending. The output includes the JSON observations and a screenshot per backend. The 5–8 visible rows created at most 11 resident row shells across the sampled states. This run measures geometry and ownership; it gives no per-edit CPU or frame-time bound. Controlled composition covers event ordering. Human IME and assistive-technology observations have separate records. [Recorded results](catalog-verification-summary.json)
