// SPDX-License-Identifier: Apache-2.0
// Keep the game requests separate from the answers so the same cases can run against an older guide.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  answer,
  characterMotionGuide,
  estimateTokens,
  inspectProject,
  loadCards,
  run
} from '../../tools/egret-guide.mjs';

const cards = loadCards();
const cases = JSON.parse(fs.readFileSync(new URL('./guide-requests.json', import.meta.url), 'utf8'));

test('recommend a task before a generic product or rendering card', () => {
  for (const [game, query, expected] of cases) {
    const result = answer(cards, query, 800);
    assert.deepEqual(result.ids, [expected], game + ' / ' + query);
    assert.ok(estimateTokens(result.text) <= 800);
  }
  for (const query of ['MIGRATE_UNKNOWN Wing Android APK', '微信或抖音，重开后按钮触发两次'])
    assert.equal(answer(cards, query).ok, false);
  assert.equal(answer(cards, '撤销之后新的提示走不到终局了').ids[0], 'polish-hint-after-undo');
  assert.equal(answer(cards, '标题画面不动时能不能让渲染停一下？').ids[0], 'idle-menu');
  assert.equal(answer(cards, 'app.qualityReport').ok, false);
  assert.equal(answer(cards, 'Wing iOS APP').ids[0], 'wing-mobile-runtime');
  assert.equal(answer(cards, 'Wing 升级引擎后兼容性').ids[0], 'wing-engine-selection');
  assert.equal(answer(cards, '手机上的 game.look 怎么切换雾？').ids[0], 'scene-look');
  assert.equal(run(['--area', 'perf', 'game.look'], cards).text.includes('=== scene-look'), false);
});

test('do not turn interface, static art or environment requests into skeletal animation advice', () => {
  for (const query of [
    '给换装按钮做个发光动画',
    '给角色动画列表加滚动条',
    '主角只用静态头像，不用骨骼动画',
    '不要角色动画，只画一张立绘',
    '不使用 DragonBones，只用头像',
    'No skeletal animation, only a static hero portrait',
    'A character blinks without Spine',
    '小狐狸只要四态序列帧',
    '3D 场景里加海浪和树木',
    'Animate a 3D sky scene with camera animation',
    '3D 场景播放镜头动作',
    'The character menu needs a blinking button',
    'Add waves to the ocean in the 3D scene',
    'The hero jumps over ocean waves in a 3D level',
    'Draw a static portrait of the fox waving'
  ]) {
    assert.equal(characterMotionGuide(query), undefined, query);
    assert.ok(!answer(cards, query, 800).ids.includes('wing-bones'), query);
  }
});

test('use the active character dimension and keep application-specific routes', () => {
  assert.equal(characterMotionGuide('边跑边招手', '2d'), 'wing-bones');
  assert.equal(characterMotionGuide('2D 角色边跑边挥手，还有角色静态头像'), 'wing-bones');
  assert.equal(characterMotionGuide('不要 Spine，改用龙骨'), 'wing-bones');
  assert.equal(characterMotionGuide('wing.slot3d + wing.act'), 'model-in-code');
  assert.equal(answer(cards, '3D 角色使用 wing.act').ids[0], 'model-in-code');
  assert.equal(characterMotionGuide('边跑边招手', '3d'), 'model-in-code');
  assert.equal(characterMotionGuide('角色动画', '3d'), 'model-in-code');
  assert.equal(characterMotionGuide('如何播放 GLB 里的动作'), 'model-in-code');
  assert.equal(characterMotionGuide('3D 模型 hero-moyu 走动中要起跳再做空中转身'), 'model-in-code');
  assert.equal(characterMotionGuide('Make the GLB jump and turn in midair'), 'model-in-code');
  assert.equal(characterMotionGuide('保留主角的受击动作'), 'wing-bones');
  assert.equal(characterMotionGuide('主角待机跑步跳跃，刀砍到敌人那一下出火花，还要换衣服'), 'wing-bones');
  assert.equal(characterMotionGuide('让角色按住蓄力，松手挥拳，命中再冒火花'), 'wing-bones');
  assert.equal(answer(cards, 'Wing 角色眨眼换装后怎么导出 Android APK').ids[0], 'wing-mobile-runtime');
  assert.equal(answer(cards, '白鹭 5 迁移旧龙骨项目').ids[0], 'migrate-web');
  assert.equal(answer(cards, 'Wing 调整角色眨眼换装的配表').ids[0], 'wing-balance-tables');
  assert.equal(answer(cards, 'app.qualityStats for 3D character animation').ids[0], 'automatic-quality');
  assert.equal(answer(cards, '3D 角色的 GLB 离线 LOD').ids[0], 'offline-glb-lod');
  assert.equal(answer(cards, 'Spine').ids[0], 'wing-bones');
  assert.match(answer(cards, '角色动画').text, /bones\.guide\.json/);
  assert.match(answer(cards, '3D 角色动画').text, /AnimationMixer3D/);
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-guide-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return {
    root,
    put(file, data) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, typeof data === 'string' ? data : JSON.stringify(data));
    }
  };
}

