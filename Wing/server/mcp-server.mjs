// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Built-in Model Context Protocol (MCP) Server
 * Supports both Streamable HTTP (`POST /mcp`) and Stdio (`egret-wing-mcp`),
 * allowing Codex / Claude Code / WorkBuddy to operate invisibly on live Egret 7 projects.
 */
import fs from 'node:fs';
import path from 'node:path';

export const WING_MCP_TOOLS = [
  {
    name: 'wing_list_projects',
    description: '列出当前 Egret Wing 工作区中的所有白鹭 7 游戏工程及其修订号、模式与简介。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'wing_get_project',
    description: '读取指定白鹭 7 游戏工程的元信息、game.mjs 源码、tuning.json 手感参数与四层活体记忆摘要。',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId']
    }
  },
  {
    name: 'wing_write_game',
    description:
      '更新 game.mjs 与可选 tuning.json，保留 @pinned 参数并记录修订。编辑内置模板会创建个人副本，后续操作请使用返回的 projectId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        summary: { type: 'string' },
        gameMjs: { type: 'string' },
        tuning: { type: 'object' }
      },
      required: ['projectId', 'gameMjs']
    }
  },
  {
    name: 'wing_patch_tuning',
    description: '更新 tuning.json 中未锁定的手感参数。编辑内置模板会创建个人副本，后续操作请使用返回的 projectId。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        values: { type: 'object' }
      },
      required: ['projectId', 'values']
    }
  },
  {
    name: 'wing_capture_spark',
    description: '向灵感胶囊盒写入一条随时迸发的创意点子，绝不打断正在执行的任务。',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        text: { type: 'string' },
        scene: { type: 'string' }
      },
      required: ['text']
    }
  },
  {
    name: 'wing_create_from_spark',
    description:
      '按一句话描述创建白鹭引擎 7.0.6 可玩工程，由 Wing 连接的 AI 编写。所选 AI 不可用时返回 AI_UNAVAILABLE 或 AI_GENERATION_FAILED；完全没有连接 AI 时套用内置玩法之一，并在 project.notice 里说明。',
    inputSchema: {
      type: 'object',
      properties: { brief: { type: 'string' } },
      required: ['brief']
    }
  },
  {
    name: 'wing_search_egret_guide',
    description: '检索白鹭引擎 7.0.6 官方 llms.txt API 速查规范，消除引擎 API 幻觉。',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query']
    }
  }
];

export function createMcpDispatcher({
  workspace,
  ensureWritableTarget,
  memory,
  orchestrator,
  llmsTxtPath,
  onProjectMutated
}) {
  async function callTool(name, args = {}) {
    if (name === 'wing_list_projects') {
      return { projects: workspace.listCatalog().allProjects };
    }
    if (name === 'wing_get_project') {
      const { dir } = workspace.requireProject(args.projectId);
      const project = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
      const tuning = JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8'));
      const gameMjs = fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8');
      const memoryBrief = memory.buildAgentMemoryBrief(args.projectId);
      return { project, tuning, gameMjs, memoryBrief };
    }
    if (name === 'wing_write_game') {
      if (typeof args.gameMjs !== 'string') throw new Error('gameMjs must be a string');
      const { id: projectId, dir, autoForked } = ensureWritableTarget(args.projectId);
      const metaPath = path.join(dir, 'wing.project.json');
      const tuningPath = path.join(dir, 'tuning.json');
      const codePath = path.join(dir, 'game.mjs');
      const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const curTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(projectId, args.tuning || curTuning);
      const nextRev = (project.revision || 1) + 1;
      const nextMeta = { ...project, revision: nextRev, updatedAt: new Date().toISOString() };
      fs.writeFileSync(codePath, args.gameMjs, 'utf8');
      fs.writeFileSync(tuningPath, JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
      fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');
      memory.saveRevisionSnapshot(projectId, {
        revision: nextRev,
        summary: args.summary || `MCP 写入修订 r${nextRev}`,
        code: args.gameMjs,
        tuning: tuningDoc
      });
      onProjectMutated?.(projectId, 'code-updated');
      return { ok: true, projectId, autoForked, revision: nextRev, protectedKeys };
    }
    if (name === 'wing_patch_tuning') {
      const { id: projectId, dir, autoForked } = ensureWritableTarget(args.projectId);
      const tuningPath = path.join(dir, 'tuning.json');
      const curTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      const patched = {
        ...curTuning,
        parameters: (curTuning.parameters || []).map(p =>
          Object.prototype.hasOwnProperty.call(args.values || {}, p.key) ? { ...p, value: args.values[p.key] } : p
        )
      };
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(projectId, patched);
      fs.writeFileSync(tuningPath, JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
      onProjectMutated?.(projectId, 'tuning-updated', tuningDoc);
      return { ok: true, projectId, autoForked, tuning: tuningDoc, protectedKeys };
    }
    if (name === 'wing_capture_spark') {
      const target = args.projectId ? ensureWritableTarget(args.projectId) : null;
      const projectId = target?.id ?? null;
      const spark = memory.captureSpark({
        projectId,
        text: args.text,
        scene: args.scene || 'MCP 外部灵感注入'
      });
      onProjectMutated?.(projectId, 'spark-captured', spark);
      return { ok: true, projectId, autoForked: target?.autoForked ?? false, spark };
    }
    if (name === 'wing_create_from_spark') {
      const project = await orchestrator.createProjectFromSpark({ brief: args.brief });
      onProjectMutated?.(project.id, 'project-created', project);
      return { ok: true, projectId: project.id, project };
    }
    if (name === 'wing_search_egret_guide') {
      const text = fs.existsSync(llmsTxtPath) ? fs.readFileSync(llmsTxtPath, 'utf8') : '';
      const q = String(args.query || '').toLowerCase();
      const sections = text.split(/\n(?=## )/);
      const hits = sections.filter(s => s.toLowerCase().includes(q)).slice(0, 3);
      return { matches: hits.length ? hits : sections.slice(0, 2) };
    }
    throw new Error(`Unknown MCP tool: ${name}`);
  }

  return {
    async handleRpc(rpc) {
      const { id, method, params } = rpc || {};
      try {
        if (method === 'initialize') {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: params?.protocolVersion || '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: { name: 'egret-wing-mcp', version: '1.0.0' }
            }
          };
        }
        if (method === 'notifications/initialized') {
          return null;
        }
        if (method === 'tools/list') {
          return { jsonrpc: '2.0', id, result: { tools: WING_MCP_TOOLS } };
        }
        if (method === 'tools/call') {
          const data = await callTool(params?.name, params?.arguments || {});
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
            }
          };
        }
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` }
        };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          // A Wing error carries its stable code as the JSON-RPC error data.
          error: {
            code: -32000,
            message: err?.message || String(err),
            ...(typeof err?.code === 'string' ? { data: { code: err.code } } : {})
          }
        };
      }
    }
  };
}
