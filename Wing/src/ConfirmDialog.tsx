// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef } from 'react';
import type { MouseEvent, ReactNode } from 'react';

/** What a confirmation asks: its title, what will happen, the word of its action and whether that action destroys. */
export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

/**
 * Asks the creator before an action that cannot be taken back in one click: what it does, in their words, with the
 * safe choice focused, so that Enter or Escape keeps things as they are.
 */
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!request) return;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, onClose]);
  if (!request) return null;
  // The second click of the double click that opened the dialog may land on it, and answers nothing.
  const answered = (act: () => void) => (event: MouseEvent) => {
    if (event.detail < 2) act();
  };
  return (
    <div className="modal-backdrop confirm-backdrop" onClick={answered(onClose)}>
      <div
        className="modal-card confirm-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        data-testid="confirm-dialog"
        onClick={event => event.stopPropagation()}
      >
        <h2 id="confirm-title">{request.title}</h2>
        <div className="confirm-body">{request.body}</div>
        <div className="confirm-actions">
          <button type="button" ref={cancelRef} data-testid="confirm-cancel" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className={request.danger ? 'btn-danger' : 'btn-primary'}
            data-testid="confirm-ok"
            onClick={answered(() => {
              onClose();
              void request.onConfirm();
            })}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
