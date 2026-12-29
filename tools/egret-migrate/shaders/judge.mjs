// SPDX-License-Identifier: Apache-2.0
/**
 * Holds a shader of the new game against the one of the original, dot by dot. Both draw the same picture with the same
 * numbers at the same moments, so nothing needs to be forgiven for the time at which it was taken. A picture that stands
 * still in place of a shader that moves does not pass, and neither does one that shows nothing of the effect.
 */

/** Two dots are alike up to so many of 255 steps: what rounding and another way of blending may do. */
export const ALIKE = 6;
/** A share of the dots, in hundredths, up to which two pictures count as the same, and as close. */
const SAME = 0.3,
  CLOSE = 2,
  /** Less than this share of dots changed is no change that a player sees. */
  STIR = 0.05;
export const LEAST_MOMENTS = 3;
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|warp\b|mesa offscreen/i;

/** Whether a graphics card is none: a processor that stands in for one says nothing of the devices of players. */
export const isSoftware = renderer => !renderer || SOFTWARE.test(renderer);

/** How far two pictures of `{ width, height, data }` differ: the share of dots in hundredths, the largest and the mean step. */
export function gapOf(one, other) {
  if (one.width !== other.width || one.height !== other.height)
    return {
      share: 100,
      largest: 255,
      mean: 255,
      sizes: [one, other].map(({ width, height }) => `${width}x${height}`)
    };
  let differ = 0,
    largest = 0,
    sum = 0;
  const { data } = one,
    dots = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    let far = 0;
    for (let c = 0; c < 4; c++) far = Math.max(far, Math.abs(data[i + c] - other.data[i + c]));
    if (far > ALIKE) differ++;
    if (far > largest) largest = far;
    sum += far;
  }
  const round = value => Math.round(value * 1000) / 1000;
  return { share: round((differ / dots) * 100), largest, mean: round(sum / dots) };
}

/**
 * @param old and @param next `{ plain, frames, renderer, trouble }`: the picture without the shader, one with it for each
 * moment, and the graphics card.
 * @param still whether nothing in the original ever gives this shader other numbers.
 * @returns `status`: `same`, `close`, `different`, or `not compared` where the original itself gave no measure; with the
 * numbers of every moment and the reasons.
 */
