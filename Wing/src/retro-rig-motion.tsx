// SPDX-License-Identifier: Apache-2.0
// A response belongs only to the active rig revision. Closing the dialog
// cancels the preview and cannot leave a late action in another project.
import React, { useEffect, useRef, useState } from 'react';
import type { MotionReport } from '../server/retro-motion-sample.mjs';
import type { Animations } from './retro-rig-model';

const diagnosticLabels = { overlap: '穿插', disconnect: '脱节', float: '悬空', timing: '节奏' };
const trackLabels = { rotate: '旋转', translatex: '横移', translatey: '纵移' };
type Diagnosis = {
  observation: string;
  findings: {
    kind: keyof typeof diagnosticLabels;
    bone: string;
    frame: number;
    time: number;
    reason: string;
    protectedBeat?: string;
    edits: { channel: keyof typeof trackLabels; key: number; delta: number; shift: number }[];
  }[];
};
export type MotionDraft = {
  diagnosis?: Diagnosis;
  factor?: number;
  reference?: string;
  review?: MotionReport;
  name: string;
  animation: Animations[string];
  version: string;
  summary: string;
};
type MotionFrame = { time: number; degrees: number };
type MotionSheet = {
  sheet: string;
  frames: MotionFrame[];
  provider: string;
  origin?: string;
  model?: string;
  digest: string;
  review: MotionReport;
};
type VisualDraft = MotionDraft & {
  comparison: { sheet: string; frames: MotionFrame[]; clipped: boolean };
  review: MotionReport;
};

type Direction = NonNullable<MotionReport['direction']>;
const beatLabels = {
  start: '开始',
  before: '事件前',
  event: '事件点',
  counter: '反向蓄势',
  peak: '转角峰值',
  follow: '子骨峰值',
  warning: '提醒',
  end: '结束',
  sample: '补样'
};
const secondsText = (time: number) => time.toFixed(3) + ' 秒';
const percent = (value: number | null) => (value === null ? '—' : value.toFixed(1) + '%');
function followTime({ followMs }: Direction) {
  if (followMs === null) return '—';
  if (followMs === 0) return '同时';
  return (followMs < 0 ? '早 ' : '晚 ') + Math.abs(followMs) + ' 毫秒';
}

function MotionDirection({
  original,
  copy,
  seek
}: {
  original?: Direction;
  copy?: Direction;
  seek?: (bone: string, time: number) => void;
}) {
  if (!original) return null;
  const { bone, point } = original;
  const compare = (show: (value: Direction) => string) => (copy ? show(original) + ' → ' + show(copy) : show(original));
  return (
    <details className="rr-direction" data-testid="retro-motion-direction" open={!!seek}>
      <summary>
        动作节拍 · {bone}　<span>最大转角 {compare(d => d.excursionDegrees.toFixed(1) + '°')}</span>
      </summary>
      {copy && <small>数值为原版 → 副本。两张样张都按原版的时刻排列。</small>}
      <p>
        峰值时刻 {compare(d => (d.excursionDegrees ? secondsText(d.peakTime) : '—'))} · 首尾角差{' '}
        {compare(d => d.returnDegrees.toFixed(1) + '°')}
      </p>
      <p>
        跟踪点 {point} · 路程 {compare(d => percent(d.pathPercent))} · 首尾间距 {compare(d => percent(d.gapPercent))}
        （占身高）
      </p>
      {(original.followMs !== null || (copy && copy.followMs !== null)) && (
        <p>
          转角峰值 · 子骨 {point} 相对 {bone} {compare(followTime)}
        </p>
      )}
      <div className="rr-beats" data-testid="retro-motion-beats">
        {original.marks.map(({ time, kind }, i) => {
          const target = kind === 'follow' ? point : bone;
          const label = (
            <>
              <span>{beatLabels[kind]}</span>
              {secondsText(time)}
            </>
          );
          return seek ? (
            <button
              key={i}
              type="button"
              data-kind={kind}
              title={'定位到 ' + target}
              onClick={() => seek(target, time)}
            >
              {label}
            </button>
          ) : (
            <span key={i} data-kind={kind}>
              {label}
            </span>
          );
        })}
      </div>
      <small>
        {seek && '点击节拍定位到时间轴。'}
        {original.truncated || copy?.truncated ? '采样数量有限，已对时刻做取舍。' : ''}
        转角从起始姿势算起。请结合实际画面判断动作效果。
      </small>
    </details>
  );
}

