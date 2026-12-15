// SPDX-License-Identifier: Apache-2.0
// A response belongs only to the active rig revision. Closing the dialog
// cancels the preview and cannot leave a late action in another project.
import React, { useEffect, useRef, useState } from 'react';
import type { MotionReport } from '../server/retro-motion-sample.mjs';
import type { Animations } from './retro-rig-model';

export type MotionDraft = {
  reference?: string;
  review?: MotionReport;
  name: string;
  animation: Animations[string];
  version: string;
  summary: string;
};
export function MotionPanel({
  source,
  projectKey,
  bone,
  clip,
  seconds,
  attached,
  apply,
  close
}: {
  source: { projectId: string; slotId: string; version: string; document: { animations: Animations } };
  projectKey: string;
  bone: string;
  clip: string;
  seconds: number;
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
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const refine = mode === 'refine';
  const ai = mode === 'ai' || refine;
  useEffect(() => {
    dialog.current?.showModal();
    return () => pending.current?.abort();
  }, []);
  function dismiss() {
    pending.current?.abort();
    close();
  }
  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (pending.current) return;
    const action = name.trim();
    if (!action || Object.hasOwn(source.document.animations, action)) return setIssue('请输入未占用的新动作名。');
    if (ai && !prompt.trim()) return setIssue('请描述你希望角色做的动作。');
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
          ...(ai ? { prompt: prompt.trim() } : {})
        })
      });
      const result = await reply.json();
      if (request.signal.aborted) return;
      if (!reply.ok) throw Error(result.error || '生成动作失败。');
      if (
        result.version !== source.version ||
        result.name !== action ||
        result.reference !== (refine ? clip : undefined) ||
        !result.animation?.bones
      )
        throw Error('当前角色已变化，请重新打开。');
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
    <dialog className="rr-panel" aria-label="生成动作" ref={dialog} onCancel={dismiss}>
      <header>
        <strong>生成动作</strong>
        <button type="button" aria-label="取消生成" onClick={dismiss}>
          ×
        </button>
      </header>
      <form onSubmit={generate}>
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
              setIssue('');
            }}
          >
            <option value="ai">AI · 按描述编排</option>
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
                动作描述
                <textarea
                  data-testid="retro-motion-prompt"
                  required
                  disabled={waiting}
                  rows={3}
                  value={prompt}
                  maxLength={1000}
                  onChange={e => setPrompt(e.target.value)}
                  placeholder={
                    refine
                      ? '例如，手臂起势提前些，停顿后再轻轻放下。'
                      : '例如，先微微低头，再抬起手臂挥两下，最后轻轻回到站姿。'
                  }
                />
              </label>
            </div>
            <small>
              {refine ? (
                <>
                  复制「{clip}」，只重采样「{bone}」的旋转轨道，保留其他轨道与事件。额外发送该骨骼的 13
                  个角度样本和检测提示。
                </>
              ) : (
                <>以「{bone}」为重点，允许多根骨骼联动。</>
              )}
              将描述、时长、角色高度、全部骨骼的名称、层级、初始位置和旋转交给当前助手，原画留在本机。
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
        {issue && (
          <p role="alert" className="rr-error">
            {issue}
          </p>
        )}
        <button className="btn-primary" data-testid="retro-motion-submit" type="submit" disabled={waiting}>
          {waiting ? '生成中…' : '生成并预览草稿'}
        </button>
        <small>可撤销、逐帧修改。点击「保存动画」才会写入项目。</small>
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
      {!report.triangles && <p>没有可对比的三角形，本次仅检查速度。请确认皮肤和附件。</p>}
      {report.issues.length === 0 ? (
        <p>{report.triangles ? '抽样中未发现速度或网格异常。' : '抽样中未发现速度异常。'}</p>
      ) : (
        <>
          <small>点击定位首个异常帧。刻意设计的快速运动、挤压或镜像也可能触发提示。</small>
          {report.issues.map((p, i) => (
            <button key={i} type="button" onClick={() => seek(p.bone, p.time)}>
              {p.time.toFixed(2)} 秒 · {p.bone}
              {p.slot ? ' / ' + p.slot : ''} · {motionIssue(p.kind)}
            </button>
          ))}
        </>
      )}
      <small>请在游戏镜头下复核脚底接触、遮挡关系和动作衔接。</small>
    </dialog>
  );
}
