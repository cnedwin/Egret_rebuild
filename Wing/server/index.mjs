// SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import { SlotStream, sendBounded } from './workbench/slot-stream.mjs';
import { generateSound } from './workbench/sound-operation.mjs';
import * as slotJournal from './project/commit.mjs';
import { moduleLimit, sourceLocation } from './project/source-files.mjs';
import { suggestRetroEdit } from './retro-advice.mjs';
import { bonesGuide, describeBones } from './bones-guide.mjs';
import { previewArtwork, previewArtworkLayers, rehearseArtwork } from './bones-artwork.mjs';
import { adviseLayers } from './bones-layer-advice.mjs';
import { reviewMotion } from './retro-motion-review.mjs';
import { proposeMotion } from './retro-motion.mjs';
import { proposeRigDesign } from './retro-rig-design.mjs';
import {
  browseCode,
  commitSources,
  createDraft,
  planCompatibleFile,
  editorProject,
  planProfessionalFile,
  planSources,
  upgradeEditorEntry,
  projectKey
} from './retro-sources.mjs';
import { queryLanguage, closeLanguage } from './retro-language.mjs';
import http from 'node:http';
import {
  BodyTooLarge,
  PICTURES_LIMIT,
  getLanHosts,
  readBodyJson,
  retroPreview,
  sendJson,
  serveStaticFile,
  serveRangedFile,
  uploadExtension
} from './workbench/http.mjs';
export { uploadExtension };
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { connectWorkbench } from './workbench/socket.mjs';
import { WorkbenchLifecycle, workspaceRequest } from './workbench/lifecycle.mjs';
import { createGitRoutes } from './workbench/git.mjs';
import {
  acceptsAuthority,
  bindWorkbench,
  previewBoot,
  projectSlots,
  projectTables,
  validTables,
  slotStageUrl,
  startPreview,
  validSegment
} from './play-preview.mjs';
import { MemoryEngine } from './memory-engine.mjs';
import { restoreHistory } from './project/history.mjs';
import { agentChange, applyAgentChange } from './project/agent-undo.mjs';
import { MultimodalByokHub } from './multimodal-byok.mjs';
import { AgentOrchestrator, WingAiError } from './agent-orchestrator.mjs';
import { BuildBusy, BuildEnded, BuildJobs, BuildStopped, DEFAULT_STALL_MINUTES, currentBuild } from './build-jobs.mjs';
import { BuildFilms } from './build-film.mjs';
import { buildQueue } from './build-queue.mjs';
import { gameHealth, healthSummary, outdateHealth, recheckHealth } from './game-health.mjs';
import { servicesOverview } from './ai-services.mjs';
import * as modelCode from './model-code.mjs';
import { createModelDesigns, ModelDesignError } from './model-design.mjs';
import { reviewComposition } from './playtest.mjs';
import { proposeTableValues, TableAdviceError } from './table-advice.mjs';
import { BriefError, GameBriefs } from './game-brief.mjs';
import { GuidedCreation, GuidedError } from './guided-creation.mjs';
import { AttachmentError, CanvasMarksError, checkAttachments, readCanvasMarks } from './canvas-marks.mjs';
import { RoadmapError, editRoadmap } from './game-studio.mjs';
import { readBrief, referenceGuard } from './design-folder.mjs';
import { readStepRecords } from './step-cards.mjs';
import { regenerationOf } from './creator-requests.mjs';
import { wantsRig } from './studio-replies.mjs';
import {
  awaitSlotModel,
  modelDeliveryPending,
  modelSubmissionPending,
  physicalModelProject,
  reserveModelSubmission
} from './model-delivery.mjs';
import { geneById } from './gameplay-genes.mjs';
import {
  buildGeneLab,
  applyGeneFeedback,
  offeredGene,
  startGeneTrial,
  gameplayDigest,
  geneScope,
  trialMadeEdit,
  GeneConflict
} from './gene-lab.mjs';
import { evaluateCoDirectorCards } from './codirector.mjs';
import { createMcpDispatcher } from './mcp-server.mjs';
import { engineVersionOfDir } from './engine-versions.mjs';
import { desktopMobile, reserveSigningEnvironment } from './mobile-build.mjs';
import { createPlayerSessions } from './player-session.mjs';
import { mobileSettings } from './mobile-project.mjs';
import { iosInputs, iosPlugins, nativeExportIssue } from './rsdk-project.mjs';
import { assetSummary } from './mobile/ios-asset-packs.mjs';
import { downloadProject, finishDownload, withFrozenProject } from './workspace/freeze.mjs';
import { createEgsService } from './egs-local.mjs';
import { planRelease, releaseOriginality, releaseState, writeRelease } from './release-kit.mjs';
import { clearLiveData, importLiveData, insightLines, liveInsights, recordLiveBatch } from './live-insights.mjs';
import { generateQrSvg } from './qr-svg.mjs';
import { Egret5Imports, ImportError } from './egret5-import.mjs';
import { Egret5Rewriter } from './egret5-rewrite.mjs';
import { projectTypeErrors } from './engine-check.mjs';
import { checkShaderDraft, listShaders, saveShaderParams, shaderEffects, ShaderRequestError } from './shader-check.mjs';
import { MigrateTools } from './migrate-tool.mjs';
import { handleEgret5 } from './workbench/egret5.mjs';
import {
  FEATURED_TEMPLATE_IDS,
  templateCover,
  runFileJob,
  templateGuide,
  WorkspaceManager,
  writeJsonAtomic
} from './workspace-manager.mjs';
import { generateAgentBonesCharacter } from './bones-character.mjs';
import { filesKeptAside, onStorageProblem } from './durable-file.mjs';
import {
  previewRetarget,
  prepareLayout,
  exportBonesZip,
  readRetroRig,
  readRetroMotionSource,
  RetroError,
  saveRetroRig,
  typeScriptMembers
} from './retro-project.mjs';
import {
  ENGINE_MINIMUM,
  ENGINE_MINIMUM_REASON,
  EngineVersions,
  builtinEngine,
  compatibilityOf,
  engineChoiceOf,
  isRelease,
  useEngineVersions
} from './engine-versions.mjs';
import {
  ensureTsToolingFiles,
  refreshTsToolingFiles,
  projectIs3d,
  ModuleUpgradeError,
  upgradeProjectToModularTs,
  listProjectSourceFiles,
  bundleModularTsProject
} from './ts-modular.mjs';
import { bakeProjectTextureAtlas } from './atlas-baker.mjs';
import { generateAgentSpineCharacter, importLocalDroppedAssets } from './asset-pipeline.mjs';
import { detectMiniGameDevTools } from './weapp-adapter.mjs';
import { wechatArchive, prepareWechat, prepareDouyin } from './weapp-delivery.mjs';
import { runWechatDevTools, runDouyinDoctor } from './weapp-devtools.mjs';
import { requestWechatOutput } from './weapp-output.mjs';
import {
  createDesktopRuntimeManager,
  pickNativeFolder,
  pickNativeFiles,
  revealInFileManager
} from './desktop-runtime.mjs';
import { createDesktopTelemetry } from './desktop-telemetry.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

/**
 * Egret Wing's server. Beyond its folders and port, `options.engineSources` names where the engine's releases are read
 * from (`engineSourcesFromEnvironment()` gives npm and GitHub); without it Wing reads none and offers the engine it
 * ships and the releases its home keeps, as Wing's tests run. `options.modelModules: false` has the modelling button ask
 * for parts and never for code, on a machine with a browser too.
 */
