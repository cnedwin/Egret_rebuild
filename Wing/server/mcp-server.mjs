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
    description: '原子化更新白鹭 7 游戏的 game.mjs 与可选 tuning.json，自动执行 @pinned 人工保留锁校验、创建可回滚快照并触发舞台热刷新。',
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
    description: '零重载实时更新指定游戏的 tuning.json 手感滑块数值（受 @pinned 保护锁约束）。',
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
    description: '零模板墙：直接从一句话灵感创建全新的白鹭引擎 7.0.6 可玩工程。',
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

export function createMcpDispatcher({ gamesRoot, memory, orchestrator, llmsTxtPath, onProjectMutated }) {
  function listProjects() {
    if (!fs.existsSync(gamesRoot)) return [];
    return fs.readdirSync(gamesRoot)
      .map(id => path.join(gamesRoot, id, 'wing.project.json'))
      .filter(p => fs.existsSync(p))
      .map(p => JSON.parse(fs.readFileSync(p, 'utf8')));
  }

  async function callTool(name, args = {}) {
    if (name === 'wing_list_projects') {
      return { projects: listProjects() };
    }
    if (name === 'wing_get_project') {
      const dir = path.join(gamesRoot, args.projectId);
      const project = JSON.parse(fs.readFileSync(path.join(dir, 'wing.project.json'), 'utf8'));
      const tuning = JSON.parse(fs.readFileSync(path.join(dir, 'tuning.json'), 'utf8'));
      const gameMjs = fs.readFileSync(path.join(dir, 'game.mjs'), 'utf8');
      const memoryBrief = memory.buildAgentMemoryBrief(args.projectId);
      return { project, tuning, gameMjs, memoryBrief };
    }
    if (name === 'wing_write_game') {
      const dir = path.join(gamesRoot, args.projectId);
      const metaPath = path.join(dir, 'wing.project.json');
      const tuningPath = path.join(dir, 'tuning.json');
      const codePath = path.join(dir, 'game.mjs');
      const project = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const curTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(args.projectId, args.tuning || curTuning);
      const nextRev = (project.revision || 1) + 1;
      const nextMeta = { ...project, revision: nextRev, updatedAt: new Date().toISOString() };
      fs.writeFileSync(codePath, args.gameMjs, 'utf8');
      fs.writeFileSync(tuningPath, JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
      fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');
      memory.saveRevisionSnapshot(args.projectId, {
        revision: nextRev,
        summary: args.summary || `MCP 写入修订 r${nextRev}`,
        code: args.gameMjs,
        tuning: tuningDoc
      });
      onProjectMutated?.(args.projectId, 'code-updated');
      return { ok: true, revision: nextRev, protectedKeys };
    }
    if (name === 'wing_patch_tuning') {
      const dir = path.join(gamesRoot, args.projectId);
      const tuningPath = path.join(dir, 'tuning.json');
      const curTuning = JSON.parse(fs.readFileSync(tuningPath, 'utf8'));
      const patched = {
        ...curTuning,
        parameters: (curTuning.parameters || []).map(p => (
          Object.prototype.hasOwnProperty.call(args.values || {}, p.key)
            ? { ...p, value: args.values[p.key] }
            : p
        ))
      };
      const { tuningDoc, protectedKeys } = memory.enforcePinsOnTuning(args.projectId, patched);
      fs.writeFileSync(tuningPath, JSON.stringify(tuningDoc, null, 2) + '\n', 'utf8');
      onProjectMutated?.(args.projectId, 'tuning-updated', tuningDoc);
      return { ok: true, tuning: tuningDoc, protectedKeys };
    }
    if (name === 'wing_capture_spark') {
      const spark = memory.captureSpark({
        projectId: args.projectId || null,
        text: args.text,
        scene: args.scene || 'MCP 外部灵感注入'
      });
      onProjectMutated?.(args.projectId || null, 'spark-captured', spark);
      return { ok: true, spark };
    }
    if (name === 'wing_create_from_spark') {
      const project = await orchestrator.createProjectFromSpark({ brief: args.brief });
      onProjectMutated?.(project.id, 'project-created', project);
      return { ok: true, project };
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
          error: { code: -32000, message: err?.message || String(err) }
        };
      }
    }
  };
}
