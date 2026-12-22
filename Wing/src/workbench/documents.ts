// SPDX-License-Identifier: Apache-2.0
import type { ClipboardEvent, DragEvent } from 'react';

export interface TuningParam {
  key: string;
  label: string;
  group?: string;
  min: number;
  max: number;
  step: number;
  value: number;
}

interface TuningDoc {
  schemaVersion: number;
  parameters: TuningParam[];
  presets?: Array<{ id: string; label: string; values: Record<string, number> }>;
}

export interface ProjectMeta {
  id: string;
  projectKey?: string;
  updatedAt?: string;
  title: string;
  subtitle: string;
  mode: '2d' | '3d';
  aspect: '16:9' | '9:16';
  width: number;
  height: number;
  controls: string;
  brief: string;
  revision: number;
  synthesizedBy?: string;
  migratedFrom?: string;
  forkedFrom?: string;
  isTemplate?: boolean;
  readOnly?: boolean;
  storageSource?: string;
  diskPath?: string;
  isModularTs?: boolean;
  backupCount?: number;
  /** Of an official template: with a reading guide; with a picture of its play. */
  hasGuide?: boolean;
  hasCover?: boolean;
  /** Of an official template: its wow moment, and the skeleton it is the example of. */
  wow?: { zh?: string; en?: string };
  exampleOf?: string;
}

export interface PinEntry {
  key: string;
  value: number | string | boolean;
  reason: string;
  pinnedAt: string;
}

export interface SparkEntry {
  replay?: Record<string, unknown>;
  revision?: number;
  id: string;
  projectId?: string | null;
  text: string;
  scene: string;
  snapshotDataUrl?: string | null;
  mediaDataUrl?: string | null;
  momentTime?: number | null;
  entityLabel?: string | null;
  status: 'inbox' | 'adopted' | 'archived';
  createdAt: string;
}

export interface CoDirectorCard {
  id: string;
  kind: string;
  badge: string;
  title: string;
  reason: string;
  actionPrompt?: string;
  sparkId?: string;
  /** The index in the game's plan of the milestone a roadmap card builds. */
  milestone?: number;
  /** The gameplay gene a gene card offers. */
  geneId?: string;
  pinSuggestion?: { key: string; value: number; label: string };
}

export interface SelectedEntity {
  id: string;
  label: string;
  role: string;
  kind: string;
  source: string;
  tunableKeys?: string[];
  props?: Record<string, number>;
  isUiWidget?: boolean;
  uiSpec?: Record<string, any>;
}

export interface AttachmentItem {
  name: string;
  mimeType: string;
  dataUrl: string;
}

/** A numbered pin the creator put on the paused stage; `x`, `y` are stage design coordinates. */
export interface MarkPin {
  id: string;
  n: number;
  x: number;
  y: number;
  entity: { id?: string; label: string; source?: string; role?: string } | null;
}

/** What is drawn on the paused stage: how many strokes, and the pins in the order they are numbered. */
export interface StageMarks {
  strokes: number;
  pins: MarkPin[];
}

export const NO_MARKS: StageMarks = { strokes: 0, pins: [] };

/** The frame the stage captured with the marks drawn into it. */
export interface MarkedFrame {
  image: string;
  width: number;
  height: number;
  time: number;
}

export function fileToAttachment(file: File): Promise<AttachmentItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataUrl: String(reader.result || '')
      });
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

/** The kinds of picture every agent and image service reads. */
const READ_BY_ALL = new Set(['image/png', 'image/jpeg', 'image/webp']);

/** What a file is by its name, for one the browser gives no type: a HEIC photo has none on many computers. */
const PICTURE_NAME = /\.(?:avif|bmp|gif|heic|heif|ico|jfif|jpe?g|png|svg|tiff?|webp)$/i;
const VIDEO_NAME = /\.(?:3gp|avi|flv|m4v|mkv|mov|mp4|mpe?g|webm|wmv)$/i;

/** The longest side of a picture that is sent: finer than an agent looks at, and a few photos still fit a request. */
const SENT_SIDE = 2048;

/**
 * The picture in `file` as it is sent. One of a kind they all read goes as it is, unless it is larger than
 * `SENT_SIDE`; any other is drawn anew as a PNG, an animation by its first frame. Rejects one of another kind that
 * this browser cannot show.
 */
