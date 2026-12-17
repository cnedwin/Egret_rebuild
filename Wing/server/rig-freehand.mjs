// SPDX-License-Identifier: Apache-2.0
// Keep user text in the data channel. Only fixed instructions derived from
// the request enter the system message. A hint never selects a stock rig.
// Only attempt floor checks when the description actually specifies a
// ground strike. Flying and in-place strikes do not have that constraint.
function groundStrike(prompt) {
  return /(?:砸|捶|击|敲|拍)(?:向|打|在)?地(?:面|板|上)?|(?:slam|pound|smash|strike)\w*[^.!?\n]{0,35}\b(?:ground|floor)\b/i.test(
    prompt
  );
}

function positiveActions(text) {
  return text.replace(/(?:不要|无需|禁止|不能|不需要|不许|do not |without |never )[^。！？、，,.;!?\n]*/gi, '');
}

function requestedActions(text) {
  const actions = [];
  if (
    /跑(?!车|道)|疾行|行走|走路|地走|步行|迈步|蹑手蹑脚|奔腾|游动|飞行|振翅|\b(?:run|walk|swim|fly|gallop|sprint)(?:s|ning|ming|ing)?\b/i.test(
      text
    )
  )
    actions.push('move');
  if (
    groundStrike(text) ||
    /攻击|出击|扑(?!扇|克)|撕咬|咬住|挥刀|斩击|拔刀|出剑|出枪|砸|喷火|射击|\b(?:attack|strike|pounce|bite|slash|slam|lunge|draws? (?:a |the )?(?:blade|sword))\w*\b/i.test(
      text
    )
  )
    actions.push('attack');
  if (/受击|挨打|受伤|\b(?:hurt|flinch|hit reaction)\b/i.test(text)) actions.push('hit');
  return actions;
}

export function choreography(prompt) {
  const actions = positiveActions(prompt);
  const required = requestedActions(actions);
  return [
    'Plan silently. Check every object, count and verb. Give this subject an unmistakable silhouette at 120 px, clear gaps around limbs, one focal detail, depth and material contrast.',
    'Author the requested actions as actual clips alongside idle. Never leave a requested verb to automatic motion. Use move for locomotion, attack for a strike and hit for receiving damage. Keep other signature actions distinct.',
    ...required.map(
      name =>
        'Include a dedicated ' + name + ' clip with visible joint motion' + (name === 'move' ? ' and loop:true.' : '.')
    ),
    'Animate through anticipation, contact, overshoot and recovery. Check rest, extremes and in-betweens. Ground contacts must meet the same floor. Stagger multiple legs and trailing tips. Change the pose of the features the user named.',
    'Place pivots inside joint overlaps. Parent hands to forearms, weapons to hands and clothing to its support. Rotate the chain to reach. Keep grips attached and shafts aligned with sheaths. Avoid translating hands independently. Keep the skull and face readable.',
    'Local positive rotation is counterclockwise on screen. Artwork y points down, motion y points up. Parent angles accumulate. Check a distal point after all rotations.',
    ...(groundStrike(actions)
      ? [
          'Ground strike: name striking parts claw, fist, palm, weapon or hammer, and supports foot or leg as appropriate. Draw both the contact pose and the reach mentally before placing pivots. At impact the striking edge must reach the foot baseline. For an arm extending to screen left, a positive rotation lowers the tip. Mirror on the right. Rotate the whole chain, not the wrist alone.'
        ]
      : []),
    'Use x,y translation only where necessary (each -240..240, y UP), rotate -180..180, scale deltas -0.75..1, including blinks. Use 1..32 strictly increasing interior keys per clip, duration 0.2..12 s. Verify names and numeric limits before returning JSON.'
  ].join('\n');
}

// Compact replies sometimes omit the literal null on the only parentless
// row. Never infer a link. The complete tree is still validated afterwards.
export function restoreRoot(layers) {
  if (layers.some(row => !Array.isArray(row) || row[1] === null)) return false;
  const candidates = layers.filter(row => typeof row[1] !== 'string');
  if (candidates.length !== 1) return false;
  const [row] = candidates;
  if (row.length !== 4 || !Number.isFinite(row[1]) || !Number.isFinite(row[2]) || !Array.isArray(row[3])) return false;
  row.splice(1, 0, null);
  return true;
}

// Only recover a one-pixel overshoot or a near-closed eye. Keep the
// compiler limits and reject invalid types and unrelated scale errors.
export function normalizePose(bone, pose, adjustments) {
  for (const channel of ['x', 'y']) {
    const value = pose[channel];
    if (Number.isFinite(value) && Math.abs(value) > 240 && Math.abs(value) <= 241) {
      pose[channel] = Math.sign(value) * 240;
      adjustments.add('位移已收回到 240 像素以内');
    }
  }
  if (
    /(?:^|_)(?:left|right)?(?:eye|eyelid)(?:_|$|left|right)/.test(bone) &&
    Number.isFinite(pose.scaleY) &&
    pose.scaleY >= -1 &&
    pose.scaleY < -0.75
  ) {
    pose.scaleY = -0.75;
    adjustments.add('眨眼时保留至少四分之一高度');
  }
}

const labels = { move: '移动', attack: '攻击', hit: '受击' };

// Run before procedural clips and tip motion are added. A generated key
// cannot establish that the model choreographed the requested movement.
export function reviewMotion(prompt, parts, clips, adjustments) {
  const authored = clips.map(c => c.name);
  const supplied = Object.keys(labels).filter(n => !authored.includes(n));
  const actions = positiveActions(prompt);
  const requested = requestedActions(actions);
  const warnings = [];
  const byName = new Map(parts.map(p => [p.name, p]));
  for (const name of requested) {
    const clip = clips.find(c => c.name === name);
    if (!clip) {
      warnings.push('请核对' + labels[name] + '。标准动作由 Wing 补齐，专属动作可能另有名称。');
    } else if (
      !clip.keys.some(k =>
        Object.entries(k.pose).some(([id, p]) => byName.get(id)?.parent && Object.values(p).some(v => v !== 0))
      )
    ) {
      warnings.push(labels[name] + '缺少独立关节动作，请检查是否只有整体移动。');
    }
  }
  const spots = [];
  for (const clip of clips) {
    let worst;
    for (const key of clip.keys) {
      for (const [name, pose] of Object.entries(key.pose)) {
        if (!/(?:hand|wrist|paw|foot|claw)/.test(name) || !byName.get(name)?.parent) continue;
        const distance = Math.hypot(pose.x ?? 0, pose.y ?? 0);
        // Artwork is 800 by 600. Independent travel over 8% of its
        // short side deserves review, even if every triangle is valid.
        if (distance > 48 && distance > (worst?.distance ?? 0))
          worst = { clip: clip.name, at: key.at, part: name, distance };
      }
    }
    if (worst) spots.push(worst);
  }
  return {
    groundStrike: groundStrike(actions),
    authored,
    supplied,
    adjustments: [...adjustments],
    warnings,
    spots
  };
}
