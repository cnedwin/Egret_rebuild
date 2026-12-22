// SPDX-License-Identifier: Apache-2.0
/**
 * Every build of this Wing home in one list, as the build queue shows it: the game it makes or changes, or its brief
 * while it has no project; its state; its stage and step with the step's title; how long it has taken and may still
 * take; and the latest note of its agent. A creator who starts several games at once, each taking hours, reads here
 * where each one is instead of opening `builds.json` and the logs.
 *
 * A running build that has reported nothing for `stallMinutes` is told as stalled: an agent that thinks at length
 * reports nothing for a minute or two, while one that stopped working leaves its build running for hours. A state the
 * queue does not know (a later Wing may pause or resume a build) is passed on as it is, for the view to show by name.
 */

/** Minutes without a report after which a running build is told as stalled. */
export const STALL_MINUTES = 20;

/** The states of a build that is still under way, in any form. */
export const ACTIVE_STATES = new Set(['running', 'stopping', 'stalled', 'paused']);

/** The states the queue tells by their own words; any other is shown by its name. */
export const KNOWN_STATES = ['running', 'stopping', 'stalled', 'paused', 'interrupted', 'done', 'failed', 'stopped'];

const RUNNING = new Set(['running', 'stopping']);

/** The latest thing the build's agent said, else what the build last reported. */
function latestNote(build) {
  const notes = Array.isArray(build.notes) ? build.notes : [];
  const last = notes.at(-1);
  if (last?.text) return { at: Number(last.at) || null, text: String(last.text) };
  return build.detail ? { at: Number(build.updatedAt) || null, text: String(build.detail) } : null;
}

/** The step the build is on, with its title: null before its plan names its steps. */
function stepOf(build) {
  const milestone = build.milestone;
  if (!milestone || !Number.isInteger(milestone.index) || !milestone.total) return null;
  const titles = Array.isArray(milestone.titles) ? milestone.titles : [];
  return {
    index: milestone.index,
    total: milestone.total,
    through: Number.isInteger(milestone.through) ? milestone.through : milestone.total,
    title: milestone.index > 0 ? String(titles[milestone.index - 1] || '') : ''
  };
}

/**
 * How long the rest of a running build may take, in minutes: from the pace of the steps it has built (`steps`), else
 * from how long the finished builds of its kind took on this machine (`typical`); null when neither tells.
 */
function remainingOf(build, elapsedMs) {
  if (!RUNNING.has(build.state)) return null;
  if (Number.isFinite(build.remainingMinutes) && build.remainingMinutes > 0) {
    return { minutes: build.remainingMinutes, basis: 'steps' };
  }
  const typical = build.typical?.minutes;
  if (Number.isFinite(typical) && typical * 60000 > elapsedMs) {
    return { minutes: Math.max(1, Math.round(typical - elapsedMs / 60000)), basis: 'typical' };
  }
  return null;
}

/**
 * One build as the queue lists it. `projectTitle(id)` names a project of this home, or gives null for a project that
 * is not there any more.
 */
export function queueEntry(build, { now = Date.now(), projectTitle = () => null, stallMinutes = STALL_MINUTES } = {}) {
  const reported = String(build.state || 'unknown');
  const quietMs = RUNNING.has(reported) ? Math.max(0, now - (Number(build.updatedAt) || now)) : 0;
  const state = reported === 'running' && quietMs >= stallMinutes * 60000 ? 'stalled' : reported;
  const startedAt = Number(build.startedAt) || now;
  const elapsedMs = Math.max(0, (Number(build.endedAt) || now) - startedAt);
  const projectName = build.projectId ? projectTitle(build.projectId) : null;
  return {
    id: build.id,
    kind: build.kind,
    kindName: build.kindName || build.kind || '',
    // The game's own name once there is a project, the brief's title before.
    game: projectName || build.title || '',
    brief: build.title || '',
    projectId: build.projectId || null,
    briefId: build.briefId || null,
    openable: Boolean(projectName),
    state,
    reportedState: reported,
    // One that Wing ended for going quiet is stalled too, and under way no longer.
    active: !build.endedAt && (ACTIVE_STATES.has(state) || RUNNING.has(reported)),
    stage: build.stage || '',
    stageName: build.stageName || build.stage || '',
    step: stepOf(build),
    startedAt,
    updatedAt: Number(build.updatedAt) || startedAt,
    endedAt: Number(build.endedAt) || null,
    elapsedMs,
    remaining: remainingOf(build, elapsedMs),
    quietMinutes: Math.floor(quietMs / 60000),
    note: latestNote(build),
    error: build.error || '',
    agent: build.agent || '',
    model: build.model || '',
    effort: build.effort || ''
  };
}

/**
 * The queue of every build `list` holds (`BuildJobs.list()`): the builds under way first, newest first, then those
 * that ended, the latest first; with how many are in each state.
 */
export function buildQueue(list, { now = Date.now(), projectTitle = () => null, stallMinutes = STALL_MINUTES } = {}) {
  const all = [...(list?.running || []), ...(list?.recent || [])].map(build =>
    queueEntry(build, { now, projectTitle, stallMinutes })
  );
  const active = all.filter(entry => entry.active).sort((a, b) => b.startedAt - a.startedAt);
  const ended = all
    .filter(entry => !entry.active)
    .sort((a, b) => (b.endedAt || b.updatedAt) - (a.endedAt || a.updatedAt));
  const counts = {};
  for (const entry of all) counts[entry.state] = (counts[entry.state] || 0) + 1;
  return { at: now, stallMinutes, counts, builds: [...active, ...ended] };
}
