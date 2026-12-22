// SPDX-License-Identifier: Apache-2.0
// What a creator asks for in words on the director's desk: the next step of the roadmap with what else they say, a step
// they name, the whole game anew, or an edit; and what it comes to on the roadmap as it is.
import assert from 'node:assert/strict';
import test from 'node:test';
import { regenerationOf, stepAsked, stepRequest } from '../server/creator-requests.mjs';

const STEPS = {
  milestones: [
    { title: '拾贝壳', done: true },
    { title: '涨潮会赶人', done: false },
    { title: '图鉴', done: false }
  ]
};

test('a request for the next step is known however the creator puts it, with what else they say', () => {
  const said = {
    继续搭建: '',
    '好的，那就继续搭建吧': '',
    继续: '',
    '行，继续': '',
    下一步吧: '',
    往下做: '',
    '不用改，继续搭建': '',
    我觉得可以继续搭建了: '',
    继续搭建剩下的步骤: '',
    先继续搭建: '',
    继续搭建哦: '',
    '继续搭建～': '',
    敌人太快继续搭建: '敌人太快',
    '敌人太快，改慢点再继续搭建': '敌人太快，改慢点',
    '贝壳太难找，下一步': '贝壳太难找',
    '敌人能不能慢一点？继续搭建': '敌人能不能慢一点？',
    '继续搭建，敌人能不能慢一点？': '敌人能不能慢一点？',
    继续搭建的时候别动主角: '别动主角',
    'Continue building.': '',
    'next step': '',
    'enemies are too fast, continue building': 'enemies are too fast'
  };
  for (const [prompt, words] of Object.entries(said)) assert.equal(stepRequest(prompt)?.words, words, prompt);
});

test('a question about building on, a word against it, and an edit that sounds like it ask for no step', () => {
  for (const prompt of [
    '继续搭建需要多久？',
    '继续搭建会不会覆盖我改的？',
    '能不能继续搭建',
    '什么时候继续搭建',
    '继续搭建之前，先把敌人调慢',
    '继续搭建的话要多久',
    '继续搭建了以后画面变黑了',
    '做下一步之前先修好黑屏',
    '下一步是什么？',
    '先别继续搭建，敌人太快',
    '敌人太快，先不要继续搭建',
    '等音乐修好再继续搭建',
    "don't continue building",
    '继续做战斗的特效',
    '接着把背景画完',
    '下一步，把敌人调慢',
    '死亡后点按钮继续',
    '新手引导加一个下一步'
  ]) {
    assert.equal(stepRequest(prompt), null, prompt);
  }
});

test('making the game anew is asked for in so many words, and not by one who says not to build on yet', () => {
  assert.deepEqual(regenerationOf({ prompt: '重做一遍，节奏快一点' }), { extra: '节奏快一点' });
  assert.equal(regenerationOf({ prompt: '重做一下，第一关太难，先别继续搭建' }), null);
  assert.equal(regenerationOf({ prompt: '重做第 2 步' }), null);
});

test('a step is built by its title, and one that is built, moved off or behind another is answered', () => {
  const asked = (request, plan = STEPS) => stepAsked(plan, request);
  assert.deepEqual(asked({ prompt: '继续搭建' }), { milestone: 1, words: '' });
  assert.deepEqual(asked({ prompt: '继续搭建第 2 步：涨潮会赶人\n海水要更凶' }), { milestone: 1, words: '海水要更凶' });
  // What they write after the number is what they say of the step, when no step is called that.
  assert.deepEqual(asked({ prompt: '继续搭建第 2 步：海水要更凶' }), { milestone: 1, words: '海水要更凶' });
  // By its title alone, too: it had been taken for something to do with the next step.
  assert.deepEqual(asked({ prompt: '继续搭建涨潮会赶人，海水要更凶' }), { milestone: 1, words: '海水要更凶' });
  assert.match(asked({ prompt: '继续搭建「图鉴」' }).answer, /第 3 步「图鉴」排在它后面/);
  assert.deepEqual(asked({ prompt: '继续搭建图鉴的封面' }), { milestone: 1, words: '图鉴的封面' });
  // The button names the step it was pressed on: the roadmap was changed in another window since.
  const pressed = { prompt: '继续搭建第 2 步：图鉴', milestone: 1 };
  assert.deepEqual(asked(pressed), { milestone: 2, words: '' });
  assert.match(asked({ prompt: '继续搭建第 2 步：灯塔', milestone: 1 }).answer, /路线图已经改过，「灯塔」不在上面了/);
  // One that is built is built once; what the creator says with it is an edit of the game.
  const again = { prompt: '继续搭建第 1 步：拾贝壳', milestone: 0 };
  assert.match(asked(again).answer, /第 1 步「拾贝壳」已经做好了。下一步是第 2 步「涨潮会赶人」/);
  assert.deepEqual(asked({ ...again, words: '贝壳再大一点' }), { prompt: '贝壳再大一点' });
  // They may ask for a step out of turn, and are told how.
  assert.match(asked({ prompt: '做第三步' }).answer, /第 3 步「图鉴」排在它后面.*挪到前面/);
  assert.match(asked({ prompt: '做第 9 步' }).answer, /一共 3 步，没有第 9 步/);
  const built = { milestones: STEPS.milestones.map(step => ({ ...step, done: true })) };
  assert.match(asked({ prompt: '继续搭建' }, built).answer, /都搭完了/);
  assert.deepEqual(asked({ prompt: '敌人太快，继续搭建' }, built), { prompt: '敌人太快' });
  assert.deepEqual(asked({ prompt: '继续搭建' }, null), {});
  assert.deepEqual(asked({ prompt: '把船改大' }), {});
  // An earlier Wing kept the line break of a title, and two steps of one name.
  const old = { milestones: [{ title: '新关卡', done: true }, { title: '新关卡' }, { title: '图鉴\n和收尾' }] };
  assert.equal(asked({ prompt: '继续搭建第 3 步：图鉴\n和收尾', milestone: 2 }, old).milestone, 2);
  assert.equal(asked({ prompt: '继续搭建第 2 步：新关卡（2）', milestone: 1 }, old).milestone, 1);
});
