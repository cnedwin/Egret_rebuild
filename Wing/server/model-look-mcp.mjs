// SPDX-License-Identifier: Apache-2.0
/**
 * The preview bench as a tool of Claude Code. Its sessions in Wing have no shell on purpose (`local-agents.mjs`), so
 * they cannot run the script the other agents ask for a look with. This is a server of the Model Context Protocol over
 * stdio with one tool, `look_at_model`, and nothing else: it asks Wing through the same request files
 * (`model-look-client.mjs`) and gives back the text and the picture. Claude Code starts it with the game's folder as
 * its one argument, from Wing's own folder and not from the game's, where the session could rewrite it.
 *
 * It runs outside what holds the session, so it does no more than a look: it reads no file the session could name.
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { LOOK_FOLDER, askForLook, isProgram } from './model-look-client.mjs';

/** The name Wing gives the server, and with it the tool's name as Claude Code's permission rules write it. */
export const LOOK_SERVER = 'wing';
export const LOOK_TOOL = 'look_at_model';
export const LOOK_TOOL_RULE = `mcp__${LOOK_SERVER}__${LOOK_TOOL}`;

/** The versions of the protocol these few messages are the same in, the latest first. */
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
/** The largest picture passed on: Wing makes none near it. */
const PICTURE_BYTES = 4 * 1024 * 1024;

const VIEWS = ['front', 'back', 'left', 'right', 'top', 'three-quarter', 'back-left'];
const TOOL = {
  name: LOOK_TOOL,
  title: 'Look at a model',
  description:
    "Shows a 3D model this game makes in code, while you work on it: a picture from several sides, its size, triangles, draws and parts, what Wing's model check finds, and the first error with its file and line when the module does not compile or run. It takes about a second.",
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['model'],
    properties: {
      model: {
        type: 'string',
        description:
          'The module, from the game\'s folder, such as "src/models/knight.ts". It exports what defineModel returns, an Object3D, a Geometry3D, or a function that returns one.'
      },
      name: {
        type: 'string',
        description: "One of the module's exports or models. Without it: all of them, at most 6."
      },
      args: { type: 'array', maxItems: 16, description: 'The arguments of an exported function.' },
      views: {
        type: 'array',
        minItems: 1,
        maxItems: 6,
        items: {
          anyOf: [
            { type: 'string', enum: VIEWS },
            { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }
          ]
        },
        description:
          'The sides to show; [turn, rise] is an angle in degrees: [90, 0] is right, at +x, [0, -30] the front from below. Usually front, three-quarter, right and back-left.'
      },
      part: { type: 'string', description: 'Comes close to the part of this name.' },
      zoom: {
        type: 'number',
        minimum: 0.25,
        maximum: 8,
        description: '2 shows it twice as large, 0.5 from twice as far.'
      },
      at: {
        type: 'array',
        items: { type: 'number' },
        minItems: 3,
        maxItems: 3,
        description: "The point [x, y, z] to look at, in the model's units, not its middle."
      },
      draw: {
        type: 'string',
        enum: ['lit', 'clay', 'parts', 'silhouette'],
        description:
          'lit as in a studio, clay for the shape alone, parts with a colour and a name for each, or silhouette.'
      },
      time: { type: 'number', minimum: 0, maximum: 60, description: 'Seconds into a clip of a model that moves.' },
      clip: { type: 'string', description: 'Which clip, by its name.' },
      size: { type: 'number', minimum: 160, maximum: 960, description: 'The longer side of the picture in pixels.' },
      export: {
        type: 'string',
        description: 'Writes the model to this .glb under assets/, and tells what the file does not hold.'
      }
    }
  }
};

