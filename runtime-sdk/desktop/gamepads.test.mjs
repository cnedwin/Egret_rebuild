// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {installDesktopGamepads} from './gamepads.mjs';

test('the host pads reach navigator.getGamepads in the shape of the web Gamepad API',()=>{
  const target = {};
  const update = installDesktopGamepads(target);
  assert.equal(typeof target.navigator.getGamepads,'function');
  assert.deepEqual(target.navigator.getGamepads(),[]);
  const buttons = Array.from({length:17},(_,index)=>index === 0 ? [1,1] : index === 7 ? [0,0.4] : [0,0]);
  const id = 'Pad (Vendor: 045e Product: 0b12)';
  assert.equal(update(JSON.stringify([{index:0,id,mapping:'standard',buttons,axes:[1,-0.5,0,0]}])),1);
  const [pad] = target.navigator.getGamepads();
  assert.equal(pad.index,0);
  assert.equal(pad.id,id);
  assert.equal(pad.connected,true);
  assert.equal(pad.mapping,'standard');
  assert.equal(pad.buttons.length,17);
  assert.deepEqual(pad.buttons[0],{pressed:true,touched:true,value:1});
  assert.deepEqual(pad.buttons[7],{pressed:false,touched:false,value:0.4});
  assert.deepEqual(pad.axes,[1,-0.5,0,0]);
  assert.ok(Object.isFrozen(pad) && Object.isFrozen(pad.buttons) && Object.isFrozen(pad.axes));
  // Values are bounded; a repeated index, a far one, an unknown mapping and a non-pad are left out.
  assert.equal(update([
    {index:1,id:'b',mapping:'',buttons:[[1,7],'x'],axes:[9,NaN]},
    {index:1,id:'again',mapping:'',buttons:[],axes:[]},
    {index:40,id:'far',mapping:'',buttons:[],axes:[]},
    {index:2,id:'odd',mapping:'xinput',buttons:[],axes:[]},
    null
  ]),1);
  const [only] = target.navigator.getGamepads();
  assert.equal(only.id,'b');
  assert.deepEqual(only.buttons,[{pressed:true,touched:true,value:1},{pressed:false,touched:false,value:0}]);
  assert.deepEqual(only.axes,[1,0]);
  assert.equal(update('[]'),0);
  assert.deepEqual(target.navigator.getGamepads(),[]);
  assert.throws(()=>update('{}'),TypeError);
  assert.equal(update(Array.from({length:12},(_,index)=>({index,id:'p'+index,mapping:'standard',buttons:[],axes:[]}))),8);
});

test('a global that already reads gamepads keeps its own',()=>{
  const own = () => [];
  const target = {navigator:{getGamepads:own}};
  installDesktopGamepads(target);
  assert.equal(target.navigator.getGamepads,own);
});
