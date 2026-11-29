// SPDX-License-Identifier: Apache-2.0
export { createBrowserTextEditor } from './text/BrowserTextEditor.js';
export type {
  BrowserTextEditor,
  BrowserTextEditorOptions,
  BrowserTextEditorSnapshot
} from './text/BrowserTextEditor.js';
export { createBrowserEditorFontProvider } from './paragraph/editorFonts.js';
export type {
  BrowserEditorFontProvider,
  BrowserEditorFontProviderOptions,
  BrowserEditorFontSet,
  EditorParagraphFontLoader
} from './paragraph/editorFonts.js';
