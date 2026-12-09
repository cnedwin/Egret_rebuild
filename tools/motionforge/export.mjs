// SPDX-License-Identifier: Apache-2.0
// Packs MotionForge as a Codex plugin and as a WorkBuddy Skill from the one source in this folder. Both run without the
// engine: the Skill's scripts are this tool's own files and need only Node 20 or newer.
// Usage: node tools/motionforge/export.mjs --output <new folder>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { VERSION } from './lib/job.mjs';
import { writeZip } from './lib/zip.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = path.resolve(here, '../..');
const DISPLAY = {
  zh: 'MotionForge 骨骼动画工作流',
  en: 'MotionForge Skeletal Animation',
  descriptionZh: '用角色原画和游戏需求制作 Spine 4.3（或 4.1）骨骼动画、预览和验收材料，动作按项目需要编写。',
  descriptionEn:
    'Make Spine 4.3 (or 4.1) skeletal animation, a preview and QA evidence from character art and the game’s needs.'
};
const NOTICE = `MotionForge ${VERSION}
Copyright 2026 Egret Engine contributors

Licensed under the Apache License, Version 2.0 (LICENSE). Independently authored with AI assistance; it contains no
third-party code. Output written in the Spine JSON format is played by Spine runtimes under their own licence.
`;

// What a package says before it is installed: what it holds, what it needs, and the first commands.
const README = {
  en: [
    `# MotionForge ${VERSION}`,
    '',
    'Rigs and animates a 2D character for Spine from one illustration: parts with hidden art filled in, a skeleton',
    'with weighted meshes, the clips the game needs, checks, and a preview. MotionForge is a tool for the Spine',
    'pipeline, not a replacement for Spine: every build is checked with the official Spine runtime of its version',
    'before it can be released.',
    '',
    '## What it needs',
    '',
    '- Node 20 or newer; nothing else to install for MotionForge itself.',
    '- The official Spine runtime, for the check every build must pass:',
    '  - Spine 4.3: `npm install @esotericsoftware/spine-core@4.3.13` in your project or job folder.',
    '  - Spine 4.1: the Spine Web Player script of your licensed Spine distribution, named with its version, such as',
    '    `spine-player-4.1.56.min.js`, given with `--spine-runtime`.',
    '- Character art as a PNG with a transparent background.',
    '',
    '## Install',
    '',
    'Add this folder to your agent as a plugin or skill, the way your agent imports one. SKILL.md is the instruction',
    'file; scripts/ holds the tool.',
    '',
    '## First commands',
    '',
    'Run the script by its full path from your project, and keep jobs in the project:',
    '',
    '    node <this folder>/scripts/bin/motionforge.mjs new --name hero --art hero.png --output jobs/hero',
    '    node <this folder>/scripts/bin/motionforge.mjs cut jobs/hero',
    '    node <this folder>/scripts/bin/motionforge.mjs build jobs/hero',
    '    node <this folder>/scripts/bin/motionforge.mjs release-check jobs/hero/build',
    '',
    'Then open jobs/hero/build/preview/official.html. SKILL.md walks through every step.',
    ''
  ].join('\n'),
  zh: [
    `# MotionForge ${VERSION}`,
    '',
    '用一张角色原画为 Spine 制作 2D 骨骼动画：拆分部件并补画被遮挡的部分、带加权网格的骨架、游戏需要的动作、各项检查和预览。',
    'MotionForge 是 Spine 制作流程中的工具，不取代 Spine：每次构建都要先通过对应版本官方 Spine 运行时的检查，才能发布。',
    '',
    '## 运行条件',
    '',
    '- Node 20 或更新版本；MotionForge 本身无需安装其他依赖。',
    '- 官方 Spine 运行时，每次构建都要用它检查：',
    '  - Spine 4.3：在项目或任务目录运行 `npm install @esotericsoftware/spine-core@4.3.13`。',
    '  - Spine 4.1：正版 Spine 发行包中的 Spine Web Player 脚本，文件名带版本号，例如 `spine-player-4.1.56.min.js`，',
    '    构建时用 `--spine-runtime` 指定。',
    '- 透明背景的 PNG 角色原画。',
    '',
    '## 安装',
    '',
    '按你所用 Agent 导入插件或技能的方式添加本目录。SKILL.md 是说明文件，scripts/ 中是工具本身。',
    '',
    '## 第一批命令',
    '',
    '从项目目录用完整路径运行脚本，任务放在项目里：',
    '',
    '    node <本目录>/scripts/bin/motionforge.mjs new --name hero --art hero.png --output jobs/hero',
    '    node <本目录>/scripts/bin/motionforge.mjs cut jobs/hero',
    '    node <本目录>/scripts/bin/motionforge.mjs build jobs/hero',
    '    node <本目录>/scripts/bin/motionforge.mjs release-check jobs/hero/build',
    '',
    '然后打开 jobs/hero/build/preview/official.html。SKILL.md 会逐步说明每个环节。',
    ''
  ].join('\n')
};

