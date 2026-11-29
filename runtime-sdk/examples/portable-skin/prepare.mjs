// SPDX-License-Identifier: Apache-2.0
import { writeModelExample } from '../portable-model/write-example.mjs';
import { preparePortableGlb } from '../../project/prepare-portable-glb.mjs';
import { makePennantGlb } from './source.mjs';

const bytes = preparePortableGlb(makePennantGlb());
await writeModelExample(process.argv[2],{name:'Skinned World3D Pennant',game:new URL('./game.mjs',import.meta.url),
  asset:'pennant.egret-model',bytes});
console.log('Prepared pennant.egret-model:',bytes.length,'bytes');
