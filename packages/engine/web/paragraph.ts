/** Explicit host-injected CPU paragraph adapter; importing performs no I/O. */
export { createCanvasKitParagraphProvider } from './paragraph/CanvasKitParagraphProvider.js';
export type {
  CanvasKitParagraphModule,
  CanvasKitParagraphFont,
  CanvasKitParagraphProvider,
  CanvasKitParagraphProviderOptions
} from './paragraph/CanvasKitParagraphProvider.js';

export { createCanvasKitFontSetProvider } from './paragraph/CanvasKitFontSetProvider.js';
export type {
  CanvasKitFontSetProvider,
  CanvasKitFontSetProviderOptions,
  ParagraphFontSet
} from './paragraph/CanvasKitFontSetProvider.js';

export { createCanvasParagraphProvider } from './paragraph/CanvasParagraphProvider.js';
export type {
  CanvasParagraphCanvas,
  CanvasParagraphContext,
  CanvasParagraphProvider,
  CanvasParagraphProviderOptions
} from './paragraph/CanvasParagraphProvider.js';

export { chooseParagraphProvider } from './paragraph/ParagraphProviderChoice.js';
export type {
  ParagraphBackend,
  ParagraphBackendReason,
  ParagraphDevice,
  ParagraphProviderChoice,
  ParagraphProviderChoiceOptions
} from './paragraph/ParagraphProviderChoice.js';