/** The picture Wing answered with: a JPEG under the name Wing gives it, or null. Any other file stays unread. */
function pictureOf(root, picture) {
  const name = /^\.wing\/studio\/look\/([a-z0-9-]+\.jpg)$/.exec(picture ?? '')?.[1];
  if (!name) return null;
  try {
    const folder = path.join(fs.realpathSync.native(root), ...LOOK_FOLDER.split('/'));
    const file = path.join(folder, name);
    const { size, nlink } = fs.lstatSync(file);
    if (fs.realpathSync.native(file) !== file || nlink !== 1 || size > PICTURE_BYTES) return null;
    const bytes = fs.readFileSync(file);
    return bytes[0] === 0xff && bytes[1] === 0xd8 ? bytes.toString('base64') : null;
  } catch {
    return null;
  }
}

/** Calls the tool; `ask` is how it asks Wing. What goes wrong is an answer the agent reads, as the protocol has it. */
async function callTool(root, request, ask) {
  const { ok, text, picture } = await ask(root, request ?? {});
  const data = pictureOf(root, picture);
  return {
    content: [{ type: 'text', text }, ...(data ? [{ type: 'image', data, mimeType: 'image/jpeg' }] : [])],
    ...(ok ? {} : { isError: true })
  };
}

/** Answers one message of the client about the game in `root`; undefined for one that takes no answer. */
export async function answerMessage(root, message, ask = askForLook) {
  if (!message || typeof message !== 'object' || Array.isArray(message) || message.jsonrpc !== '2.0')
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Not a JSON-RPC 2.0 message' } };
  const { id, method, params } = message;
  // A notification is answered by nothing, and an answer to a question this server never asks is one no one waits for.
  if (id === undefined || id === null || typeof method !== 'string') return undefined;
  const result = value => ({ jsonrpc: '2.0', id, result: value });
  const failure = (code, text) => ({ jsonrpc: '2.0', id, error: { code, message: text } });
  switch (method) {
    case 'initialize':
      return result({
        protocolVersion: PROTOCOLS.includes(params?.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'egret-wing-model-look', version: '1.0.0' }
      });
    case 'ping':
      return result({});
    case 'tools/list':
      return result({ tools: [TOOL] });
    case 'tools/call':
      if (params?.name !== LOOK_TOOL) return failure(-32602, `There is no tool ${JSON.stringify(params?.name ?? '')}`);
      try {
        return result(await callTool(root, params.arguments, ask));
      } catch (error) {
        return result({
          content: [{ type: 'text', text: `The look failed: ${error?.message ?? error}` }],
          isError: true
        });
      }
    default:
      return failure(-32601, `There is no method ${method}`);
  }
}

/** Serves one client: a message a line on `input`, an answer a line on `output`. Resolves when the input ends. */
export async function serve(root, { input, output, ask }) {
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Not JSON' } })}\n`);
      continue;
    }
    // Not waited for: a ping is answered while a look runs. An answer is one line, whatever is in it.
    answerMessage(root, message, ask).then(answer => {
      if (answer) output.write(`${JSON.stringify(answer)}\n`);
    });
  }
}

/** The value of Claude Code's `--mcp-config` that starts this server for the game in `dir`, and no other. */
export function lookServerConfig(dir) {
  const server = {
    type: 'stdio',
    command: process.execPath,
    args: [fileURLToPath(import.meta.url), dir],
    // Where Wing's own program is Electron, it runs a file as Node does only when told to.
    env: { ELECTRON_RUN_AS_NODE: '1' }
  };
  // On Windows the argument may go through cmd.exe, twice for an npm shim: a folder's name must not hold a character it
  // reads as its own, so all but plain ones are written as JSON lets any character be written.
  return JSON.stringify({ mcpServers: { [LOOK_SERVER]: server } }).replace(
    /[^\w\s"\\/:.,{}[\]-]/g,
    character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}

if (isProgram(import.meta.url)) {
  await serve(path.resolve(process.argv[2] ?? '.'), { input: process.stdin, output: process.stdout });
  // The client has gone: a look it no longer waits for does not keep the program.
  process.exit(0);
}
