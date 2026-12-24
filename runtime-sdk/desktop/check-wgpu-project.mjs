// SPDX-License-Identifier: Apache-2.0
// Draw the shared 2D project pixel corpora (the same packets, pages and
// independent probes the iOS Metal check uses) with the desktop host's wgpu
// renderer on one chosen backend.
//
//   node runtime-sdk/desktop/check-wgpu-project.mjs --host <egret-desktop> [--backend auto|dx12|vulkan|metal|gl]
//     [--dx12-compiler auto|dxc|fxc] [--library-dir <dir> ...] [--allow-software] [--power high|low]
//     [--shader-build threads|inline]
//
// The custom shaders are built beside frames, as a window has them built, and each case tells how long the frames took
// meanwhile and the first one with them. `inline` builds them in that frame instead, to compare. A card without storage
// buffers draws no World3D: that case is listed as SKIPPED, which is neither passed nor failed.
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {writeFixtures} from '../ios/check-metal-project.mjs';
import {writeMaskFixtures} from '../ios/mask-metal-fixtures.mjs';
import {writeAffineClipFixtures} from '../scene/project-affine-clip-fixtures.mjs';
import {writeSpineTintFixtures} from '../scene/project-spine-tint-fixtures.mjs';
import {writeShaderFixtures} from '../scene/project-shader-fixtures.mjs';

const {values} = parseArgs({options: {
  host: {type: 'string'},
  backend: {type: 'string', default: 'auto'},
  'dx12-compiler': {type: 'string', default: 'auto'},
  'library-dir': {type: 'string', multiple: true, default: []},
  'allow-software': {type: 'boolean', default: false},
  power: {type: 'string', default: 'high'},
  'shader-build': {type: 'string', default: 'threads'}
}});
if (!values.host) throw new Error('--host <egret-desktop executable> is required');
const dir = mkdtempSync(join(tmpdir(), 'egret-desktop-project-'));
try {
  await writeFixtures(dir);
  await writeMaskFixtures(dir);
  await writeAffineClipFixtures(dir);
  const tint = join(dir, 'spine-tint');
  mkdirSync(tint);
  await writeSpineTintFixtures(tint);
  await writeShaderFixtures(dir);
  execFileSync(resolve(values.host), ['--check-fixtures', dir, '--backend', values.backend,
    '--dx12-compiler', values['dx12-compiler'], ...values['library-dir'].flatMap(dir => ['--library-dir', resolve(dir)]),
    ...(values['allow-software'] ? ['--allow-software'] : []), '--power', values.power, '--shader-build', values['shader-build']], {stdio: 'inherit'});
} finally {
  rmSync(dir, {recursive: true, force: true});
}
