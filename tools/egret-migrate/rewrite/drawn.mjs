// SPDX-License-Identifier: Apache-2.0
/**
 * Pictures that a game cuts or draws by itself while it runs. Skins, sources and tables name them, but no resource list
 * holds them: only the asset adapter of the game knows them. The running original is therefore asked for every name that
 * may be one, and a rewrite gets them as files.
 */

/** The words in quotes in sources and data that may name a picture and that no list knows. */
export function namesToAsk(texts, known, most = 20000) {
  const names = new Set();
  for (const text of texts)
    for (const [, , body] of text.matchAll(/(["'`])((?:(?!\1)[^\\\n]){2,200})\1/g))
      for (const word of body.split(/[^\w-]+/)) {
        if (names.size >= most) return [...names];
        if (/^[A-Za-z][\w-]{1,47}$/.test(word) && !known(word)) names.add(word);
      }
  return [...names];
}

/**
 * Runs in the page of the original. Asks the asset adapter of the game for the names and gives back, as PNG, what it has
 * at once: a picture that it would have to load is in a list, or nowhere. Where a name is found, or ends as if a number
 * were to follow, the others of its row are asked for too: `hat_b` and `hat_c` beside `hat_a`.
 */
export function drawnPictures(names) {
  const { egret, RES } = window,
    player = document.querySelector('.egret-player')?.['egret-player'],
    stage = player?.stage ?? player?.player?.stage,
    adapter = egret?.getImplementation?.('eui.IAssetAdapter') ?? stage?.getImplementation?.('eui.IAssetAdapter');
  if (!adapter?.getAsset || !RES) return [];
  const found = new Map(),
    asked = new Set(),
    held = ['getResAsync', 'getResByUrl'].map(key => [key, RES[key]]);
  const ask = name => {
    if (asked.has(name) || found.size >= 1000) return;
    asked.add(name);
    let picture;
    try {
      if (!RES.hasRes?.(name)) adapter.getAsset(name, content => (picture = content), null);
    } catch {
      // The adapter is code of the game, and was not made for such names.
    }
    if (picture instanceof egret.Texture && picture.textureWidth > 0 && picture.textureHeight > 0)
      found.set(name, picture);
  };
  const row = name => {
    const [, stem, last = ''] =
      /^(.*?[_-])$/.exec(name) ?? /^(.*?)(\d{1,3})$/.exec(name) ?? /^(.*[_-])([a-z])$/i.exec(name) ?? [];
    if (stem === undefined) return;
    if (!/[a-z]/i.test(last))
      for (let i = 0; i < 100; i++)
        for (const number of new Set([String(i), String(i).padStart(last.length, '0')])) ask(stem + number);
    if (!/\d/.test(last))
      for (const letter of 'abcdefghijklmnopqrstuvwxyz')
        ask(stem + (/[A-Z]/.test(last) ? letter.toUpperCase() : letter));
  };
  const pictures = [];
  try {
    // Nothing is loaded for a word that only may be a name.
    for (const [key] of held) RES[key] = () => Promise.resolve();
    for (const name of names) ask(name);
    for (const name of [...names.filter(name => /[_-]$/.test(name)), ...found.keys()]) row(name);
    for (const [name, picture] of found) {
      const width = picture.textureWidth,
        height = picture.textureHeight;
      try {
        const address = picture.toDataURL('image/png', new egret.Rectangle(0, 0, width, height));
        if (address?.startsWith('data:image/png'))
          pictures.push({ name, width, height, png: address.slice(address.indexOf(',') + 1) });
      } catch {
        // A picture of another site cannot be read.
      }
    }
  } finally {
    for (const [key, value] of held) RES[key] = value;
  }
  return pictures;
}
