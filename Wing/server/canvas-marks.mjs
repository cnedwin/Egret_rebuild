// SPDX-License-Identifier: Apache-2.0
/**
 * Marks a creator draws on the paused stage: strokes that circle or point at something, and numbered pins with a note
 * each. An edit carries them with a picture of the frame they were drawn on, the marks drawn into it. The AI is given
 * that picture and told what each pin says and where it stands.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pictureHeader } from './build-film.mjs';
import { MARKED_FRAME } from './design-folder.mjs';

/** How many pins one round of marks may hold. */
export const MAX_MARK_PINS = 12;

/** How long the note of one pin may be, in characters. */
export const MAX_PIN_NOTE = 300;

/** How large the picture of the marked frame may be, in bytes. */
const MAX_FRAME_BYTES = 8 * 1024 * 1024;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The picture types an edit's attachments may hand a local agent as files, by the extension each is written with. */
const PICTURE_EXTENSIONS = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' };

/** The type of an attachment, as the request names it, else as its data says. */
const typeOf = item => String(item?.mimeType || /^data:([^;,]+)/.exec(item?.dataUrl)?.[1] || '').toLowerCase();

/** What a creator attached that no AI of Wing's looks at; the API answers 400 `ATTACHMENT_UNSUPPORTED`. */
export class AttachmentError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AttachmentError';
    this.code = 'ATTACHMENT_UNSUPPORTED';
    this.status = 400;
  }
}

/**
 * The attachments of a request, each with the type its data is of: a picture saved from the web is often named for
 * another. What is no picture of `PICTURE_EXTENSIONS` is refused (`AttachmentError`), naming the first: a video had
 * been passed over in silence, and its creator was told nothing of a game made without it.
 */
export function checkAttachments(attachments) {
  return (Array.isArray(attachments) ? attachments : []).map(item => {
    const name = oneLine(item?.name, 60) || '附件';
    if (/^video\//.test(typeOf(item)))
      throw new AttachmentError(`现在还不能看视频，这次没有发出去。请去掉「${name}」，或从里面截几张图再发`);
    const data = /^data:[^,]*;base64,(.*)$/s.exec(item?.dataUrl)?.[1] ?? '';
    const mimeType = `image/${pictureHeader(Buffer.from(data, 'base64'))?.kind}`;
    if (PICTURE_EXTENSIONS[mimeType]) return { ...item, mimeType, dataUrl: `data:${mimeType};base64,${data}` };
    throw new AttachmentError(
      /^image\/(?:png|jpe?g|webp)$/.test(typeOf(item))
        ? `「${name}」打不开，这次没有发出去。请换一张图再试`
        : `只能附 PNG、JPEG 或 WebP 图片，这次没有发出去。请去掉「${name}」再发`
    );
  });
}

/** Marks an edit request carries that Wing cannot use; the API answers 400 `MARKS_INVALID`. */
export class CanvasMarksError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CanvasMarksError';
    this.code = 'MARKS_INVALID';
    this.status = 400;
  }
}

/** A pin's number as it is drawn on the stage: ① to ⑳. */
export function pinNumber(n) {
  return n >= 1 && n <= 20 ? String.fromCharCode(0x2460 + n - 1) : `(${n})`;
}

function oneLine(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, max);
}

function clamped(value, low, high) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(high, Math.max(low, number)) : null;
}

/**
 * The marks of an edit request, checked: the picture of the marked frame, its pins numbered in order and how many
 * strokes were drawn. Null when the request carries none. A picture that is not a PNG or JPEG, more pins than
 * `MAX_MARK_PINS`, or marks with neither a pin nor a stroke are refused with a `CanvasMarksError`.
 */
