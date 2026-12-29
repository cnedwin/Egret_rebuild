// Fonts that are files of the game. What is written in one is measured and drawn once, and not again when its font comes
// late, so a font is loaded before a view that uses it is made:
//
//   await loadFaces(['title'], name => wing.asset(name));
//   label(ui, { in: box, text: 'Level 1', fontFamily: 'title' });
import { readFile } from './files.ts';

const coming = new Map<string, Promise<void>>();

async function load(name: string, url: string | null | undefined): Promise<void> {
  if (!url) throw new Error(`The font ${name} has no file.`);
  // A mini game has no such thing.
  if (typeof FontFace === 'undefined') throw new Error(`The font ${name} cannot be loaded here.`);
  document.fonts.add(await new FontFace(name, await readFile(url, 'arrayBuffer')).load());
}

/**
 * Loads each font once, by the name of its slot, and `urlOf` tells where that is. One that cannot be had is told, and the
 * words that ask for it are in a font of the system.
 */
export async function loadFaces(
  names: readonly string[],
  urlOf: (name: string) => string | null | undefined
): Promise<void> {
  await Promise.all(
    names.map(name => {
      const one =
        coming.get(name) ??
        load(name, urlOf(name)).catch(error => {
          // The next one who asks tries again.
          coming.delete(name);
          console.error(error);
        });
      coming.set(name, one);
      return one;
    })
  );
}
