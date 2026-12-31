// SPDX-License-Identifier: Apache-2.0
import { jawPresets } from './jaw.mjs';
// Only the authored coordinates go into the save. Changing labels or adding
// another study cannot alter the face of an existing character.
const catalogue = [
  [
    'nose',
    '鼻形',
    ['nose', 'alar', 'tip'],
    ['鼻梁高低', '鼻翼宽窄', '鼻尖俯仰'],
    [
      ['秀直', 0.56, -0.59, -0.06],
      ['圆俏', -0.36, 0.17, 0.78],
      ['清峻', 0.86, -0.12, -0.55]
    ],
    [
      ['英挺', 0.8, -0.25, -0.16],
      ['宽厚', -0.12, 0.77, 0.15],
      ['鹰脊', 0.72, 0.12, -0.84]
    ]
  ],
  [
    'lips',
    '唇形',
    ['mouth', 'volume', 'corner', 'cupid'],
    ['嘴唇宽度', '唇厚', '嘴角', '唇峰'],
    [
      ['花瓣', -0.45, 0.63, 0.29, 0.71],
      ['弦月', 0.27, -0.33, 0.77, 0.09],
      ['小菱', -0.76, 0.04, -0.21, 0.87]
    ],
    [
      ['平直', 0.27, -0.29, -0.42, -0.38],
      ['厚实', 0.4, 0.81, -0.17, 0.13],
      ['含笑', -0.1, 0.26, 0.78, 0.32]
    ]
  ],
  [
    'brows',
    '眉形',
    ['browArc', 'browWeight', 'browTail'],
    ['眉峰', '眉厚', '眉尾高度'],
    [
      ['柳叶', 0.79, -0.51, -0.52],
      ['远山', -0.64, -0.18, 0.03],
      ['英眉', 0.05, 0.61, 0.79]
    ],
    [
      ['剑眉', -0.16, 0.55, 0.93],
      ['平锋', -0.73, 0.72, -0.43],
      ['疏朗', 0.67, -0.48, 0.24]
    ]
  ],
  [
    'ears',
    '耳形',
    ['earLength', 'earFlare', 'lobe'],
    ['耳廓长度', '贴耳至外展', '耳垂饱满度'],
    [
      ['小巧', -0.79, -0.4, -0.48],
      ['贴耳', 0.25, -0.77, 0.04],
      ['珠垂', 0.45, 0.21, 0.84]
    ],
    [
      ['长耳', 0.8, -0.14, 0.27],
      ['贴耳', -0.29, -0.8, -0.15],
      ['阔耳', 0.19, 0.81, 0.62]
    ]
  ]
];
export const featureKeys = Object.freeze(catalogue.flatMap((r) => r[2]));
const zero = (k) => Object.fromEntries(k.map((x) => [x, 0]));
export function featureSets(id) {
  if (!Number.isInteger(id) || id < 0 || id > 3) throw RangeError('face study');
  return catalogue
    .map(([key, title, keys, labels, f, m]) => ({
      key,
      title,
      dials: keys.map((key, i) => [key, labels[i]]),
      presets: [
        { name: '原型', values: zero(keys) },
        ...(id < 2 ? f : m).map(([name, ...v]) => ({ name, values: Object.fromEntries(keys.map((k, i) => [k, v[i]])) }))
      ]
    }))
    .concat([
      {
        key: 'jaw',
        title: '下颌',
        dials: [
          ['jaw', '下颌宽度'],
          ['chinWidth', '下巴宽窄'],
          ['chinLength', '下巴长短']
        ],
        presets: jawPresets(id)
      }
    ]);
}
export function withFeature(recipe, key, index) {
  const group = featureSets(recipe.id).find((g) => g.key === key);
  if (!group || !Number.isInteger(index) || !group.presets[index]) throw RangeError('feature');
  return { ...recipe, face: { ...recipe.face, ...group.presets[index].values } };
}
export function details(p, v) {
  const male = p.male;
  p.nose += v.nose * 2.1;
  p.bridge *= 1 + v.nose * 0.095;
  p.alaScale = 1 + v.alar * (male ? 0.145 : 0.122);
  p.tipLift = v.tip * (male ? 2.35 : 2.02);
  p.lip *= 1 + v.mouth * 0.089;
  p.full *= (1 + v.mouth * 0.063) * (1 + (male ? 0.185 : 0.204) * v.volume);
  p.cupid = v.cupid * (male ? 0.77 : 1.03);
  p.corner = v.corner * (male ? 1.64 : 1.87);
  p.brow *= 1 + v.browWeight * (male ? 0.29 : 0.325);
  p.browLift = v.browArc * (male ? 2.58 : 2.93);
  p.tailRise = v.browTail * (male ? 3.78 : 3.42);
  p.earSpan = 1 + v.earLength * (male ? 0.126 : 0.115);
  p.earStand = v.earFlare * (male ? 3.75 : 3.13);
  p.earPearl = v.lobe * (male ? 0.206 : 0.245);
}