test('a Wing selection can differ from the installed build and the CLI can differ at the same version', t => {
  const { root, put } = fixture(t);
  put('wing.project.json', { engine: '7.2.5' });
  put('node_modules/@egret/wing/package.json', { name: '@egret/wing', version: '1.0.6' });
  put('node_modules/@egret/wing/server/mobile-cli.mjs', 'throw new Error("never run this")');
  assert.equal(inspectProject(root).engine, undefined);
  const find = () => run(['--project', root, 'app.qualityStats'], cards).text;
  assert.match(find(), /Wing selection=7\.2\.5.*@egret\/wing=1\.0\.6.*selector=unconfirmed.*engine unconfirmed/);
  put('node_modules/@egret/wing/server/mobile-cli.mjs', 'usage [--runtime native|h5]');
  put('node_modules/@egret/3d/package.json', { name: '@egret/3d', version: '7.2.5' });
  assert.equal(inspectProject(root).engine, '7.2.5');
  assert.match(find(), /selector=listed/);
  assert.doesNotMatch(find(), /differs or is unresolved/);
  put('node_modules/@egret/engine/package.json', { name: '@egret/engine', version: '7.2.1' });
  assert.match(find(), /CONFLICT.*Check the selected build/);
  assert.equal(inspectProject(root).engine, undefined);
});

test('unknown releases, malformed manifests and source pins cannot impersonate an installed engine', t => {
  const { root, put } = fixture(t);
  put('package.json', { dependencies: { '@egret/engine': '^7.2.5' } });
  put('wing.project.json', '{broken');
  put('engine.json', { version: 'untrusted-text' });
  put(
    'vendor/SOURCE.md',
    'Egret Engine community rebuild, commit `' + 'a'.repeat(40) + '`, copied by the vendoring tool.'
  );
  const args = ['--project', root];
  const result = run([...args, '--card', 'texture-residency'], cards);
  assert.equal(result.code, 0);
  assert.match(result.text, /invalid wing.project.json.*vendor commit=a{40}.*declared only.*engine unconfirmed/);
  assert.doesNotMatch(result.text, /untrusted-text/);
  for (const options of [['--list'], ['--phase', 'content'], ['--full'], args])
    assert.equal(run([...args, ...options], cards).code, 2);
  assert.equal(run(['--project', path.join(root, 'missing'), 'quality'], cards).code, 2);
});

test('resolve both registries and keep Wing mobile questions distinct from API names', t => {
  const { root, put } = fixture(t);
  for (const [name, version] of [
    ['@cnedwin/egret-browser', '7.2.2'],
    ['@egret/engine', '7.2.5']
  ])
    put('node_modules/' + name + '/package.json', { name, version });
  const result = run(['--project', root, 'app.qualityStats'], cards);
  assert.match(result.text, /@cnedwin\/egret-browser=7\.2\.2.*CONFLICT.*engine unconfirmed.*Check the selected build/);
  for (const query of ['Wing Android app.qualityStats', 'Wing iOS app.qualityStats'])
    assert.equal(answer(cards, query).ids[0], 'automatic-quality');
  for (const query of ['Wing 同步 Android 工程', 'Wing Android 同步导出工程并保留签名'])
    assert.equal(answer(cards, query).ids[0], 'wing-mobile-sync');
  assert.equal(answer(cards, 'wing.scenes.scope').ids[0], 'wing-scene');
  for (const query of [
    'app.qualityStat',
    'game.restar',
    'renderer.info.textureResidenc',
    'wing.scenes.scop',
    'wing.scenes.scopeExtra'
  ])
    assert.equal(answer(cards, query).ok, false, query);
});

