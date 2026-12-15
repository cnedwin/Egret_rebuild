// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useRef, useState } from 'react';
import { portraitArtwork, type Guides, type Prepared, type Size } from './retro-rig-portrait';

const layerNames = {
  arm_back: '左臂',
  torso: '衣身',
  arm_front: '右臂',
  leg_back: '左腿',
  head: '头部',
  leg_front: '右腿',
  ground_shadow: '地影'
};
type Layer = Size & { name: keyof typeof layerNames; png: string };
type LayerResult = { layers: Layer[]; repairedPixels: number };

type Owner = { projectId: string; projectKey: string };
type Consent = { sheet: string; provider: string; origin?: string; model?: string; digest: string };
type Suggestion = LayerResult & { guides: Guides; unchanged: boolean };
export function LayerSheet({
  draft,
  projectId,
  projectKey,
  accept,
  busy
}: Owner & { draft: Prepared; accept: (guides: Guides) => void; busy: boolean }) {
  const [consent, setConsent] = useState<Consent>();
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [original, showOriginal] = useState(false);
  const [pending, wait] = useState(false);
  const sending = useRef<AbortController | null>(null);
  useEffect(() => () => sending.current?.abort(), []);
  async function review() {
    if (pending || busy || !draft.guides) return;
    const controller = new AbortController();
    sending.current = controller;
    const { signal } = controller;
    wait(true);
    fail('');
    focus(undefined);
    try {
      const response = await fetch('/api/projects/' + encodeURIComponent(projectId) + '/retro-layer-advice', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', 'x-wing-project-key': projectKey },
        body: JSON.stringify({
          artwork: portraitArtwork(draft.data, draft.joints, draft.guides),
          visual: consent?.digest ?? 'preview'
        })
      });
      const data = await response.json();
      signal.throwIfAborted();
      if (!response.ok) throw Error(data?.error || '未能获得分界建议。');
      if (!consent) setConsent(data);
      else {
        setConsent(undefined);
        setSuggestion(data);
      }
    } catch (reason) {
      if (!signal.aborted) {
        setConsent(undefined);
        fail(reason instanceof Error ? reason.message : '未能获得分界建议。');
      }
    } finally {
      if (!signal.aborted) wait(false);
    }
  }
  const [result, setResult] = useState<LayerResult>();
  const [selected, focus] = useState<string>();
  const [error, fail] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function preview() {
      const artwork = portraitArtwork(draft.data, draft.joints, draft.guides);
      const response = await fetch('/api/retro/artwork-layers', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artwork })
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data?.layers) || !data.layers.length)
        throw Error(data?.error || '暂时无法预览切层，请返回检查分界线。');
      if (!signal.aborted) setResult(data);
    }
    preview().catch(reason => {
      if (!signal.aborted) fail(reason instanceof Error ? reason.message : '切层预览失败。');
    });
    return () => controller.abort();
  }, [draft]);
  const order = Object.keys(layerNames);
  const active = suggestion && !original ? suggestion : result;
  const visible = active?.layers
    .filter(p => !selected || selected === p.name)
    .sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return (
    <div className="rr-layer-sheet" data-testid="retro-layer-sheet">
      {error && (
        <small role="alert" className="rr-error">
          {error}
        </small>
      )}
      {consent ? (
        <>
          <img className="rr-cut-consent" alt="即将发送的原画与手臂、衣身样张" src={consent.sheet} />
          <small data-testid="retro-cut-recipient">
            将向 {consent.provider} {consent.origin} {consent.model}{' '}
            发送上图、原图尺寸、画面位置和两侧分界坐标。本机助手也可能使用在线模型。
          </small>
          <button type="button" disabled={pending || busy} data-testid="retro-cut-send" onClick={() => void review()}>
            {pending ? '正在检查分界…' : '确认发送并检查'}
          </button>
        </>
      ) : active ? (
        <>
          <div className="rr-layer-grid" data-zoom={!!selected}>
            {visible?.map(part => (
              <button
                type="button"
                key={part.name}
                onClick={() => focus(selected ? undefined : part.name)}
                aria-pressed={selected === part.name}
              >
                <img alt={layerNames[part.name]} src={'data:image/png;base64,' + part.png} />
                <span>
                  {layerNames[part.name]} · {part.width}×{part.height}
                </span>
              </button>
            ))}
          </div>
          <small role="status">
            {suggestion
              ? suggestion.unchanged
                ? '建议保留原分界'
                : original
                  ? '原分界'
                  : '建议分界'
              : '原画复合校验通过'}{' '}
            · 局部补绘 {active.repairedPixels} 像素
          </small>
          {suggestion
            ? !suggestion.unchanged && (
                <div className="rr-row">
                  <button type="button" data-testid="retro-cut-compare" onClick={() => showOriginal(!original)}>
                    {original ? '查看建议' : '查看原分界'}
                  </button>
                  <button
                    type="button"
                    data-testid="retro-cut-apply"
                    disabled={busy || original}
                    onClick={() => accept(suggestion.guides)}
                  >
                    采用建议并校正
                  </button>
                </div>
              )
            : draft.guides && (
                <button
                  type="button"
                  data-testid="retro-cut-advice"
                  disabled={pending || busy}
                  onClick={() => void review()}
                >
                  {pending ? '正在制作样张…' : 'AI 检查分界 · 先预览'}
                </button>
              )}
        </>
      ) : (
        !error && <small role="status">正在校验图层和遮挡补绘…</small>
      )}
    </div>
  );
}
