// SPDX-License-Identifier: Apache-2.0
import { useLayoutEffect, useRef } from 'react';
import releases from './release-highlights.json';
import './about-wing.css';

export function AboutWing({ dark, onClose }: { dark: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      className="wing-about"
      ref={dialog}
      aria-labelledby="wing-about-title"
      data-testid="about-wing"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="wing-about-body">
        <button type="button" aria-label="关闭关于" className="wing-about-close" onClick={onClose}>
          ×
        </button>
        <div className="wing-about-brand">
          <img
            width="60"
            height="60"
            src={dark ? '/brand/svg/egret7-compact-mark-reverse.svg' : '/brand/svg/egret7-compact-mark.svg'}
            alt=""
          />
          <div>
            <h2 id="wing-about-title">
              <span>关于 </span>Egret Wing
            </h2>
            <p>
              白鹭引擎 <span>·</span> 开发者 Edwin Chen
            </p>
          </div>
        </div>
        <p className="wing-about-credit">基于 Codex / Claude Code / Antigravity</p>
        <h3>更新日志</h3>
        <div className="wing-release-list" aria-label="最近五个正式版本" role="group">
          {releases.map((row, index) => (
            <details key={row.version} open={index === 0}>
              <summary>
                <strong>v{row.version}</strong>
                {index === 0 && <span>当前版本</span>}
              </summary>
              <ul>
                {row.points.map(point => (
                  <li key={point.zh}>{point.zh}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </div>
    </dialog>
  );
}
