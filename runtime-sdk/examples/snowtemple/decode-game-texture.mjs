// SPDX-License-Identifier: Apache-2.0
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));

export function decodeJpeg(input, budget) {
  const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java';
  const decoded = execFileSync(java, ['-Djava.awt.headless=true',path.join(here,'DecodeTexture.java'),String(budget)],
    {input, maxBuffer:Math.max(8,budget + 8), windowsHide:true});
  return {width:decoded.readUInt32BE(0), height:decoded.readUInt32BE(4), rgba:decoded.subarray(8)};
}
