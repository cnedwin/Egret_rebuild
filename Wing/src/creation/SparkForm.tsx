// SPDX-License-Identifier: Apache-2.0
import { useRef, useState } from 'react';
import { requestedMotion } from '../../server/creation-format.mjs';
import { suggestsOnline } from '../EgsPanel';
import { isIn3d, isOnline, type SparkChoices } from './ideas';
import { AddedPictures, PictureButton } from './Pictures';
import type { NewGame } from './useNewGame';

/** The picks of the new-game window, as groups of buttons; the first of a group is what Wing does without one. */
const CHOICES: { key: keyof SparkChoices; label: string; options: [string, string][] }[] = [
  {
    key: 'dimension',
    label: '平面还是立体',
    options: [
      ['auto', '由 AI 定'],
      ['2d', '平面（2D）'],
      ['3d', '立体（3D）']
    ]
  },
  {
    key: 'orientation',
    label: '横着玩还是竖着玩',
    options: [
      ['auto', '由 AI 定'],
      ['landscape', '横着玩'],
      ['portrait', '竖着玩']
    ]
  },
  {
    key: 'animation',
    label: '主角怎么动',
    options: [
      ['auto', '由 AI 定'],
      ['static', '一张图，不换动作'],
      ['frames', '一帧一帧画动作'],
      ['bones', '能换装、换表情'],
      ['spine', 'Spine（第三方）']
    ]
  },
  {
    key: 'build',
    label: '做多少',
    options: [
      ['core', '先做第一版给我试'],
      ['whole', '一次做完']
    ]
  }
];

const ANIMATION_HINTS: Record<SparkChoices['animation'], string> = {
  auto: 'AI 按玩法选。动作多、要换装或换表情的主角，适合选“能换装、换表情”。',
  static: '主角只用一张图，适合只会移动、转身或变大变小的主角。',
  frames: '走路、攻击这些动作一张一张画出来，再连着放。',
  bones: '主角用白鹭龙骨拼成，动作能叠加，也能换装、换表情，之后可在「复古」模式接着改。',
  spine: 'Spine 4.3 使用独立播放器。请核对授权。RSDK 原生打包须另配游戏入口。'
};

const EXAMPLES: [string, string][] = [
  [
    '弹反首领战：深渊荧光潜艇',
    '深海荧光潜艇寻宝，贴近鱼雷触发极限擦弹，按空格释放超频声呐把敌弹完美弹反轰向深海克拉肯巨兽'
  ],
  [
    '物理弹球破阵：赛博棱镜扣杀',
    '赛博棱镜魔法弹球破阵，接球瞬间按空格打出烈焰重扣引爆炸药晶砖，三选一分裂多球击败主核'
  ],
  ['假动作音游：太虚剑律连斩', '古风剑仙铸剑音律对决，三轨迎击星拍识破半空变轨假动作，攒满狂热双倍连斩'],
  ['竖屏肉鸽割草：星际幸存者', '竖屏单手星际机甲幸存者，自动索敌配合环绕飞刃割草吸晶，升级三选一天降落雷决战母舰'],
  ['视野潜行博弈：夜影声波盗宝', '夜色古堡侠盗潜行夺宝，躲入树丛隐身并投掷声波诱饵引开扇形视线守卫，夺取三枚秘宝逃脱'],
  [
    '3D 立体首领战：熔炉巨像圣域',
    '做一个 3D 熔炉剑卫立体圣域世界，无敌帧冲刺唤醒四座圣坛获赐福，迎战红圈蓄力曜石巨像首领'
  ]
];

/** Who writes the game, or why nobody can, in the creator's words. */
function writerLine(ai: any) {
  const [first, ...others] = ai?.gameWriters ?? [];
  if (first) {
    const next = others.map((writer: { name: string }) => writer.name).join('、');
    return `将由 ${first.name} 按你的描述编写${next && `；它不可用时依次改用 ${next}`}。`;
  }
  if (ai?.preferredBrain === 'builtin-synth') return '已选择离线模板：只会套用六种内置玩法之一，不会按你的描述编写。';
  if (!ai?.preferredBrain || ai.preferredBrain === 'auto')
    return '还没有连接 AI：只能套用六种内置玩法之一，生成的游戏不会是你描述的内容。';
  return '你在「AI 模型中心」选定的 AI 现在不可用，生成会失败。请安装它、填写它的路径或 API 密钥。';
}

/**
 * The first screen of the new-game window: the creator's words and pictures, and whether they read a page before the
 * game is made. All else is left to the AI, and folded away for those who would rather pick it themselves.
 */