export function MotionPanel({
  source,
  projectKey,
  bone,
  clip,
  seconds,
  skin,
  attached,
  apply,
  close
}: {
  source: { projectId: string; slotId: string; version: string; document: { animations: Animations } };
  projectKey: string;
  bone: string;
  clip: string;
  seconds: number;
  skin: string;
  attached: boolean;
  apply: (draft: MotionDraft) => void;
  close: () => void;
}) {
  const [mode, setMode] = useState(/head|头/i.test(bone) ? 'nod' : /arm|hand|臂|手/i.test(bone) ? 'swing' : 'breath');
  const [name, setName] = useState('');
  const [duration, setDuration] = useState('1.2');
  const [prompt, setPrompt] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [issue, setIssue] = useState('');
  const [visual, setVisual] = useState(false);
  const [preview, setPreview] = useState<MotionSheet>();
  const [candidate, setCandidate] = useState<VisualDraft>();
  const [showCopy, setShowCopy] = useState(false);
  const [sheetReady, setSheetReady] = useState(false);
  const change =
    preview && candidate
      ? preview.frames
          .map((frame, i) => ({
            index: i + 1,
            time: frame.time,
            delta: candidate.comparison.frames[i].degrees - frame.degrees
          }))
          .reduce((a, b) => (Math.abs(a.delta) > Math.abs(b.delta) ? a : b))
      : null;
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [unchanged, setUnchanged] = useState<{ diagnosis: Diagnosis; unchanged: string }>();
  const [detail, setDetail] = useState(0);
  const inspect = mode === 'inspect';
  const diagnosis = candidate?.diagnosis ?? unchanged?.diagnosis;
  const protectedFrames = new Set(diagnosis?.findings.filter(item => item.protectedBeat).map(item => item.frame));
  const otherProtected = [...protectedFrames].filter(frame => frame !== detail).sort((a, b) => a - b);
  const brief =
    prompt.trim() ||
    (inspect ? '检查穿插、脱节、悬空和节奏。保留有意的蓄力、停顿、夸张表演和遮挡。拿不准的节奏问题只提示。' : '');
  const refine = mode === 'refine' || inspect;
  const ai = mode === 'ai' || refine;
  useEffect(() => {
    dialog.current?.showModal();
    return () => pending.current?.abort();
  }, []);
  useEffect(() => {
    // A confirmation below the fold must reveal the next sheet from the top.
    dialog.current?.scrollTo(0, 0);
  }, [preview, candidate, unchanged]);
  function dismiss() {
    pending.current?.abort();
    close();
  }
  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current || unchanged || (preview && !sheetReady)) return;
    const action = name.trim();
    if (!action || Object.hasOwn(source.document.animations, action)) return setIssue('请输入未占用的新动作名。');
    if (ai && !brief) return setIssue('请描述你希望角色做的动作。');
    if (candidate) {
      try {
        apply(candidate);
      } catch (error) {
        setIssue(error instanceof Error ? error.message : '请重新打开。');
      }
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setWaiting(true);
    setIssue('');
    try {
      const reply = await fetch('/api/projects/' + encodeURIComponent(source.projectId) + '/retro-motion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-wing-project-key': projectKey },
        signal: request.signal,
        body: JSON.stringify({
          slotId: source.slotId,
          version: source.version,
          name: action,
          mode: refine ? 'ai' : mode,
          bone,
          duration: refine ? Math.max(0.2, seconds) : Number(duration),
          ...(refine ? { reference: clip } : {}),
          ...(refine && visual ? { visual: preview?.digest ?? 'preview', skin: skin || undefined } : {}),
          ...(inspect ? { inspect: true } : {}),
          ...(ai ? { prompt: brief } : {})
        })
      });
      const result = await reply.json();
      if (request.signal.aborted) return;
      if (!reply.ok) throw Error(result.error || '生成动作失败。');
      if (
        result.version !== source.version ||
        result.name !== action ||
        result.reference !== (refine ? clip : undefined)
      )
        throw Error('当前角色已变化，请重新打开。');
      if (refine && visual) {
        if (!preview) {
          if (
            !result.sheet?.startsWith('data:image/png;base64,') ||
            !/^[0-9a-f]{64}$/.test(result.digest) ||
            result.frames?.length !== 8 ||
            !result.review ||
            !result.provider
          )
            throw Error('没有收到有效的动作样张。');
          setSheetReady(false);
          setPreview(result);
          return;
        }
        if (inspect) {
          if (!result.diagnosis?.observation || !Array.isArray(result.diagnosis.findings))
            throw Error('检查结果缺失，已保留原版。');
          if (result.unchanged) {
            setUnchanged(result);
            return;
          }
        }
        if (
          !result.animation?.bones ||
          !result.comparison?.sheet?.startsWith('data:image/png;base64,') ||
          result.comparison.frames?.length !== 8 ||
          !result.review
        )
          throw Error('未能比较精修后的动作，已保留原版。');
        setSheetReady(false);
        setDetail(
          result.diagnosis?.findings.find((item: Diagnosis['findings'][number]) => item.edits.length)?.frame ?? 0
        );
        setCandidate(result);
        setShowCopy(true);
        return;
      }
      if (!result.animation?.bones) throw Error('没有收到有效的动作。');
      apply(result);
    } catch (error) {
      if (!request.signal.aborted) setIssue(error instanceof Error ? error.message : '生成失败，请重试。');
    } finally {
      if (!request.signal.aborted) {
        pending.current = null;
        setWaiting(false);
      }
    }
  }
  return (
    <dialog
      className={preview ? 'rr-panel rr-sheet' : 'rr-panel'}
      aria-label="生成动作"
      ref={dialog}
      onCancel={dismiss}
    >
      <header>
        <strong>
          {unchanged ? '动作检查结果' : candidate ? '对比精修副本' : preview ? '确认动作样张' : '生成动作'}
        </strong>
        <button type="button" aria-label="取消生成" onClick={dismiss}>
          ×
        </button>
      </header>
      <form onSubmit={generate}>
        {preview ? (
          <>
            <small>
              「{clip}」{!unchanged && `→「${name.trim()}」`} · {preview.review.skin} · {inspect ? '全身' : bone} ·{' '}
              {seconds.toFixed(2)} 秒
            </small>
            <div className="rr-row">
              <strong>{detail && candidate ? '已保存动作 / 精修副本' : showCopy ? '精修副本' : '已保存动作'}</strong>
              {diagnosis && diagnosis.findings.length > 0 && (
                <select
                  aria-label={candidate ? '对照画面' : '定位原版画面'}
                  data-testid="retro-motion-frame"
                  value={detail}
                  onChange={e => setDetail(Number(e.target.value))}
                >
                  <option value={0}>完整八帧</option>
                  {[...new Set(diagnosis.findings.map(item => item.frame))]
                    .sort((a, b) => a - b)
                    .map(i => (
                      <option key={i} value={i}>
                        第 {i} 帧 · {secondsText(preview.frames[i - 1].time)}
                        {protectedFrames.has(i) ? ' · 保留节拍' : ''}
                      </option>
                    ))}
                </select>
              )}
              {candidate && !detail && (
                <button
                  type="button"
                  data-testid="retro-motion-compare"
                  disabled={!sheetReady}
                  onClick={() => setShowCopy(!showCopy)}
                >
                  {showCopy ? '查看原版' : '查看副本'}
                </button>
              )}
            </div>
            {detail > 0 && (
              <div className="rr-side-by-side" data-testid="retro-motion-pair">
                {(candidate ? [preview.sheet, candidate.comparison.sheet] : [preview.sheet]).map((sheet, i) => (
                  <div
                    role="img"
                    key={i}
                    aria-label={(i ? '副本' : '原版') + '第' + detail + '帧'}
                    style={{
                      backgroundImage: 'url(' + sheet + ')',
                      backgroundPosition: (((detail - 1) % 4) * 100) / 3 + '% ' + (detail > 4 ? '100%' : '0%')
                    }}
                  />
                ))}
              </div>
            )}
            <img
              key={showCopy ? 'candidate' : 'original'}
              data-testid="retro-motion-sheet"
              onLoad={e => {
                const img = e.currentTarget;
                if (img.naturalWidth !== 1000 || img.naturalHeight !== 720) {
                  setSheetReady(false);
                  setIssue('画面尺寸不符，请重新预览。');
                } else if (!candidate || showCopy) setSheetReady(true);
              }}
              onError={() => {
                setSheetReady(false);
                setIssue('样张未能显示，请重新预览。');
              }}
              src={showCopy && candidate ? candidate.comparison.sheet : preview.sheet}
              style={{
                display: detail ? 'none' : undefined,
                maxWidth: '100%',
                width: 'auto',
                maxHeight: '42vh',
                alignSelf: 'center',
                objectFit: 'contain'
              }}
              alt={showCopy ? '精修副本的八帧样张' : '已保存动作的八帧样张'}
            />
            {diagnosis && (
              <section data-testid="retro-motion-diagnosis" style={{ overflowWrap: 'anywhere' }}>
                <p>
                  {diagnosis.observation}
                  {detail > 0 && otherProtected.length > 0 && (
                    <small> 第 {otherProtected.join('、')} 帧有保留的节拍，可切换画面查看原因。</small>
                  )}
                </p>
                {diagnosis.findings
                  .filter(item => !detail || item.frame === detail)
                  .map((item, i) => (
                    <p key={i}>
                      <strong>
                        {diagnosticLabels[item.kind]} · 第 {item.frame} 帧 · {secondsText(item.time)} · {item.bone}
                      </strong>
                      <br />
                      {item.reason}
                      <br />
                      {item.protectedBeat && (
                        <>
                          <strong>{item.protectedBeat}</strong>
                          <br />
                        </>
                      )}
                      <small>
                        {candidate && item.protectedBeat && item.edits.length > 0 && '副本调整 · '}
                        {candidate && item.edits.length
                          ? item.edits
                              .map(e => {
                                const key = candidate.animation.bones?.[item.bone]?.[e.channel]?.[e.key];
                                const delta = e.delta * (candidate.factor ?? 1);
                                return (
                                  trackLabels[e.channel] +
                                  ' · ' +
                                  secondsText(key?.time ?? 0) +
                                  (delta
                                    ? ' · ' +
                                      (delta > 0 ? '+' : '') +
                                      Number(delta.toFixed(3)) +
                                      (e.channel === 'rotate' ? '°' : '')
                                    : '') +
                                  (e.shift ? ' · 已调整节拍' : '')
                                );
                              })
                              .join(' / ')
                          : '仅提示，未改动'}
                      </small>
                    </p>
                  ))}
                {unchanged && <p role="status">{unchanged.unchanged}</p>}
                {candidate?.factor === 0.5 && <small>完整调整未通过检查，副本采用一半改动幅度。</small>}
              </section>
            )}
            {!inspect && (!candidate || candidate.review.direction) && (
              <MotionDirection
                key={candidate ? 'copy' : 'saved'}
                original={preview.review.direction}
                copy={candidate?.review.direction}
              />
            )}
            {candidate ? (
              <>
                {!inspect && <p style={{ overflowWrap: 'anywhere' }}>{candidate.summary}</p>}
                {candidate.comparison.sheet === preview.sheet ? (
                  <small role="status">这八帧未见画面变化，请在时间轴复核帧间动作。</small>
                ) : (
                  !inspect &&
                  change && (
                    <small>
                      八帧中「{bone}」角度变化最大的是第 {change.index} 帧 · {secondsText(change.time)} ·{' '}
                      {change.delta.toFixed(1)}°
                    </small>
                  )
                )}
                <small>
                  全身局部旋转峰值 {preview.review.peakDegreesPerSecond.toFixed(1)} →{' '}
                  {candidate.review.peakDegreesPerSecond.toFixed(1)}°/秒 · 抽检提示 {preview.review.issues.length} →{' '}
                  {candidate.review.issues.length} 条
                </small>
                {candidate.comparison.clipped && <small role="status">副本网格可能超出画面，请检查动作幅度。</small>}
                {candidate.review.issues.slice(0, 2).map((p, i) => (
                  <small key={i}>
                    {secondsText(p.time)} · {p.bone} · {motionIssue(p.kind)}
                  </small>
                ))}
              </>
            ) : unchanged ? null : (
              <>
                {preview.origin && (
                  <small data-testid="retro-motion-recipient" style={{ overflowWrap: 'anywhere' }}>
                    接收服务 · {preview.origin} · {preview.model}
                  </small>
                )}
                <small>
                  {waiting ? '已请求精修，可取消并保留原版。' : '从左至右，先上后下。确认后才会发送。'} 由{' '}
                  {preview.provider}{' '}
                  {inspect
                    ? '接收八帧角色画面、描述、骨骼层级与姿势、各关节坐标、可调关键帧数值和抽检提示。'
                    : '接收这张含角色画面的八帧样张，以及动作描述、骨骼信息、角度、关节坐标、匿名事件时刻、节拍测量和检测提示。'}
                  {preview.provider === '本机 Codex' ? '本机助手也可能访问云端模型。' : ''}
                  不发送原始图集、事件名或事件参数。
                </small>
                <small style={{ overflowWrap: 'anywhere' }}>
                  {inspect ? '质检要求' : '精修要求'} · {brief}
                </small>
              </>
            )}
            <button
              type="button"
              disabled={waiting}
              onClick={() => {
                setPreview(undefined);
                setCandidate(undefined);
                setUnchanged(undefined);
                setDetail(0);
                setShowCopy(false);
                setIssue('');
              }}
            >
              返回修改要求
            </button>
          </>
        ) : (
          <>
            <label>
              动作名
              <input
                data-testid="retro-motion-name"
                autoFocus
                required
                disabled={waiting}
                value={name}
                maxLength={64}
                placeholder="新动作名称"
                onChange={e => setName(e.target.value)}
              />
            </label>
            <label>
              动作来源
              <select
                data-testid="retro-motion-kind"
                disabled={waiting}
                value={mode}
                onChange={e => {
                  setMode(e.target.value);
                  setVisual(e.target.value === 'inspect');
                  if (e.target.value === 'inspect' && !name.trim()) {
                    let n = 1,
                      next;
                    do {
                      next = Array.from(clip).slice(0, 26).join('') + '_fix' + n++;
                    } while (Object.hasOwn(source.document.animations, next));
                    setName(next);
                  }
                  setIssue('');
                }}
              >
                <option value="ai">AI · 按描述编排</option>
                <option value="inspect" disabled={!clip || seconds < 0.2 - 1e-6 || seconds > 12}>
                  AI · 全身看图检查与局部修复
                </option>
                <option value="refine" disabled={!clip || seconds < 0.2 - 1e-6 || seconds > 12}>
                  AI · 精修当前骨骼的旋转
                </option>
                <option value="nod">本地 · 点头</option>
                <option value="swing">本地 · 摆动</option>
                <option value="jump">本地 · 弹跳</option>
                <option value="breath">本地 · 呼吸</option>
              </select>
            </label>
            <label>
              时长（秒）
              <input
                type="number"
                required
                min="0.2"
                max="12"
                step="0.01"
                disabled={waiting || refine}
                value={refine ? seconds.toFixed(3) : duration}
                onChange={e => setDuration(e.target.value)}
              />
            </label>
            {ai ? (
              <>
                <div className="rr-create">
                  <label>
                    {inspect ? '动作意图（选填）' : '动作描述'}
                    <textarea
                      data-testid="retro-motion-prompt"
                      required={!inspect}
                      disabled={waiting}
                      rows={3}
                      value={prompt}
                      maxLength={1000}
                      onChange={e => setPrompt(e.target.value)}
                      placeholder={
                        inspect
                          ? '例如，挥剑前刻意后仰蓄力，停半拍，再夸张地甩开手臂。'
                          : refine
                            ? '例如，手臂起势提前些，停顿后再轻轻放下。'
                            : '例如，先微微低头，再抬起手臂挥两下，最后轻轻回到站姿。'
                      }
                    />
                  </label>
                </div>
                {refine && !inspect && (
                  <label>
                    <input
                      type="checkbox"
                      style={{ flex: 'none', width: 'auto' }}
                      data-testid="retro-motion-visual"
                      checked={visual}
                      disabled={waiting || !attached}
                      onChange={e => {
                        setVisual(e.target.checked);
                        setIssue('');
                      }}
                    />
                    按画面精修 · 先在本机预览八帧
                  </label>
                )}
                <small>
                  {inspect ? (
                    <>
                      从「{clip}
                      」全身选八帧，检查穿插、脱节、悬空和节奏。只建议调整问题部位的已有旋转、位移和节拍。保留原画、原动作和事件。确认后还会发送可调关键帧数值与检测提示。
                    </>
                  ) : refine ? (
                    <>
                      复制「{clip}」，只重采样「{bone}」的旋转轨道，保留其他轨道与事件。额外发送该骨骼的 13
                      个角度样本、匿名事件时刻、节拍测量和检测提示。事件名称和参数留在本机。
                    </>
                  ) : (
                    <>以「{bone}」为重点，允许多根骨骼联动。</>
                  )}
                  将描述、时长、角色高度、全部骨骼的名称、层级、初始位置和旋转交给当前助手。
                  {visual ? '确认后会额外发送角色样张和关节坐标。' : '原画留在本机。'}
                </small>
              </>
            ) : (
              <small>只为「{bone}」生成关键帧。选择根骨骼可带动全身。全程离线。</small>
            )}
            {!attached && (
              <small role="status" data-testid="retro-motion-unbound">
                「{bone}」在当前皮肤下没有带动部件。可继续编辑辅助骨，或选中已绑定图像的骨骼查看角色动作。
              </small>
            )}
          </>
        )}
        {issue && (
          <p role="alert" className="rr-error">
            {issue}
          </p>
        )}
        <button
          key={candidate ? 'apply' : preview ? 'send' : 'preview'}
          className="btn-primary"
          data-testid="retro-motion-submit"
          type="submit"
          disabled={!!unchanged || waiting || (!!preview && !sheetReady)}
        >
          {unchanged
            ? '已保留原版'
            : waiting
              ? '生成中…'
              : candidate
                ? protectedFrames.size > 0
                  ? '将完整副本加入草稿'
                  : '将副本加入草稿'
                : preview
                  ? inspect
                    ? '确认发送样张并检查'
                    : '确认发送样张并精修'
                  : visual
                    ? '生成本地样张'
                    : '生成并预览草稿'}
        </button>
        <small>
          {diagnosis && detail > 0 ? '选择「完整八帧」查看所有诊断。' : ''}
          {unchanged ? '原动作保持不变，未创建副本。' : '可撤销、逐帧修改。点击「保存动画」才会写入项目。'}
        </small>
      </form>
    </dialog>
  );
}

