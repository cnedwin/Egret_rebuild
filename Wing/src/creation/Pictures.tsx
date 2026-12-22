// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, type ReactNode } from 'react';
import type { AttachmentItem } from '../workbench/documents';

/** A picture the creator opened to look at closely, over the whole window; a click or Escape closes it. */
export function PictureZoom({
  picture,
  onClose
}: {
  picture: { name: string; desc?: string; imageUrl?: string };
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  // At the keyboard the creator goes on from the picture they opened.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => opener?.focus();
  }, []);
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  return (
    <div
      ref={dialog}
      className="guided-zoom"
      role="dialog"
      aria-label={picture.name}
      tabIndex={-1}
      data-testid="guided-zoom"
      onClick={onClose}
    >
      <img src={picture.imageUrl} alt={picture.name} />
      <span>
        {picture.name}
        {picture.desc ? `：${picture.desc}` : ''}（点击任意处或按 Esc 关闭）
      </span>
    </div>
  );
}

/** A button that lets the creator choose pictures from their computer. */
export function PictureButton({
  testId,
  disabled = false,
  onFiles,
  children
}: {
  testId: string;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className="guided-upload"
        title="可以拖进来或粘贴。只收图片，视频请先截几张图"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        {children}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept="image/*"
        data-testid={testId}
        onChange={e => {
          const files = Array.from(e.target.files || []);
          // The same picture may be chosen again after it was taken away.
          e.target.value = '';
          if (files.length) onFiles(files);
        }}
      />
    </>
  );
}

/** What the creator is told of `what` when an AI that reads only words wrote it, and what has it written `again`. */
export function PicturesUnseen({ what, again }: { what: string; again: string }) {
  return (
    <p className="brief-note" data-testid="pictures-unseen">
      写{what}的 AI 看不了图，是只按文字写的。想照着图来，先在「AI 模型中心」换一个能看图的 AI，再{again}。
    </p>
  );
}

/** The pictures the creator added and has not sent, each with a button that takes it away. */
export function AddedPictures({ pictures, onRemove }: { pictures: AttachmentItem[]; onRemove: (at: number) => void }) {
  if (!pictures.length) return null;
  return (
    <ul className="spark-pictures" data-testid="added-pictures">
      {pictures.map(({ name, dataUrl }, at) => (
        <li key={at}>
          <img src={dataUrl} alt={name} title={name} />
          <button type="button" aria-label={`不要这张图：${name}`} title="不要这张图" onClick={() => onRemove(at)}>
            ✕
          </button>
        </li>
      ))}
    </ul>
  );
}
