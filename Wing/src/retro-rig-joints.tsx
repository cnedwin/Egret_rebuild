// SPDX-License-Identifier: Apache-2.0
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LayerSheet } from './retro-rig-layers';
import { base64 } from './retro-rig-import';
import {
  changeBend,
  editMarker,
  markerLabel,
  readGuides,
  seamMarkers,
  type Marker,
  type Position,
  moveJoint,
  nudgeJoint,
  portraitArtwork,
  portraitHeader,
  readEstimate,
  type JointName,
  type Prepared,
  type Size
} from './retro-rig-portrait';

const links: [JointName, JointName][] = [
  ['head', 'body'],
  ['head', 'arm'],
  ['head', 'back_arm'],
  ['body', 'leg'],
  ['body', 'back_leg'],
  ['arm', 'elbow'],
  ['back_arm', 'back_elbow'],
  ['leg', 'knee'],
  ['back_leg', 'back_knee']
];
type Picture = Size & { data: string; url: string; name: string };
type Gesture = { id: number; name: Marker; view: Size; x: number; y: number; start: Prepared };

export function SingleArtwork({
  onPreview,
  projectId,
  projectKey,
  busy,
  prepared,
  update
}: {
  onPreview: (showing: boolean) => void;
  projectId: string;
  projectKey: string;
  busy: boolean;
  prepared: Prepared | null;
  update: (next: Prepared | null) => void;
}) {
  const [image, setImage] = useState<Picture | null>(null);
  const [estimate, setEstimate] = useState<Prepared | null>(null);
  const [seams, showSeams] = useState(false);
  const [prior, keepPrior] = useState<Prepared | null>(null);
  const [preview, setPreview] = useState<Prepared | null>(null);
  const showing = !!prepared && prepared === preview;
  useEffect(() => {
    if (!showing && preview) setPreview(null);
  }, [showing, preview]);
  useLayoutEffect(() => {
    onPreview(showing);
    return () => onPreview(false);
  }, [showing, onPreview]);
  const [reviewSides, setReviewSides] = useState<('left' | 'right')[]>([]);
  const firstSeam = reviewSides[0] === 'right' ? 'right0' : 'left0';
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [current, select] = useState<Marker>('head');
  const request = useRef<AbortController | null>(null);
  const drag = useRef<Gesture | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const joints = prepared?.joints;
  const guides = seams ? prepared?.guides : undefined;
  const markers: Partial<Record<Marker, Position>> = guides
    ? seamMarkers(guides, Math.round(joints!.body![0]))
    : (joints ?? {});
  const point = markers[current];
  const add = guides && prepared ? changeBend(prepared, current, 1) : undefined;
  const remove = guides && prepared ? changeBend(prepared, current, -1) : undefined;
  const focusBend = useRef<Marker | null>(null);
  useLayoutEffect(() => {
    const target = focusBend.current;
    if (!target) return;
    focusBend.current = null;
    board.current?.querySelector<HTMLButtonElement>('[data-joint="' + target + '"]')?.focus({ preventScroll: true });
  }, [prepared]);
  function bend(next: ReturnType<typeof changeBend>) {
    if (!next || busy || drag.current) return;
    update(next.prepared);
    select(next.current);
    focusBend.current = next.current;
  }
  const names = Object.keys(markers) as Marker[];
  useEffect(
    () => () => {
      request.current?.abort();
    },
    []
  );

  async function calculate(files?: File[]) {
    if (busy) return;
    request.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    request.current = controller;
    drag.current = null;
    setPending(true);
    setFailure('');
    update(null);
    try {
      let picture = image;
      if (files) {
        keepPrior(null);
        setImage(null);
        setEstimate(null);
        setReviewSides([]);
        const size = await portraitHeader(files);
        const data = await base64(files[0], signal);
        signal.throwIfAborted();
        picture = { ...size, data, url: 'data:image/png;base64,' + data, name: files[0].name };
        setImage(picture);
      }
      if (!picture) return;
      const response = await fetch('/api/retro/artwork-preview', {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artwork: portraitArtwork(picture.data) })
      });
      const result = await response.json().catch(() => null);
      signal.throwIfAborted();
      if (!response.ok) throw Error(result?.error || '关节估算失败，请重试。');
      const positions = readEstimate(result, picture);
      const guides = readGuides(result.guides, picture);
      const weak = (['left', 'right'] as const).filter(
        side => guides && Array.isArray(result.reviewSides) && result.reviewSides.includes(side)
      );
      const next = { data: picture.data, joints: positions, guides };
      keepPrior(null);
      setEstimate(next);
      setReviewSides(weak);
      showSeams(!!guides);
      select(guides ? (weak[0] === 'right' ? 'right0' : 'left0') : 'head');
      update(next);
    } catch (error) {
      if (signal.aborted) return;
      setFailure(error instanceof Error ? error.message : '无法载入原画。');
      // A failed recalculation must not erase the artist's existing corrections.
      if (!files) update(prepared);
    } finally {
      if (!signal.aborted) setPending(false);
    }
  }

  function start(e: React.PointerEvent<HTMLButtonElement>, name: Marker) {
    if (busy || drag.current || !prepared || !board.current || e.button !== 0) return;
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    select(name);
    drag.current = {
      id: e.pointerId,
      name,
      start: prepared,
      x: e.clientX,
      y: e.clientY,
      view: board.current.getBoundingClientRect()
    };
  }
  function move(e: React.PointerEvent<HTMLButtonElement>) {
    const action = drag.current;
    if (!image || !action || action.id !== e.pointerId || busy) return;
    const { start, name, x, y, view } = action;
    const origin =
      start.guides && !(name in start.joints)
        ? seamMarkers(start.guides, Math.round(start.joints.body![0]))[name]!
        : start.joints[name as JointName]!;
    const position = moveJoint(origin, e.clientX - x, e.clientY - y, image, view);
    update(editMarker(start, name, position));
  }
  function finish(e: React.PointerEvent<HTMLButtonElement>) {
    const action = drag.current;
    if (!action || action.id !== e.pointerId) return;
    if (e.type === 'pointercancel') update(action.start);
    drag.current = null;
  }
  function keydown(e: React.KeyboardEvent<HTMLButtonElement>, name: Marker) {
    if (busy || !image || !prepared) return;
    if (drag.current && e.key === 'Escape') {
      update(drag.current.start);
      drag.current = null;
      e.preventDefault();
      return;
    }
    const position = nudgeJoint(markers[name]!, e.key, e.shiftKey, image);
    if (!position || drag.current) return;
    e.preventDefault();
    update(editMarker(prepared, name, position));
  }

  return (
    <div
      className="rr-single"
      onDragOver={e => {
        e.stopPropagation();
        e.preventDefault();
      }}
      onDrop={e => {
        e.stopPropagation();
        e.preventDefault();
        void calculate(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="rr-single-stage" aria-label="原画和关节位置">
        {showing ? (
          <LayerSheet
            key={projectKey}
            draft={prepared}
            projectId={projectId}
            projectKey={projectKey}
            busy={busy}
            accept={next => {
              keepPrior(prepared);
              update({ ...prepared, guides: next, reviewed: false });
              select('left0');
              showSeams(true);
            }}
          />
        ) : image ? (
          <div className="rr-single-plate">
            <div
              ref={board}
              className="rr-single-picture"
              style={{
                width: 'min(100%, ' + (100 * image.width) / image.height + 'cqh)',
                aspectRatio: image.width + '/' + image.height
              }}
            >
              <img src={image.url} alt="角色原画" draggable={false} />
              {joints && (
                <>
                  <svg aria-hidden="true" viewBox={'0 0 ' + image.width + ' ' + image.height}>
                    {guides ? (
                      <g stroke="#ffd26c" fill="none">
                        {(['left', 'right'] as const).map(side => {
                          const line = guides[side];
                          const edge = side === 'left' ? 0 : image.width;
                          const outline = line.map(p => p.join(',')).join(' ');
                          return (
                            <g key={side}>
                              <polygon
                                stroke="none"
                                fill="#ffb338"
                                fillOpacity=".18"
                                points={
                                  edge + ',' + line[0][1] + ' ' + outline + ' ' + edge + ',' + line[line.length - 1][1]
                                }
                              />
                              <polyline
                                points={outline}
                                stroke={!prepared?.reviewed && reviewSides.includes(side) ? '#ff9273' : undefined}
                                vectorEffect="non-scaling-stroke"
                              />
                            </g>
                          );
                        })}
                        <line
                          x1={0}
                          y1={guides.hem}
                          x2={image.width}
                          y2={guides.hem}
                          strokeDasharray="4 3"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    ) : (
                      links.map(([from, to]) => {
                        const a = joints[from],
                          b = joints[to];
                        return (
                          a &&
                          b && (
                            <line key={to} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} vectorEffect="non-scaling-stroke" />
                          )
                        );
                      })
                    )}
                  </svg>
                  {names.map(name => {
                    const [x, y] = markers[name]!;
                    return (
                      <button
                        type="button"
                        className="rr-single-joint"
                        key={name}
                        data-testid={'retro-joint-' + name}
                        data-joint={name}
                        aria-label={markerLabel(name)}
                        aria-pressed={name === current}
                        title={markerLabel(name) + ' (' + x + ', ' + y + ')'}
                        style={{ left: (x / image.width) * 100 + '%', top: (y / image.height) * 100 + '%' }}
                        disabled={busy}
                        onFocus={() => select(name)}
                        onPointerDown={e => start(e, name)}
                        onPointerMove={move}
                        onPointerUp={finish}
                        onPointerCancel={finish}
                        onLostPointerCapture={finish}
                        onKeyDown={e => keydown(e, name)}
                      />
                    );
                  })}
                </>
              )}
            </div>
          </div>
        ) : (
          <label htmlFor="rr-single-file" className="rr-single-blank">
            <strong>拖入透明 PNG</strong>
            <small>或点击这里选择原画</small>
          </label>
        )}
      </div>
      <div className="rr-single-controls">
        <strong>单人正面站立</strong>
        <small>透明背景，双脚分开。手臂贴身或衣摆遮腿时可校正分界。</small>
        <small>PNG ≤ 12 MiB · 建议 2048 × 2048 以内</small>
        <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
          {image ? '更换原画' : '选择 PNG 原画'}
        </button>
        <input
          hidden
          ref={picker}
          id="rr-single-file"
          data-testid="retro-single-file"
          type="file"
          accept="image/png,.png"
          aria-label="选择透明 PNG 原画"
          disabled={busy}
          onChange={e => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (files.length) void calculate(files);
          }}
        />
        {image && (
          <small className="rr-single-name" title={image.name}>
            {image.width} × {image.height} · {image.name}
          </small>
        )}
        <div role="status" aria-live="polite">
          {pending ? (
            '正在估算关节位置…'
          ) : showing ? null : point ? (
            <>
              <strong>{markerLabel(current)}</strong>　X {point[0]}　Y {point[1]}
            </>
          ) : null}
        </div>
        {failure && (
          <small role="alert" className="rr-error">
            {failure}
          </small>
        )}
        {prepared && (
          <button
            type="button"
            data-testid="retro-layer-preview"
            aria-pressed={showing}
            disabled={busy || pending}
            onClick={() => setPreview(showing ? null : prepared)}
          >
            {showing ? '返回原画校正' : '预览切层'}
          </button>
        )}
        {prior && prepared && !showing && (
          <button
            type="button"
            data-testid="retro-cut-revert"
            disabled={busy}
            onClick={() => {
              update(prior);
              keepPrior(null);
              showSeams(true);
              select('left0');
            }}
          >
            恢复采用前的分界和关节
          </button>
        )}
        {showing && (
          <small>
            点选图层放大，再点返回。按各自范围缩放。检查肩甲、腰带与袖口是否分给了正确的图层。预览不写入工程。
          </small>
        )}
        {joints && !showing && (
          <>
            {prepared?.guides && (
              <>
                <div className="rr-row">
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={seams}
                    data-testid="retro-show-seams"
                    onClick={() => {
                      showSeams(true);
                      select(firstSeam);
                    }}
                  >
                    分界线
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={!seams}
                    data-testid="retro-show-joints"
                    onClick={() => {
                      showSeams(false);
                      select('head');
                    }}
                  >
                    关节
                  </button>
                </div>
                {seams && !prepared.reviewed && reviewSides.length > 0 && (
                  <small role="status" data-testid="retro-review-sides">
                    <strong>
                      请先检查{reviewSides.length === 2 ? '两侧' : reviewSides[0] === 'left' ? '左侧' : '右侧'}
                      手臂分界。
                    </strong>
                    袖子与衣身的边缘不清晰，橙线按外轮廓估算。
                  </small>
                )}
                {seams && current !== 'hem' && (
                  <div className="rr-row">
                    <button
                      type="button"
                      data-testid="retro-add-bend"
                      disabled={!add || busy}
                      onClick={() => bend(add)}
                    >
                      增加折点
                    </button>
                    <button
                      type="button"
                      data-testid="retro-remove-bend"
                      disabled={!remove || busy}
                      onClick={() => bend(remove)}
                    >
                      删除折点
                    </button>
                  </div>
                )}
                {seams && (
                  <small>拖动分界点，让线沿手臂内缘从肩顶延伸到指尖。虚线对准衣摆下沿，遮挡处将用邻近纹理补齐。</small>
                )}
                {!prepared.reviewed ? (
                  <button
                    type="button"
                    data-testid="retro-confirm-seams"
                    disabled={busy}
                    onClick={() => {
                      if (!seams) {
                        showSeams(true);
                        select(firstSeam);
                        return;
                      }
                      update({ ...prepared, reviewed: true });
                      showSeams(false);
                      select('head');
                    }}
                  >
                    {seams ? '确认分界并检查关节' : '先检查分界线'}
                  </button>
                ) : (
                  <small>分界已确认，可继续调整关节。</small>
                )}
              </>
            )}
            <select
              aria-label={guides ? '定位分界点' : '定位关节'}
              disabled={busy}
              value={current}
              onChange={e => {
                const name = e.target.value as Marker;
                select(name);
                board.current
                  ?.querySelector<HTMLButtonElement>('[data-joint="' + name + '"]')
                  ?.focus({ preventScroll: true });
              }}
            >
              {names.map(name => (
                <option key={name} value={name}>
                  {markerLabel(name)}
                </option>
              ))}
            </select>
            <small>按画面左右标注。拖动或用方向键微调，按住 Shift 每次移动 10 像素。</small>
          </>
        )}
        {image && !showing && (
          <div className="rr-row">
            <button
              type="button"
              disabled={pending || busy}
              data-testid="retro-single-recalculate"
              title="重新估算成功后替换当前关节"
              onClick={() => void calculate()}
            >
              重新估算
            </button>
            <button
              type="button"
              data-testid="retro-single-reset"
              disabled={pending || busy || !prepared || !estimate || estimate === prepared}
              onClick={() => {
                if (prepared && estimate) {
                  drag.current = null;
                  showSeams(!!estimate.guides);
                  select(estimate.guides ? firstSeam : 'head');
                  keepPrior(null);
                  update(estimate);
                  setFailure('');
                }
              }}
            >
              {prepared?.guides ? '重置分界和关节' : '重置关节'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
