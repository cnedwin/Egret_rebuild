// SPDX-License-Identifier: Apache-2.0
// The form and the project builder must agree before deciding whether 2D controls apply.
export function isGame3d(brief, dimension = 'auto') {
  if (dimension === '3d' || dimension === '2d') return dimension === '3d';
  // 「不要 3D」and「不要做成 3D」name what the game is not. What a「不要」is of may stand between, and then the 3D is
  // what it is:「不要太复杂的 3D 赛车」,「不要抽卡 3D 冒险」.
  const text = String(brief || '').replace(
    /(?:不要|不用|不需要|不想要?|不做|不是|不喜欢|不玩|没有|无需|拒绝|(?<!除)非|(?<![特分区个级类])别)(?:\s|再|太|真的?|全|那种|这种|什么|任何|要|做成?|弄成?|搞成?|变成|改成|用|上|是|有)*(?:[23]d|[二三]维|立体)|\b(?:no|not?|without|never|don't|do not)\s+(?:(?:an?|any|in|be|it|need|for|use|made?|make|to)\s+){0,4}[23]d\b/gi,
    ' '
  );
  const declared = /[23]d|[二三]维/i.exec(text);
  if (declared) return /3d|三维/i.test(declared[0]);
  if (/\b(?:glb|gltf)\b|第一人称|第三人称/i.test(text)) return true;
  // A valley or a world is as often a flat one:「古风世界的恋爱故事」had been built in 3D.
  return /立体/.test(text) && !requestedMotion(brief);
}

// Mentions of an interface image, compatibility or a comparison are not
// permission to pick a format or add a third-party runtime to a new game.
export function characterInstructions(brief) {
  return String(brief)
    .split(/[，。；,;\n]/)
    .filter(
      clause =>
        !/按钮|界面|图标|菜单|弹窗|头像|背景|如果|假如|能否|是否|可以吗|兼容|区别|风格|以外|之外|(?:或(?:者)?|\bor\b)\s*(?:白鹭龙骨|龙骨|dragon\s*bones|egret bones|spine|序列帧|静态图)|[?？]|还是|对比|比较|好像|像\s*(?:spine|龙骨|dragon\s*bones)|类似|如同|\b(?:ui|buttons?|icons?|menus?|portraits?|backgrounds?|style|if|can i|could i|should i|vs|like|compatible|compatibility|compare)\b/i.test(
          clause
        )
    );
}

export function requestedMotion(brief) {
  const formats = new Set();
  for (const clause of characterInstructions(brief)) {
    const chosen =
      /(?:采用|使用|请用|改用|选用|用|选择|指定|导入|保留|\b(?:use|using|choose|import|keep)\s+)\s*(?:(?:现有的?|已有的?|原来的?)\s*|the\s+)?(白鹭龙骨|龙骨|dragon\s*bones\b|egret bones\b|spine\b|静态图|序列帧|四态序列帧|sprite sheet\b)/i.exec(
        clause
      );
    if (!chosen) continue;
    const before = clause.slice(0, chosen.index);
    if (
      /不(?:要|想|能|得|会|再)?|无须|无需|禁止|禁|避免|别|勿|没(?:有)?|\b(?:not|no|without|avoid|instead of|don't|never)\b/i.test(
        before
      )
    )
      continue;
    const name = chosen[1].toLowerCase();
    formats.add(
      name === 'spine' ? 'spine' : name === '静态图' ? 'static' : /序列帧|sprite sheet/.test(name) ? 'frames' : 'bones'
    );
  }
  return formats.size === 1 ? [...formats][0] : undefined;
}
