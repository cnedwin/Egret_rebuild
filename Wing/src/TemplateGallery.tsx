// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react';
import type { ReactNode } from 'react';

/** A template as the project hub lists it (see `decorateMeta` in `server/workspace-manager.mjs`). */
export type TemplateCard = {
  id: string;
  title: string;
  subtitle?: string;
  brief?: string;
  mode?: '2d' | '3d';
  aspect?: '16:9' | '9:16';
  starter?: boolean;
  hasGuide?: boolean;
  hasCover?: boolean;
  wow?: { zh?: string; en?: string };
  exampleOf?: string;
};

const badge = (tpl: TemplateCard) =>
  tpl.mode === '3d' ? '3D 舞台' : tpl.aspect === '9:16' ? '竖屏 9:16' : '横屏 16:9';

/** Text of a guide line: `code` and **bold** as such, the rest as it is. */
function inline(text: string): ReactNode[] {
  return text
    .split(/(`[^`]+`|\*\*[^*]+\*\*)/)
    .map((part, at) =>
      part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
        <code key={at}>{part.slice(1, -1)}</code>
      ) : part.startsWith('**') && part.endsWith('**') && part.length > 3 ? (
        <strong key={at}>{part.slice(2, -2)}</strong>
      ) : (
        part
      )
    );
}

/** A guide's Markdown as the hub shows it: headings, lists, tables kept in columns, paragraphs. */
function GuideText({ markdown }: { markdown: string }) {
  const blocks = markdown.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13, lineHeight: 1.6 }}>
      {blocks.map((block, at) => {
        const lines = block.split('\n').filter(Boolean);
        if (!lines.length) return null;
        const heading = /^(#{1,4})\s+(.*)$/.exec(lines[0]);
        if (heading && lines.length === 1) {
          const size = [0, 18, 15.5, 14, 13.5][heading[1].length];
          return (
            <strong key={at} style={{ fontSize: size, marginTop: heading[1].length <= 2 ? 6 : 2 }}>
              {inline(heading[2])}
            </strong>
          );
        }
        if (lines.every(line => line.trim().startsWith('|'))) {
          return (
            <pre
              key={at}
              style={{ margin: 0, fontSize: 12, whiteSpace: 'pre', overflowX: 'auto', fontFamily: 'inherit' }}
            >
              {lines.filter(line => !/^\|\s*-/.test(line.trim())).join('\n')}
            </pre>
          );
        }
        if (lines.every(line => /^\s*(?:[-*]|\d+\.)\s+/.test(line))) {
          return (
            <ul key={at} style={{ margin: 0, paddingLeft: 20 }}>
              {lines.map((line, item) => (
                <li key={item}>{inline(line.replace(/^\s*(?:[-*]|\d+\.)\s+/, ''))}</li>
              ))}
            </ul>
          );
        }
        if (lines[0].startsWith('```')) {
          return (
            <pre key={at} style={{ margin: 0, fontSize: 12, overflowX: 'auto' }}>
              {lines.filter(line => !line.startsWith('```')).join('\n')}
            </pre>
          );
        }
        return (
          <p key={at} style={{ margin: 0 }}>
            {inline(lines.join(' '))}
          </p>
        );
      })}
    </div>
  );
}

/**
 * The templates of the project hub: Wing's official templates first, each with a picture of its play, its wow
 * moment and its reading guide; then the first, smaller examples Wing shipped.
 */