async function pictureOf(file: File): Promise<AttachmentItem> {
  const known = READ_BY_ALL.has(file.type);
  const url = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    const { naturalWidth: width, naturalHeight: height } = picture;
    const scale = Math.min(1, SENT_SIDE / Math.max(width, height));
    if (known && scale === 1) return await fileToAttachment(file);
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    // A browser that cannot write the kind asked for writes a PNG.
    const dataUrl = canvas.toDataURL(known ? file.type : 'image/png', 0.92);
    const [, mimeType, kind] = /^data:(image\/(\w+))/.exec(dataUrl) ?? [];
    // A drawing without a size of its own leaves an empty canvas, which is no picture.
    if (!mimeType) throw new Error('这张图没有内容');
    return { name: `${file.name.replace(/\.[^.]*$/, '')}.${kind === 'jpeg' ? 'jpg' : kind}`, mimeType, dataUrl };
  } catch (err) {
    if (!known) throw err;
    return await fileToAttachment(file);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Reads the reference pictures among the files a creator chose, dropped or pasted. A picture of another kind than
 * PNG, JPEG and WebP is drawn anew as a PNG here, for the server reads no other, and a very large one smaller.
 * `notice` tells the creator which files were left out and why, a video above all: the window had taken one, and the
 * game was made without it and without a word. It is empty when every file was taken whole.
 */
export async function readPictures(files: File[]): Promise<{ pictures: AttachmentItem[]; notice: string }> {
  const noted: Record<'video' | 'other' | 'unreadable' | 'moving', string[]> = {
    video: [],
    other: [],
    unreadable: [],
    moving: []
  };
  const read = await Promise.all(
    files.map(async file => {
      if (file.type.startsWith('video/') || (!file.type && VIDEO_NAME.test(file.name))) {
        noted.video.push(file.name);
        return null;
      }
      if (!file.type.startsWith('image/') && (file.type || !PICTURE_NAME.test(file.name))) {
        noted.other.push(file.name);
        return null;
      }
      try {
        const picture = await pictureOf(file);
        if (file.type === 'image/gif') noted.moving.push(file.name);
        return picture;
      } catch {
        noted.unreadable.push(file.name);
        return null;
      }
    })
  );
  const named = (names: string[]) => `「${names[0]}」${names.length > 1 ? `等 ${names.length} 个文件` : ''}`;
  const notice = [
    noted.video.length ? `${named(noted.video)}没有加进去：这里只收图片，视频请先截几张图。` : '',
    noted.other.length ? `${named(noted.other)}没有加进去：这里只收图片。` : '',
    noted.unreadable.length ? `${named(noted.unreadable)}没有加进去：这种图片打不开，请先转成 PNG 或 JPEG。` : '',
    noted.moving.length ? `${named(noted.moving)}只用了第一帧，想要的动作请写在描述里。` : ''
  ].join('');
  return { pictures: read.filter(picture => picture !== null), notice };
}

/**
 * The files the creator pasted; none when they pasted words. A table copied from an office program carries a picture
 * of itself beside its words, and a file copied on a Mac carries its name as words.
 */
function pastedFiles(data: DataTransfer) {
  const files = Array.from(data.files);
  const words = data.getData('text/plain').normalize();
  const names = files.map(file => file.name.normalize());
  return words.split(/[\r\n]+/).every(line => !line.trim() || names.includes(line.trim())) ? files : [];
}

/** The handlers of a part of the page that takes files dropped on it or pasted into it; words go where they did. */
export function takesFiles(add: (files: File[]) => void) {
  const take = (event: ClipboardEvent | DragEvent, files: File[]) => {
    if (!files.length) return;
    event.preventDefault();
    add(files);
  };
  return {
    onDragOver: (event: DragEvent) => {
      // Without this the browser would leave Wing for the file that is dropped.
      if (event.dataTransfer.types.includes('Files')) event.preventDefault();
    },
    onDrop: (event: DragEvent) => take(event, Array.from(event.dataTransfer.files)),
    onPaste: (event: ClipboardEvent) => take(event, pastedFiles(event.clipboardData))
  };
}

/**
 * A request this workbench sent that starts a build: the build's id, which the server takes, and when it was sent,
 * for the clock before the server tells of the build.
 */
export interface PendingBuild {
  id: string;
  startedAt: number;
}

/**
 * The version a build is still making, as the stage plays it (制作中): the build, the copy it works in as it was when
 * the creator switched to it or last refreshed it, and when that was.
 */
export interface StageDraft {
  owner: string;
  buildId: string;
  studioId: string;
  loadedAt: number;
  token: number;
}

/** The kinds of request that start a build, one of each at a time from this workbench. */
export type BuildContext = 'edit' | 'heal';
