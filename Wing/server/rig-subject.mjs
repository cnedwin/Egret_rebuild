// SPDX-License-Identifier: Apache-2.0
// Keep these checks narrow. A dragon rider or a knight carrying a phoenix emblem
// should still be able to use the human generator.
export function creature(prompt = '') {
  if (typeof prompt !== 'string') return;
  const text = prompt.toLowerCase();
  if (
    /骑士|骑兵|骑着|驯龙|屠龙|龙人|龙女|龙袍|龙舟|火龙果|狼人|人形|人类|少女|少年|勇士|战士|法师|侠客|龙虾|纹章|图案|human|rider|knight|slayer|werewolf|emblem|armou?r/.test(
      text
    )
  )
    return;
  if (/凤凰|火凤|冰凤|凤鸟|朱雀|\bphoenix\b/.test(text)) return 'phoenix';
  if (/(?:火|西方|西式|西洋|欧式|喷火|火焰|烈焰|巨|飞|恶|红|黑|冰|幼|翼)龙|^龙$|\bdragons?\b/.test(text))
    return 'dragon';
  if (/灰狼|野狼|雪狼|白狼|冰狼|火狼|巨狼|小狼|黑狼|狼王|^狼$|四足兽|\b(wolf|wolves|quadruped)\b/.test(text))
    return 'beast';
  if (
    /一[头只匹条](?:[\u4e00-\u9fa5]{0,8})(?:狼|虎|狮|豹|龙|猫|狗|蛇|水母|鸟|鹤|鱼|马|鹿|熊|鹰|狐狸|蝴蝶)|\b(cat|dog|jellyfish|tiger|eagle|bird|fox)\b/.test(
      text
    )
  )
    return 'other';
}

export function minimumBones(text) {
  // Accept a homophone from speech input only next to a numeric request.
  const after = /(?:骨骼|骨头|骨架|谷歌|bones?)\s*(超过|多于|大于|至少|不少于|>=|>|over|at least)?\s*(\d{1,6})(\+?)/i;
  const before =
    /(超过|多于|大于|至少|不少于|>=|>|over|at least)?\s*(\d{1,6})(\+?)\s*(?:个|根|条)?\s*(?:骨骼|骨头|bones?)/i;
  const match = after.exec(text) ?? before.exec(text);
  if (!match) return 0;
  if (
    /(?:至多|最多|不超过|少于|不多于|<=|<|under|at most|不(?=\s*$))\s*(?:骨骼|骨头|骨架|bones?)?\s*$/i.test(
      text.slice(0, match.index)
    )
  )
    return 0;
  return Number(match[2]) + Number(/^(超过|多于|大于|>|over)$/i.test(match[1] ?? ''));
}

// A prepared silhouette is optional. Route requests it cannot satisfy to the
// open illustration path before contacting a provider.
export function directionFor(prompt) {
  const kind = creature(prompt);
  const min = minimumBones(prompt);
  if (kind === 'phoenix' && min <= 58 && !/龙|狼|dragon|wolf/i.test(prompt)) return kind;
  if (
    kind === 'dragon' &&
    min <= 14 &&
    !/东方龙|中国龙|蛟龙|神龙|舞龙|恐龙|飞龙在天|chinese dragon|eastern dragon/i.test(prompt)
  )
    return kind;
}
