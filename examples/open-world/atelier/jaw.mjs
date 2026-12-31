// SPDX-License-Identifier: Apache-2.0
// Spatial deformation in the lower face's own continuous coordinate chart.
// Every motion target samples the same angular/ring weights. There is no
// wedge cut between the ramus, chin and submental rows.
export const jawDials = {
  jaw: '下颌整体宽度',
  gonionWidth: '下颌角宽窄',
  gonionHeight: '下颌角高低',
  jawLine: '下颌线转折',
  chinWidth: '下巴宽窄',
  chinLength: '下巴长短',
  chinDepth: '下巴前后'
};
export const moreJawKeys = Object.keys(jawDials).filter((k) => !['jaw', 'chinWidth'].includes(k));
export function jawPresets(id) {
  const cast =
    id < 2
      ? [
          ['鹅蛋', -0.12, -0.21, 0.29, -0.49, 0.15, 0.02, 0.14],
          ['清秀', -0.34, -0.34, 0.37, 0.16, -0.26, 0.29, 0.03],
          ['明丽', 0.11, 0.25, -0.22, 0.42, 0.32, -0.24, 0.24]
        ]
      : [
          ['儒雅', -0.21, -0.24, 0.26, -0.24, -0.1, 0.14, 0.13],
          ['方正', 0.3, 0.62, -0.41, 0.39, 0.48, -0.11, 0.14],
          ['凌厉', -0.11, 0.14, 0.29, 0.69, -0.23, 0.22, 0.41]
        ];
  return [['原型', 0, 0, 0, 0, 0, 0, 0], ...cast].map(([name, ...values]) => ({
    name,
    values: Object.fromEntries(Object.keys(jawDials).map((k, i) => [k, values[i]]))
  }));
}
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const gauss = (x, w) => Math.exp(-((x / w) ** 2));
export function fitMandible(strip, p, angle) {
  const v = p.mandible;
  if (!v) return;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  if (c <= -0.23) return;
  const ramus = gauss(c - 0.33, 0.39) * smooth((c + 0.23) / 0.52);
  const point = smooth((c - 0.52) / 0.48);
  const edge = gauss(c - 0.71, 0.29);
  // Rows are ordered from neck to mouth. Fall off to zero BEFORE either
  // boundary. Vertical movement of the chin doesn't change the lip closure.
  for (let i = 0; i < strip.length; i++) {
    const j = strip.length - 1 - i;
    if (j <= 0 || j >= 51) continue;
    const h = smooth(j / 25) * smooth((51 - j) / 20);
    const corner = smooth(j / 26) * smooth((46 - j) / 14);
    const crease = gauss(j - 26, 7.5) * smooth(j / 13);
    const q = strip[i];
    q[0] +=
      s * ((p.male ? 4.6 : 3.72) * ramus * corner * v.gonionWidth + (1.66 * ramus - 0.97 * edge) * crease * v.jawLine);
    q[1] +=
      (p.male ? 3.94 : 3.41) * ramus * corner * v.gonionHeight -
      (p.male ? 4.36 : 3.96) * point * h * v.chinLength +
      1.64 * edge * h * v.jawLine;
    q[2] += (p.male ? 4.06 : 3.8) * point * h * v.chinDepth - 0.66 * edge * crease * v.jawLine;
  }
}
