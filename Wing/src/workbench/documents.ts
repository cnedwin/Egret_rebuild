// SPDX-License-Identifier: Apache-2.0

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
export type BuildContext = 'create' | 'guided' | 'edit' | 'heal';
