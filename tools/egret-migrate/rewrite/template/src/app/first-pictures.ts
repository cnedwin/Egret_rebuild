// Upload only pages that the first screen can use. An unsuccessful hint leaves the normal draw in charge.
import type { PlayGame, SkinUi } from '@egret/2d';

/** One request at a time: stop on the first refusal, without evicting pages or loading another resource group. */
export async function prepareFirstPictures(game: PlayGame, ui: SkinUi, names: readonly string[]): Promise<void> {
  if (typeof game.browser.prepareTextures !== 'function') return;
  const pages = new Set<object>();
  try {
    for (const name of names) {
      const art = ui.pictures.art(name);
      if (!art) continue;
      const page = art.value.compressedImageData ?? art.value.imageData;
      if (pages.has(page)) continue;
      pages.add(page);
      // A loading screen should not wait for an entire gallery, even if the first skin is very busy.
      if (!(await game.browser.prepareTextures([art])) || pages.size === 4) return;
    }
  } catch {
    // A lost context or a released lease ends preparation. The renderer handles recovery when the screen draws.
  }
}