export function SparkForm({
  game,
  ai,
  pro,
  timing,
  average,
  onAiCenter,
  onModelService
}: {
  game: NewGame;
  /** What AI Center tells of the AIs, as the server does (`byokStatus`). */
  ai: any;
  /** Whether what only a professional asks for is offered too. */
  pro: boolean;
  /** How long a game takes by how much of it is built, and how long the last ones took on this computer. */
  timing: Record<SparkChoices['build'], string>;
  average: string;
  onAiCenter: () => void;
  onModelService: () => void;
}) {
  const { box, write, readers, briefFirst, readingPictures } = game;
  const { words, choices, pictures } = box;
  const field = useRef<HTMLTextAreaElement>(null);
  // The example the creator pressed while words of their own stood in the box.
  const [example, setExample] = useState('');
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [keepDecisions, setKeepDecisions] = useState(true);
  const written = words.trim() !== '';
  const online = isOnline(box);
  const in3d = isIn3d(box);
  const pages = briefFirst && readers;

  const take = (text: string) => {
    write({ words: text });
    setExample('');
    setExamplesOpen(false);
    field.current?.focus();
  };
  const offer = (text: string) => {
    const own = written && !EXAMPLES.some(([, known]) => known === words);
    if (own) setExample(text);
    else take(text);
  };

  // A pick for the hero of a 2D game is kept while the game is 3D, and does not count.
  const picked = { ...choices, ...(in3d && { animation: 'auto' as const }) };
  const motion = picked.animation === 'auto' ? (requestedMotion(words) ?? 'auto') : picked.animation;
  // It brings a service of its own with it, so it is out in the open once their words are of playing together.
  const together = suggestsOnline(words) || /联机|对战|一起玩/.test(words);
  const onlineChoice = (
    <label className="egs-choice">
      <input
        type="checkbox"
        data-testid="spark-egs"
        checked={online}
        onChange={e => write({ online: e.target.checked })}
      />
      联机游戏 · EGS
      {online && <small>开工时在这台电脑上准备好联机服务，没有就下载一份</small>}
    </label>
  );
  const settled = [
    ...CHOICES.flatMap(({ key, options }) =>
      options.slice(1).flatMap(([value, label]) => (picked[key] === value ? [label] : []))
    ),
    ...(online && !together ? ['联机'] : [])
  ];

  return (
    <>
      <div className={`spark-writer ${ai?.gameWriters?.length ? '' : 'missing'}`} data-testid="spark-writer">
        <span>{writerLine(ai)}</span>
        <button type="button" onClick={onAiCenter}>
          AI 模型中心
        </button>
      </div>
      <form
        className="spark-form"
        onSubmit={e => {
          e.preventDefault();
          game.submit(false, keepDecisions);
        }}
      >
        <label className="spark-prompt" htmlFor="spark-idea">
          你想做什么游戏？<small>一两句话就能开始</small>
        </label>
        <textarea
          id="spark-idea"
          ref={field}
          autoFocus
          data-testid="new-spark-textarea"
          className="field-textarea"
          rows={4}
          aria-label="你想做的游戏"
          placeholder="例如，做一款竖屏寻宝游戏。轻点屏幕发出声呐，照亮深海里的宝箱，也会惊醒海怪。"
          value={words}
          onChange={e => write({ words: e.target.value })}
        />
        {together && onlineChoice}

        {game.carry.length > 0 && (
          <label className="egs-choice spark-brief">
            <input
              type="checkbox"
              data-testid="spark-keep-decisions"
              checked={keepDecisions}
              onChange={e => setKeepDecisions(e.target.checked)}
            />
            <span>
              沿用上一页的选择<small>{game.carry.join(' · ')}</small>
            </span>
          </label>
        )}
        <button
          type="button"
          className="spark-example-toggle"
          aria-expanded={examplesOpen}
          aria-controls="spark-examples"
          onClick={() => setExamplesOpen(value => !value)}
        >
          {examplesOpen ? '收起示例' : '看看 6 个示例'}
        </button>
        <div id="spark-examples" className="spark-examples">
          {EXAMPLES.map(([label, text]) => (
            <button key={label} type="button" onClick={() => offer(text)}>
              {label}
            </button>
          ))}
        </div>
        {example && (
          <div className="spark-ask" role="group" aria-label="用例子换掉你写的？" data-testid="spark-example-ask">
            <span>用例子换掉你写的？</span>
            <button type="button" data-testid="spark-example-take" onClick={() => take(example)}>
              换掉
            </button>
            <button type="button" autoFocus data-testid="spark-example-keep" onClick={() => take(words)}>
              算了
            </button>
          </div>
        )}

        <AddedPictures
          pictures={pictures}
          onRemove={at => write({ pictures: pictures.filter((_, index) => index !== at) })}
        />
        <div className="spark-row">
          <PictureButton testId="spark-files" onFiles={files => void game.addPictures(files)}>
            {readingPictures ? '正在读取图片…' : '添加参考图（可选）'}
          </PictureButton>
          <small>视频请先截几张图</small>
        </div>

        <details className="spark-settings">
          <summary data-testid="spark-settings">
            更多设置{settled.length ? `：${settled.join('、')}` : '（不选就由 AI 定）'}
          </summary>
          <div className="spark-choices" data-testid="spark-choices">
            {CHOICES.map(({ key, label, options }) => {
              const animation = key === 'animation';
              const off = animation && in3d;
              const offered = options.filter(([value]) => value !== 'spine' || pro || choices.animation === 'spine');
              return (
                <div
                  key={key}
                  className="spark-choice-row"
                  role="radiogroup"
                  aria-label={label}
                  aria-describedby={animation ? 'spark-animation-hint' : undefined}
                >
                  <span className="spark-choice-label">{label}</span>
                  <div className="spark-choice-options">
                    {offered.map(([value, name]) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={picked[key] === value}
                        data-testid={`spark-choice-${key}-${value}`}
                        className={`spark-choice ${picked[key] === value ? 'active' : ''}`}
                        disabled={off}
                        onClick={() => write({ choices: { ...choices, [key]: value } })}
                      >
                        {off && value === 'auto' ? '模型动作' : name}
                      </button>
                    ))}
                    {/* With a page to read, the AI judges it and the page tells. */}
                    {key === 'dimension' && choices.dimension === 'auto' && written && !pages && (
                      <span className="spark-choice-dimension" data-testid="spark-dimension-hint" aria-live="polite">
                        按描述会做成{in3d ? '立体（3D）' : '平面（2D）'}
                      </span>
                    )}
                    {animation && (
                      <span
                        id="spark-animation-hint"
                        className="spark-choice-hint"
                        data-testid="spark-animation-hint"
                        aria-live="polite"
                      >
                        {in3d
                          ? '立体角色先用模型文件（GLB、glTF）自带的动作；没带动作的，要另外做。'
                          : ANIMATION_HINTS[motion]}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {in3d && ai && (!ai.modelService || ai.autoFill3dModels) && (
            <div className="spark-writer missing" data-testid="spark-model-service">
              <span>
                {ai.modelService
                  ? `已打开自动生成：游戏做好后，${ai.modelService.name} 会生成最多 8 个模型，换掉代码里建的模型，并用掉你在该服务的点数。`
                  : '不用准备模型：AI 会直接用代码建模，造型、材质和动作都按你的描述做。想用别的建模服务，可以另外设置。'}
              </span>
              <button type="button" onClick={onModelService}>
                去设置
              </button>
            </div>
          )}
          {!together && onlineChoice}
        </details>

        {box.why && (
          <div className="guided-error" data-testid="spark-error" role="alert">
            {box.why}
          </div>
        )}

        <label className="egs-choice spark-brief">
          <input
            type="checkbox"
            data-testid="spark-brief"
            checked={pages}
            disabled={!readers}
            onChange={e => game.setBriefFirst(e.target.checked)}
          />
          <span>
            开工前先给我看一页说明
            <small>
              {readers ? '先看 AI 有没有听懂你的想法，不对就改，点头再开工' : '连接能写游戏的 AI 以后才有这一页'}
            </small>
          </span>
        </label>

        <div className="spark-foot">
          <button
            type="button"
            className="link-button"
            data-testid="spark-mode-guided"
            disabled={readingPictures || !written}
            onClick={() => game.submit(true, keepDecisions)}
          >
            分步创作
            <span>自己挑画风、角色、玩法和音乐</span>
          </button>
          <div className="spark-submit">
            <small data-testid="first-play-timing">
              {pages ? '预计 1 到 3 分钟' : `${timing[choices.build]}${average}`}
            </small>
            <button
              type="submit"
              data-testid="new-spark-submit"
              className="btn-primary"
              disabled={readingPictures || !written}
            >
              {pages ? '写一页说明给我看' : '直接开工'}
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
