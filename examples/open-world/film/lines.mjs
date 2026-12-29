// SPDX-License-Identifier: Apache-2.0
// What the two people of the film say: each syllable in pinyin with its times, from which the voices are made in code.

/** `from` says how the mouth is made: from the sound of the line, or from this table of times. */
export const LINES = {
  arrived: {
    pitch: 208,
    size: 1.15,
    from: 'sound',
    syllables: [
      [0.12, 0.34, 'ni3'],
      [0.34, 0.62, 'zhong1'],
      [0.62, 0.86, 'yu2'],
      [0.86, 1.18, 'lai2'],
      [1.18, 1.44, 'le']
    ]
  },
  rain: {
    pitch: 122,
    size: 1,
    from: 'times',
    syllables: [
      [0.1, 0.32, 'lu4'],
      [0.32, 0.6, 'shang4'],
      [0.6, 0.82, 'xia4'],
      [0.82, 0.96, 'le'],
      [0.96, 1.16, 'yi1'],
      [1.16, 1.42, 'zheng3'],
      [1.42, 1.72, 'ye4'],
      [1.72, 1.86, 'de'],
      [1.86, 2.3, 'yu3']
    ]
  },
  inside: {
    pitch: 214,
    size: 1.15,
    from: 'sound',
    syllables: [
      [0.1, 0.34, 'jin4'],
      [0.34, 0.6, 'lai2'],
      [0.6, 0.88, 'ba'],
      [1.14, 1.42, 'deng1'],
      [1.42, 1.64, 'hai2'],
      [1.64, 1.94, 'liang4'],
      [1.94, 2.2, 'zhe']
    ]
  }
};

// First two formants of the vowels of Mandarin as a man says them, near enough for a mouth to follow.
const VOWELS = { a: [780, 1180], o: [500, 850], e: [480, 1180], i: [300, 2250], u: [350, 750], ü: [300, 1950] };

/** Segments for `synthesize`: hums for m and n, hisses for s, sh, x and z, and the vowels after them. */
export function segmentsOf({ syllables, size }) {
  const out = [];
  let at = 0;
  for (const [start, end, spelling] of syllables) {
    if (start > at) out.push({ seconds: start - at });
    const [, first, last] = /^(zh|ch|sh|[^aeiouü]*)(.*?)[0-5]?$/.exec(spelling),
      hiss = /^(zh|ch|sh|[szcxjq])$/.test(first) ? 0.06 : 0,
      closed = /^[mbp]$/.test(first) ? 0.07 : 0;
    if (hiss) out.push({ seconds: hiss, hiss: true });
    if (closed) out.push({ seconds: closed, formants: [250 * size, 1050 * size], widths: [90, 400, 400], gain: 0.3 });
    const written = /^(yu|[jqxy]u)/.test(spelling) ? last.replace('u', 'ü') : last,
      vowels = [...written.replace(/ng?$/, '')].filter(letter => VOWELS[letter]);
    for (const vowel of vowels)
      out.push({
        seconds: (end - start - hiss - closed) / vowels.length,
        formants: VOWELS[vowel].map(value => value * size)
      });
    at = end;
  }
  out.push({ seconds: 0.2 });
  return out;
}
