// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { SlotInbox } from './slot-inbox';
import { workbenchId } from './request';

type Options = {
  project: string;
  origin: string;
  revision: number;
  view: string;
  socket: RefObject<WebSocket | null>;
  iframe: RefObject<HTMLIFrameElement | null>;
  enabled: boolean;
  report: (message: string) => void;
};

export function useStageDelivery({ project, origin, revision, view, socket, iframe, enabled, report }: Options) {
  const reportRef = useRef(report);
  reportRef.current = report;
  const active = useMemo(() => {
    const stage = workbenchId();
    function subscribe() {
      if (enabled && project && socket.current?.readyState === WebSocket.OPEN)
        socket.current.send(JSON.stringify({ event: 'slot-subscribe', projectId: project }));
    }
    const inbox = new SlotInbox(
      project,
      (command) => {
        if (enabled && origin)
          iframe.current?.contentWindow?.postMessage({ target: 'egret-wing-stage', ...command }, origin);
      },
      subscribe
    );
    return { stage, inbox, subscribe };
  }, [project, origin, revision, view, enabled, socket, iframe]);

  // The socket lives longer than one iframe. Route callbacks only to the live destination.
  const live = useRef(active);
  live.current = active;
  useEffect(() => {
    if (!enabled || !project) return;
    active.subscribe();
    const retry = setInterval(() => {
      if (active.inbox.retry()) reportRef.current('预览尚未确认素材更新，正在核对项目状态。');
    }, 4000);
    window.addEventListener('pageshow', active.subscribe);
    window.addEventListener('online', active.subscribe);
    return () => {
      clearInterval(retry);
      window.removeEventListener('pageshow', active.subscribe);
      window.removeEventListener('online', active.subscribe);
    };
  }, [active, project, enabled]);
  return live;
}
