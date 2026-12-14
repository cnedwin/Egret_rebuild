// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Suggestion = { summary: string; patch: Record<string, any> };
const options = {
  widget: ['AI 换设计', '例如，换成敦煌配色，提高按钮文字对比度', '选中控件的文字、尺寸和配色'],
  source: ['AI 改选区', '例如，解释这段代码，或将速度改为按秒计算', '当前文件名和选中的代码'],
  pose: ['AI 调姿势', '例如，抬高手腕，向前旋转 15 度', '选中的动作、骨骼和当前帧数值']
};

export function RetroAssistant({
  kind,
  selection,
  onApply,
  disabled = false
}: {
  kind: keyof typeof options;
  selection: Record<string, unknown>;
  onApply: (patch: Record<string, any>) => void;
  disabled?: boolean;
}) {
  const [title, example, scope] = options[kind];
  const [open, show] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [pending, wait] = useState(false);
  const [error, fail] = useState('');
  const [answer, setAnswer] = useState<Suggestion | null>(null);
  const controller = useRef<AbortController | null>(null);
  const sent = useRef('');
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  function close() {
    controller.current?.abort();
    show(false);
    wait(false);
    fail('');
    setAnswer(null);
  }
  async function ask() {
    const request = new AbortController();
    controller.current = request;
    sent.current = JSON.stringify(selection);
    wait(true);
    fail('');
    setAnswer(null);
    try {
      const response = await fetch('/api/retro-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, selection, prompt }),
        signal: request.signal
      });
      const result = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) throw Error(result.error || '暂时无法获取建议');
      setAnswer(result);
    } catch (e) {
      if (!request.signal.aborted) fail(e instanceof Error ? e.message : '请求失败');
    } finally {
      if (!request.signal.aborted) wait(false);
    }
  }
  const changed = sent.current !== JSON.stringify(selection);
  return (
    <>
      <button
        type="button"
        className="retro-assist"
        data-testid={'retro-ai-' + kind}
        disabled={disabled}
        onClick={() => show(true)}
        title={disabled && kind === 'source' ? '请先选中一段代码' : title}
      >
        ✧ {title}
      </button>
      {open &&
        createPortal(
          <dialog ref={dialog} className="retro-advice" aria-label={title} onCancel={close}>
            <h3>{title}</h3>
            <p>只将{scope}和下面的要求发给已配置的模型。接受后仍可撤销。</p>
            <textarea
              autoFocus
              aria-label="调整要求"
              maxLength={1600}
              value={prompt}
              disabled={pending}
              placeholder={example}
              onChange={e => {
                setPrompt(e.target.value);
                setAnswer(null);
              }}
            />
            {error && <p role="alert">{error}</p>}
            {answer && (
              <section>
                <p>{answer.summary}</p>
                {changed ? (
                  <p role="alert">选择已变化，请重新获取建议。</p>
                ) : (
                  Object.entries(answer.patch).map(([key, value]) => (
                    <pre key={key}>
                      {key === 'replacement' ? (
                        value || '（删除所选代码）'
                      ) : (
                        <>
                          {key} {String(selection[key] ?? '默认')} → {String(value)}
                          {/^(backgroundColor|accentColor|color)$/.test(key) && (
                            <i style={{ backgroundColor: value }} />
                          )}
                        </>
                      )}
                    </pre>
                  ))
                )}
              </section>
            )}
            <footer>
              <button type="button" onClick={close}>
                {pending ? '停止等待' : '取消'}
              </button>
              <button type="button" disabled={pending || !prompt.trim() || disabled} onClick={ask}>
                {pending ? '生成中…' : answer ? '换一版' : '获取建议'}
              </button>
              {answer && Object.keys(answer.patch).length > 0 && (
                <button
                  type="button"
                  className="retro-primary"
                  disabled={changed || disabled}
                  onClick={() => {
                    dialog.current?.close();
                    onApply(answer.patch);
                    setPrompt('');
                    close();
                  }}
                >
                  应用到草稿
                </button>
              )}
            </footer>
          </dialog>,
          document.body
        )}
    </>
  );
}