export function judgeMoments({ old, next, moments = [], still = false }) {
  const reasons = [],
    say = (code, en, zh) => void reasons.push({ code, en, zh }),
    renderer = { old: old?.renderer, new: next?.renderer },
    software = [old, next].some(one => one && isSoftware(one.renderer));
  const end = (status, more = {}) => ({
    status,
    ...more,
    renderer,
    // A software renderer may show a mistake. That a player's device draws the same, it cannot show.
    ...(software && { software: true }),
    reasons
  });
  const wanted = Math.max(LEAST_MOMENTS, moments.length);
  if (!old?.frames?.length || old.trouble) {
    say(
      'SHADER_OLD_NOT_DRAWN',
      `Egret 5 did not draw the shader of the original${old?.trouble ? `: ${old.trouble}` : ''}. There is nothing to compare with.`,
      `白鹭 5 没有画出原作的着色器${old?.trouble ? `：${old.trouble}` : ''}。没有可以对照的画面。`
    );
    return end('not compared');
  }
  if (old.frames.length < LEAST_MOMENTS && !still) {
    say(
      'SHADER_FEW_MOMENTS',
      `Only ${old.frames.length} moments are there, and ${LEAST_MOMENTS} are needed. Study the original with steps that stay longer where the shader shows.`,
      `只有 ${old.frames.length} 个时刻，至少要 ${LEAST_MOMENTS} 个。请让步骤在着色器显示的地方多停一会儿，再运行一次 \`study\`。`
    );
    return end('not compared');
  }
  const works = side => side.plain && side.frames.some(frame => gapOf(side.plain, frame).share > STIR);
  if (!works(old)) {
    say(
      'SHADER_OLD_NO_EFFECT',
      'The original shows the same with and without the shader at these moments, so they prove nothing.',
      '在这些时刻，原作加不加着色器画面都一样，证明不了什么。'
    );
    return end('not compared');
  }
  const changes = side => side.frames.slice(1).map((frame, i) => gapOf(side.frames[i], frame).share);
  const before = changes(old);
  if (!still && !before.some(share => share > STIR)) {
    say(
      'SHADER_OLD_STOOD_STILL',
      'The original did not move between these moments, so a picture in its place would pass as well. Take moments at which it moves.',
      '原作在这些时刻之间没有变化，拿一张静态图也能蒙混过关。请换成画面会动的时刻。'
    );
    return end('not compared');
  }
  if (!next?.frames?.length || next.trouble) {
    say(
      'SHADER_NEW_NOT_DRAWN',
      `The new game did not draw this shader${next?.trouble ? `: ${next.trouble}` : ''}.`,
      `新游戏没有画出这个着色器${next?.trouble ? `：${next.trouble}` : ''}。`
    );
    return end('different');
  }
  const after = changes(next),
    list = old.frames.map((frame, i) => ({
      ...(moments[i] && { at: moments[i].at, uniforms: moments[i].uniforms }),
      ...(next.frames[i] ? gapOf(frame, next.frames[i]) : { share: 100, largest: 255, mean: 255, missing: true })
    })),
    worst = Math.max(...list.map(one => one.share));
  let status = worst <= SAME ? 'same' : worst <= CLOSE ? 'close' : 'different';
  if (status !== 'same') {
    const far = list.findIndex(one => one.share === worst);
    say(
      'SHADER_PICTURE_DIFFERS',
      `At moment ${far + 1} of ${wanted}, ${worst} % of the dots differ, by up to ${list[far].largest} of 255.`,
      `第 ${far + 1} 个时刻（共 ${wanted} 个）有 ${worst}% 的像素不同，最多差 ${list[far].largest}（满 255）。`
    );
  }
  if (!works(next)) {
    status = 'different';
    say(
      'SHADER_NEW_NO_EFFECT',
      'The new game shows the same with and without the shader: the effect is not there.',
      '新游戏加不加着色器画面都一样：效果没有做出来。'
    );
  }
  const frozen = before.findIndex((share, i) => share > STIR && (after[i] ?? 0) < share / 4);
  if (!still && frozen >= 0) {
    status = 'different';
    say(
      'SHADER_NEW_STANDS_STILL',
      `From moment ${frozen + 1} to ${frozen + 2} the original changes in ${before[frozen]} % of the dots and the new game in ${after[frozen] ?? 0} %. A still picture is no shader.`,
      `从第 ${frozen + 1} 到第 ${frozen + 2} 个时刻，原作有 ${before[frozen]}% 的像素在变，新游戏只有 ${after[frozen] ?? 0}%。静态图不能代替着色器。`
    );
  }
  if (software)
    say(
      'SHADER_SOFTWARE_RENDERER',
      `This was drawn by software (${[...new Set([old.renderer, next.renderer])].join(', ') || 'an unknown renderer'}). It says nothing of the devices of players.`,
      `这次是软件渲染（${[...new Set([old.renderer, next.renderer])].join('、') || '显卡名不明'}），不能当作真机上的结论。`
    );
  return end(status, { moments: list, moved: { old: before, new: after }, ...(still && { still }) });
}

/**
 * What the game itself showed while it was played: whether the shader was worn at all, and whether its numbers moved as
 * those of the original did. `worn` are the numbers at each look, one list for every filter. `wasWorn` tells whether the
 * original wore it in the same steps, where anything was played. A single look tells nothing about how they move.
 */
export function judgeUse({ worn = [], still = false, wasWorn }) {
  if (!worn.length) return { status: wasWorn ? 'missing' : 'unseen' };
  const moved = worn.some(looks => new Set(looks.map(one => JSON.stringify(one))).size > 1),
    status = moved || still ? 'moves' : worn.some(looks => looks.length > 1) ? 'stands still' : 'glimpsed';
  return { status, filters: worn.length };
}

/** A shader that draws right by itself is not done while the game does not wear it, or never moves it. */
export function withUse(judged, use) {
  const reason = {
    missing: [
      'SHADER_NOT_WORN',
      'With the same steps the original wore this shader, and nothing on the stage of the new game did.',
      '走同样的步骤，原作用了这个着色器，新游戏的舞台上却没有东西在用它。'
    ],
    'stands still': [
      'SHADER_NUMBERS_STAND_STILL',
      'The new game wears the shader, and its numbers never change. Call `advance` of its file in every frame.',
      '新游戏用上了这个着色器，但参数一直没变。请每帧调用文件里的 `advance`。'
    ]
  }[use.status];
  if (!reason) return { ...judged, use };
  const [code, en, zh] = reason;
  return { ...judged, status: 'different', use, reasons: [...judged.reasons, { code, en, zh }] };
}
