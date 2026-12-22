// SPDX-License-Identifier: Apache-2.0
// A stand-in for an agent with a shell that builds a 3D game of one boat: it writes the boat's module, exports it on
// Wing's preview bench and gives the slot the file. An edit adds a line to the game. What it answers, and every other
// call, it leaves to `fake-agent.mjs`, which writes nothing with FAKE_AGENT_STUDIO=idle.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const MODULE = `import { defineModel } from '../kit/model3d.ts';
export const boat = defineModel('boat', m => {
  const hull = m.box(2, 0.6, 1, 0xe06010).ground().name('hull-of-the-module');
  m.prism(0.1, 1.4, 0xe06010, 8).on(hull).name('mast');
});
`;
const GAME = `import { wingPlay3d } from '@egret/wing/runtime';
await wingPlay3d({
  width: 320,
  height: 320,
  pauseButton: false,
  setup(game, wing) {
    game.look({ background: 0x000000, fog: 0 });
    game.camera.x = 0;
    game.camera.y = 1;
    game.camera.z = 5;
    game.camera.lookAt(0, 1, 0);
    wing.slot3d('boat', { width: 2, height: 2, depth: 1, y: 1 });
  }
});
`;

const args = process.argv.slice(2);
if (args.some(arg => arg.includes('workspace-write')) && !args.includes('resume')) {
  if (fs.existsSync('assets/boat.glb')) fs.appendFileSync('src/main.ts', '// the tide\n');
  else {
    fs.mkdirSync('src/models', { recursive: true });
    fs.writeFileSync('src/models/boat.ts', MODULE);
    fs.writeFileSync('src/main.ts', GAME);
    const look = ['.wing/studio/look.mjs', 'src/models/boat.ts', '--export', 'assets/boat.glb'];
    const { status, stdout } = spawnSync(process.execPath, look, { encoding: 'utf8' });
    fs.writeFileSync(process.env.LOOK_AGENT_LOG, JSON.stringify({ status, said: stdout }) + '\n');
    const boat = {
      id: 'boat',
      kind: 'model3d',
      label: '船',
      prompt: '褪色的橙色木船，一根桅杆',
      role: 'figure',
      file: 'assets/boat.glb',
      source: 'src/models/boat.ts'
    };
    fs.writeFileSync('wing.game.json', JSON.stringify({ title: '小船', slots: [boat] }));
  }
}
await import('./fake-agent.mjs');