export function readCanvasMarks(input) {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new CanvasMarksError('画面批注的格式不对。');
  const picture = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(input.image ?? ''));
  if (!picture) throw new CanvasMarksError('画面批注缺少截图，或截图不是 PNG 或 JPEG。');
  const bytes = Buffer.from(picture[2], 'base64');
  if (!bytes.length || bytes.length > MAX_FRAME_BYTES) {
    throw new CanvasMarksError(`画面批注的截图为空或超过 ${MAX_FRAME_BYTES / 1024 / 1024} MB。`);
  }
  const isPng = bytes.subarray(0, 8).equals(PNG_SIGNATURE);
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  if (picture[1] === 'png' ? !isPng : !isJpeg) throw new CanvasMarksError('画面批注的截图内容与它声明的格式不符。');

  const given = input.pins === undefined ? [] : input.pins;
  if (!Array.isArray(given)) throw new CanvasMarksError('画面批注的钉必须是一个列表。');
  if (given.length > MAX_MARK_PINS) throw new CanvasMarksError(`一轮最多 ${MAX_MARK_PINS} 个批注钉。`);
  const pins = given.map((pin, index) => {
    const found = pin && typeof pin.entity === 'object' && pin.entity ? pin.entity : null;
    const entity = found
      ? {
          id: oneLine(found.id, 80),
          label: oneLine(found.label, 60),
          source: oneLine(found.source, 120),
          role: oneLine(found.role, 40)
        }
      : null;
    return {
      n: index + 1,
      x: Math.round(clamped(pin?.x, -100000, 100000) ?? 0),
      y: Math.round(clamped(pin?.y, -100000, 100000) ?? 0),
      note: oneLine(pin?.note, MAX_PIN_NOTE),
      entity: entity && entity.label ? entity : null
    };
  });
  const strokes = Math.round(clamped(input.strokes, 0, 1000) ?? 0);
  if (!pins.length && !strokes) throw new CanvasMarksError('画面上还没有圈画或批注钉。');
  const time = clamped(input.time, 0, 1e7);
  return {
    format: picture[1],
    bytes,
    width: Math.round(clamped(input.width, 1, 16384) ?? 0) || null,
    height: Math.round(clamped(input.height, 1, 16384) ?? 0) || null,
    time: time === null ? null : Math.round(time * 10) / 10,
    strokes,
    pins
  };
}

/** The first object a pin stands on, for an edit that names no object of its own. */
export function pinnedEntity(marks) {
  return marks?.pins.find(pin => pin.entity)?.entity || null;
}

/** What the creator wrote on the pins, one line each, for what Wing remembers of the request. */
export function markNotes(marks) {
  return (marks?.pins || []).filter(pin => pin.note).map(pin => `${pinNumber(pin.n)} ${pin.note}`);
}

/** The part of an edit's instruction that tells the AI what the attached picture of the marked frame shows. */
export function markedPrompt(marks) {
  if (!marks) return '';
  const when = marks.time === null ? '暂停时' : `暂停在第 ${marks.time} 秒时`;
  const size = marks.width && marks.height ? `（${marks.width}×${marks.height}）` : '';
  const lines = [
    `创作者${when}在画面上做了标注。附图是那一帧的画面${size}：红色线条是创作者的圈画，黄色编号钉对应下面的批注。线条和编号钉只是标注，不是游戏内容，不要把它们写进游戏。`
  ];
  for (const pin of marks.pins) {
    const where = `位置 (${pin.x}, ${pin.y})`;
    const on = pin.entity
      ? `，钉在「${pin.entity.label}」${pin.entity.source ? `（${pin.entity.source}）` : ''}上`
      : '';
    lines.push(`${pinNumber(pin.n)} ${where}${on}：${pin.note || '没有写说明，请结合附图中这个钉附近的内容理解'}`);
  }
  if (marks.strokes) {
    lines.push(`另有 ${marks.strokes} 笔圈画，请按附图中圈出或指向的区域理解要改的地方。`);
  }
  lines.push('坐标是舞台设计坐标，原点在左上角。');
  return lines.join('\n');
}

/**
 * The pictures of an edit, as files a local agent can be handed and as attachments a model can look at: the marked
 * frame first, then each picture the creator attached, with what they said it is for (`uses`, in step with `images`).
 * The files lie in a folder of their own, which `dispose` removes once the edit is written.
 */
export function prepareEditPictures({ marks = null, attachments = [] } = {}) {
  const given = Array.isArray(attachments) ? attachments : [];
  const pictures = given.filter(item => PICTURE_EXTENSIONS[typeOf(item)] && typeof item?.dataUrl === 'string');
  if (!marks && !pictures.length) return { images: [], uses: [], attachments: given, dispose() {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-edit-pictures-'));
  const images = [];
  const uses = [];
  const extra = [];
  try {
    if (marks) {
      const file = path.join(dir, `marked-frame${marks.format === 'png' ? '.png' : '.jpg'}`);
      fs.writeFileSync(file, marks.bytes);
      images.push(file);
      uses.push(MARKED_FRAME);
      const mimeType = marks.format === 'png' ? 'image/png' : 'image/jpeg';
      extra.push({
        name: path.basename(file),
        mimeType,
        dataUrl: `data:${mimeType};base64,${marks.bytes.toString('base64')}`
      });
    }
    pictures.forEach((item, index) => {
      const data = /^data:[^;,]+;base64,(.*)$/s.exec(item.dataUrl);
      if (!data) return;
      const file = path.join(dir, `attached-${index + 1}${PICTURE_EXTENSIONS[typeOf(item)]}`);
      fs.writeFileSync(file, Buffer.from(data[1], 'base64'));
      images.push(file);
      uses.push(typeof item.use === 'string' ? item.use : '');
    });
  } catch (error) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  return {
    images,
    uses,
    attachments: [...extra, ...given],
    dispose() {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}