test('opening effects, HUD failures and touch setup reach the right card within a single lookup', () => {
  const queries = [
    ['camera clipping offscreen sprite budget', 'geometry-budget-2d'],
    ['滚屏时没入镜的精灵也占绘制预算吗', 'geometry-budget-2d'],
    ['Can offscreen sprites use up my drawing budget?', 'geometry-budget-2d'],
    ['横版卷轴远景和发光灯笼导致首帧黑屏', 'geometry-budget-2d'],
    ['FRAME_BUDGET_EXCEEDED after adding a glowing ring', 'geometry-budget-2d'],
    ['WEBGL2_GEOMETRY_RANGE', 'hud-geometry-budget'],
    ['Geometry preparation budget', 'hud-geometry-budget'],
    ['play3d freezes after my boost HUD appears', 'hud-geometry-budget'],
    ['赛车开加速后叠加层卡死', 'hud-geometry-budget'],
    ['3D 赛道上方的 HUD 画面冻结', 'hud-geometry-budget'],
    ['game.touchButton', 'play-touch-button'],
    ["g.touchButton('波', { key: 'space' })", 'play-touch-button'],
    ['a touch button takes its words and { x, y }', 'play-touch-button'],
    ['触屏按钮缺少坐标', 'play-touch-button'],
    ['给 3D 游戏加一个触屏技能键', 'play-touch-button'],
    ['FRAME_BUDGET_EXCEEDED', 'read-engine-errors'],
    ['game.touchStick', 'floating-stick-area'],
    ['frame budget', 'frame-budget'],
    ['createTouchButton', 'touch-controls'],
    ['game.touchButtonOops', null],
    // Additional phrasings include nearby tasks that should keep their existing routes.
    ['横向移动镜头时，屏幕外的大量屋檐怎么从几何预算里移除', 'geometry-budget-2d'],
    ['A trail of glowing rings pushes the opening over its triangle budget', 'geometry-budget-2d'],
    ['关卡里把一排发光的路灯藏起来为什么还会三角形超限', 'geometry-budget-2d'],
    ['Slow frame rate drops on the first level', 'frame-budget'],
    ['仪表盘卡死，WebGL2 几何准备预算是什么意思', 'hud-geometry-budget'],
    ['Should we reduce 3D meshes when the HUD freezes on acceleration?', 'hud-geometry-budget'],
    ['admitTupleComparison throws on a clipped 2D overlay', 'hud-geometry-budget'],
    ['为什么 play3d 里的技能键只传 key 创建失败', 'play-touch-button'],
    ['Where do I position a touch button for the pulse ability?', 'play-touch-button'],
    ['How do I set game.touchButton on a small screen?', 'play-touch-button'],
    ['在手机上拖摇杆时第二根手指也出现了', 'touch-controls'],
    ['Do I need to prepare shaders before automatic instancing?', 'auto-instance-programs']
  ];
  for (const [query, expected] of queries) {
    const result = answer(cards, query, 800);
    assert.deepEqual(result.ids, expected ? [expected] : [], query);
    assert.ok(estimateTokens(result.text) <= 800);
  }
});

test('a single genre recipe carries the preflight even if the agent never follows a link', () => {
  for (const [kind, checks] of [
    ['side-scroller', ['65,536', 'offscreen', 'geometry-budget-2d']],
    ['driving', ['2D HUD', 'hud-geometry-budget', 'restart']],
    ['action-3d', ['game.touchButton(', 'x:', 'y:', 'play-touch-button']]
  ]) {
    const result = run(['--area', 'genre', 'genre-' + kind, '--budget', '800'], cards);
    assert.equal(result.code, 0);
    for (const cue of checks) assert.ok(result.text.includes(cue), kind + ' missing ' + cue);
  }
  const opening = fs.readFileSync(new URL('../../llms.txt', import.meta.url), 'utf8').split('## Run a minimal game')[0];
  for (const cue of ['65,536', '2D HUD', 'play-touch-button.txt', 'hud-geometry-budget.txt', 'restart'])
    assert.ok(opening.includes(cue), cue);
});