export async function createWingServer(options = {}) {
  const gamesRoot = options.gamesRoot || path.join(ROOT_DIR, 'games');
  const publicDir = path.join(ROOT_DIR, 'public');
  const distDir = path.join(ROOT_DIR, 'dist');
  const port = options.port ?? Number(process.env.PORT || 4777);
  const host = options.host || '127.0.0.1';
  const localHosts = ['localhost', '127.0.0.1', '[::1]'];
  if (!['127.0.0.1', '::1', 'localhost'].includes(host)) throw new Error('The workbench requires a loopback host');

  function acceptsWorkbench(req) {
    const ports = [req.socket.localPort];
    if (options.devProxy) ports.push(5179);
    const site = req.headers['sec-fetch-site'];
    return (
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) &&
      (!site || site === 'same-origin' || site === 'none') &&
      acceptsAuthority(req, localHosts, ports)
    );
  }

  fs.mkdirSync(gamesRoot, { recursive: true });

  let wss = null;
  const lifecycle = new WorkbenchLifecycle();
  const busyForRestart = () => jobs.busy || workspace.busy || mobileDesktop?.busy;
  let localPreview;
  let lanPreview;
  let lanStarting;
  let sharedProject;
  const stream = new SlotStream();

  // The phone receives a physical directory. The catalog may use a Windows short name or a linked parent.
  function previewOwner(id, expectedDir) {
    const view = workspace.resolveProject(id);
    if (!view) return null;
    const key = projectKey(view);
    if (expectedDir && view.dir !== expectedDir && projectKey({ id, dir: expectedDir }) !== key) return null;
    return { view, key };
  }

  function sharedDirectory(id) {
    if (!sharedProject || id !== sharedProject.id) return null;
    try {
      const owner = previewOwner(id);
      return owner?.key === sharedProject.key ? sharedProject.dir : null;
    } catch {
      // A disconnected disk or a folder being replaced must not expose another project.
      return null;
    }
  }

  function slotSnapshot(id, expectedDir) {
    const owner = previewOwner(id, expectedDir);
    if (!owner) return null;
    const { view, key } = owner;
    return slotJournal.readProject(view.dir, () => {
      const saved = new Map(slotJournal.latestProjectReceipts(view.dir, 'sound').map(row => [row.key, row]));
      const rows = projectSlots(view.dir, id).slots.map(slot => {
        const stageUrl = slotStageUrl(slot);
        const prior = saved.get(slot.id);
        return {
          slotId: slot.id,
          url: slot.url,
          stageUrl,
          kind: slot.kind,
          ...(prior?.result.url === stageUrl && prior ? { operationId: prior.operationId, commitSeq: prior.seq } : {})
        };
      });
      return { ...stream.snapshot(key, id, rows), projectKey: key };
    });
  }

  function broadcast(event, data = {}, excludeClient = null) {
    if (event === 'slot-updated') {
      const view = workspace.resolveProject(data.projectId);
      if (!view) return;
      const key = projectKey(view);
      data = stream.publish(key, { ...data, projectKey: key });
    }
    localPreview?.broadcast(event, data);
    lanPreview?.broadcast(event, data);
    if (!wss) return;
    const msg = JSON.stringify({ event, ...data });
    for (const client of wss.clients) {
      if (client !== excludeClient) sendBounded(client, msg, event === 'tuning-live' || event.endsWith('-progress'));
    }
    return data;
  }

  const isDefaultGamesRoot = path.resolve(gamesRoot) === path.resolve(path.join(ROOT_DIR, 'games'));
  const protectTemplates = options.protectTemplates ?? isDefaultGamesRoot;
  const homeDir = options.homeDir || process.env.EGRET_WING_HOME || path.join(os.homedir(), '.egret-wing');
  const egs = createEgsService({ root: path.join(homeDir, 'egs'), ...options.egs });
  const isDesktopSession = Boolean(options.isDesktopShell ?? process.env.EGRET_WING_DESKTOP_SHELL === '1');
  const mobileDesktop = isDesktopSession
    ? desktopMobile({
        homeDir,
        env: options.mobileEnv || reserveSigningEnvironment()
      })
    : null;
  // What Wing could not read: kept aside under a `.corrupt-` name, or replaced by its previous generation. The creator
  // is told, and a notice nobody saw is found again at the next start from the files kept aside in Wing's home.
  const storageProblems = filesKeptAside(homeDir).map(({ file, name }) => ({
    code: 'KEPT_ASIDE',
    file: path.join(homeDir, name),
    movedTo: file
  }));
  const stopStorageProblems = onStorageProblem(problem => {
    storageProblems.push({ ...problem, at: new Date().toISOString() });
    storageProblems.splice(0, Math.max(0, storageProblems.length - 20));
    broadcast('storage-problem', problem);
  });
  const workspace = new WorkspaceManager({
    templatesRoot: gamesRoot,
    homeDir,
    protectTemplates,
    onAutoFork: (_sourceId, forked) => trackCreatedProject('auto_fork', forked)
  });
  // A developer can opt one physical project into native playback. Packaged Wing has no control module.
  const players = createPlayerSessions({
    env: options.workbenchLaunch || options.devProxy || isDesktopSession ? process.env : {},
    homeDir,
    ownerOf(id) {
      const view = workspace.resolveProject(id);
      return view && projectKey(view);
    }
  });
  // The recycle bin finishes what a stopped process left before the server answers, and empties old entries daily.
  try {
    workspace.recoverTrash();
    workspace.expireTrash();
  } catch (error) {
    console.warn('[wing] 回收站整理失败：', error?.message || error);
  }
  const trashTimer = setInterval(
    () => {
      try {
        workspace.expireTrash();
      } catch {}
    },
    24 * 60 * 60 * 1000
  );
  trashTimer.unref();
  const desktop = createDesktopRuntimeManager({
    rootDir: ROOT_DIR,
    baseRootDir: options.baseRootDir || process.env.EGRET_WING_BASE_DIR || ROOT_DIR,
    homeDir,
    trustedPublicKeys: options.trustedPublicKeys,
    trustedNpmOrigins: options.trustedNpmOrigins,
    onProgress: evt => broadcast('ota-progress', evt)
  });
  // The engine each game runs on: the releases this home keeps, one copy of each, and where new ones are read from.
  // Every step of a download is told to the open workbenches.
  const engines = new EngineVersions({
    root: path.join(homeDir, 'engines'),
    sources: options.engineSources ?? null,
    onChange: job => broadcast('engine-progress', { job })
  });
  useEngineVersions(engines);
  /** The folder of the engine the game in `dir` runs on, for its exports. */
  const engineDirOf = dir => engines.resolveProject(dir).dir;
  const telemetry = createDesktopTelemetry({
    homeDir,
    isDesktopShell: isDesktopSession,
    telemetryUrl: options.telemetryUrl,
    // Embedded servers (benchmarks, package verification and scripts) are not workbench launches.
    enabled:
      !options.devProxy &&
      options.telemetryEnabled !== false &&
      (isDesktopSession || options.workbenchLaunch === true || !!options.telemetryUrl),
    wingVersion: desktop.getStatus().appVersion,
    fetchImpl: options.telemetryFetch,
    timeoutMs: options.telemetryTimeoutMs
  });

  function trackCreatedProject(kind, project) {
    const projectId = typeof project === 'string' ? project : project?.id;
    telemetry.trackProjectCreate({ projectId, kind });
  }

  // "finish" means all the bytes were handed to the OS. "close" alone also covers interrupted downloads.
  function observeDownload(res, target) {
    const finish = telemetry.beginExport(target);
    res.once('close', () => finish(res.writableFinished && res.statusCode === 200));
  }

  /** Each game's latest pending engine selection or its failure, until the creator makes another selection. */
  const engineSelections = new Map();

  /** What a game's engine is, as the workbench shows it. */
  function engineOf(dir) {
    const { dir: _served, ...engine } = engines.resolveProject(dir);
    return engine;
  }

  /** Starts the download of a release a game needs, unless it failed already: the creator retries by choosing it. */
  function prepareWanted(engine) {
    if (engine?.wants && engines.sources && !engines.failures.has(engine.wants))
      engines.prepare(engine.wants).catch(() => {});
  }

  /** Writes a game's choice of engine, brings its declarations to it and reloads its stage. */
  function setEngineChoice(projectId, dir, choice) {
    const metaPath = path.join(dir, 'wing.project.json');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (choice === 'default') delete meta.engine;
    else meta.engine = choice;
    meta.updatedAt = new Date().toISOString();
    writeJsonAtomic(metaPath, meta);
    if (fs.existsSync(path.join(dir, 'src', 'main.ts'))) ensureTsToolingFiles(dir);
    broadcast('project-updated', { projectId, reason: 'engine-changed' });
  }

  // A registered external game may shadow an existing ID. Bind a running edit and its comparison to the
  // exact project location rather than letting the resolver silently retarget a job.
  const geneEditDirs = new Map();
  const resolveProjectDir = projectId => {
    const dir = workspace.resolveProjectDir(projectId);
    const expected = geneEditDirs.get(projectId);
    if (expected && dir !== expected) throw new GeneConflict();
    return dir;
  };
  function checkGeneTarget(id, scope) {
    const info = workspace.resolveProject(id);
    if (!info || geneScope({ id, diskPath: info.dir, isTemplate: info.isTemplate }) !== scope) throw new GeneConflict();
  }
  const getCreateRootDir = () => (isDefaultGamesRoot ? workspace.getUserWorkspaceRoot() : gamesRoot);

  const memory = new MemoryEngine(gamesRoot, resolveProjectDir, homeDir);
  const byok = new MultimodalByokHub(homeDir);
  const designModel = createModelDesigns({
    byok,
    resolveProject: id => workspace.resolveProject(id),
    // Only the requesting workbench switches to the new copy, after it receives the undo token.
    ensureWritableTarget: id => workspace.ensureWritableTarget(id),
    modules: options.modelModules === false ? null : modelCode
  });
  const modelReviews = new Map();
  // AI Center's status with the overview of what Wing found to make games with.
  const aiStatus = (status = byok.getPublicStatus()) => ({ ...status, services: servicesOverview(status, byok) });

  // The builds Wing runs, told to every open workbench as they change: at once when a build begins, moves to another
  // stage or step, or ends; at most twice a second while an agent only writes.
  const buildSent = new Map();
  const sendBuild = snapshot => {
    const last = buildSent.get(snapshot.id);
    // A new picture or clip of the build's film is told at once too.
    const key = [
      snapshot.state,
      snapshot.stage,
      snapshot.milestone?.index,
      snapshot.turns,
      snapshot.notes.length,
      snapshot.film?.count,
      snapshot.film?.clips?.length,
      snapshot.studioId,
      snapshot.draft?.changes?.at(-1)
    ].join('|');
    const now = Date.now();
    if (last?.timer) clearTimeout(last.timer);
    if (!last || last.key !== key || now - last.at >= 500 || snapshot.state !== 'running') {
      buildSent.set(snapshot.id, { key, at: now });
      broadcast('build-updated', { build: snapshot });
      if (snapshot.state !== 'running' && snapshot.state !== 'stopping') buildSent.delete(snapshot.id);
      return;
    }
    // The latest of a quick run of changes is still sent.
    const timer = setTimeout(
      () => {
        buildSent.set(snapshot.id, { key, at: Date.now() });
        const fresh = jobs.get(snapshot.id);
        if (fresh) broadcast('build-updated', { build: fresh });
      },
      500 - (now - last.at)
    );
    buildSent.set(snapshot.id, { ...last, timer });
  };
  // A build with no heartbeat for AI Center's stall time (`studioStallMinutes`) has its agent ended, and is ended
  // itself when it still does not move; a build Wing was closed during is told as interrupted.
  // What the creator sees of a build as it goes and after it (`build-film.mjs`): the pictures taken of its game as it is
  // made and a clip of each step, kept in Wing's home while it runs and with its game after.
  const RUNNING_BUILD = new Set(['running', 'stopping', 'paused']);
  const films = new BuildFilms({
    home: homeDir,
    projectDir: id => workspace.resolveProject(id)?.dir ?? null,
    onChange: job => jobs.changed(job)
  });
  const jobs = new BuildJobs({
    accepting: () => !lifecycle.draining,
    file: path.join(homeDir, 'builds.json'),
    onChange: snapshot => {
      // A film that cannot be moved or pruned never keeps the build's news from the workbench.
      try {
        if (!RUNNING_BUILD.has(snapshot.state)) films.settle(snapshot);
      } catch {}
      sendBuild(snapshot);
    },
    stallMs: () => {
      const minutes = byok.loadRawConfig?.().studioStallMinutes;
      return (Number.isInteger(minutes) ? minutes : DEFAULT_STALL_MINUTES) * 60_000;
    },
    extend: job => {
      const told = films.describe(job);
      // Before a running build's first picture, how long the first one took to come in the last builds of its kind.
      return RUNNING_BUILD.has(job.state) && !told.film?.count
        ? { ...told, firstPicture: firstPictureMinutes(job.kind) }
        : told;
    }
  }).watch(options.buildWatch || {});
  /** How many minutes after it began the first picture of the last builds of `kind` came, the middle one; or null. */
  function firstPictureMinutes(kind) {
    const delays = [...jobs.jobs.values()]
      .filter(other => other.kind === kind && !RUNNING_BUILD.has(other.state))
      .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))
      .slice(0, 8)
      .map(other => (films.describe(other).film?.firstAt ?? NaN) - other.startedAt)
      .filter(delay => Number.isFinite(delay) && delay >= 0)
      .sort((a, b) => a - b);
    return delays.length ? Math.max(1, Math.round(delays[Math.floor(delays.length / 2)] / 60000)) : null;
  }
  // The films of builds that ended while Wing was closed go to their games; one that cannot does not keep Wing from
  // starting.
  for (const build of jobs.list().recent) {
    try {
      films.settle(build);
    } catch {}
  }

  const orchestrator = new AgentOrchestrator({
    gamesRoot,
    memory,
    byok,
    resolveProjectDir,
    getCreateRootDir,
    onProgress(progressEvt) {
      const job = jobs.progress(progressEvt);
      telemetry.trackAgent(job, progressEvt.phase);
      broadcast('agent-progress', job ? { ...progressEvt, buildId: job.id } : progressEvt);
    }
  });
  // The copy a build works in is watched for its film, and a playtest after each step records the step's clip.
  orchestrator.onStudio = ({ studioId, dir }) => {
    const job = currentBuild();
    return job ? films.watch(job, { studioId, dir }) : null;
  };
  orchestrator.planClip = () => {
    const job = currentBuild();
    return job ? films.planClip(job) : null;
  };
  // Working folders that a Wing closed while an agent worked left behind are cleared away, but for those of new games'
  // builds that can be taken up again.
  orchestrator.clearLeftWorkspaces(undefined, jobs.keptFolders());
  const guided = new GuidedCreation({ root: path.join(homeDir, 'guided'), orchestrator, byok });
  const briefs = new GameBriefs({ root: path.join(homeDir, 'briefs'), orchestrator, byok });
  const audits = new Map();
  // Egret 5 games on their way to Egret 7, with Egret Migrate.
  const imports = new Egret5Imports({
    home: homeDir,
    tools: new MigrateTools({
      root: path.join(homeDir, 'tools'),
      sources: options.engineSources ?? null,
      engines,
      ...options.migrateTools
    }),
    jobs,
    ...(options.importBrowser && { browser: options.importBrowser }),
    createRoot: getCreateRootDir,
    projectDir: id => workspace.resolveProject(id)?.dir ?? null,
    onChange: snapshot => broadcast('import-updated', { import: snapshot }),
    async adopt({ projectId, dir, says }) {
      ensureTsToolingFiles(dir);
      memory.appendChatMessage(projectId, { role: 'assistant', text: says });
      await workspace.snapshotProject(projectId, '白鹭 5 导入基线');
      const { project } = loadProjectBundle(projectId);
      trackCreatedProject('import_egret5', project);
      broadcast('project-created', { project });
    },
    rewriter: new Egret5Rewriter({
      ...options.rewriter,
      clis: () => orchestrator.studioClis(byok.getPublicStatus(), byok.resolveLocalClis()),
      signedOut: cli => orchestrator.signedOut.add(cli),
      writer: (cli, { projectId, dir, writes, onActivity }) =>
        orchestrator.studioRunners({ cli, studioId: projectId, dir, progressId: projectId, writes, onActivity }),
      types: projectTypeErrors,
      exportPages: (projectId, signal) =>
        withFrozenProject(
          wechatProject(projectId),
          stable => runFileJob({ op: 'deliver', options: stable, kind: 'source' }, signal),
          signal
        ),
      snapshot: (projectId, label, given) => workspace.snapshotProject(projectId, label, given),
      say(projectId, text) {
        memory.appendChatMessage(projectId, { role: 'assistant', text });
        broadcast('project-updated', { projectId, reason: 'egret5-rewrite' });
      },
      changed: projectId => broadcast('project-updated', { projectId, reason: 'egret5-rewrite' })
    })
  });

  function wechatProject(id) {
    const { dir: projectDir } = workspace.requireProject(id);
    return {
      projectId: id,
      projectDir,
      vendorDir: engineDirOf(projectDir),
      sdkPath: path.join(publicDir, 'runtime', 'wing-sdk.mjs')
    };
  }
  function prepareWechatProject(id, options = {}) {
    const outputBaseDir = workspace.getUserWorkspaceRoot();
    return withFrozenProject(wechatProject(id), stable => prepareWechat(stable, { ...options, outputBaseDir }));
  }
  function prepareDouyinProject(id, options = {}) {
    const outputBaseDir = workspace.getUserWorkspaceRoot();
    return withFrozenProject(wechatProject(id), stable => prepareDouyin(stable, { ...options, outputBaseDir }));
  }
  const mcp = createMcpDispatcher({
    prepareWechatProject,
    prepareDouyinProject,
    workspace,
    ensureWritableTarget,
    memory,
    orchestrator,
    onProjectMutated(projectId, reason, extra) {
      if (reason === 'project-created') trackCreatedProject('spark', extra || projectId);
      broadcast('project-updated', { projectId, reason, extra });
    },
    beginExport: telemetry.beginExport
  });

  function ensureWritableTarget(projectId, options) {
    return workspace.writableProject(
      projectId,
      (sourceId, forked) =>
        workspaceRequest().session
          ? broadcast('project-created', { project: forked })
          : broadcast('project-forked', { sourceId, forked, follow: false }),
      options
    );
  }

  function listAllProjects() {
    return workspace.listCatalog().allProjects;
  }

  // A protected template writes into a fresh copy. Its source slot does not own that copy's work.
  function checkModelWrite(project, slotId) {
    if (slotId && project && !project.isTemplate && modelSubmissionPending(project.dir, slotId))
      throw new ModelDesignError(409, '正在提交建模任务，请等任务编号保存后再替换这个槽位。');
  }

  /**
   * Has a game's characters' lines spoken by the voice service, after the game is shown: each file reaches the stage as
   * it arrives. In a 3D game, says which empty model slots a 3D service could make, or has the cloud service make them
   * when the creator turned that on in AI Center (`autoFill3dModels`). Nothing waits on it, and a failure leaves the
   * lines as text and the game's own models.
   */
  function fillModels(projectId, mode) {
    const onSlot = slot =>
      broadcast('slot-updated', {
        projectId,
        slotId: slot.id,
        url: slot.url,
        stageUrl: slotStageUrl(slot),
        kind: slot.kind
      });
    orchestrator.fillVoiceSlots(projectId, { onSlot }).catch(() => {});
    if (mode !== '3d') return;
    orchestrator
      .fillModelSlots(projectId, { onSlot: slot => notifyModel(projectId, slot) })
      .then(results => reviewModels(projectId, results))
      .catch(() => orchestrator.reportProgress(projectId, 'model', '本轮未取得模型复查图，请在舞台确认。'));
  }

  /**
   * Makes a new game with `create` as a build named `title`, keeps its first version as `baseline`, and answers with
   * the game once it is there. Every way to a new game ends here: from a sentence, from its page, from a guided
   * creation (`source`).
   */
  async function answerCreated(res, { buildId, title, source, baseline, create }) {
    const job = jobs.start({ id: buildId, kind: 'create', title });
    const created = await jobs.run(job, create, made => ({ projectId: made.id, title: made.title }));
    await workspace.snapshotProject(created.id, baseline);
    trackCreatedProject(source, created);
    const catalog = workspace.listCatalog();
    broadcast('project-created', { project: created });
    sendJson(res, 200, {
      buildId: job.id,
      project: created,
      bundle: loadProjectBundle(created.id),
      workspace: catalog,
      projects: catalog.allProjects
    });
    fillModels(created.id, created.mode);
  }

  /** Serves a picture an AI drew before its game was made; 404 for none. */
  function serveDrawn(res, file) {
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    // What an AI drew is shown, never run: an SVG opened on its own gets no script and no origin.
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox");
    serveStaticFile(res, file);
  }

  function notifyModel(projectId, slot) {
    broadcast('model-delivery', { projectId, slot });
    if (slot.glbUrl && !slot.taskError)
      broadcast('slot-updated', {
        projectId,
        slotId: slot.id,
        url: slot.glbUrl,
        stageUrl: slot.glbUrl,
        kind: 'model3d'
      });
  }

  async function reviewModels(projectId, results) {
    const made = results.filter(item => item.glbUrl);
    if (!made.length) return;
    const view = workspace.resolveProject(projectId);
    if (!view) return;
    const owner = physicalModelProject(view.dir);
    const expectedSlots = made.map(item => item.id);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-final-models-'));
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(view.dir, 'wing.project.json'), 'utf8'));
      const portrait = Number(meta.height) > Number(meta.width);
      const review = await reviewComposition({
        url: orchestrator.studioPage(projectId),
        outDir,
        expectedSlots,
        width: portrait ? 450 : 960,
        height: portrait ? 800 : 540
      });
      const current = workspace.resolveProject(projectId);
      if (!current || physicalModelProject(current.dir) !== owner) return;
      const slots = projectSlots(view.dir, projectId).slots;
      // Do not attach an old shot to an edit that overtook the model service.
      if (made.some(item => slots.find(slot => slot.id === item.id)?.glbUrl !== item.glbUrl)) return;
      const ready = expectedSlots.filter(id => review.ready?.includes(id));
      const entry = {
        expectedSlots,
        ready,
        projected: ready.filter(id => review.projected?.includes(id)),
        at: Date.now(),
        ...(review.shot && ready.length
          ? { image: 'data:image/png;base64,' + fs.readFileSync(review.shot.file, 'base64') }
          : { skipped: true })
      };
      modelReviews.delete(projectId);
      while (modelReviews.size >= 3) modelReviews.delete(modelReviews.keys().next().value);
      modelReviews.set(projectId, { owner, entry });
      broadcast('model-review', { projectId, review: entry });
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true, maxRetries: 3 });
    }
  }

  function followModel(projectId, dir, slot, details) {
    const { id: slotId, taskId, taskProvider: provider } = slot;
    void awaitSlotModel({
      byok,
      projectId,
      dir,
      slotId,
      taskId,
      provider,
      ...details,
      resolveProject: id => workspace.resolveProject(id),
      onSlot: next => notifyModel(projectId, next)
    })
      .then(result => (result.status === 'ready' ? reviewModels(projectId, [result.slot]) : null))
      .catch(() => orchestrator.reportProgress(projectId, 'model', '模型未能完整取回或复查，请在美术面板查看状态。'));
  }

  function titleProjection(id, metadata) {
    const project = workspace.resolveProject(id);
    if (!project) return null;
    const { title, updatedAt, revision } =
      metadata ?? JSON.parse(fs.readFileSync(path.join(project.dir, 'wing.project.json'), 'utf8'));
    return { project: { id, projectKey: projectKey(project), title, updatedAt, revision } };
  }

  function checkBible(id, key, base) {
    const project = editorProject(workspace, id, key);
    if (base !== undefined) {
      const currentBible = memory.getBible(id);
      if (currentBible !== base)
        throw Object.assign(new RetroError(409, 'BIBLE_CONFLICT', '设定集已在其他地方更改，请核对最新内容。'), {
          currentBible,
          projectKey: key
        });
    }
    return project;
  }

  function loadProjectBundle(projectId) {
    const resolved = workspace.resolveProject(projectId);
    if (!resolved) return null;
    return slotJournal.readProject(resolved.dir, () => readBundle(projectId, resolved));
  }

  /** The sliders of a game. A game made elsewhere may have none, and no file of them. */
  function projectTuning(dir) {
    const file = path.join(dir, 'tuning.json');
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { parameters: [] };
  }

  function readBundle(projectId, resolved) {
    const dir = resolved.dir;
    const metaFile = path.join(dir, 'wing.project.json');
    if (!fs.existsSync(metaFile)) return null;
    const project = workspace.decorateMeta(dir, resolved.storageSource, resolved.isTemplate);
    const entry = project.isModularTs ? 'src/main.ts' : 'game.mjs';
    if (!sourceLocation(dir, entry)?.info)
      throw new RetroError(409, 'PROJECT_ENTRY_INVALID', '无法确认工程入口 ' + entry + '，请检查文件及其归属。');
    const tuning = projectTuning(dir);
    const tables = projectTables(dir);
    const layoutFile = path.join(dir, 'layout.json');
    const layout = fs.existsSync(layoutFile)
      ? JSON.parse(fs.readFileSync(layoutFile, 'utf8'))
      : { overrides: {}, props: [] };
    const slots = projectSlots(dir, projectId).slots || [];
    const includedFiles = new Set();
    const code = project.isModularTs
      ? bundleModularTsProject(dir, includedFiles)
      : fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8');
    const sourceFiles = listProjectSourceFiles(dir, moduleLimit);
    const pins = memory.getPins(projectId);
    const sparks = memory.stageSparks(projectId);
    const bible = memory.getBible(projectId);
    const chat = memory.getChatHistory(projectId);
    const revisions = memory.getRevisions(projectId).map(({ revision, summary, savedAt, previewIdentity }) => ({
      revision,
      summary,
      savedAt,
      recordedAssets: Boolean(previewIdentity)
    }));
    const lastAudit = audits.get(projectId) || null;
    const tasteProfile = memory.getTasteProfile();
    const genes = memory.getProjectGenes(projectId);
    const activeSources = sourceFiles.filter(file =>
      project.isModularTs ? includedFiles.has(file.path) : file.path === 'game.mjs'
    );
    const geneLab = buildGeneLab({
      project: { ...project, id: projectId, dismissedGenes: genes.dismissed },
      tuning,
      tables,
      layout,
      code,
      sourceFiles: activeSources,
      tasteProfile,
      notebook: memory.getGeneNotebook()
    });
    const coDirectorCards = evaluateCoDirectorCards({
      geneLab,
      project: { ...project, adoptedGenes: genes.adopted, dismissedGenes: genes.dismissed },
      code,
      tuning,
      pins,
      sparks,
      lastAudit,
      tasteProfile,
      live: liveInsights(dir)
    });

    return {
      // Infer a legacy game's mode for the open editor only. Do not rewrite its metadata or scan the whole hub.
      project:
        project.mode === '2d' || project.mode === '3d' ? project : { ...project, mode: projectIs3d(dir) ? '3d' : '2d' },
      tuning,
      tables,
      layout,
      slots,
      modelReview:
        modelReviews.get(projectId)?.owner === physicalModelProject(dir)
          ? modelReviews.get(projectId).entry
          : undefined,
      code,
      sourceFiles,
      pins,
      sparks,
      bible,
      chat,
      revisions,
      agentChange: resolved.isTemplate ? null : agentChange(dir),
      lastAudit,
      geneLab,
      coDirectorCards
    };
  }

  const activeGeneTrials = new Set();

  // Rebuild the offer from this revision. Never execute a prompt, file list or milestone supplied by a gene button.
  async function tryGene(sourceId, body) {
    const source = loadProjectBundle(sourceId);
    const lab = source?.geneLab;
    const idea = offeredGene(lab, body.geneId, body.geneVersion);
    if (activeGeneTrials.has(sourceId)) throw new GeneConflict();
    activeGeneTrials.add(sourceId);
    let editId;
    try {
      if (byok.getPublicStatus().preferredBrain === 'builtin-synth')
        throw new WingAiError('AI_UNAVAILABLE', '试做玩法需要连接能改写代码的 Agent。可先复制试做说明。', []);
      const variant = await workspace.duplicateProject({
        sourceId,
        newTitle: source.project.title + ' · 试做' + idea.name
      });
      const id = variant.id;
      const targetScope = geneScope(variant);
      checkGeneTarget(id, targetScope);
      editId = id;
      geneEditDirs.set(id, variant.diskPath);
      const before = gameplayDigest(loadProjectBundle(id));
      const job = jobs.start({ id: body.buildId, kind: 'edit', projectId: id, title: '试做' + idea.name });
      const out = await jobs.run(job, () =>
        orchestrator.iterateProject({ projectId: id, prompt: idea.prompt, geneTrial: true })
      );
      checkGeneTarget(sourceId, lab.scope);
      checkGeneTarget(id, targetScope);
      const after = loadProjectBundle(id);
      const changed = gameplayDigest(after);
      if (!trialMadeEdit(out, before, changed)) {
        throw new WingAiError('GENE_UNCHANGED', '没有检测到玩法代码变化，未记录试做。原作保持不变。', []);
      }
      memory.saveGeneNotebook(startGeneTrial(memory.getGeneNotebook(), lab, idea.id, after));
      await workspace.snapshotProject(id, '试做' + idea.name);
      trackCreatedProject('gene_trial', after.project);
      broadcast('project-created', { project: after.project });
      const catalog = workspace.listCatalog();
      return {
        ...out,
        projectId: id,
        autoForked: true,
        bundle: loadProjectBundle(id),
        workspace: catalog,
        projects: catalog.allProjects,
        tasteProfile: memory.getTasteProfile()
      };
    } finally {
      // Another editor may have worked on the new copy. Leave it available even if the job failed.
      if (editId) geneEditDirs.delete(editId);
      activeGeneTrials.delete(sourceId);
    }
  }

  function findRevision(projectId, rev) {
    return rev ? memory.getRevisions(projectId).find(r => r.revision === Number(rev)) : undefined;
  }
  // Desktop launchers may choose a different management port after a restart.
  const entry = process.env.EGRET_WING_DESKTOP_SHELL === '1' ? 'desktop' : [host, port];
  const instance = createHash('sha256')
    .update(JSON.stringify([fs.realpathSync.native(gamesRoot), entry]))
    .digest('hex');
  const originDir = path.join(homeDir, 'preview-origins');
  const drafts = new Map();
  const previewOptions = {
    slotSnapshot,
    readBoot(id, dir, capture) {
      return slotJournal.readProject(dir, () => {
        const snapshot = slotSnapshot(id, dir);
        const boot = capture();
        if (snapshot) boot.slotVersions = Object.fromEntries(snapshot.slots.map(row => [row.slotId, row.operationId]));
        return boot;
      });
    },
    slotWatermark(id, dir) {
      const owner = previewOwner(id, dir);
      if (!owner) return;
      const { epoch, seq } = stream.channel(owner.key);
      return { epoch, seq };
    },
    workbenchPort: port,
    publicDir,
    serveStaticFile,
    sendJson,
    // A game on a release Wing downloaded loads that release's files; one on Wing's own engine, the files in public/.
    stageEngine: dir => engines.resolveProject(dir).version,
    engineFile: (version, name) =>
      engines.readyRecord(version) ? path.join(engines.versionDir(version), name.replace(/\.mjs$/, ''), name) : null
  };
  const server = http.createServer();
  function frameAncestors() {
    const ports = options.devProxy ? [server.address().port, 5179] : [server.address().port];
    // CSP has no syntax for an IPv6 literal; a page opened at [::1] moves to localhost before it frames a game.
    return localHosts.filter(name => !name.startsWith('[')).flatMap(name => ports.map(p => `http://${name}:${p}`));
  }
  const gitRoutes = createGitRoutes({ workspace, previewOptions, frameAncestors, jobs, loadProjectBundle, broadcast });
  async function handleWorkbenchRequest(req, res) {
    try {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (!acceptsWorkbench(req)) {
        res.writeHead(403).end();
        return;
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204).end();
        return;
      }
      const parsedUrl = new URL(req.url, 'http://localhost');
      const pathname = decodeURIComponent(parsedUrl.pathname);
      if (pathname.split('/').some(part => part && !validSegment(part))) {
        res.writeHead(400).end();
        return;
      }
      const downloadId = parsedUrl.searchParams.get('wingWork');
      if (
        req.method === 'GET' &&
        /^[0-9a-f]{24}-\d{1,12}$/.test(downloadId || '') &&
        /^\/api\/projects\/[^/]+\/export\/(?:[\w-]+\.zip|playable\.html)$/.test(pathname)
      ) {
        const label = pathname.endsWith('/backup.zip')
          ? '正在压缩项目备份'
          : pathname.endsWith('.zip')
            ? '正在打包导出文件'
            : '正在生成单文件试玩包';
        // The response closes on success, rejection and interrupted native downloads.
        res.once('close', () => broadcast('download-work', { id: downloadId, label: '' }));
        broadcast('download-work', { id: downloadId, label });
      }
      const owner = req.headers['x-wing-project-key'];
      const git = /^\/api\/projects\/([^/]+)\/git\/(save|history|play|restore|close)$/.exec(pathname);
      if (git) {
        await gitRoutes.handle(req, res, git[1], git[2], owner);
        return;
      }
      const ownerMatch = /^\/api\/projects\/([^/]+)/.exec(pathname);
      if (owner !== undefined && ownerMatch) editorProject(workspace, ownerMatch[1], owner);
      // A native download link cannot supply the editor header. Check its captured directory before packaging.
      const download = /^\/api\/projects\/([^/]+)\/export\//.exec(pathname);
      if (download && req.method === 'GET' && parsedUrl.searchParams.has('projectKey'))
        editorProject(workspace, download[1], parsedUrl.searchParams.get('projectKey'));
      // A Content-Security-Policy source cannot name an IPv6 literal, so a page opened at [::1] could never frame its
      // game previews. Opening the page there moves it to localhost on the same port, the same loopback server.
      if (req.method === 'GET' && req.headers['sec-fetch-dest'] === 'document' && req.headers.host.startsWith('[')) {
        const { port: hostPort } = new URL('http://' + req.headers.host);
        res.writeHead(307, { Location: `http://localhost:${hostPort}${req.url}` }).end();
        return;
      }

      // 1. Streamable HTTP MCP Endpoint (`/mcp`)
      if (pathname === '/mcp' && req.method === 'POST') {
        const rpc = await readBodyJson(req);
        const reply = await mcp.handleRpc(rpc);
        if (!reply) {
          res.writeHead(202);
          res.end();
          return;
        }
        sendJson(res, 200, reply);
        return;
      }
      if (pathname === '/mcp' && req.method === 'GET') {
        sendJson(res, 200, { name: 'egret-wing-mcp', version: '1.0.0', status: 'ready' });
        return;
      }

      // Project-authored content always runs on a separate, read-only origin.
      if (pathname === '/mobile-play.html') {
        res.writeHead(307, { Location: localPreview.url + '/play/' + FEATURED_TEMPLATE_IDS[0] }).end();
        return;
      }
      if (pathname.startsWith('/games-live/') || pathname.startsWith('/play/') || pathname === '/stage.html') {
        res.writeHead(307, { Location: localPreview.url + parsedUrl.pathname + parsedUrl.search }).end();
        return;
      }

      // 3. REST APIs (`/api/*`)
      if (pathname === '/api/insights/consent' || pathname === '/api/insights/event') {
        await telemetry.handle(req, res, pathname);
        return;
      }
      if (pathname === '/api/health') {
        const ds = desktop.getStatus();
        sendJson(res, 200, {
          ok: true,
          // The engine Wing ships; each game may run on a release of its own choosing (`/api/engines`).
          engineVersion: builtinEngine().version,
          appVersion: ds.appVersion,
          pid: process.pid,
          isDesktopShell: ds.isDesktopShell,
          watchdogRestarts: ds.watchdogRestarts
        });
        return;
      }

      if (pathname === '/api/bootstrap' && req.method === 'GET') {
        const actualPort = server.address()?.port || port;
        const catalog = workspace.listCatalog();
        sendJson(res, 200, {
          projects: catalog.allProjects,
          workspace: catalog,
          storageProblems,
          tasteProfile: memory.getTasteProfile(),
          globalSparks: memory.getSparks(null),
          byokStatus: aiStatus(),
          // The project to open: the one the creator opened last, while it is still there.
          lastProjectId: workspace.lastOpened(),
          builds: jobs.list(),
          desktopStatus: desktop.getStatus(),
          engineVersion: builtinEngine().version,
          previewOrigin: localPreview.url,
          lanUrl: lanPreview?.url ?? null,
          mcpEndpoint: `http://127.0.0.1:${actualPort}/mcp`
        });
        return;
      }

      if (pathname.startsWith('/api/egs/')) {
        // Keep process control and private invitations off the game and LAN origins.
        if (req.headers['x-wing-egs'] !== '1') {
          sendJson(res, 403, { error: '请从 Wing 本机工作台操作' });
          return;
        }
        const action = pathname.slice('/api/egs/'.length);
        if (action === 'status' && req.method === 'GET') {
          sendJson(res, 200, egs.status());
          return;
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: '需要 POST 请求' });
          return;
        }
        if (action === 'inspect') {
          sendJson(res, 200, await egs.inspect());
        } else if (action === 'start' || action === 'update') {
          const origin = 'http://127.0.0.1:' + server.address().port;
          void egs.start(action === 'update', origin);
          sendJson(res, 202, egs.status());
        } else if (action === 'stop') {
          sendJson(res, 200, await egs.stop());
        } else if (action === 'check') {
          sendJson(res, 200, await egs.check());
        } else if (action === 'play') {
          const links = await egs.invitations().catch(() => undefined);
          if (links) sendJson(res, 200, { links, status: egs.status() });
          else sendJson(res, 409, { error: '双人试玩房间不可用，请重新连接本地服务。' });
        } else sendJson(res, 404, { error: '未知联机服务操作' });
        return;
      }

      if (pathname === '/api/desktop/status' && req.method === 'GET') {
        sendJson(res, 200, desktop.getStatus());
        return;
      }

      if (pathname === '/api/desktop/pick-folder' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const picked = await pickNativeFolder({
          title: body.title,
          initialDir: body.initialDir || workspace.getUserWorkspaceRoot(),
          mockPath: body.mockPath || ''
        });
        sendJson(res, 200, picked);
        return;
      }

      if (pathname === '/api/desktop/pick-files' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const picked = await pickNativeFiles({
          title: body.title,
          filter: body.filter,
          multi: body.multi !== false,
          mockFiles: Array.isArray(body.mockFiles) ? body.mockFiles : null
        });
        sendJson(res, 200, picked);
        return;
      }

      if (pathname === '/api/desktop/reveal' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const out = revealInFileManager(body.targetPath || workspace.getUserWorkspaceRoot());
        sendJson(res, out.ok ? 200 : 400, out);
        return;
      }

      if (pathname === '/api/desktop/check-update' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const out = await desktop.checkHotUpdate({
          customFeedUrl: body.customFeedUrl || '',
          channel: body.channel || ''
        });
        sendJson(res, 200, out);
        return;
      }

      if (
        req.method === 'POST' &&
        (pathname === '/api/desktop/apply-update' || pathname === '/api/desktop/rollback-update')
      ) {
        const body = await readBodyJson(req);
        try {
          const out =
            pathname === '/api/desktop/apply-update'
              ? await desktop.applyHotUpdate({
                  expectedSha256: body.expectedSha256 || '',
                  targetVersion: body.targetVersion || ''
                })
              : desktop.rollbackHotUpdate();

          const wantRestart = body.restart === true;
          const canTriggerRestart =
            wantRestart && (process.env.EGRET_WING_DESKTOP_SHELL === '1' || typeof options.onRestart === 'function');

          if (
            canTriggerRestart &&
            !(await lifecycle.prepare(wss.clients, busyForRestart, {
              ownRequest: true,
              requireWindow: !!req.headers['sec-fetch-site'] || process.env.EGRET_WING_DESKTOP_SHELL === '1'
            }))
          ) {
            sendJson(res, 200, {
              ...out,
              restarting: false,
              restartRequired: true,
              restartDeferred: true,
              restartDeferredReason: '请先保存各窗口草稿，等待构建和写入结束，准备好的版本将在下次重启时生效。'
            });
            return;
          }

          if (canTriggerRestart) {
            sendJson(res, 200, { ...out, restarting: true, restartRequired: false });
            setTimeout(async () => {
              if (!lifecycle.ready(wss.clients, busyForRestart)) return lifecycle.resume();
              try {
                if (typeof options.onRestart === 'function') await options.onRestart(appHandle);
                else {
                  await appHandle.close();
                  process.exit(0);
                }
              } catch {
                lifecycle.resume();
              }
            }, 160);
            return;
          }

          sendJson(res, 200, { ...out, restarting: false, restartRequired: true });
        } catch (err) {
          const status = Number(err?.statusCode) || 400;
          sendJson(res, status, {
            ok: false,
            code: err?.code || 'UPDATE_FAILED',
            error: err?.message || String(err)
          });
        }
        return;
      }

      if (pathname === '/api/workspace' && req.method === 'GET') {
        sendJson(res, 200, { ...workspace.listCatalog(), storageProblems });
        return;
      }

      // The project the creator has open, remembered for the next time Wing opens.
      if (pathname === '/api/workspace/opened' && req.method === 'POST') {
        const body = await readBodyJson(req);
        workspace.noteOpened(String(body.projectId || ''));
        sendJson(res, 200, { ok: true });
        return;
      }

      // The recycle bin: deleted projects, which can be put back or emptied.
      if (pathname === '/api/trash' && req.method === 'GET') {
        sendJson(res, 200, { items: workspace.listTrash() });
        return;
      }
      const trashMatch = /^\/api\/trash\/([^/]+)\/(restore|purge)$/.exec(pathname);
      if (trashMatch && req.method === 'POST') {
        const [, entryId, action] = trashMatch;
        try {
          if (action === 'restore') {
            // A copy from another volume runs in a worker; the answer waits for it, the server does not.
            const started = workspace.restoreFromTrash(decodeURIComponent(entryId));
            const { catalog, restored } = started.transfer ? await started.transfer : started;
            broadcast('project-created', { project: { id: restored.id } });
            sendJson(res, 200, {
              restored,
              items: workspace.listTrash(),
              workspace: catalog,
              projects: catalog.allProjects
            });
          } else {
            sendJson(res, 200, { items: workspace.purgeTrash(decodeURIComponent(entryId)) });
          }
        } catch (err) {
          sendJson(res, 400, { code: 'TRASH_REFUSED', error: err?.message || String(err) });
        }
        return;
      }

      // The builds Wing runs and remembers; a running one can be stopped.
      if (pathname === '/api/builds' && req.method === 'GET') {
        sendJson(res, 200, jobs.list());
        return;
      }
      // A build's film (`build-film.mjs`): every picture and clip, and each file of them. A build Wing no longer
      // remembers is found in the game its reply names (`project`).
      const filmMatch = /^\/api\/builds\/([\w-]{8,64})\/film(?:\/([ptc])\/([\w.-]+))?$/.exec(pathname);
      if (filmMatch && (req.method === 'GET' || req.method === 'HEAD')) {
        const [, buildId, folder, name] = filmMatch;
        const named = parsedUrl.searchParams.get('project') || '';
        const projectId = jobs.get(buildId)?.projectId || (validSegment(named) ? named : null);
        const whole = films.whole(buildId, projectId);
        if (!whole) {
          sendJson(res, 404, { code: 'FILM_NOT_FOUND', error: '这次构建没有留下截图或片段' });
          return;
        }
        if (!folder) {
          const { folder: _where, ...film } = whole;
          sendJson(res, 200, { buildId, projectId, ...film });
          return;
        }
        if (name.startsWith('.') || /\.(?:tmp|json)$/i.test(name)) {
          res.writeHead(404).end();
          return;
        }
        serveRangedFile(req, res, path.join(whole.folder, folder, name));
        return;
      }
      const stopBuildMatch = /^\/api\/builds\/([^/]+)\/stop$/.exec(pathname);
      if (stopBuildMatch && req.method === 'POST') {
        const stopped = jobs.stop(stopBuildMatch[1]);
        if (!stopped) {
          sendJson(res, 404, { code: 'BUILD_NOT_RUNNING', error: '这次构建已经结束了' });
          return;
        }
        sendJson(res, 200, { build: stopped });
        return;
      }
      // 继续这次制作: a paused build goes on where it paused; a new game's build that Wing was closed during, or that
      // stalled or failed, is taken up from its working folder as a project and built on (`resumeStudioBuild`).
      const resumeBuildMatch = /^\/api\/builds\/([^/]+)\/resume$/.exec(pathname);
      if (resumeBuildMatch && req.method === 'POST') {
        const id = resumeBuildMatch[1];
        const resumed = jobs.resume(id);
        if (resumed) {
          sendJson(res, 200, { build: resumed });
          return;
        }
        const earlier = jobs.jobs.get(id);
        const available = () => earlier && jobs.jobs.get(id) === earlier && jobs.resumable(earlier);
        const body = available() ? await readBodyJson(req) : null;
        // Another request may have taken this folder while the body arrived. Keep this check and claim synchronous.
        if (!available()) {
          sendJson(res, 409, {
            code: 'BUILD_NOT_RESUMABLE',
            error: earlier?.resumedBy
              ? '这次制作已经接着做过了'
              : '这次制作没有可以接着做的部分：它的工作文件夹已经不在，或者还没有计划'
          });
          return;
        }
        const job = jobs.start({ id: body.buildId, kind: 'create', title: earlier.title || '继续制作' });
        // Taken up once: a second request finds it taken, unless this one fails before the folder became a project.
        jobs.markResumed(id, job.id);
        // The game is there before the next step is built, which may fail or be stopped.
        const onAdopted = async project => {
          await workspace.snapshotProject(project.id, '接管中断的制作');
          trackCreatedProject('resume_create', project);
          // The page the game was built from goes with it, unless another game is being built from it meanwhile.
          const { briefId } = earlier.checkpoint;
          if (briefId && !briefs.busy.has(briefId)) briefs.discard(briefId);
          broadcast('project-created', { project });
        };
        let out;
        try {
          out = await jobs.run(
            job,
            () => orchestrator.resumeStudioBuild(earlier.checkpoint, { onAdopted }),
            made => ({ projectId: made.project.id, title: made.project.title })
          );
        } catch (error) {
          // A folder still there is no game yet.
          if (fs.existsSync(earlier.checkpoint.dir)) jobs.markResumed(id, '');
          throw error;
        }
        if (out.lastEdit) {
          await workspace.snapshotProject(out.project.id, `接着制作 r${out.project.revision}`);
          broadcast('project-updated', {
            projectId: out.project.id,
            reason: 'iterated',
            revision: out.project.revision
          });
        }
        // The panel observes completion through events. Avoid building and sending a second
        // copy of the project and catalog to a caller that requested only the result IDs.
        if (req.headers['x-wing-projection'] === 'receipt') {
          res.setHeader('x-wing-projection', 'receipt');
          sendJson(res, 200, { buildId: job.id, resumedFrom: id, projectId: out.project.id });
          return;
        }
        const catalog = workspace.listCatalog();
        sendJson(res, 200, {
          buildId: job.id,
          resumedFrom: id,
          project: out.project,
          bundle: loadProjectBundle(out.project.id),
          workspace: catalog,
          projects: catalog.allProjects
        });
        return;
      }

      // Every build of this home in one list, each with its game, state, step, times and latest note.
      if (pathname === '/api/build-queue' && req.method === 'GET') {
        const titles = new Map(workspace.listCatalog().allProjects.map(project => [project.id, project.title]));
        sendJson(res, 200, buildQueue(jobs.list(), { projectTitle: id => titles.get(id) ?? null }));
        return;
      }

      // What the hub shows of each of the creator's games: steps built, readiness and last build.
      if (pathname === '/api/health-summary' && req.method === 'GET') {
        const summaries = {};
        for (const project of workspace.listCatalog().userProjects) {
          try {
            summaries[project.id] = healthSummary(project.diskPath, project);
          } catch {}
        }
        sendJson(res, 200, { summaries });
        return;
      }

      if (pathname === '/api/workspace/config' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const out = workspace.setUserWorkspaceRoot(body.userWorkspaceRoot);
        // A closed editor in the previous workspace can no longer release its preview using its old key.
        for (const [alias, draft] of drafts) {
          const current = workspace.resolveProject(draft.projectId);
          if (!current || projectKey(current) !== draft.key) drafts.delete(alias);
        }
        sendJson(res, 200, out);
        return;
      }

      if (pathname === '/api/projects/open-external' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const rawFolder = String(body.folderPath || '').trim();
        const isFreshExternal = rawFolder
          ? !fs.existsSync(path.join(path.resolve(rawFolder), 'wing.project.json'))
          : false;
        const opened = workspace.openExternalFolder({
          folderPath: body.folderPath,
          scaffoldEmpty: body.upgradeModular === 'if-empty',
          onScaffoldModular: body.upgradeModular === true ? upgradeProjectToModularTs : null
        });
        const catalog = workspace.listCatalog();
        if (isFreshExternal) trackCreatedProject('open_external', opened);
        broadcast('project-created', { project: opened });
        sendJson(res, 200, {
          project: opened,
          bundle: loadProjectBundle(opened.id),
          workspace: catalog,
          projects: catalog.allProjects
        });
        return;
      }

      const forkMatch = /^\/api\/projects\/([^/]+)\/fork$/.exec(pathname);
      if (forkMatch && req.method === 'POST') {
        const sourceId = forkMatch[1];
        const body = await readBodyJson(req);
        if (owner !== undefined) editorProject(workspace, sourceId, owner);
        const forked = await workspace.duplicateProject({
          sourceId,
          newTitle: body.title || '',
          targetParentDir: body.targetParentDir || '',
          modular: true
        });
        const catalog = workspace.listCatalog();
        trackCreatedProject('fork', forked);
        broadcast('project-created', { project: forked });
        sendJson(res, 200, {
          project: forked,
          bundle: loadProjectBundle(forked.id),
          workspace: catalog,
          projects: catalog.allProjects
        });
        return;
      }

      const renameMatch = /^\/api\/projects\/([^/]+)\/rename$/.exec(pathname);
      if (renameMatch && req.method === 'POST') {
        const projectId = renameMatch[1];
        const body = await readBodyJson(req);
        if (owner !== undefined) editorProject(workspace, projectId, owner);
        const renamed = workspace.renameProject({ projectId, newTitle: body.title });
        memory.renameBible(projectId, renamed.title);
        broadcast('project-updated', { projectId, reason: 'renamed' });
        if (req.headers['x-wing-projection'] === 'title') {
          sendJson(res, 200, titleProjection(projectId, renamed));
          return;
        }
        // Only the legacy writable command prepares IDE files. Reading a game stays side-effect free.
        const current = workspace.requireProject(projectId);
        if (!current.isTemplate) refreshTsToolingFiles(current.dir);
        const catalog = workspace.listCatalog();
        sendJson(res, 200, {
          project: renamed,
          bundle: loadProjectBundle(projectId),
          workspace: catalog,
          projects: catalog.allProjects
        });
        return;
      }

      const backupSaveMatch = /^\/api\/projects\/([^/]+)\/backup$/.exec(pathname);
      if (backupSaveMatch && req.method === 'POST') {
        const projectId = backupSaveMatch[1];
        const body = await readBodyJson(req);
        const snap = await workspace.snapshotProject(projectId, body.label || '手动快照', { manual: true });
        sendJson(res, 200, { ok: Boolean(snap), snapshot: snap, workspace: workspace.listCatalog() });
        return;
      }

      const exportBackupMatch = /^\/api\/projects\/([^/]+)\/export\/backup\.zip$/.exec(pathname);
      if (exportBackupMatch && req.method === 'GET') {
        const projectId = exportBackupMatch[1];
        await workspace.exportBackup(projectId, {
          consume: bytes => finishDownload(res, bytes, projectId + '-snapshot-backup.zip')
        });
        return;
      }

      const upgradeModMatch = /^\/api\/projects\/([^/]+)\/upgrade-modular$/.exec(pathname);
      if (upgradeModMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        const guarded =
          owner !== undefined ||
          !body ||
          Array.isArray(body) ||
          typeof body !== 'object' ||
          Object.keys(body).length > 0;
        const id = upgradeModMatch[1];
        const current = workspace.requireProject(id);
        const needsUpgrade = !guarded && slotJournal.projectBytes(current.dir, 'src/main.ts') === null;
        const legacy = needsUpgrade && {
          filePath: 'game.mjs',
          baseContent: slotJournal.projectBytes(current.dir, 'game.mjs')?.toString('utf8')
        };
        const { target, result: upg } =
          guarded || needsUpgrade
            ? await upgradeEditorEntry(
                workspace,
                id,
                guarded ? owner : projectKey(current),
                guarded ? body : legacy,
                projectId => jobs.runningFor(projectId)
              )
            : { target: await ensureWritableTarget(id) };
        if (!upg && slotJournal.projectBytes(target.dir, 'src/main.ts') === null)
          throw new RetroError(409, 'MODULE_STALE', '工程入口已变化，请重新打开工程。');
        const upgraded = upg ?? upgradeProjectToModularTs(target.dir);
        const key = projectKey(target);
        await workspace.snapshotProject(target.id, '升级为多模块 TypeScript 架构');
        editorProject(workspace, target.id, key);
        if (guarded && target.autoForked) broadcast('project-created', { projectId: target.id });
        broadcast('project-updated', { projectId: target.id, reason: 'upgraded-modular' });
        const catalog = workspace.listCatalog();
        sendJson(res, 200, {
          ...upgraded,
          projectId: target.id,
          autoForked: target.autoForked,
          bundle: loadProjectBundle(target.id),
          workspace: catalog,
          projects: catalog.allProjects
        });
        return;
      }

      if (pathname === '/api/retro-advice' && req.method === 'POST') {
        sendJson(res, 200, await suggestRetroEdit(await readBodyJson(req).catch(() => null), byok));
        return;
      }

      const tsMembers = /^\/api\/projects\/([^/]+)\/ts-members$/.exec(pathname);
      if (tsMembers && req.method === 'GET') {
        const { dir } = editorProject(workspace, tsMembers[1], owner);
        sendJson(res, 200, { members: typeScriptMembers(dir, engineDirOf(dir)) });
        return;
      }

      const language = /^\/api\/projects\/([^/]+)\/ts-language$/.exec(pathname);
      if (language && req.method === 'POST') {
        const body = await readBodyJson(req).catch(() => null);
        const source = editorProject(workspace, language[1], owner);
        const key = projectKey(source);
        const response = await queryLanguage({ key, dir: source.dir, engineDir: engineDirOf(source.dir), body });
        editorProject(workspace, source.id, key);
        sendJson(res, 200, response);
        return;
      }

      const tsPreview = /^\/api\/projects\/([^/]+)\/ts-preview(?:\/([^/]+))?$/.exec(pathname);
      if (tsPreview && !tsPreview[2] && req.method === 'POST') {
        const body = await readBodyJson(req).catch(() => null);
        const source = editorProject(workspace, tsPreview[1], owner);
        sendJson(res, 200, { previewProjectId: createDraft(drafts, source, body) });
        return;
      }
      if (tsPreview && tsPreview[2] && req.method === 'DELETE') {
        const source = editorProject(workspace, tsPreview[1], owner);
        if (drafts.get(tsPreview[2])?.key !== projectKey(source))
          throw new RetroError(404, 'PREVIEW_UNKNOWN', '草稿预览已关闭。');
        drafts.delete(tsPreview[2]);
        sendJson(res, 200, { ok: true });
        return;
      }

      const browse = /^\/api\/projects\/([^/]+)\/(code-tree|code-file)$/.exec(pathname);
      if (browse && req.method === 'GET') {
        sendJson(res, 200, browseCode(workspace, browse[1], owner, browse[2], parsedUrl.searchParams));
        return;
      }
      // Custom 2D shaders: the shapes are written down at the head of shader-check.mjs.
      if (pathname === '/api/shader-effects' && req.method === 'GET') {
        sendJson(res, 200, shaderEffects());
        return;
      }
      const shaderMatch = /^\/api\/projects\/([^/]+)\/shaders(?:\/(check|params))?$/.exec(pathname);
      if (shaderMatch && req.method === 'GET' && !shaderMatch[2]) {
        sendJson(res, 200, await listShaders(editorProject(workspace, shaderMatch[1], owner).dir));
        return;
      }
      if (shaderMatch?.[2] === 'check' && req.method === 'POST') {
        const body = await readBodyJson(req);
        sendJson(res, 200, await checkShaderDraft(editorProject(workspace, shaderMatch[1], owner).dir, body));
        return;
      }
      if (shaderMatch?.[2] === 'params' && (req.method === 'PUT' || req.method === 'POST')) {
        const body = await readBodyJson(req);
        const source = editorProject(workspace, shaderMatch[1], owner);
        if (jobs.runningFor(source.id)) throw new RetroError(409, 'PROJECT_BUSY', '项目正在构建，请稍后再试。');
        const target = await ensureWritableTarget(source.id);
        const saved = await saveShaderParams(target.dir, body);
        broadcast('shader-params-saved', { projectId: target.id, ...saved });
        sendJson(res, 200, {
          projectId: target.id,
          autoForked: target.autoForked,
          ...saved,
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }
      const filesMatch = /^\/api\/projects\/([^/]+)\/(files|ts-files)$/.exec(pathname);
      if (filesMatch && filesMatch[2] === 'files' && req.method === 'GET') {
        const projectId = filesMatch[1];
        const dir = resolveProjectDir(projectId);
        sendJson(res, 200, {
          projectId,
          isModularTs: fs.existsSync(path.join(dir, 'src', 'main.ts')),
          files: listProjectSourceFiles(dir, moduleLimit)
        });
        return;
      }

      if (filesMatch && req.method === 'POST') {
        const body = await readBodyJson(req).catch(() => null);
        if (!body || typeof body !== 'object') throw new RetroError(400, 'MODULE_CONTENT_INVALID', '请提供模块内容。');
        const source = editorProject(workspace, filesMatch[1], owner);
        const batch = filesMatch[2] === 'ts-files';
        const guarded = batch || owner !== undefined || Object.hasOwn(body, 'baseContent');
        if (jobs.runningFor(source.id)) throw new RetroError(409, 'PROJECT_BUSY', '项目正在构建，请稍后再试。');
        const plan = !guarded
          ? planCompatibleFile(source, body)
          : !batch && owner !== undefined && body.legacy === true
            ? planProfessionalFile(source, body)
            : planSources(source, batch ? body : { edits: [body] });
        // Reject unreadable template inputs before publishing a new copy.
        if (source.isTemplate)
          JSON.parse(plan.files['tuning.json'] ?? slotJournal.projectBytes(source.dir, 'tuning.json'));
        // A first save of a single-file game must not scaffold a new TS
        // entry over the very file whose original bytes the editor supplied.
        const target =
          source.isTemplate && Object.hasOwn(plan.files, 'game.mjs')
            ? await workspace.writableProject(source.id, undefined, { modular: false })
            : workspace.ensureWritableTarget(source.id, undefined, {
                preserveDesign: Object.hasOwn(plan.files, 'design.md') || Object.hasOwn(plan.files, 'design.zh-CN.md')
              });
        const result = commitSources(target, plan, workspace, memory, loadProjectBundle);
        if (target.autoForked) {
          if (guarded) broadcast('project-created', { projectId: target.id });
          else broadcast('project-forked', { sourceId: source.id, forked: target.forkedProject, follow: false });
        }
        broadcast('project-updated', {
          projectId: target.id,
          reason: 'file-edited',
          filePath: body.filePath,
          operationId: workspaceRequest().operation
        });
        sendJson(res, 200, result);
        return;
      }

      const bakeAtlasMatch = /^\/api\/projects\/([^/]+)\/bake-atlas$/.exec(pathname);
      if (bakeAtlasMatch && req.method === 'POST') {
        const target = await ensureWritableTarget(bakeAtlasMatch[1]);
        const baked = bakeProjectTextureAtlas(target.dir, target.id);
        sendJson(res, 200, {
          ok: true,
          projectId: target.id,
          autoForked: target.autoForked,
          atlasUrl: `${baked.atlasUrl}?t=${Date.now()}`,
          width: baked.width,
          height: baked.height,
          spriteCount: baked.spriteCount,
          drawCallsBefore: baked.drawCallsBefore,
          drawCallsAfter: baked.drawCallsAfter,
          atlasJson: baked.atlasJson,
          bundle: loadProjectBundle(target.id),
          projects: listAllProjects()
        });
        return;
      }

      const importAssetsMatch = /^\/api\/projects\/([^/]+)\/assets\/import$/.exec(pathname);
      if (importAssetsMatch && req.method === 'POST') {
        const body = await readBodyJson(req, 60 * 1024 * 1024, { file: true });
        if (owner !== undefined) editorProject(workspace, importAssetsMatch[1], owner);
        const target = await ensureWritableTarget(importAssetsMatch[1]);
        checkModelWrite(target, String(body.targetSlotId || ''));
        const imported = importLocalDroppedAssets({
          projectId: target.id,
          projectDir: target.dir,
          files: Array.isArray(body.files) ? body.files : [],
          groupSequences: body.groupSequences !== false,
          targetSlotId: String(body.targetSlotId || ''),
          dropStagePos: body.dropStagePos || null
        });
        await workspace.snapshotProject(target.id, `拖入 ${imported.importedCount} 项本地资产`);
        broadcast('project-updated', { projectId: target.id, reason: 'assets-imported' });
        const catalog = workspace.listCatalog();
        sendJson(res, 200, {
          ...imported,
          projectId: target.id,
          autoForked: target.autoForked,
          bundle: loadProjectBundle(target.id),
          workspace: catalog,
          projects: catalog.allProjects
        });
        return;
      }

      const genSpineMatch = /^\/api\/projects\/([^/]+)\/slots\/([^/]+)\/generate-(spine|bones)$/.exec(pathname);
      if (genSpineMatch && req.method === 'POST') {
        const [, rawProjectId, slotId] = genSpineMatch;
        const body = await readBodyJson(req);
        if (owner !== undefined) editorProject(workspace, rawProjectId, owner);
        const target = await ensureWritableTarget(rawProjectId, { share: true });
        const slotsPath = path.join(target.dir, 'slots.json');
        const prior = projectSlots(target.dir, target.id).slots.find(s => s.id === slotId);
        if (prior?.kind === 'model3d') throw new ModelDesignError(400, '三维槽位不能替换成二维骨骼。');
        const slot = prior ?? {
          id: slotId,
          label: body.label || slotId,
          kind: 'spine2d',
          prompt: body.prompt || slotId
        };
        const generate = genSpineMatch[3] === 'bones' ? generateAgentBonesCharacter : generateAgentSpineCharacter;
        const spineGen = await generate({
          projectId: target.id,
          projectDir: target.dir,
          slotId,
          prompt: body.prompt || slot.prompt || slot.label,
          byok
        });
        const slotsDoc = projectSlots(target.dir, target.id);
        if (
          !isDeepStrictEqual(
            prior,
            slotsDoc.slots.find(s => s.id === slotId)
          )
        )
          throw new ModelDesignError(409, '生成期间槽位已变更，请重新查看。');
        if (prior) slotsDoc.slots = slotsDoc.slots.map(item => (item.id === slotId ? slot : item));
        else slotsDoc.slots.push(slot);
        slot.url = spineGen.url;
        slot.previewUrl = spineGen.previewUrl;
        slot.animated = true;
        slot.kind = 'spine2d';
        slot.lastProvider = spineGen.provider;
        slot.spineMeta = {
          animations: spineGen.animations,
          boneCount: spineGen.boneCount,
          generator: 'motionforge',
          runtime: spineGen.runtime,
          preview: spineGen.motionforgePreview
        };
        writeJsonAtomic(slotsPath, slotsDoc);
        const delivery = broadcast('slot-updated', { projectId: target.id, slotId, url: slot.url, spine: true });
        sendJson(res, 200, {
          ...spineGen,
          delivery,
          projectId: target.id,
          autoForked: target.autoForked,
          slots: slotsDoc.slots,
          bundle: loadProjectBundle(target.id),
          projects: listAllProjects()
        });
        return;
      }

      const bootMatch = /^\/api\/projects\/([^/]+)\/boot$/.exec(pathname);
      if (bootMatch && req.method === 'GET') {
        const projectId = bootMatch[1];
        const dir = resolveProjectDir(projectId);
        const revParam = parsedUrl.searchParams.get('rev');
        sendJson(res, 200, await previewBoot(dir, projectId, findRevision(projectId, revParam)));
        return;
      }

      if (pathname === '/api/projects/spark-create' && req.method === 'POST') {
        const body = await readBodyJson(req, PICTURES_LIMIT);
        if (!body.brief || !String(body.brief).trim()) {
          sendJson(res, 400, { code: 'PROMPT_EMPTY', error: '请输入一句话游戏灵感或拖入参考素材' });
          return;
        }
        const attachments = checkAttachments(body.attachments);
        await answerCreated(res, {
          buildId: body.buildId,
          title: String(body.brief).trim(),
          source: 'spark',
          baseline: '灵感新建基线',
          create: () =>
            orchestrator.createProjectFromSpark({
              brief: String(body.brief).trim(),
              attachments,
              choices: body.choices && typeof body.choices === 'object' ? body.choices : {}
            })
        });
        return;
      }

      // The page a creator reads before their game is built: written, drawn for and written again, then built from.
      if (pathname === '/api/briefs' && req.method === 'POST') {
        const body = await readBodyJson(req, PICTURES_LIMIT);
        body.attachments = checkAttachments(body.attachments);
        const job = jobs.start({ id: body.buildId, kind: 'brief', title: String(body.brief || '').trim() });
        const written = await jobs.run(
          job,
          async () => {
            try {
              return { draft: await briefs.start(body) };
            } catch (error) {
              // With no AI to ask there is no page, and no fault to tell: the game is made as it was before there was one.
              if (error?.code === 'AI_UNAVAILABLE' && !error.attempts?.length)
                return { draft: null, skipped: error.message };
              throw error;
            }
          },
          ({ draft }) => (draft ? { title: draft.page.title, briefId: draft.id } : {})
        );
        sendJson(res, 200, { ...written, buildId: job.id });
        return;
      }
      const briefFile = /^\/api\/briefs\/([^/]+)\/files\/([^/]+)$/.exec(pathname);
      if (briefFile && req.method === 'GET') {
        serveDrawn(res, briefs.file(briefFile[1], briefFile[2]));
        return;
      }
      const briefMatch = /^\/api\/briefs\/([^/]+)(?:\/(looks|revise|build))?$/.exec(pathname);
      if (briefMatch) {
        const [, draftId, action] = briefMatch;
        if (!action && req.method === 'GET') {
          sendJson(res, 200, { draft: briefs.get(draftId) });
          return;
        }
        if (!action && req.method === 'DELETE') {
          briefs.discard(draftId);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (action && req.method === 'POST') {
          const body = await readBodyJson(req, PICTURES_LIMIT);
          body.attachments = checkAttachments(body.attachments);
          // Asked for before a build is begun for it: a page that is gone, or being worked on, leaves no failed build.
          const { title } = briefs.get(draftId).page;
          briefs.checkBusy(draftId);
          if (action === 'build') {
            await answerCreated(res, {
              buildId: body.buildId,
              title,
              source: 'spark',
              baseline: '灵感新建基线',
              create: () => briefs.build(draftId, body)
            });
            return;
          }
          const job = jobs.start({ id: body.buildId, kind: action === 'looks' ? 'looks' : 'brief', title });
          const draft = await jobs.run(
            job,
            () => (action === 'looks' ? briefs.looks(draftId, body) : briefs.revise(draftId, body)),
            made => ({ title: made.page.title, briefId: made.id })
          );
          sendJson(res, 200, { draft, buildId: job.id });
          return;
        }
      }

      // Guided creation: the design document, then a pick at each step, then the game written from what was picked.
      if (pathname === '/api/guided' && req.method === 'POST') {
        const body = await readBodyJson(req, PICTURES_LIMIT);
        const attachments = checkAttachments(body.attachments);
        const job = jobs.start({ id: body.buildId, kind: 'guided', title: String(body.brief || '') });
        // The notice of it opens the draft, and a page read anew while it was written finds it.
        const draft = await jobs.run(
          job,
          () =>
            guided.start({
              brief: body.brief,
              attachments,
              choices: body.choices && typeof body.choices === 'object' ? body.choices : {}
            }),
          // Named for what was written: by the game's name alone it was told as a game that is ready.
          made => ({ ...(made.doc?.title ? { title: `《${made.doc.title}》的设定文档` } : {}), briefId: made.id })
        );
        sendJson(res, 200, { draft, buildId: job.id });
        return;
      }
      const guidedFile = /^\/api\/guided\/([^/]+)\/files\/([^/]+)$/.exec(pathname);
      if (guidedFile && req.method === 'GET') {
        serveDrawn(res, guided.file(guidedFile[1], guidedFile[2]));
        return;
      }
      const guidedMatch = /^\/api\/guided\/([^/]+)(?:\/(generate|upload|pick|build))?$/.exec(pathname);
      if (guidedMatch) {
        const [, draftId, action] = guidedMatch;
        if (!action && req.method === 'GET') {
          sendJson(res, 200, { draft: guided.get(draftId) });
          return;
        }
        if (!action && req.method === 'DELETE') {
          guided.load(draftId);
          guided.discard(draftId);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (action && req.method === 'POST') {
          const body = await readBodyJson(req, PICTURES_LIMIT);
          const attachments = checkAttachments(body.attachments);
          if (action === 'generate') {
            const stepName =
              { doc: '设定文档', style: '美术风格', hero: '主角', cast: '其他角色', mode: '核心玩法', music: '音乐' }[
                String(body.step)
              ] || String(body.step);
            const job = jobs.start({ id: body.buildId, kind: 'guided', title: `分步创作：${stepName}` });
            const draft = await jobs.run(
              job,
              // The design document as the creator edited it on the page, which a rewrite starts from.
              () => guided.generate(draftId, String(body.step), { notes: body.notes, attachments, doc: body.doc }),
              made => ({ briefId: made.id })
            );
            sendJson(res, 200, { draft, buildId: job.id });
          } else if (action === 'upload') {
            sendJson(res, 200, { draft: guided.upload(draftId, String(body.step), attachments) });
          } else if (action === 'pick') {
            sendJson(res, 200, { draft: guided.pick(draftId, String(body.step), body.option, { doc: body.doc }) });
          } else {
            const named = (() => {
              try {
                return guided.load(draftId).doc?.title || '';
              } catch {
                return '';
              }
            })();
            await answerCreated(res, {
              buildId: body.buildId,
              title: named || '分步创作的游戏',
              source: 'guided',
              baseline: '分步创作新建基线',
              create: () => guided.build(draftId)
            });
          }
          return;
        }
      }

      if (pathname.startsWith('/api/egret5/')) {
        await handleEgret5(req, res, pathname, imports);
        return;
      }

      const autoHealMatch = /^\/api\/projects\/([^/]+)\/auto-heal$/.exec(pathname);
      if (autoHealMatch && req.method === 'POST') {
        const busy = jobs.runningFor(autoHealMatch[1]);
        if (busy) throw new BuildBusy(jobs.get(busy.id));
        // The repair writes `game.mjs`, which only starts a game in modules: another entry there would take it away.
        if (fs.existsSync(path.join(workspace.requireProject(autoHealMatch[1]).dir, 'src', 'main.ts')))
          throw new RetroError(
            409,
            'HEAL_IN_MODULES',
            '这个游戏的代码在 src/ 里，没有自动改动。请用「对话定向修复」。'
          );
        const target = await ensureWritableTarget(autoHealMatch[1]);
        const body = await readBodyJson(req);
        const job = jobs.start({ id: body.buildId, kind: 'heal', projectId: target.id, title: '修复舞台报错' });
        const healed = await jobs.run(job, () =>
          orchestrator.autoHealProject({
            projectId: target.id,
            errorMessage: String(body.errorMessage || '')
          })
        );
        broadcast('project-updated', { projectId: target.id, reason: 'auto-healed' });
        sendJson(res, 200, {
          ...healed,
          projectId: target.id,
          autoForked: target.autoForked,
          bundle: loadProjectBundle(target.id)
        });
        return;
      }

      const deleteProjMatch = /^\/api\/projects\/([^/]+)\/delete$/.exec(pathname);
      if (deleteProjMatch && req.method === 'POST') {
        const projectId = deleteProjMatch[1];
        // A project a build is working on is not taken away from it.
        const busy = jobs.runningFor(projectId);
        if (busy) {
          sendJson(res, 409, {
            code: 'BUILD_RUNNING',
            error: '这个项目正在构建，先停止构建再删除',
            build: jobs.get(busy.id)
          });
          return;
        }
        try {
          const started = workspace.deleteUserProject(projectId);
          const { catalog, trashed } = started.transfer ? await started.transfer : started;
          engineSelections.delete(projectId);
          broadcast('project-created', { deletedId: projectId });
          sendJson(res, 200, {
            deletedId: projectId,
            trashed,
            workspace: catalog,
            projects: catalog.allProjects
          });
        } catch (err) {
          sendJson(res, 400, { code: 'PROJECT_DELETE_REFUSED', error: err?.message || String(err) });
        }
        return;
      }

      // A game's health: readiness, steps, the last build's playtest and review, the stores' needs and players' data.
      const healthMatch = /^\/api\/projects\/([^/]+)\/health(\/check)?$/.exec(pathname);
      if (healthMatch && (req.method === 'GET' || (healthMatch[2] && req.method === 'POST'))) {
        const resolved = workspace.resolveProject(healthMatch[1]);
        if (!resolved) {
          sendJson(res, 404, { code: 'PROJECT_NOT_FOUND', error: '项目不存在' });
          return;
        }
        const project = workspace.decorateMeta(resolved.dir, resolved.storageSource, resolved.isTemplate);
        // A template is read-only: its fresh check is shown, not kept.
        const health = healthMatch[2]
          ? await recheckHealth(resolved.dir, project, { keep: !resolved.isTemplate })
          : gameHealth(resolved.dir, project);
        sendJson(res, 200, {
          projectId: project.id,
          isTemplate: Boolean(resolved.isTemplate),
          health: { ...health, engine: engineOf(resolved.dir) }
        });
        return;
      }

      // The releases a game can run on, newest first, the engine Wing ships, and the game's own choice: the
      // workbench's engine menu. A release the game needs and this Wing has not got is downloaded meanwhile.
      if (pathname === '/api/engines' && req.method === 'GET') {
        const projectId = parsedUrl.searchParams.get('project') || '';
        const resolved = projectId ? workspace.resolveProject(projectId) : null;
        let choice = 'default';
        try {
          if (resolved)
            choice = engineChoiceOf(JSON.parse(fs.readFileSync(path.join(resolved.dir, 'wing.project.json'), 'utf8')));
        } catch {}
        const selection = engineSelections.get(projectId);
        const pending = selection && !selection.error ? selection.version : null;
        const { releases, list } = await engines.releases({
          refresh: parsedUrl.searchParams.get('refresh') === '1',
          also: [choice, pending]
        });
        const engine = resolved ? engineOf(resolved.dir) : engines.resolveChoice('default');
        prepareWanted(engine);
        sendJson(res, 200, {
          minimum: ENGINE_MINIMUM,
          minimumReason: ENGINE_MINIMUM_REASON,
          builtin: builtinEngine(),
          releases,
          list,
          project: resolved
            ? {
                id: projectId,
                isTemplate: Boolean(resolved.isTemplate),
                choice,
                engine,
                pending,
                selectionError: selection?.error ? selection : null
              }
            : null,
          jobs: engines.snapshot()
        });
        return;
      }

      // The creator picks the engine a game runs on: a release or the engine Wing ships. A release not kept here is
      // downloaded and packed first, and the game moves to it only once it is ready; until then, and when it fails,
      // the game stays on the engine it had. A template is copied first, as every change of one is.
      const engineMatch = /^\/api\/projects\/([^/]+)\/engine$/.exec(pathname);
      if (engineMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        const wanted = String(body.engine ?? '');
        if (wanted !== 'builtin' && wanted !== 'default' && !isRelease(wanted)) {
          sendJson(res, 400, { code: 'ENGINE_VERSION', error: `不是可选的引擎版本：${wanted}` });
          return;
        }
        // What is being built is checked against the engine it began with.
        const busy = jobs.runningFor(engineMatch[1]);
        if (busy) throw new BuildBusy(jobs.get(busy.id), '这款游戏正在搭建，等这一步做完再换引擎版本');
        if (isRelease(wanted)) {
          const record = engines.readyRecord(wanted);
          const compatibility = compatibilityOf(wanted, record);
          if (!compatibility.compatible) {
            sendJson(res, 409, {
              code: 'ENGINE_INCOMPATIBLE',
              error: `不能选择 ${wanted}：${compatibility.reason}`,
              reason: compatibility.reason
            });
            return;
          }
          if (!record && !engines.sources) {
            sendJson(res, 409, {
              code: 'ENGINE_OFFLINE',
              error: `${wanted} 还没有下载到这台电脑，Wing 现在没有可用的下载来源。`
            });
            return;
          }
          if (!record && !(engines.cachedList()?.versions ?? []).includes(wanted)) {
            // The recent list can lose an older pin. Retry only the same failed automatic download
            // for the editable project that still requests it, never a new selection or a template fork.
            const project = workspace.resolveProject(engineMatch[1]);
            const current = project && !project.isTemplate ? engineOf(project.dir) : null;
            const pending = engineSelections.get(engineMatch[1]);
            if (
              current?.choice !== wanted ||
              current.wants !== wanted ||
              engines.stateOf(wanted).state !== 'failed' ||
              (pending && !pending.error)
            ) {
              sendJson(res, 404, { code: 'ENGINE_UNKNOWN', error: `版本列表里没有 ${wanted}` });
              return;
            }
          }
        }
        if (!workspace.resolveProject(engineMatch[1])) {
          sendJson(res, 404, { code: 'PROJECT_NOT_FOUND', error: '项目不存在' });
          return;
        }
        const target = await ensureWritableTarget(engineMatch[1]);
        const reply = (status, extra) =>
          sendJson(res, status, {
            projectId: target.id,
            autoForked: target.autoForked,
            ...(target.autoForked
              ? {
                  projects: listAllProjects(),
                  workspace: workspace.listCatalog(),
                  bundle: loadProjectBundle(target.id)
                }
              : {}),
            ...extra
          });
        if (!isRelease(wanted) || engines.readyRecord(wanted)) {
          engineSelections.delete(target.id);
          setEngineChoice(target.id, target.dir, wanted);
          reply(200, { state: 'ready', engine: engineOf(target.dir) });
          return;
        }
        const selection = { version: wanted };
        engineSelections.set(target.id, selection);
        void engines
          .prepare(wanted)
          .then(record => {
            if (engineSelections.get(target.id) !== selection) return;
            if (workspace.resolveProject(target.id)?.dir !== target.dir) {
              engineSelections.delete(target.id);
              return;
            }
            const compatibility = compatibilityOf(wanted, record);
            if (!compatibility.compatible) throw new Error(compatibility.reason);
            setEngineChoice(target.id, target.dir, wanted);
            engineSelections.delete(target.id);
          })
          .catch(error => {
            if (engineSelections.get(target.id) === selection) selection.error = error?.message || String(error);
          });
        reply(202, { state: 'preparing', pending: wanted, engine: engineOf(target.dir), jobs: engines.snapshot() });
        return;
      }

      const projDetailMatch = /^\/api\/projects\/([^/]+)$/.exec(pathname);
      if (projDetailMatch && req.method === 'GET') {
        if (parsedUrl.searchParams.has('geneScope'))
          checkGeneTarget(projDetailMatch[1], parsedUrl.searchParams.get('geneScope'));
        const bundle =
          req.headers['x-wing-projection'] === 'title'
            ? titleProjection(projDetailMatch[1])
            : loadProjectBundle(projDetailMatch[1]);
        if (!bundle) {
          sendJson(res, 404, { code: 'PROJECT_NOT_FOUND', error: '工程不存在' });
          return;
        }
        sendJson(res, 200, bundle);
        return;
      }

      const geneMatch = /^\/api\/projects\/([^/]+)\/gene-feedback$/.exec(pathname);
      if (geneMatch && req.method === 'POST') {
        const { action, geneId, geneVersion, compared } = await readBodyJson(req);
        const id = geneMatch[1];
        const lab = loadProjectBundle(id)?.geneLab;
        const book = applyGeneFeedback(memory.getGeneNotebook(), lab, action, geneId, geneVersion, compared);
        memory.saveGeneNotebook(book);
        // Retain the older profile counter for clients displaying it. Ranking uses genre-scoped feedback only.
        if (action === 'keep' && geneById(geneId)) memory.voteGene(geneId, 1);
        sendJson(res, 200, { bundle: loadProjectBundle(id), tasteProfile: memory.getTasteProfile() });
        return;
      }

      const iterateMatch = /^\/api\/projects\/([^/]+)\/iterate$/.exec(pathname);
      if (iterateMatch && req.method === 'POST') {
        const body = await readBodyJson(req, PICTURES_LIMIT);
        // A request Wing refuses leaves a template as it was: it is checked before a template is copied to be changed.
        const marks = readCanvasMarks(body.marks);
        const attachments = checkAttachments(body.attachments);
        const prompt = String(body.prompt || '').trim();
        if (!prompt && !marks?.pins.some(pin => pin.note)) {
          sendJson(res, 400, { code: 'PROMPT_EMPTY', error: '请写一句要改什么，或在批注钉旁写下说明。' });
          return;
        }
        // One build at a time works on a game.
        const busy = jobs.runningFor(iterateMatch[1]);
        if (busy) throw new BuildBusy(jobs.get(busy.id));
        if (body.geneId != null) {
          sendJson(res, 200, await tryGene(iterateMatch[1], body));
          return;
        }
        const target = await ensureWritableTarget(iterateMatch[1]);
        const request = {
          projectId: target.id,
          prompt,
          selectedEntity: body.selectedEntity || null,
          attachments,
          sparkId: body.sparkId || null,
          // A roadmap card builds the next milestone of the game's plan, by its index, and `words` is what the creator
          // had written in the desk's field when they pressed it.
          milestone: Number.isInteger(body.milestone) ? body.milestone : null,
          words: String(body.words || '').trim(),
          marks
        };
        // One that asks for a step there is nothing to build of is answered without a build.
        const told = orchestrator.askStep(request);
        if (told) {
          const { allProjects: projects } = workspace.listCatalog();
          sendJson(res, 200, {
            ...told,
            projectId: target.id,
            autoForked: target.autoForked,
            bundle: loadProjectBundle(target.id),
            projects
          });
          return;
        }
        // A game made anew keeps the whole project as it was in a snapshot first.
        const job = jobs.start({ id: body.buildId, kind: 'edit', projectId: target.id, title: prompt || '按批注修改' });
        const out = await jobs.run(job, async () => {
          if (regenerationOf(request)) {
            await workspace.snapshotProject(target.id, '重新生成前', { signal: job.controller.signal });
            job.controller.signal.throwIfAborted();
          }
          return orchestrator.iterateProject(request);
        });
        await workspace.snapshotProject(target.id, `${out.regenerated ? '重新生成' : '迭代'} r${out.project.revision}`);
        broadcast('project-updated', { projectId: target.id, reason: 'iterated', revision: out.project.revision });
        const catalog = workspace.listCatalog();
        sendJson(res, 200, {
          ...out,
          projectId: target.id,
          autoForked: target.autoForked,
          bundle: loadProjectBundle(target.id),
          workspace: catalog,
          projects: catalog.allProjects,
          tasteProfile: memory.getTasteProfile()
        });
        fillModels(target.id, out.project.mode);
        return;
      }

      const tuningMatch = /^\/api\/projects\/([^/]+)\/tuning$/.exec(pathname);
      if (tuningMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        const source = editorProject(workspace, tuningMatch[1], owner);
        const guarded = owner !== undefined;
        const values = body.values || {};
        const check = cur => {
          if (!guarded) return;
          const params = new Map(cur.parameters.map(item => [item.key, item.value]));
          if (
            !body.baseValues ||
            Object.keys(values).some(
              key =>
                !Number.isFinite(values[key]) ||
                !params.has(key) ||
                !Object.hasOwn(body.baseValues, key) ||
                (params.get(key) !== body.baseValues[key] && params.get(key) !== values[key])
            )
          )
            throw new RetroError(409, 'TUNING_CONFLICT', '参数已在其他窗口变化，请核对后重新调整。');
        };
        if (source.isTemplate && guarded) check(projectTuning(source.dir));
        const target = source.isTemplate
          ? await (guarded ? workspace.writableProject(source.id) : ensureWritableTarget(source.id))
          : source;
        const projectId = target.id;
        const dir = target.dir;
        const tuningPath = path.join(dir, 'tuning.json');
        if (source.isTemplate && guarded) check(projectTuning(editorProject(workspace, source.id, owner).dir));
        const cur = projectTuning(dir);
        check(cur);
        cur.parameters = (cur.parameters || []).map(p =>
          Object.prototype.hasOwnProperty.call(values, p.key) ? { ...p, value: values[p.key] } : p
        );
        if (body.authorDirect) {
          const pins = memory.getPins(projectId);
          for (const pin of pins) {
            if (Object.prototype.hasOwnProperty.call(values, pin.key)) {
              memory.setPin(projectId, { key: pin.key, value: values[pin.key], reason: pin.reason });
            }
          }
        }
        writeJsonAtomic(tuningPath, cur);
        if (guarded && target.autoForked) broadcast('project-created', { projectId });
        broadcast('tuning-saved', { projectId, projectKey: projectKey(target), tuning: cur });
        sendJson(res, 200, {
          projectId,
          autoForked: target.autoForked,
          ...(guarded ? { projectKey: projectKey(target) } : {}),
          tuning: cur,
          pins: memory.getPins(projectId),
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      // The creator changes the game's roadmap: skips a milestone, moves one, or adds one at the end.
      const roadmapMatch = /^\/api\/projects\/([^/]+)\/roadmap$/.exec(pathname);
      if (roadmapMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        // The build at work holds the plan as it read it: a change made meanwhile would be lost, or stop it at the end.
        const busy = jobs.runningFor(roadmapMatch[1]);
        if (busy) throw new BuildBusy(jobs.get(busy.id), '这款游戏正在搭建，等这一步做完再改路线图');
        const target = await ensureWritableTarget(roadmapMatch[1]);
        const metaPath = path.join(target.dir, 'wing.project.json');
        const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const plan = editRoadmap(target.dir, project.plan, body);
        writeJsonAtomic(metaPath, { ...project, plan });
        broadcast('project-updated', { projectId: target.id, reason: 'roadmap' });
        sendJson(res, 200, {
          projectId: target.id,
          autoForked: target.autoForked,
          bundle: loadProjectBundle(target.id)
        });
        return;
      }

      // What the AI was asked for a milestone and what came of it, for its card on the roadmap.
      const stepsMatch = /^\/api\/projects\/([^/]+)\/steps$/.exec(pathname);
      if (stepsMatch && req.method === 'GET') {
        const { dir } = workspace.requireProject(stepsMatch[1]);
        sendJson(res, 200, { records: readStepRecords(dir, parsedUrl.searchParams.get('title') || '') });
        return;
      }
      // The page the creator and Wing settled before the game was built, as the game keeps it; empty for none.
      const settledMatch = /^\/api\/projects\/([^/]+)\/brief$/.exec(pathname);
      if (settledMatch && req.method === 'GET') {
        sendJson(res, 200, { text: readBrief(workspace.requireProject(settledMatch[1]).dir) });
        return;
      }

      const pinMatch = /^\/api\/projects\/([^/]+)\/pins$/.exec(pathname);
      if (pinMatch && req.method === 'POST') {
        const target = await ensureWritableTarget(pinMatch[1]);
        const projectId = target.id;
        const body = await readBodyJson(req);
        let pins;
        if (body.action === 'unpin') {
          pins = memory.removePin(projectId, body.key);
        } else {
          pins = memory.setPin(projectId, { key: body.key, value: body.value, reason: body.reason });
          memory.addTasteTrait({
            category: '手感基准',
            rule: `在《${projectId}》锁定「${body.label || body.key} = ${body.value}」作为手感锚点`,
            source: '人工保留锁 (Pinned Edit)'
          });
        }
        sendJson(res, 200, {
          projectId,
          autoForked: target.autoForked,
          pins,
          tasteProfile: memory.getTasteProfile(),
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      const groupMatch = /^\/api\/projects\/([^/]+)\/agent-change$/.exec(pathname);
      if (groupMatch && req.method === 'POST') {
        const projectId = groupMatch[1];
        const body = await readBodyJson(req);
        if (!owner) throw new RetroError(409, 'PROJECT_CHANGED', '请重新打开工程后再试。');
        const verify = () => {
          const project = editorProject(workspace, projectId, owner);
          if (project.isTemplate || jobs.runningFor(projectId))
            throw new RetroError(409, 'PROJECT_BUSY', '请在可编辑的工程中等待当前制作完成。');
          return project;
        };
        const project = verify();
        const next = applyAgentChange(project.dir, body, verify);
        outdateHealth(project.dir);
        broadcast('project-updated', { projectId, projectKey: owner, reason: 'agent-change' });
        sendJson(res, 200, { projectId, agentChange: next, bundle: loadProjectBundle(projectId) });
        return;
      }

      const rollbackMatch = /^\/api\/projects\/([^/]+)\/rollback$/.exec(pathname);
      if (rollbackMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        // Going back under a build had thrown away what it was making: its files were no longer those it began with.
        const busy = body?.preview !== true && body?.copy !== true && jobs.runningFor(rollbackMatch[1]);
        if (busy) throw new BuildBusy(jobs.get(busy.id), '这款游戏正在搭建，等这一步做完或先停止，再回退');
        const restored = await restoreHistory(workspace, memory, rollbackMatch[1], owner, body);
        const { projectId, revision } = restored;
        if (restored.preview) {
          sendJson(res, 200, restored);
          return;
        }
        outdateHealth(workspace.requireProject(projectId).dir);
        if (restored.autoForked) broadcast('project-created', { projectId });
        broadcast('project-updated', { projectId, reason: 'rollback', revision });
        sendJson(res, 200, { ...restored, bundle: loadProjectBundle(projectId) });
        return;
      }

      const addSlotMatch = /^\/api\/projects\/([^/]+)\/slots$/.exec(pathname);
      if (addSlotMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        // A 3D game shows models in its world and pictures on its interface, a 2D game pictures and skeletons: a
        // slot that would show nothing is refused before anything is copied or written.
        const source = editorProject(workspace, addSlotMatch[1], owner);
        const is3d = JSON.parse(fs.readFileSync(path.join(source.dir, 'wing.project.json'), 'utf8')).mode === '3d';
        if ((is3d && body.kind === 'spine2d') || (!is3d && body.kind === 'model3d')) {
          sendJson(res, 400, {
            code: 'SLOT_KIND_INVALID',
            error: is3d
              ? '这是 3D 游戏：槽位可以是 3D 模型、界面图片或声音，骨骼动画不会出现在画面里。'
              : '这是 2D 游戏：槽位只能是 2D 精灵、骨骼或声音，3D 模型不会出现在画面里。'
          });
          return;
        }
        const target = await ensureWritableTarget(addSlotMatch[1], { share: true });
        const dir = target.dir;
        const slotsPath = path.join(dir, 'slots.json');
        const slotsDoc = projectSlots(target.dir, target.id);
        const kind = ['sprite2d', 'spine2d', 'model3d', 'audio_sfx', 'audio_bgm', 'audio_voice'].includes(body.kind)
          ? body.kind
          : 'sprite2d';
        const label = String(body.label || '').trim() || '新建多模态资产槽';
        const idPrefix = kind.startsWith('audio')
          ? 'sfx'
          : kind === 'model3d'
            ? 'mesh3d'
            : kind === 'spine2d'
              ? 'spine'
              : 'sprite';
        const slotId = kind === 'audio_bgm' ? `music-${randomUUID()}-bgm` : `${idPrefix}-${Date.now().toString(36)}`;
        const newSlot = {
          id: slotId,
          label,
          kind,
          prompt: String(body.prompt || label).trim(),
          url: null
        };
        slotsDoc.slots = [...(slotsDoc.slots || []), newSlot];
        writeJsonAtomic(slotsPath, slotsDoc);
        sendJson(res, 200, {
          projectId: target.id,
          autoForked: target.autoForked,
          slot: newSlot,
          slots: slotsDoc.slots,
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      const modelDesignMatch = /^\/api\/projects\/([^/]+)\/slots\/([^/]+)\/model-design$/.exec(pathname);
      if (modelDesignMatch && req.method === 'POST') {
        const [, projectId, slotId] = modelDesignMatch;
        // At most one 1000 × 720 RGBA view sheet in base64, plus the existing prompt envelope.
        const body = await readBodyJson(req, 3840000 + 32768).catch(() => {
          throw new ModelDesignError(400, '建模请求过大或格式错误。');
        });
        if (['apply', 'undo'].includes(body?.action)) {
          if (jobs.runningFor(projectId)) throw new ModelDesignError(409, '这个项目正在构建，请等构建结束再应用模型。');
          checkModelWrite(workspace.resolveProject(projectId), slotId);
        }
        const generation = new AbortController();
        const cancel = () => generation.abort();
        res.once('close', cancel);
        let output;
        try {
          if (res.destroyed) return;
          output = await designModel(projectId, slotId, body, generation.signal);
        } finally {
          res.off('close', cancel);
        }
        if (Object.hasOwn(output, 'stageUrl')) {
          broadcast('slot-updated', {
            projectId: output.projectId,
            slotId,
            url: output.stageUrl,
            stageUrl: output.stageUrl,
            kind: 'model3d'
          });
          if (output.autoForked) {
            output.projects = listAllProjects();
            broadcast('project-created', { projectId: output.projectId });
          }
        }
        sendJson(res, 200, output);
        return;
      }

      const receiptMatch = /^\/api\/projects\/([^/]+)\/operations\/([A-Za-z0-9_-]{1,128})$/.exec(pathname);
      if (receiptMatch && req.method === 'GET') {
        const source = workspace.operationTarget(receiptMatch[1], receiptMatch[2]);
        const receipt = source && (await slotJournal.projectReceipt(source.dir, receiptMatch[2]));
        const sound = receipt?.kind === 'sound';
        if (sound && source.id !== receiptMatch[1])
          receipt.result = { ...receipt.result, autoForked: true, projects: listAllProjects() };
        if (sound || receipt?.state === 'pending') sendJson(res, 200, receipt);
        else sendJson(res, 404, { code: 'UNKNOWN_OPERATION', error: '未找到该音频操作' });
        return;
      }

      const slotGenMatch = /^\/api\/projects\/([^/]+)\/slots\/([^/]+)\/generate$/.exec(pathname);
      if (slotGenMatch && req.method === 'POST') {
        const [, rawProjectId, slotId] = slotGenMatch;
        const body = await readBodyJson(req);
        if (req.headers['x-wing-project-key'] !== undefined)
          editorProject(workspace, rawProjectId, req.headers['x-wing-project-key']);
        const target = await ensureWritableTarget(rawProjectId, { share: true });
        const projectId = target.id;
        const dir = target.dir;
        const slotsPath = path.join(dir, 'slots.json');
        const slotsDoc = projectSlots(target.dir, target.id);
        const slot = (slotsDoc.slots || []).find(s => s.id === slotId);
        if (!slot) {
          sendJson(res, 404, { code: 'SLOT_NOT_FOUND', error: '未找到指定资产槽位' });
          return;
        }
        const model = slot.kind === 'model3d';
        const owner = physicalModelProject(dir);
        if (slot.kind?.startsWith('audio_') && !body.animate) {
          const verifyOwner = () => {
            const current = workspace.resolveProject(projectId);
            if (!current || physicalModelProject(current.dir) !== owner)
              throw new RetroError(409, 'PROJECT_CHANGED', '工作区已切换，未覆盖其他工程。');
          };
          const done = await generateSound({
            target,
            slot,
            body,
            byok,
            verifyOwner,
            operationId: req.headers['x-wing-operation']
          });
          verifyOwner();
          const slots = projectSlots(dir, projectId).slots;
          const result = { ...done.result, operationId: done.operationId, commitSeq: done.seq };
          const delivery =
            done.replayed || slots.find(item => item.id === slotId)?.url !== result.url
              ? undefined
              : broadcast('slot-updated', result);
          sendJson(res, 200, {
            ...result,
            delivery,
            replayed: done.replayed,
            slots,
            autoForked: target.autoForked,
            projects: target.autoForked ? listAllProjects() : undefined
          });
          return;
        }
        if (model && (modelDeliveryPending(dir, slotId) || jobs.runningFor(projectId)))
          throw new ModelDesignError(409, '本槽位或项目正在制作中，请稍后再试。');
        if (model && body.resume === true) {
          if (!slot.taskId || !['tripo', 'meshy', 'hunyuan3d', 'rodin'].includes(slot.taskProvider))
            throw new ModelDesignError(409, '缺少原任务编号或建模服务。');
          delete slot.taskError;
          writeJsonAtomic(slotsPath, slotsDoc);
          followModel(projectId, dir, slot, { rig: false, providerLabel: slot.taskProvider, prompt: slot.taskPrompt });
          sendJson(res, 200, {
            projectId,
            slots: slotsDoc.slots,
            autoForked: target.autoForked,
            projects: target.autoForked ? listAllProjects() : undefined,
            message: '正在继续取回原任务，不会重新提交建模。'
          });
          return;
        }
        if (model && body.animate) throw new ModelDesignError(400, '请选择三维建模。');
        if (model && slot.taskId && slot.taskProvider && !slot.taskError)
          throw new ModelDesignError(409, '已有建模任务，请继续取回原任务。');
        // A voice slot says its line, in the voice its prompt describes.
        const voiced = slot.kind === 'audio_voice';
        const prompt = body.prompt || slot.prompt || slot.label;
        const release = model ? reserveModelSubmission(dir, slotId) : null;
        if (model && !release) throw new ModelDesignError(409, '正在等待建模任务，请稍后再试。');
        let gen;
        try {
          gen = body.animate
            ? await byok.generateAnimatedSheet({
                slotId,
                label: slot.label,
                prompt,
                projectDir: dir,
                projectId,
                providerOverride: body.provider || null
              })
            : await byok.generateSlotAsset({
                slotId,
                label: slot.label,
                kind: slot.kind || 'sprite2d',
                prompt: voiced ? slot.line || slot.label || slotId : prompt,
                voice: voiced ? prompt : '',
                allowPlaceholder: !slotStageUrl(slot),
                rig: model && wantsRig(slot),
                projectDir: dir,
                providerOverride: body.provider || null
              });
        } finally {
          release?.();
        }
        const active = workspace.resolveProject(projectId);
        if (!active || physicalModelProject(active.dir) !== owner)
          throw new ModelDesignError(409, '工作区已切换，未替换模型。');
        const latest = projectSlots(dir, projectId);
        if (
          !isDeepStrictEqual(
            slot,
            latest.slots.find(item => item.id === slotId)
          )
        )
          throw new ModelDesignError(409, '生成期间槽位已变更，请重新查看。');
        latest.slots = latest.slots.map(item => (item.id === slotId ? slot : item));
        if (slot.kind === 'model3d') {
          if (gen.taskId && gen.providerId) {
            slot.taskId = gen.taskId;
            slot.taskProvider = gen.providerId;
            slot.taskPrompt = prompt;
            delete slot.taskError;
            writeJsonAtomic(slotsPath, latest);
            followModel(projectId, dir, slot, { prompt, rig: wantsRig(slot), providerLabel: gen.provider });
            sendJson(res, 200, {
              ...gen,
              projectId,
              autoForked: target.autoForked,
              slots: latest.slots,
              projects: target.autoForked ? listAllProjects() : undefined
            });
            return;
          }
          if (gen.placeholder && slotStageUrl(slot))
            throw new ModelDesignError(
              409,
              '仅生成了示意模型，已保留原模型。请在美术面板选择 Agent 建模或已连接的三维服务。'
            );
          if (gen.glbUrl) {
            for (const key of [
              'modelStats',
              'rigBody',
              'rigProblem',
              'clips',
              'taskId',
              'taskError',
              'taskProvider',
              'taskPrompt',
              'placeholder'
            ])
              delete slot[key];
            if (gen.modelStats) slot.modelStats = gen.modelStats;
            if (gen.placeholder) slot.placeholder = true;
          }
        }
        // Generators that only know the destination folder use its basename. External folders
        // can be renamed independently of the game's id. Only remap this folder's own assets.
        const folderAssets = '/games-live/' + path.basename(dir) + '/assets/';
        const gameAssets = '/games-live/' + encodeURIComponent(projectId) + '/assets/';
        if (folderAssets !== gameAssets) {
          for (const key of ['url', 'glbUrl', 'previewUrl']) {
            const url = gen[key];
            if (typeof url === 'string' && url.startsWith(folderAssets))
              gen[key] = gameAssets + url.slice(folderAssets.length);
          }
        }
        slot.prompt = prompt;
        slot.lastProvider = gen.provider || slot.lastProvider || null;
        slot.animated = Boolean(gen.animated);
        if (gen.previewUrl) slot.previewUrl = gen.previewUrl;
        else if (!gen.animated) slot.previewUrl = null;
        if (gen.taskId) slot.taskId = gen.taskId;
        if (gen.glbUrl) {
          slot.glbUrl = gen.glbUrl;
          // A generated file supersedes a prior local asset in the next studio edit as well as on stage.
          if (slot.kind === 'model3d') delete slot.file;
        } else if (gen.url) slot.glbUrl = null;
        if (gen.url) slot.url = gen.url;
        writeJsonAtomic(slotsPath, latest);
        let delivery;
        if (gen.url) {
          delivery = broadcast('slot-updated', {
            projectId,
            slotId,
            url: gen.url,
            glbUrl: gen.glbUrl || null,
            stageUrl: slotStageUrl(slot),
            animated: slot.animated,
            kind: slot.kind
          });
        }
        sendJson(res, 200, {
          ...gen,
          delivery,
          stageUrl: slotStageUrl(slot),
          projectId,
          autoForked: target.autoForked,
          slots: latest.slots,
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      const slotUploadMatch = /^\/api\/projects\/([^/]+)\/slots\/([^/]+)\/upload$/.exec(pathname);
      if (slotUploadMatch && req.method === 'POST') {
        const [, rawProjectId, slotId] = slotUploadMatch;
        const body = await readBodyJson(req, undefined, { file: true });
        if (owner !== undefined) editorProject(workspace, rawProjectId, owner);
        const target = await ensureWritableTarget(rawProjectId, { share: true });
        const projectId = target.id;
        const dir = target.dir;
        const slotsPath = path.join(dir, 'slots.json');
        const slotsDoc = projectSlots(target.dir, target.id);
        const slot = (slotsDoc.slots || []).find(s => s.id === slotId);
        if (!slot) {
          sendJson(res, 404, { code: 'SLOT_NOT_FOUND', error: '未找到指定资产槽位' });
          return;
        }

        // A new file, or none, replaces whatever the slot held, a generated model included.
        if (slot.kind === 'model3d') checkModelWrite(target, slotId);
        slot.glbUrl = null;
        // Neither the workbench nor an export should fall back to the previous sheet, preview or source.
        slot.animated = false;
        for (const key of ['file', 'previewUrl', 'spineMeta', 'cutout', 'lastProvider', 'provider']) delete slot[key];
        if (slot.kind === 'model3d')
          for (const key of [
            'modelStats',
            'rigBody',
            'rigProblem',
            'clips',
            'taskId',
            'taskError',
            'taskProvider',
            'taskPrompt',
            'placeholder'
          ])
            delete slot[key];
        if (body.clear) {
          // The default of a slot whose model the agent exported is that file: the code has no model for it to show.
          const made = slot.kind === 'model3d' ? slot.exported?.file : null;
          const kept = made && fs.existsSync(path.join(dir, made));
          slot.url = kept ? `/games-live/${projectId}/${made}` : null;
          if (kept) slot.file = made;
          slot.taskId = null;
        } else {
          const m = /^data:([^;]*);base64,(.+)$/s.exec(body.dataUrl || '');
          if (!m) {
            sendJson(res, 400, { code: 'UPLOAD_DATA_INVALID', error: '无效文件数据' });
            return;
          }
          const ext = uploadExtension(m[1], body.fileName);
          const assetsDir = path.join(dir, 'assets');
          fs.mkdirSync(assetsDir, { recursive: true });
          const fname = `${slotId}-upload-${Date.now()}.${ext}`;
          const bytes = Buffer.from(m[2], 'base64');
          fs.writeFileSync(path.join(assetsDir, fname), bytes);
          referenceGuard(dir).approve(bytes);
          slot.url = `/games-live/${projectId}/assets/${fname}`;
          if (slot.kind === 'model3d') slot.file = 'assets/' + fname;
        }
        writeJsonAtomic(slotsPath, slotsDoc);
        const delivery = broadcast('slot-updated', {
          projectId,
          slotId,
          url: slot.url,
          stageUrl: slot.url,
          kind: slot.kind
        });
        sendJson(res, 200, {
          delivery,
          projectId,
          autoForked: target.autoForked,
          url: slot.url,
          stageUrl: slot.url,
          slots: slotsDoc.slots,
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      const auditMatch = /^\/api\/projects\/([^/]+)\/audit$/.exec(pathname);
      if (auditMatch && req.method === 'POST') {
        const projectId = auditMatch[1];
        const body = await readBodyJson(req);
        audits.set(projectId, body.report || null);
        const bundle = loadProjectBundle(projectId);
        sendJson(res, 200, { coDirectorCards: bundle?.coDirectorCards || [], lastAudit: body.report });
        return;
      }

      const adviceMatch = /^\/api\/projects\/([^/]+)\/table-advice$/.exec(pathname);
      if (adviceMatch && req.method === 'POST') {
        workspace.requireProject(adviceMatch[1]);
        const result = await proposeTableValues(await readBodyJson(req).catch(() => null), { byok });
        sendJson(res, 200, result);
        return;
      }

      const tablesMatch = /^\/api\/projects\/([^/]+)\/tables$/.exec(pathname);
      if (tablesMatch && req.method === 'POST') {
        // A stale or invalid edit must not create a copy of a template or replace a creator's work.
        const body = await readBodyJson(req).catch(() => null);
        if (!validTables(body?.tables) || !Object.keys(body.tables).length) {
          sendJson(res, 400, {
            code: 'TABLES_INVALID',
            error: '请提交有效的配表，每张表需要一组数据行。大编号请用字符串。'
          });
          return;
        }
        const source = editorProject(workspace, tablesMatch[1], owner);
        const { current, before } = slotJournal.readProject(source.dir, () => ({
          current: projectTables(source.dir),
          before: slotJournal.projectBytes(source.dir, 'tables.json')
        }));
        if (Object.hasOwn(body, 'baseTables') && !isDeepStrictEqual(body.baseTables, current)) {
          sendJson(res, 409, { code: 'TABLES_CONFLICT', error: '配表已在其他地方更改，请重新载入后再编辑。' });
          return;
        }
        const nextTables = { ...current, ...body.tables };
        // Only the tab that sent this save should switch from the template to its new copy.
        const target = workspace.ensureWritableTarget(tablesMatch[1]);
        const projectId = target.id;
        slotJournal.commitProjectSync(target.dir, {
          kind: 'tables',
          changes: { 'tables.json': { before, after: slotJournal.projectJson(nextTables) } },
          verify: () => editorProject(workspace, source.id, owner)
        });
        if (target.autoForked) broadcast('project-created', { projectId });
        broadcast('tables-saved', { projectId, projectKey: projectKey(target), tables: nextTables });
        sendJson(res, 200, {
          projectId,
          autoForked: target.autoForked,
          tables: nextTables,
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      if (
        (pathname === '/api/retro/artwork-preview' || pathname === '/api/retro/artwork-layers') &&
        req.method === 'POST'
      ) {
        const body = await readBodyJson(req, 17 * 1024 * 1024).catch(() => null);
        try {
          if (!body || Object.keys(body).length !== 1) throw Error('请选择一张透明背景的角色 PNG。');
          const preview = pathname === '/api/retro/artwork-layers' ? previewArtworkLayers : previewArtwork;
          await retroPreview(res, signal => preview(body.artwork, signal));
        } catch (error) {
          throw new RetroError(400, 'ARTWORK_PREVIEW', error.message);
        }
        return;
      }
      const rehearseMatch = /^\/api\/projects\/([^/]+)\/retro-rig-rehearse$/.exec(pathname);
      if (rehearseMatch && req.method === 'POST') {
        if (!owner) throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内预演角色。');
        const project = editorProject(workspace, rehearseMatch[1], owner);
        const body = await readBodyJson(req, 20 * 1024 * 1024).catch(() => null);
        await retroPreview(res, async signal => {
          try {
            const result = await rehearseArtwork(body?.artwork, signal);
            editorProject(workspace, project.id, owner);
            return result;
          } catch (error) {
            throw new RetroError(400, 'ARTWORK_PREVIEW', error.message);
          }
        });
        return;
      }
      const designMatch = /^\/api\/projects\/([^/]+)\/retro-rig-design$/.exec(pathname);
      if (designMatch && req.method === 'POST') {
        if (!owner) throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内设计角色。');
        const body = await readBodyJson(req, 8192).catch(() => null);
        const project = editorProject(workspace, designMatch[1], owner);
        await retroPreview(res, async signal => {
          const result = await proposeRigDesign(body, byok, signal);
          editorProject(workspace, project.id, owner);
          return result;
        });
        return;
      }
      const layerMatch = /^\/api\/projects\/([^/]+)\/retro-layer-advice$/.exec(pathname);
      if (layerMatch && req.method === 'POST') {
        if (!owner) throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内预览分层。');
        const body = await readBodyJson(req, 17 * 1024 * 1024).catch(() => null);
        const project = editorProject(workspace, layerMatch[1], owner);
        await retroPreview(res, async signal => {
          const result = await adviseLayers(body, owner, byok, signal);
          editorProject(workspace, project.id, owner);
          return result;
        });
        return;
      }
      const motionMatch = /^\/api\/projects\/([^/]+)\/retro-motion$/.exec(pathname);
      if (motionMatch && req.method === 'POST') {
        const body = await readBodyJson(req, 8192).catch(() => null);
        if (typeof body?.slotId !== 'string') throw new RetroError(400, 'MOTION_INVALID', '请先选择角色。');
        const project = editorProject(workspace, motionMatch[1], owner);
        const key = projectKey(project);
        if (body.visual !== undefined && !owner)
          throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内预览动作画面。');
        const rig =
          body.visual !== undefined ? readRetroRig(project, body.slotId) : readRetroMotionSource(project, body.slotId);
        await retroPreview(res, async signal => {
          const draft = await proposeMotion(body, rig, byok, signal);
          if (body.mode === 'ai') {
            const current = editorProject(workspace, project.id, key);
            if (readRetroMotionSource(current, body.slotId).version !== rig.version)
              throw new RetroError(409, 'RIG_CONFLICT', '等待时角色已改变，请重新载入。');
          }
          return draft;
        });
        return;
      }
      const retargetMatch = /^\/api\/projects\/([^/]+)\/retro-retarget$/.exec(pathname);
      if (retargetMatch && req.method === 'POST') {
        const body = await readBodyJson(req).catch(() => null);
        sendJson(res, 200, previewRetarget(editorProject(workspace, retargetMatch[1], owner), body));
        return;
      }
      if (pathname === '/api/bones/guide' && req.method === 'GET') {
        sendJson(res, 200, bonesGuide);
        return;
      }
      const bonesExport = /^\/api\/projects\/([^/]+)\/export\/bones\.zip$/.exec(pathname);
      if (bonesExport && req.method === 'GET') {
        observeDownload(res, 'other');
        if (!owner) throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内导出角色。');
        const project = editorProject(workspace, bonesExport[1], owner);
        const params = parsedUrl.searchParams;
        const bytes = exportBonesZip(project, params.get('slotId'), params.get('version'));
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': bytes.byteLength,
          'Cache-Control': 'no-store',
          'Content-Disposition': 'attachment; filename="character-bones.zip"'
        });
        res.end(bytes);
        return;
      }
      const rigMatch = /^\/api\/projects\/([^/]+)\/retro-rig$/.exec(pathname);
      if (rigMatch && req.method === 'GET') {
        const view = parsedUrl.searchParams.get('view');
        const guide = view === 'guide' || view === 'review';
        if (guide && !owner) throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内读取角色。');
        const source = guide ? editorProject(workspace, rigMatch[1], owner) : workspace.requireProject(rigMatch[1]);
        const rig = (guide ? readRetroMotionSource : readRetroRig)(source, parsedUrl.searchParams.get('slotId'));
        if (view === 'review') {
          const clip = parsedUrl.searchParams.get('clip');
          if (!clip || rig.document.format !== 'egret.bones/1' || !Object.hasOwn(rig.document.animations, clip))
            throw new RetroError(400, 'MOTION_INVALID', '请选择已保存的白鹭龙骨动作。');
          const bone = parsedUrl.searchParams.get('bone') ?? undefined;
          if (bone !== undefined && !rig.document.bones.some(b => b.name === bone))
            throw new RetroError(400, 'MOTION_INVALID', '请选择角色已有的骨骼。');
          sendJson(res, 200, {
            version: rig.version,
            clip,
            review: reviewMotion(rig, rig.document.animations[clip], undefined, bone)
          });
          return;
        }
        sendJson(res, 200, guide ? describeBones(rig) : rig);
        return;
      }
      if (rigMatch && req.method === 'POST') {
        // Allow a 48 MiB ZIP with base64 and JSON overhead only on this endpoint.
        const limit = (owner ? 65 : 25) * 1024 * 1024;
        if (Number(req.headers['content-length']) > limit)
          throw new RetroError(413, 'RIG_TOO_LARGE', '请求过大，独立角色包不能超过 48 MiB。');
        const body = await readBodyJson(req, limit).catch(() => null);
        if (body?.bonesArchive !== undefined && !owner)
          throw new RetroError(400, 'PROJECT_KEY_REQUIRED', '请在当前工程内导入角色。');
        const source = editorProject(workspace, rigMatch[1], owner);
        const key = projectKey(source);
        const result = await saveRetroRig(workspace, source.id, body, () => {
          editorProject(workspace, source.id, key);
          return jobs.runningFor(source.id);
        });
        const { projectId, slotId, autoForked } = result;
        if (autoForked) broadcast('project-created', { projectId });
        const url = projectSlots(workspace.requireProject(projectId).dir, projectId).slots.find(
          s => s.id === slotId
        ).url;
        const delivery = broadcast('slot-updated', { projectId, slotId, url, spine: true });
        sendJson(res, 200, { ...result, delivery, projects: autoForked ? listAllProjects() : undefined });
        return;
      }

      const layoutMatch = /^\/api\/projects\/([^/]+)\/layout$/.exec(pathname);
      if (layoutMatch && req.method === 'POST') {
        const body = await readBodyJson(req).catch(() => null);
        const source = editorProject(workspace, layoutMatch[1], owner);
        // Browser editors use compare-and-set. Older non-browser tools use the original full-replacement route.
        if ((owner !== undefined || req.headers.origin !== undefined) && !Object.hasOwn(body ?? {}, 'baseLayout'))
          throw new RetroError(400, 'LAYOUT_BASE_REQUIRED', '请提供原始布局。');
        const { nextLayout, before } = slotJournal.readProject(source.dir, () => ({
          nextLayout: prepareLayout(source.dir, body),
          before: slotJournal.projectBytes(source.dir, 'layout.json')
        }));
        const guarded = Object.hasOwn(body, 'baseLayout');
        if (guarded && jobs.runningFor(source.id))
          throw new RetroError(409, 'PROJECT_BUSY', '项目正在构建，请稍后再试。');
        const target = guarded ? workspace.ensureWritableTarget(source.id) : await ensureWritableTarget(source.id);
        const projectId = target.id;
        slotJournal.commitProjectSync(target.dir, {
          kind: 'layout',
          changes: { 'layout.json': { before, after: slotJournal.projectJson(nextLayout) } },
          verify: () => editorProject(workspace, source.id, owner)
        });
        if (guarded && target.autoForked) broadcast('project-created', { projectId });
        broadcast('layout-saved', { projectId, layout: nextLayout });
        sendJson(res, 200, {
          projectId,
          autoForked: target.autoForked,
          layout: nextLayout,
          projects: target.autoForked ? listAllProjects() : undefined
        });
        return;
      }

      if (pathname === '/api/devtools/status' && req.method === 'GET') {
        sendJson(res, 200, detectMiniGameDevTools({}, workspace.getUserWorkspaceRoot()));
        return;
      }

      // A template's reading guide in both languages, and the picture of its play shown on its card.
      const templateMatch = /^\/api\/projects\/([^/]+)\/(guide|cover)$/.exec(pathname);
      if (templateMatch && req.method === 'GET') {
        const resolved = workspace.resolveProject(templateMatch[1]);
        if (!resolved) {
          sendJson(res, 404, { error: '没有这个游戏' });
          return;
        }
        if (templateMatch[2] === 'guide') {
          sendJson(res, 200, templateGuide(resolved.dir));
          return;
        }
        const cover = templateCover(resolved.dir);
        if (!cover) {
          sendJson(res, 404, { error: '这个游戏还没有试玩截图' });
          return;
        }
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=300' });
        res.end(fs.readFileSync(cover));
        return;
      }

      // Compare authored content only on request, outside the build and polling paths.
      const originality = /^\/api\/projects\/([^/]+)\/release\/originality$/.exec(pathname);
      if (originality && req.method === 'GET') {
        const dir = resolveProjectDir(originality[1]);
        let ios;
        try {
          const files = iosInputs(dir);
          ios = {
            privacyManifest: Boolean(files['game/native/ios/PrivacyInfo.xcprivacy']),
            iosPlugins: iosPlugins(files['game/native/ios/plugins.json'])
          };
        } catch {
          // A missing or malformed declaration does not suppress the game comparison.
          ios = { invalid: true };
        }
        try {
          const review = await releaseOriginality(dir, gamesRoot, FEATURED_TEMPLATE_IDS);
          sendJson(res, 200, { ...review, ios });
        } catch {
          sendJson(res, 400, { error: '暂时无法比较项目内容，请检查本地游戏文件。' });
        }
        return;
      }

      // The game's release: its store page, version and icon, the ids its platforms gave the creator, and what still
      // keeps it from a store.
      const releaseMatch = /^\/api\/projects\/([^/]+)\/release$/.exec(pathname);
      if (releaseMatch && req.method === 'GET') {
        sendJson(res, 200, releaseState(resolveProjectDir(releaseMatch[1])));
        return;
      }
      if (releaseMatch && req.method === 'PUT') {
        const body = await readBodyJson(req);
        const source = editorProject(workspace, releaseMatch[1], owner);
        const patch = body.release;
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
          sendJson(res, 400, { error: '请提供上架信息。' });
          return;
        }
        let release, target;
        try {
          if (source.isTemplate) planRelease(source.dir, patch, body.expected);
          target = await ensureWritableTarget(source.id);
          editorProject(workspace, source.id, owner);
          if (target.autoForked) {
            // The revision described the template. A copy may have a different default name.
            delete patch.revision;
            const local = 'http://' + req.headers.host + '/api/projects/' + encodeURIComponent(source.id) + '/live';
            if (patch.analyticsUrl === local)
              patch.analyticsUrl =
                'http://' + req.headers.host + '/api/projects/' + encodeURIComponent(target.id) + '/live';
          }
          release = writeRelease(target.dir, patch, target.autoForked ? undefined : body.expected);
        } catch (error) {
          sendJson(res, error.status || 400, { code: error.code, error: error.message });
          return;
        }
        sendJson(res, 200, {
          projectId: target.id,
          projectKey: projectKey(target),
          autoForked: target.autoForked,
          projects: target.autoForked ? listAllProjects() : undefined,
          ...releaseState(target.dir, release)
        });
        return;
      }

      // The reports of a game's players: collected here when a game sends them to Wing (to try it on this machine),
      // imported from the creator's own server, read as insights, or forgotten. A template keeps none.
      const liveMatch = /^\/api\/projects\/([^/]+)\/live(\/import)?$/.exec(pathname);
      if (liveMatch) {
        const resolved = workspace.resolveProject(liveMatch[1]);
        const collect = !liveMatch[2];
        if (collect && req.method === 'OPTIONS') {
          res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'POST',
            'Access-Control-Allow-Headers': 'content-type'
          });
          res.end();
          return;
        }
        if (!resolved || resolved.isTemplate) {
          sendJson(res, resolved ? 409 : 404, {
            error: resolved ? '模板只读：先克隆一份再收集玩家数据' : '没有这个游戏'
          });
          return;
        }
        if (collect && req.method === 'POST') {
          const kept = recordLiveBatch(resolved.dir, await readBodyJson(req, 256 * 1024).catch(() => null));
          res.writeHead(kept ? 204 : 400, { 'Access-Control-Allow-Origin': '*' });
          res.end();
          if (kept) broadcast('live-data', { projectId: liveMatch[1] });
          return;
        }
        if (!collect && req.method === 'POST') {
          const body = await readBodyJson(req);
          editorProject(workspace, liveMatch[1], owner);
          const imported = importLiveData(resolved.dir, body.text);
          const insights = liveInsights(resolved.dir);
          sendJson(res, 200, { ...imported, insights, lines: insightLines(insights) });
          return;
        }
        if (collect && req.method === 'GET') {
          const insights = liveInsights(resolved.dir);
          sendJson(res, 200, { insights, lines: insightLines(insights) });
          return;
        }
        if (collect && req.method === 'DELETE') {
          clearLiveData(resolved.dir);
          sendJson(res, 200, { insights: null, lines: [] });
          return;
        }
      }

      // Keep official calls separate from local checks. No version upload route is exposed to browser games or MCP.
      if (pathname === '/api/devtools/douyin/doctor' && req.method === 'POST') {
        sendJson(res, 200, await runDouyinDoctor());
        return;
      }
      if (pathname === '/api/devtools/wechat/doctor' && req.method === 'POST') {
        const body = await readBodyJson(req);
        sendJson(
          res,
          200,
          await runWechatDevTools({
            action: 'doctor',
            customCliPath: body.customCliPath ?? '',
            workspace: workspace.getUserWorkspaceRoot()
          })
        );
        return;
      }
      const previewWechat = /^\/api\/projects\/([^/]+)\/wechat-preview$/.exec(pathname);
      if (previewWechat && req.method === 'POST') {
        const body = await readBodyJson(req);
        if (body.sendToWechat !== true || !/^[0-9a-f]{64}$/.test(body.confirm ?? '')) {
          sendJson(res, 400, { error: '请先确认要发送到微信的预览包。' });
          return;
        }
        const projectId = previewWechat[1];
        if (owner !== undefined) editorProject(workspace, projectId, owner);
        const finish = telemetry.beginExport('wechat');
        let wechatOut;
        try {
          const bytes = await withFrozenProject(wechatProject(projectId), wechatArchive);
          res.setHeader('Cache-Control', 'no-store');
          wechatOut = await requestWechatOutput({
            action: 'preview',
            projectId,
            bytes,
            confirm: body.confirm,
            customCliPath: body.customCliPath ?? ''
          });
        } finally {
          finish(!!wechatOut && wechatOut.ok !== false);
        }
        sendJson(res, 200, wechatOut);
        return;
      }
      // A Douyin client must not fall back to a WeChat-only server on an older Wing.
      const gameTool = /^\/api\/projects\/([^/]+)\/(douyin\/)?(verify-weapp|launch-devtools)$/.exec(pathname);
      if (gameTool && req.method === 'POST') {
        const [, projectId, scope, operation] = gameTool;
        const body = await readBodyJson(req);
        if (owner !== undefined) editorProject(workspace, projectId, owner);
        const platform = body?.platform === undefined ? (scope ? 'douyin' : 'wechat') : body.platform;
        if (!body || !['wechat', 'douyin'].includes(platform) || (scope && platform !== 'douyin')) {
          sendJson(res, 400, { error: 'Unknown mini-game platform' });
          return;
        }
        const prepare = platform === 'douyin' ? prepareDouyinProject : prepareWechatProject;
        const options =
          operation === 'verify-weapp'
            ? {}
            : {
                build: true,
                launch: platform === 'douyin' ? body.launch === true : body.launch !== false,
                customCliPath: String(body.customCliPath || '').trim()
              };
        const finish = operation === 'launch-devtools' && telemetry.beginExport(platform);
        let prepared;
        try {
          prepared = await prepare(projectId, options);
        } finally {
          if (finish) finish(!!prepared && prepared.ok !== false);
        }
        sendJson(res, 200, prepared);
        return;
      }

      const exportHtmlMatch = /^\/api\/projects\/([^/]+)\/export\/playable\.html$/.exec(pathname);
      if (exportHtmlMatch && req.method === 'GET') {
        const projectId = exportHtmlMatch[1];
        observeDownload(res, 'web');
        await downloadProject(res, wechatProject(projectId), projectId + '-playable.html', 'playable');
        return;
      }

      const player = /^\/api\/desktop\/player\/([^/]+)$/.exec(pathname);
      if (player) {
        await players.handle(req, res, player[1]);
        return;
      }

      const nativeBuild = /^\/api\/desktop\/mobile\/([^/]+)\/(android|ios|harmonyos|pc)\/([a-z-]+)$/.exec(pathname);
      if (nativeBuild) {
        if (!mobileDesktop) {
          sendJson(res, 403, { error: '仅 Wing 桌面会话可以使用本机构建' });
          return;
        }
        const [, id, target, format] = nativeBuild;
        const requested =
          req.method === 'POST' &&
          req.headers['x-wing-mobile'] === 'build' &&
          req.headers.origin === 'http://' + req.headers.host;
        const finish = requested ? telemetry.beginExport(target) : undefined;
        if (owner !== undefined) editorProject(workspace, id, owner);
        try {
          const projectDir = resolveProjectDir(id);
          if (req.method === 'GET') {
            const runtime = parsedUrl.searchParams.get('runtime') ?? 'native';
            const engine = runtime === 'native' && target !== 'pc' && engines.resolveProject(projectDir);
            if (engine && engine.fallback) {
              sendJson(res, 409, { error: engine.fallback + '请先选择可用引擎再打包。' });
              return;
            }
            const version = engine ? engine.version || engineVersionOfDir(engine.dir) : undefined;
            sendJson(res, 200, mobileDesktop.status(id, target, format, runtime, version));
          } else if (requested) {
            const engine = engines.resolveProject(projectDir);
            if (engine.fallback) throw new Error(engine.fallback + '请先选择可用引擎再打包。');
            sendJson(
              res,
              202,
              mobileDesktop.start(
                id,
                {
                  projectDir,
                  vendorDir: engine.dir,
                  engineVersion: engine.version,
                  sdkPath: path.join(publicDir, 'runtime', 'wing-sdk.mjs')
                },
                target,
                format,
                parsedUrl.searchParams.get('runtime') ?? undefined,
                finish
              )
            );
          } else sendJson(res, 403, { error: '请通过当前桌面工作台发起构建' });
        } catch (error) {
          finish?.(false);
          sendJson(res, 400, { error: error.message });
        }
        return;
      }
      const mobile = /^\/api\/projects\/([^/]+)\/export\/(mobile|(?:android|ios|harmonyos)\.zip)$/.exec(pathname);
      if (mobile && req.method === 'GET') {
        if (mobile[2] !== 'mobile') observeDownload(res, mobile[2].slice(0, -4));
        const projectDir = resolveProjectDir(mobile[1]);
        const engine = engines.resolveProject(projectDir);
        if (engine.fallback) {
          sendJson(res, 409, { error: engine.fallback + '请先选择可用引擎再打包。' });
          return;
        }
        try {
          if (mobile[2] === 'mobile') {
            const target = parsedUrl.searchParams.get('target');
            const native =
              parsedUrl.searchParams.get('runtime') === 'native' && ['android', 'ios', 'harmonyos'].includes(target);
            const version = engine.version || engineVersionOfDir(engine.dir);
            const exportIssue = native && nativeExportIssue(target, version);
            const packs = native && target === 'ios' && assetSummary(iosInputs(projectDir));
            sendJson(res, 200, {
              ...mobileSettings(projectDir),
              ...(exportIssue && { exportIssue }),
              ...(packs && { iosAssetPlan: packs }),
              engine: version
            });
            return;
          }
          const mobileTarget = mobile[2].slice(0, -4);
          const mobileRuntime = parsedUrl.searchParams.get('runtime') ?? undefined;
          await downloadProject(
            res,
            { ...wechatProject(mobile[1]), vendorDir: engine.dir, engineVersion: engine.version },
            'wing-' + mobile[2],
            'mobile',
            mobileTarget,
            mobileRuntime
          );
        } catch (error) {
          if (error?.code === 'WORKSPACE_CAPACITY' || error?.code === 'INPUT_CHANGED') throw error;
          sendJson(res, 400, { error: error.message });
        }
        return;
      }

      const miniGameMatch = /^\/api\/projects\/([^/]+)\/export\/(wechat|douyin)-minigame\.zip$/.exec(pathname);
      if (miniGameMatch && req.method === 'GET') {
        const projectId = miniGameMatch[1];
        const kind = miniGameMatch[2];
        observeDownload(res, kind);
        await downloadProject(res, wechatProject(projectId), projectId + '-' + kind + '-minigame.zip', kind);
        return;
      }

      const exportZipMatch = /^\/api\/projects\/([^/]+)\/export\/source\.zip$/.exec(pathname);
      if (exportZipMatch && req.method === 'GET') {
        const projectId = exportZipMatch[1];
        observeDownload(res, 'web');
        await downloadProject(res, wechatProject(projectId), projectId + '-egret7-source.zip', 'source');
        return;
      }

      if (pathname === '/api/sparks' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const owner = body.projectId && typeof body.projectId === 'string' && workspace.resolveProject(body.projectId);
        if (body.projectId && !owner) {
          sendJson(res, 404, { error: '找不到记录瞬间的项目' });
          return;
        }
        const spark = memory.captureSpark(body, Boolean(owner?.isTemplate));
        broadcast('spark-captured', { spark });
        sendJson(res, 200, { spark, sparks: memory.stageSparks(body.projectId || null) });
        return;
      }

      if (pathname === '/api/sparks/clear-replays' && req.method === 'POST') {
        const { projectId } = await readBodyJson(req);
        if (!projectId || typeof projectId !== 'string' || !workspace.resolveProject(projectId)) {
          sendJson(res, 404, { error: '找不到项目' });
          return;
        }
        memory.clearReplays(projectId);
        sendJson(res, 200, { sparks: memory.getSparks(projectId) });
        return;
      }

      const sparkStatusMatch = /^\/api\/sparks\/([^/]+)\/status$/.exec(pathname);
      if (sparkStatusMatch && req.method === 'POST') {
        const body = await readBodyJson(req);
        const updated = memory.updateSparkStatus(body.projectId || null, sparkStatusMatch[1], body.status);
        sendJson(res, 200, { spark: updated, sparks: memory.stageSparks(body.projectId || null) });
        return;
      }

      if (pathname === '/api/memory/taste' && req.method === 'POST') {
        const body = await readBodyJson(req);
        let profile;
        if (body.action === 'add') {
          profile = memory.addTasteTrait({ category: body.category, rule: body.rule, source: '手动添加偏好' });
        } else if (body.action === 'remove') {
          profile = memory.removeTasteTrait(body.id);
        } else if (body.action === 'dismiss-card' && geneById(body.geneId)) {
          // Legacy callers also go through the current offer. Never use an arbitrary request value as a path.
          if (typeof body.projectId !== 'string' || !workspace.resolveProject(body.projectId)) throw new GeneConflict();
          const lab = loadProjectBundle(body.projectId)?.geneLab;
          if (!lab) throw new GeneConflict();
          const book = applyGeneFeedback(memory.getGeneNotebook(), lab, 'hide', body.geneId, lab.version);
          memory.saveGeneNotebook(book);
          profile = memory.voteGene(body.geneId, -1);
        } else if (body.action === 'dismiss-card') {
          profile = memory.recordRejectedSuggestion(body.projectId, body.title);
        } else {
          profile = memory.updateTasteProfile({ proactivityMode: body.proactivityMode });
        }
        sendJson(res, 200, { tasteProfile: profile });
        return;
      }

      if (pathname === '/api/memory/bible' && req.method === 'GET') {
        // Check the current file, never resubmit the write or allocate another template copy.
        const id = parsedUrl.searchParams.get('projectId');
        const operation = req.headers['x-wing-operation'];
        if (!validSegment(id) || !owner || !operation || !/^[a-zA-Z0-9_-]{1,128}$/.test(operation))
          throw new RetroError(400, 'BIBLE_INVALID', '请指定原工程和保存操作。');
        const source = editorProject(workspace, id, owner);
        const receiptOnly = req.headers['x-wing-projection'] === 'receipt';
        const target = workspace.operationTarget(id, operation);
        if (!target) throw new RetroError(404, 'BIBLE_UNKNOWN', '未找到该次保存的副本。');
        const result = slotJournal.readProject(target.dir, () => {
          const key = projectKey(target);
          if (!source.isTemplate && key !== owner) throw new RetroError(409, 'PROJECT_CHANGED', '当前工作目录已变更。');
          if (slotJournal.projectBytes(target.dir, '.wing/bible.md') === null)
            throw new RetroError(404, 'BIBLE_UNKNOWN', '尚未找到已保存的设定集。');
          const bible = memory.getBible(target.id);
          const saved = { projectId: target.id, projectKey: key, bible, operation };
          if (!source.isTemplate) return saved;
          // Use the already verified directory under this read. Do not resolve it a second time.
          if (receiptOnly) {
            const copy = workspace.decorateMeta(target.dir, target.storageSource, false);
            return { ...saved, autoForked: true, sourceKey: owner, copy };
          }
          return { ...saved, autoForked: true, bundle: readBundle(target.id, target) };
        });
        // Older clients expect the catalog too. Never enumerate unrelated folders under a document lock.
        if (source.isTemplate && !receiptOnly && parsedUrl.searchParams.get('view') !== 'project') {
          const catalog = workspace.listCatalog();
          Object.assign(result, { workspace: catalog, projects: catalog.allProjects });
        }
        res.setHeader('Cache-Control', 'no-store');
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/memory/bible' && req.method === 'POST') {
        const body = await readBodyJson(req).catch(() => null);
        if (!validSegment(body?.projectId) || typeof body.content !== 'string' || !body.content.isWellFormed())
          throw new RetroError(400, 'BIBLE_INVALID', '请提供工程和设定集正文。');
        const { projectId, projectKey: key, baseBible, content } = body;
        const guarded = Object.hasOwn(body, 'projectKey') || Object.hasOwn(body, 'baseBible');
        if (guarded && (typeof key !== 'string' || !key.trim() || typeof baseBible !== 'string'))
          throw new RetroError(400, 'BIBLE_INVALID', '请同时提供工程标识和设定集原文。');
        if (!workspace.resolveProject(projectId)) throw new RetroError(404, 'PROJECT_NOT_FOUND', '工程不存在');
        const source = checkBible(projectId, key, baseBible);
        // The copy is asynchronous. Check both the original and the copy before replacing either editor's text.
        const target = source.isTemplate
          ? await (guarded ? workspace.writableProject(projectId) : ensureWritableTarget(projectId))
          : source;
        const targetKey = projectKey(target);
        const bible = memory.saveBible(target.id, content, () => {
          checkBible(projectId, key, baseBible);
          if (target.autoForked) checkBible(target.id, targetKey, baseBible);
        });
        const result = guarded ? { projectId: target.id, projectKey: targetKey, bible } : { bible };
        const { operation } = workspaceRequest();
        // A committed edit must not turn into a failed save if compiling the playable copy fails.
        // Modern clients open it separately. Older clients still receive the catalog and full bundle.
        if (
          target.autoForked &&
          guarded &&
          operation &&
          owner === key &&
          req.headers['x-wing-projection'] === 'receipt'
        ) {
          sendJson(res, 200, { ...result, operation, sourceKey: key, autoForked: true, copy: target.forkedProject });
          broadcast('project-created', { projectId: target.id });
          return;
        }
        if (target.autoForked) {
          const catalog = workspace.listCatalog();
          const bundle = loadProjectBundle(target.id);
          if (guarded) broadcast('project-created', { projectId: target.id });
          Object.assign(result, {
            autoForked: true,
            projectId: target.id,
            workspace: catalog,
            projects: catalog.allProjects,
            bundle
          });
        }
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/byok' && req.method === 'GET') {
        sendJson(res, 200, { byokStatus: aiStatus() });
        return;
      }

      if (pathname === '/api/byok' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const status = byok.saveConfig(body);
        // Saved settings are a fresh start: an agent that said it was not logged in is asked again.
        orchestrator.signedOut.clear();
        sendJson(res, 200, { byokStatus: aiStatus(status) });
        return;
      }

      if (pathname === '/api/byok/ping' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const pingResult = await byok.pingProvider({
          providerId: String(body.providerId || ''),
          draft: body.draft || {}
        });
        sendJson(res, 200, pingResult);
        return;
      }

      if (pathname === '/api/byok/ping-cli' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const cliPing = await byok.pingLocalCli({
          cliId: String(body.cliId || 'claude'),
          customPath: String(body.customPath || '')
        });
        orchestrator.signedOut.clear();
        sendJson(res, 200, cliPing);
        return;
      }

      if (pathname === '/api/byok/install-cli' && req.method === 'POST') {
        const body = await readBodyJson(req);
        const installRes = await byok.installLocalCli({
          cliId: String(body.cliId || ''),
          onProgress: detail => broadcast('agent-progress', { phase: 'cli-install', detail })
        });
        sendJson(res, 200, installRes);
        return;
      }

      if (pathname === '/api/mobile-qr' && req.method === 'GET') {
        const proj = parsedUrl.searchParams.get('project') || FEATURED_TEMPLATE_IDS[0];
        const selected = validSegment(proj) && workspace.resolveProject(proj);
        if (!selected) {
          res.writeHead(404).end();
          return;
        }
        const selectedKey = projectKey(selected);
        const hosts = (options.getLanHosts ?? getLanHosts)();
        if (!hosts.length) {
          sendJson(res, 409, {
            code: 'LAN_UNAVAILABLE',
            error: '未检测到可共享的局域网 IPv4 地址。连接 Wi-Fi 或有线局域网后重试。'
          });
          return;
        }
        try {
          if (!lanStarting) {
            let originFile = path.join(originDir, instance + '-lan.json');
            // Older offline launches reserved loopback as a phone origin. Keep its saves
            // and port reservation intact when assigning the first real LAN origin.
            if (
              !hosts.includes('127.0.0.1') &&
              fs.existsSync(originFile) &&
              JSON.parse(fs.readFileSync(originFile, 'utf8')).host === '127.0.0.1'
            ) {
              originFile = path.join(originDir, instance + '-lan-ipv4.json');
            }
            lanStarting = startPreview({
              ...previewOptions,
              hosts,
              originFile,
              resolveProject: sharedDirectory
            }).catch(error => {
              lanStarting = undefined;
              throw error;
            });
          }
          lanPreview = await lanStarting;
        } catch (error) {
          sendJson(res, 409, { code: 'LAN_PREVIEW_FAILED', error: error.message });
          return;
        }
        const address = new URL(lanPreview.url);
        if (!hosts.includes(address.hostname)) {
          sendJson(res, 409, {
            code: 'LAN_UNAVAILABLE',
            error: `原共享地址 ${address.hostname} 当前不在局域网上。恢复该网络连接后重试。`
          });
          return;
        }
        const mobileUrl = `${address.origin}/play/${encodeURIComponent(proj)}`;
        const qrSvg = generateQrSvg(mobileUrl);
        const dir = fs.realpathSync.native(editorProject(workspace, proj, selectedKey).dir);
        if (sharedProject && sharedProject.key !== selectedKey) {
          for (const client of lanPreview.wss.clients) client.close(1008, 'Shared project changed');
        }
        sharedProject = { id: proj, dir, key: selectedKey };
        sendJson(res, 200, {
          mobileUrl,
          lanIp: address.hostname,
          port: Number(address.port),
          qrSvg,
          connectedClients: wss.clients.size + lanPreview.wss.clients.size
        });
        return;
      }

      if (pathname === '/favicon.ico' && req.method === 'GET') {
        serveStaticFile(res, path.join(publicDir, 'brand/png/egret7-favicon.ico'));
        return;
      }

      if (pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: `没有 ${req.method} ${pathname} 这个接口。` });
        return;
      }

      // 4. Static Workbench & Public Runtime Assets
      const publicCandidate = path.join(publicDir, pathname.replace(/^\/+/, ''));
      if (
        pathname !== '/' &&
        publicCandidate.startsWith(publicDir) &&
        fs.existsSync(publicCandidate) &&
        fs.statSync(publicCandidate).isFile()
      ) {
        serveStaticFile(res, publicCandidate);
        return;
      }

      if (fs.existsSync(distDir)) {
        const distCandidate = path.join(distDir, pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
        if (distCandidate.startsWith(distDir) && fs.existsSync(distCandidate) && fs.statSync(distCandidate).isFile()) {
          serveStaticFile(res, distCandidate);
          return;
        }
        serveStaticFile(res, path.join(distDir, 'index.html'));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Egret Wing API Server is running. Run `npm run build` or open the Vite dev URL.');
    } catch (err) {
      if (res.destroyed || res.writableEnded) return;
      if (err?.code === 'INPUT_CHANGED' || err?.code === 'WORKSPACE_CAPACITY') {
        sendJson(res, err.code === 'WORKSPACE_CAPACITY' ? 503 : 409, { code: err.code, error: err.message });
        return;
      }
      if (['MODEL_PLACEHOLDER_BLOCKED', 'MODEL_PROVIDER_UNAVAILABLE', 'MODEL_PLAN_INVALID'].includes(err?.code)) {
        sendJson(res, err.code === 'MODEL_PLAN_INVALID' ? 502 : 409, {
          code: err.code,
          error:
            err.code === 'MODEL_PLAN_INVALID'
              ? `模型方案无效${err.reason ? '：' + err.reason : ''}。请调整描述后重试。`
              : err.message
        });
        return;
      }
      if (err instanceof GeneConflict) {
        sendJson(res, 409, { code: 'GENE_CONFLICT', error: err.message });
        return;
      }
      if (
        err instanceof ShaderRequestError ||
        err instanceof ModuleUpgradeError ||
        err instanceof RetroError ||
        err instanceof ImportError ||
        err instanceof ModelDesignError ||
        err instanceof TableAdviceError ||
        err instanceof GuidedError ||
        err instanceof BriefError ||
        err instanceof CanvasMarksError ||
        err instanceof AttachmentError ||
        err instanceof BodyTooLarge ||
        err instanceof RoadmapError
      ) {
        sendJson(res, err.status, {
          code: err.code,
          error: err.message,
          ...(err.code === 'BIBLE_CONFLICT' ? { currentBible: err.currentBible, projectKey: err.projectKey } : {}),
          filePath: err instanceof RetroError || err instanceof ModuleUpgradeError ? err.filePath : undefined
        });
        return;
      }
      if (err?.code === 'PROJECT_COMMIT_TIMEOUT') {
        sendJson(res, 503, { code: err.code, phase: err.phase, error: err.message });
        return;
      }
      // A build the creator stopped left the game as it was; one refused waits for the build already running.
      if (
        ['TABLES_CONFLICT', 'BIBLE_CONFLICT', 'PROJECT_CONFLICT', 'PROJECT_RECOVERY', 'PROJECT_BUSY'].includes(
          err?.code
        )
      ) {
        sendJson(res, 409, { code: err.code, error: err.message });
        return;
      }
      if (err instanceof BuildStopped) {
        const { kind, projectId } = err.build || {};
        const becomes =
          kind === 'create'
            ? projectId
              ? '游戏已经建好，做完的步骤都在；没做完的这一步没有放进去，在路线图里可以再搭建'
              : '新游戏不会创建'
            : kind === 'edit' || !kind
              ? '游戏保持开始前的样子'
              : '';
        sendJson(res, 409, { code: err.code, error: `已停止${becomes ? `。${becomes}` : ''}。` });
        return;
      }
      if (err instanceof BuildBusy) {
        sendJson(res, 409, { code: err.code, error: err.message, build: err.job });
        return;
      }
      // Wing ended the build while it worked: it stalled, or an error no code caught ended it.
      if (err instanceof BuildEnded) {
        sendJson(res, 500, { code: err.code, error: err.message, build: err.job });
        return;
      }
      if (err instanceof WingAiError) {
        // No AI could be reached (503), or every one that ran failed (502). Each attempt is listed for the creator.
        sendJson(res, err.code === 'AI_UNAVAILABLE' ? 503 : 502, {
          code: err.code,
          error: err.message,
          attempts: err.attempts
        });
        return;
      }
      sendJson(res, 500, { code: 'INTERNAL_ERROR', error: err?.message || String(err) });
    }
  }

  localPreview = await startPreview({
    ...previewOptions,
    hosts: ['127.0.0.1'],
    originFile: path.join(originDir, instance + '-local.json'),
    // A game an agent is still writing plays under its working name, for Wing's playtests.
    // Only the local read-only stage can resolve a draft. A workspace switch
    // must not transplant an edit into a different game with the same name.
    resolveEdit: id => drafts.get(id),
    resolveProject(id) {
      const draft = drafts.get(id);
      if (!draft) return orchestrator.studioDir(id) ?? workspace.resolveProject(id)?.dir;
      const current = workspace.resolveProject(draft.projectId);
      return current && projectKey(current) === draft.key ? draft.dir : null;
    },
    withHistory: true,
    frameAncestors
  });
  try {
    await bindWorkbench(server, host, port, originDir);
  } catch (error) {
    await localPreview.close();
    throw error;
  }
  orchestrator.previewOrigin = localPreview.url;
  server.on('request', (req, res) => lifecycle.handle(req, res, () => handleWorkbenchRequest(req, res)));
  wss = connectWorkbench({
    server,
    lifecycle,
    acceptsWorkbench,
    slotSnapshot,
    broadcast,
    checkProject: (id, key) => editorProject(workspace, id, key),
    marker(id) {
      const view = workspace.resolveProject(id);
      return view && stream.channel(projectKey(view));
    }
  });
  const boundPort = server.address().port;
  desktop.markBootVerified();
  telemetry.opened();
  const appHandle = {
    server,
    wss,
    port: boundPort,
    // Bound to ::1, the workbench is opened at localhost: a page at [::1] cannot frame its game previews.
    url: `http://${host === '::1' ? 'localhost' : host}:${boundPort}`,
    memory,
    byok,
    orchestrator,
    jobs,
    imports,
    films,
    desktop,
    telemetry,
    async shutdown() {
      if (!(await lifecycle.prepare(wss.clients, busyForRestart))) return false;
      try {
        await appHandle.close();
        return true;
      } catch (error) {
        lifecycle.resume();
        throw error;
      }
    },
    async close() {
      telemetry.stop();
      stopStorageProblems();
      clearInterval(trashTimer);
      drafts.clear();
      await Promise.all([closeLanguage(), imports.close(), players.close()]);
      jobs.close();
      films.close();
      for (const client of wss.clients) client.terminate();
      await new Promise(r => wss.close(r));
      await new Promise(r => server.close(r));
      await Promise.all([localPreview.close(), lanPreview?.close(), gitRoutes.dispose(), egs.stop()]);
    }
  };
  return appHandle;
}

// Direct CLI execution support
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { engineSourcesFromEnvironment } = await import('./engine-versions.mjs');
  const instance = await createWingServer({
    devProxy: process.argv.includes('--dev'),
    engineSources: engineSourcesFromEnvironment()
  });
  console.log(`\n🪽 Egret Wing Core Server ready at ${instance.url} (MCP: ${instance.url}/mcp)\n`);
}