const issues: Record<string, string> = {
  'angular-speed': '快速旋转',
  'joint-speed': '关节突移',
  inversion: '网格翻转',
  collapse: '网格塌陷',
  stretch: '网格拉伸'
};
export const motionIssue = (kind: string) => issues[kind] ?? kind;
export function MotionReview({
  clip,
  report,
  close,
  seek
}: {
  clip: string;
  report: MotionReport;
  close: () => void;
  seek: (bone: string, time: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} className="rr-panel rr-transfer" aria-label="动作检查" onCancel={close}>
      <header>
        <strong>动作检查 · {clip}</strong>
        <button aria-label="关闭动作检查" type="button" onClick={close}>
          ×
        </button>
      </header>
      <p>
        {report.skin ? '皮肤 ' + report.skin + ' · ' : ''}
        {report.complete ? '抽检' : '部分抽检'} {report.samples} 帧 · {report.triangles.toLocaleString()} 次三角形对比
      </p>
      <small>局部旋转峰值 {report.peakDegreesPerSecond.toFixed(1)}°/秒。只比较与初始姿势相同的附件。</small>
      <MotionDirection original={report.direction} seek={seek} />
      {!report.triangles && <p>没有可对比的三角形，本次仅检查速度。请确认皮肤和附件。</p>}
      {report.issues.length === 0 ? (
        <p>{report.triangles ? '抽样中未发现速度或网格异常。' : '抽样中未发现速度异常。'}</p>
      ) : (
        <>
          <small>点击定位首个异常帧。刻意设计的快速运动、挤压或镜像也可能触发提示。</small>
          {report.issues.map((p, i) => (
            <button key={i} type="button" onClick={() => seek(p.bone, p.time)}>
              {secondsText(p.time)} · {p.bone}
              {p.slot ? ' / ' + p.slot : ''} · {motionIssue(p.kind)}
            </button>
          ))}
        </>
      )}
      <small>请在游戏镜头下复核脚底接触、遮挡关系和动作衔接。</small>
    </dialog>
  );
}
