// SPDX-License-Identifier: Apache-2.0
// lab.html?name=contact&time=2.56667 compares the same sleeve with &on=inset.
import { assembleActor } from './atelier/actor.mjs';
import { preparePortrait } from './atelier/prepare.mjs';
import { createContactStudy } from './atelier/contact-study.mjs';

export default {
  title: 'Hands and cuffs / 手势与袖缘',
  toggles: [
    { key: 'check', label: 'Check / 测量', on: true },
    { key: 'inset', label: 'Inset cuff / 袖缘内移' },
    { key: 'wide', label: 'Wide view / 全景' }
  ],
  async setup(lab) {
    const { world3d: W, scene } = lab;
    scene.background = [0.018, 0.031, 0.05];
    scene.addChild(W.createAmbientLight3D({ color: 0xfff9f1, intensity: 0.64 }));
    function light(color, intensity, position) {
      scene
        .addChild(W.createDirectionalLight3D({ color, intensity }))
        .setPosition(...position)
        .lookAt(0, 0, 0);
    }
    light(0xffe9d0, 2.2, [-0.7, 0.9, 1]);
    light(0xb9dafe, 1.6, [0.7, 0.4, -1]);
    const actor = await assembleActor(W, preparePortrait({ id: 2, shape: { height: 1.825 } }, 'play'));
    const study = createContactStudy(W, { actor, debug: true, loop: true });
    scene.addChild(study.object);
    const { check, cuff } = study;
    const { geometry } = cuff.mesh;
    const position = geometry.getAttribute('position'),
      start = cuff.vertex * 3,
      saved = position.data.slice(start, start + 3);
    let step,
      inset = false,
      tick = -1;
    function view() {
      const { eye, target } = study.cameras[step.action];
      if (lab.isOn('wide')) lab.look([-0.55, 1.33, 1.89], [0, 1.2, 0.15]);
      else lab.look(eye, target);
    }
    function read() {
      const shift = lab.isOn('inset') && step.action === 'tube' && step.frame === 17;
      if (shift !== inset) {
        position.data.set(shift ? cuff.restWrist : saved, start);
        position.touch();
        geometry.invalidateBounds();
        inset = shift;
      }
      lab.note('Clip / 动作', step.action + ' · ' + step.frame);
      if (!lab.isOn('check')) {
        lab.note('Worst / 最坏', 'Off / 已关闭');
        return;
      }
      check.sample(step);
      const rows = check
        .report()
        .filter(r => r.action === step.action && r.samples && (r.end === null || r.end > step.time));
      const row = rows.reduce((a, b) => (a.worst.margin <= b.worst.margin ? a : b));
      const mm = (1000 * row.worst.gap).toFixed(2);
      lab.note('Worst / 最坏', row.id + ' · ' + row.status + ' · ' + mm + ' mm @ ' + row.worst.frame);
    }
    lab.contactReport = check.report;
    lab.onToggle((key, on) => {
      if (key === 'wide') {
        if (step) view();
        return;
      }
      if (key === 'check') check.setEnabled(on);
      if (step) {
        if (key === 'inset') check.reset();
        read();
      }
    });
    lab.onFrame((dt, time) => {
      // One survey per 30 Hz pose, even on a settled capture or a redraw.
      const next = Math.floor(time * 30 + 1e-7);
      if (next === tick) return;
      tick = next;
      const previous = step?.action;
      step = study.pose();
      if (previous !== step.action) view();
      read();
    });
  }
};
