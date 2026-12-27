// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { SlotInbox } from './slot-inbox';
import { observeWaits, workbenchId } from './request';

type Options = {
  project: string;
  origin: string;
  revision: number;
  view: string;
  /** Every save may let the preview rest: a template's first ones make a copy, and the shader panel waits for its own. */
  writes: boolean;
  socket: RefObject<WebSocket | null>;
  iframe: RefObject<HTMLIFrameElement | null>;
  enabled: boolean;
  report: (message: string) => void;
};

export function useStageDelivery({
  project,
  origin,
  revision,
  view,
  writes,
  socket,
  iframe,
  enabled,
  report
}: Options) {
  const reportRef = useRef(report);
  reportRef.current = report;
  const waitingStage = useRef<string | undefined>(undefined);
  const everyWrite = useRef(writes);
  everyWrite.current = writes;
  const active = useMemo(() => {
    const stage = workbenchId();
    function subscribe() {
      if (enabled && project && socket.current?.readyState === WebSocket.OPEN)
        socket.current.send(JSON.stringify({ event: 'slot-subscribe', projectId: project }));
    }
    const inbox = new SlotInbox(
      project,
      command => {
        if (enabled && origin)
          iframe.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...command }, origin);
      },
      subscribe
    );
    return { stage, inbox, subscribe };
  }, [project, origin, revision, view, enabled, socket, iframe]);

  useEffect(() => {
    if (!enabled || !view || !project || !origin) return;
    const tell = (waiting: boolean) => {
      waitingStage.current = waiting ? active.stage : undefined;
      iframe.current?.contentWindow?.postMessage(
        { target: 'egret-wing-stage', type: 'template-write', stage: active.stage, active: waiting },
        origin
      );
    };
    return observeWaits(project, view, () => everyWrite.current, tell);
  }, [active, enabled, view, project, origin, iframe]);

  // The socket lives longer than one iframe. Route callbacks only to the live destination.
  const live = useRef(active);
  live.current = active;
  useEffect(() => {
    if (!enabled || !project) return;
    active.subscribe();
    const retry = setInterval(() => {
      // A slow save can outlast the disconnected-parent safeguard. Confirm only the
      // current wait without starting another one or asking an active game to stop.
      if (waitingStage.current === active.stage && origin)
        iframe.current?.contentWindow?.postMessage(
          { target: 'egret-wing-stage', type: 'template-write-active', stage: active.stage },
          origin
        );
      if (active.inbox.retry()) reportRef.current('预览尚未确认素材更新，正在核对项目状态。');
    }, 4000);
    window.addEventListener('pageshow', active.subscribe);
    window.addEventListener('online', active.subscribe);
    return () => {
      clearInterval(retry);
      window.removeEventListener('pageshow', active.subscribe);
      window.removeEventListener('online', active.subscribe);
    };
  }, [active, project, enabled, iframe, origin]);
  return live;
}