const list = (folder, filter) =>
  fs
    .readdirSync(path.join(here, folder))
    .filter(filter)
    .sort()
    .map(name => folder + '/' + name);

/** The Skill's files as [path inside the Skill, contents]. */
/**
 * The Chinese edition takes the plain names, `SKILL.md` and `references/<name>.md`, so a Skill has one set of
 * instructions whichever language it is in.
 */
export function skillFiles(language = 'en') {
  if (language !== 'en' && language !== 'zh') throw new Error('The Skill is in English (en) or Chinese (zh)');
  const text = file => {
    const body = fs.readFileSync(
      path.join(here, 'skill', language === 'zh' ? file.replace(/\.md$/, '.zh-CN.md') : file),
      'utf8'
    );
    return language === 'zh' ? body.replace(/\((references\/[A-Za-z0-9_-]+)\.zh-CN\.md\)/g, '($1.md)') : body;
  };
  const files = [['SKILL.md', text('SKILL.md')]];
  for (const file of list('skill/references', name => name.endsWith('.md') && !name.endsWith('.zh-CN.md')))
    files.push([file.slice('skill/'.length), text(file.slice('skill/'.length))]);
  for (const file of [
    'bin/motionforge.mjs',
    ...list('lib', name => name.endsWith('.mjs')),
    ...list('presets', name => name.endsWith('.json'))
  ])
    files.push(['scripts/' + file, fs.readFileSync(path.join(here, file))]);
  files.push(
    ['README.md', README[language]],
    ['LICENSE', fs.readFileSync(path.join(root, 'LICENSE'))],
    ['NOTICE', NOTICE]
  );
  return files;
}

/** WorkBuddy reads its display fields from the front matter and its references as `@` paths. */
export function workBuddySkill(markdown) {
  const end = markdown.indexOf('\n---\n', 4);
  if (!markdown.startsWith('---\n') || end < 0) throw new Error('SKILL.md needs front matter');
  const front = markdown.slice(4, end),
    body = markdown.slice(end + 5);
  const extra = [
    `display_name: "${DISPLAY.zh}"`,
    `display_name_en: "${DISPLAY.en}"`,
    `description_zh: "${DISPLAY.descriptionZh}"`,
    `description_en: "${DISPLAY.descriptionEn}"`,
    `version: "${VERSION}"`,
    'author: "Egret Engine"'
  ].join('\n');
  return (
    '---\n' +
    front +
    '\n' +
    extra +
    '\n---\n' +
    body.replace(/\[([^\]]+)\]\((references\/[A-Za-z0-9_.-]+\.md)\)/g, '$1 (@$2)')
  );
}

export function codexPlugin() {
  return {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: 'motionforge',
    version: VERSION,
    description: DISPLAY.descriptionEn,
    extensions: {
      'com.openai': {
        requires_local_executor: true,
        interface: {
          displayName: 'MotionForge',
          shortDescription: 'Rig and animate 2D characters as Spine 4.3 or 4.1 data.'
        }
      }
    }
  };
}

/** Both archives, deterministic for the same sources. */
export function exportArchives() {
  const codex = writeZip([
    { name: 'motionforge/plugin.json', data: JSON.stringify(codexPlugin(), null, 2) + '\n' },
    ...skillFiles('en').map(([name, data]) => ({ name: 'motionforge/skills/motionforge/' + name, data }))
  ]);
  // WorkBuddy's Skill is the Chinese edition.
  const workbuddy = writeZip(
    skillFiles('zh').map(([name, data]) => ({
      name: 'motionforge/' + name,
      data: name === 'SKILL.md' ? workBuddySkill(data) : data
    }))
  );
  return new Map([
    ['motionforge-codex-plugin.zip', codex],
    ['motionforge-workbuddy-skill.zip', workbuddy]
  ]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { output: { type: 'string' } } });
  if (!values.output) throw new Error('Usage: node tools/motionforge/export.mjs --output <new folder>');
  const output = path.resolve(values.output);
  if (fs.existsSync(output)) throw new Error('The output folder already exists: ' + output);
  fs.mkdirSync(output, { recursive: true });
  for (const [name, bytes] of exportArchives()) fs.writeFileSync(path.join(output, name), bytes);
  console.log(JSON.stringify({ version: VERSION, output, archives: [...exportArchives().keys()] }));
}
