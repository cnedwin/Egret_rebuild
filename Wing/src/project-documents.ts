// SPDX-License-Identifier: Apache-2.0
type Project = { id: string; projectKey: string; title?: string; updatedAt?: string };
type Bible = Project & { bible: string };
type Read = { load: number; saved: number; title: number; update: number };
type Section = 'tables' | 'tuning';
type Patch = { projectKey: string; version: number; fields: Record<string, unknown> };

/** One instance per open session, even when the user returns to the same project. */
export class ProjectReads {
  private load = 0;
  private save = 0;
  private title = 0;
  private renamed = 0;
  private rename?: Pick<Project, 'projectKey' | 'title' | 'updatedAt'>;
  private stored?: Bible;
  private update = 0;
  private sections = new Map<Section, Patch>();

  sectionVersion(name: Section) {
    return this.sections.get(name)?.version ?? 0;
  }

  changed(name: Section, projectKey: string, fields: Record<string, unknown>) {
    this.sections.set(name, { projectKey, version: ++this.update, fields });
  }

  begin(): Read {
    return { load: ++this.load, saved: this.save, title: this.beginTitle(), update: this.update };
  }

  current(read: Read) {
    return read.load === this.load;
  }

  beginTitle() {
    return ++this.title;
  }

  isCurrentTitle(sequence: number) {
    return sequence === this.title;
  }

  acceptTitle(sequence: number, project: Project) {
    if (sequence !== this.title || !project.projectKey || typeof project.title !== 'string') return false;
    const { projectKey, title, updatedAt } = project;
    this.renamed = sequence;
    this.rename = { projectKey, title, ...(updatedAt ? { updatedAt } : {}) };
    return true;
  }

  saved(document: Bible) {
    this.save++;
    this.stored = document;
  }

  // A metadata reply must not invalidate a pending full read of unrelated modules.
  reconcile<T extends { project: Project; bible: string }>(read: Read, bundle: T): T {
    const key = bundle.project.projectKey;
    if (this.rename?.projectKey === key && read.title < this.renamed)
      bundle = { ...bundle, project: { ...bundle.project, ...this.rename } };
    if (this.stored?.projectKey === key && read.saved < this.save) bundle = { ...bundle, bible: this.stored.bible };
    for (const patch of this.sections.values())
      if (patch.projectKey === key && patch.version > read.update) bundle = { ...bundle, ...patch.fields };
    return bundle;
  }
}

export type BibleDraft = { base: string; text: string; saving: boolean; conflict?: string };

export function editDraft(draft: BibleDraft | undefined, source: string, text: string): BibleDraft | undefined {
  const base = draft?.base ?? source;
  const saving = draft?.saving ?? false;
  if (draft?.conflict !== undefined) return { ...draft, text };
  return !saving && text === base && text === source ? undefined : { base, text, saving };
}

/** Only advance the saved baseline. The user may even have typed back to the old baseline. */
export function finishSave(draft: BibleDraft, saved?: string): BibleDraft | undefined {
  return editDraft(undefined, saved ?? draft.base, draft.text);
}

export function savedTarget(sent: Bible, result: any, operation?: string): string | undefined {
  if (typeof result?.projectKey !== 'string' || !result.projectKey || result.bible !== sent.bible) return;
  if (result.autoForked === true) {
    const projected = Object.hasOwn(result, 'copy');
    if (
      projected &&
      (!operation ||
        result.operation !== operation ||
        result.sourceKey !== sent.projectKey ||
        result.bundle !== undefined)
    )
      return;
    const copy = projected ? result.copy : result.bundle?.project;
    if (
      typeof copy?.id !== 'string' ||
      !copy.id ||
      copy.id === sent.id ||
      copy.id !== result.projectId ||
      copy.projectKey !== result.projectKey ||
      copy.projectKey === sent.projectKey ||
      (!projected && result.bundle.bible !== sent.bible)
    )
      return;
  } else if (result.projectId !== sent.id || result.projectKey !== sent.projectKey) return;
  return result.projectKey;
}