export function TemplateGallery({
  templates,
  activeId,
  onFork,
  onPlay
}: {
  templates: TemplateCard[];
  activeId: string;
  onFork: (id: string) => void;
  onPlay: (id: string) => void;
}) {
  const [guide, setGuide] = useState<{ title: string; zh: string; en: string; lang: 'zh' | 'en' } | null>(null);
  const featured = templates.filter(tpl => !tpl.starter);
  const starters = templates.filter(tpl => tpl.starter);

  async function openGuide(tpl: TemplateCard) {
    try {
      const data = await (await fetch(`/api/projects/${encodeURIComponent(tpl.id)}/guide`)).json();
      setGuide({ title: tpl.title, zh: data.zh || '', en: data.en || '', lang: data.zh ? 'zh' : 'en' });
    } catch {}
  }

  const buttons = (tpl: TemplateCard) => (
    <div style={{ display: 'flex', gap: 6 }}>
      <button
        type="button"
        data-testid={`btn-fork-${tpl.id}`}
        className="btn-primary"
        style={{ flex: 1, justifyContent: 'center', padding: '5px 10px', fontSize: 11.5 }}
        onClick={() => onFork(tpl.id)}
      >
        🚀 克隆为我的项目
      </button>
      <button type="button" style={{ padding: '5px 10px', fontSize: 11.5 }} onClick={() => onPlay(tpl.id)}>
        👀 试玩母版
      </button>
      {tpl.hasGuide && (
        <button
          type="button"
          data-testid={`btn-guide-${tpl.id}`}
          style={{ padding: '5px 10px', fontSize: 11.5 }}
          onClick={() => void openGuide(tpl)}
        >
          📖 导读
        </button>
      )}
    </div>
  );

  return (
    <>
      {featured.length > 0 && (
        <div className="hub-grid" data-testid="featured-templates">
          {featured.map(tpl => (
            <div
              key={tpl.id}
              data-testid={`tpl-card-${tpl.id}`}
              className={`hub-card ${tpl.id === activeId ? 'active-proj' : ''}`}
              style={{ gap: 8 }}
            >
              {tpl.hasCover && (
                <img
                  src={`/api/projects/${encodeURIComponent(tpl.id)}/cover`}
                  alt={tpl.title}
                  style={{
                    width: '100%',
                    height: 150,
                    objectFit: 'cover',
                    objectPosition: 'top',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)'
                  }}
                />
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: 13.5 }}>{tpl.title}</strong>
                  <span className="cap-badge">{badge(tpl)}</span>
                </div>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {tpl.subtitle || tpl.brief}
                </span>
                {tpl.wow?.zh && (
                  <span style={{ fontSize: 11.5, lineHeight: 1.45, color: '#fcd34d' }}>✨ 惊艳点：{tpl.wow.zh}</span>
                )}
              </div>
              {buttons(tpl)}
            </div>
          ))}
        </div>
      )}

      {starters.length > 0 && (
        <>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
            入门示例：单个场景的小例子，适合看清一种写法
          </span>
          <div className="hub-grid">
            {starters.map(tpl => (
              <div
                key={tpl.id}
                data-testid={`tpl-card-${tpl.id}`}
                className={`hub-card ${tpl.id === activeId ? 'active-proj' : ''}`}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 13 }}>{tpl.title}</strong>
                    <span className="cap-badge">{badge(tpl)}</span>
                  </div>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {tpl.subtitle || tpl.brief}
                  </span>
                </div>
                {buttons(tpl)}
              </div>
            ))}
          </div>
        </>
      )}

      {guide && (
        <div className="modal-backdrop" onClick={() => setGuide(null)}>
          <div
            className="modal-card"
            data-testid="template-guide"
            style={{ width: 'min(860px, 100%)', maxHeight: '86vh', overflowY: 'auto' }}
            onClick={event => event.stopPropagation()}
          >
            <div className="modal-header">
              <h2>📖 《{guide.title}》模板导读</h2>
              <div style={{ display: 'flex', gap: 6 }}>
                {guide.zh && guide.en && (
                  <button type="button" onClick={() => setGuide({ ...guide, lang: guide.lang === 'zh' ? 'en' : 'zh' })}>
                    {guide.lang === 'zh' ? 'English' : '中文'}
                  </button>
                )}
                <button type="button" onClick={() => setGuide(null)}>
                  ✕
                </button>
              </div>
            </div>
            <GuideText markdown={guide.lang === 'zh' ? guide.zh || guide.en : guide.en || guide.zh} />
          </div>
        </div>
      )}
    </>
  );
}
