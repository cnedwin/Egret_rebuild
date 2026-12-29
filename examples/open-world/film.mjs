// SPDX-License-Identifier: Apache-2.0
// A film of fifteen seconds played from one JSON document: cuts, a push in, a handheld close-up, depth of field, two
// people who walk, give and nod, faces that speak and blink, a subtitle track, sparks, and events the page counts.
// Drag the slider: any moment looks exactly as it does when the film plays up to it.
import { createPerson } from './film/cast.mjs';
import { LINES, segmentsOf } from './film/lines.mjs';
import { synthesize } from './film/speech.mjs';

const ENGLISH = {
  arrived: 'You are here at last.',
  rain: 'It rained all night on the road.',
  inside: 'Come in, the lamp is still lit.'
};

export default {
  title: 'Film / 过场、表情和口型',
  toggles: [
    { key: 'film', label: 'Film / 过场', on: true },
    { key: 'face', label: 'Faces / 表情', on: true },
    { key: 'lips', label: 'Lips / 口型', on: true },
    { key: 'lens', label: 'Depth of field / 景深', on: true },
    { key: 'shake', label: 'Handheld / 手持晃动', on: true },
    { key: 'sound', label: 'Sound / 声音', on: false }
  ],
  async setup(lab) {
    const { kit, scene, camera, renderer, world3d: W } = lab;
    const { createCutscenePlayer3D, createFacePlayer3D, createParticleEffect3D, parseCutscene3D } = lab.need(
      'createCutscenePlayer3D',
      'createFacePlayer3D',
      'createParticleEffect3D',
      'parseCutscene3D'
    );
    const text = await (await fetch(new URL('./film/film.json', import.meta.url))).json();

    const evening = [0.35, 0.3, 0.75];
    renderer.exposure = 0.62;
    Object.assign(renderer.postProcess, { enabled: true, msaa: true, fxaa: false });
    kit.addSky({ sun: evening, intensity: 0.45 });
    kit.addGround({ size: 200, color: 0x6f6757, tile: 3, segments: 60 });
    kit.addSun({ direction: evening, color: 0xffc58e, intensity: 2.6, distance: 60 });
    for (const [x, z, turn] of [
      [16, 1, -Math.PI / 2],
      [19, 14, -Math.PI / 2],
      [-17, -1, Math.PI / 2]
    ]) {
      const house = kit.addHouse({ floors: 2, bays: 4, depth: 3, color: 0xa89478 });
      house.setPosition(x, 0, z);
      house.setRotation(0, turn, 0);
    }
    [-15, -5, 6, 17].forEach((x, i) => {
      const house = kit.addHouse({
        floors: 2 + (i % 2),
        bays: 4,
        depth: 3,
        color: [0xb9a88c, 0xa5988a, 0xc2b7a0, 0x9c7f69][i]
      });
      house.setPosition(x, 0, -13 - (i % 3) * 2);
    });
    kit.addTrees({ count: 26, inner: 26, outer: 60, height: 7 });

    const keeper = createPerson(lab, 'keeper', {
      place: [0.62, 0, 0],
      turn: -Math.PI / 2,
      phase: 0.4,
      coat: 0x5b2f2a,
      shawl: 0x8a7a5e,
      skin: 0xd3a184,
      hair: 0x24170f,
      look: { eyes: 1.08, nose: 0.85, chin: 0.85, brow: 0.7, browThick: 0.8 }
    });
    const messenger = createPerson(lab, 'messenger', {
      place: [-0.6, 0, 0],
      turn: Math.PI / 2,
      phase: 2.1,
      coat: 0x33424f,
      shawl: 0x5d3b2c,
      skin: 0xb98464,
      hair: 0x15110f,
      look: {
        shortHair: true,
        width: 1.04,
        jaw: 0.12,
        nose: 1.12,
        brow: 1.5,
        chin: 1.25,
        browThick: 1.5,
        eyes: 0.92,
        lipColor: [0.72, 0.42, 0.38],
        iris: [0.1, 0.13, 0.12]
      }
    });

    // A lamp on a post beside them, and the letter that changes hands.
    const metal = W.createStandardMaterial3D({ color: 0x1d1c1b, roughness: 0.5, metallic: 0.6 }),
      add = (parent, geometry, material, x, y, z) => {
        const mesh = new W.Mesh3D(geometry, material);
        mesh.setPosition(x, y, z);
        mesh.castShadow = true;
        parent.addChild(mesh);
        return mesh;
      },
      post = new W.Object3D();
    post.setPosition(0.75, 0, -1.1);
    scene.addChild(post);
    add(post, W.createCylinderGeometry3D({ radiusTop: 0.035, radiusBottom: 0.05, height: 2.3 }), metal, 0, 1.15, 0);
    add(post, W.createBoxGeometry3D({ width: 0.55, height: 0.04, depth: 0.04 }), metal, -0.24, 2.28, 0);
    add(post, W.createCylinderGeometry3D({ radiusTop: 0.02, radiusBottom: 0.13, height: 0.09 }), metal, -0.46, 2.2, 0);
    add(post, W.createCylinderGeometry3D({ radiusTop: 0.09, radiusBottom: 0.09, height: 0.02 }), metal, -0.46, 1.92, 0);
    const flame = new W.Object3D();
    flame.name = 'flame';
    flame.setPosition(-0.46, 2.04, 0);
    flame.visible = false;
    post.addChild(flame);
    add(
      flame,
      W.createSphereGeometry3D({ radius: 0.075 }),
      W.createStandardMaterial3D({ color: 0, emissive: 0xffb45e, emissiveIntensity: 7 }),
      0,
      0,
      0
    ).castShadow = false;
    flame.addChild(W.createPointLight3D({ color: 0xffa04a, intensity: 5, range: 9 }));
    const letter = add(
      scene,
      W.createBoxGeometry3D({ width: 0.15, height: 0.1, depth: 0.006 }),
      W.createStandardMaterial3D({ color: 0xe8dcc0, roughness: 0.9 }),
      0,
      1.2,
      0
    );
    letter.name = 'letter';
    letter.visible = false;
    const sparks = W.createParticleEmitter3D({
      capacity: 160,
      rate: 120,
      duration: 0.7,
      lifetime: [0.5, 1.2],
      speed: [0.3, 1.1],
      direction: [0, 1, 0],
      spread: 1.1,
      gravity: [0, -0.9, 0],
      startSize: 0.022,
      endSize: 0.004,
      startColor: 0xffd27a,
      endColor: 0xff5a1e,
      startOpacity: 1,
      endOpacity: 0,
      radius: 0.05,
      shape: 'sphere',
      blending: 'additive',
      seed: 9
    });
    sparks.setPosition(0.29, 2.05, -1.1);
    scene.addChild(sparks);

    // The game's own view, which the film borrows and gives back.
    lab.look([3.2, 2.2, 5.4], [0, 1.2, 0]);
    camera.fov = 45;
    camera.near = 0.05;

    const faces = {
      keeper: createFacePlayer3D(keeper.root, { idle: { seed: 11 } }),
      messenger: createFacePlayer3D(messenger.root, { idle: { seed: 23 } })
    };
    const effects = { sparks: createParticleEffect3D(sparks) },
      page = lab.canvas.ownerDocument ? controls() : undefined,
      sound = createVoices(lab);
    let player,
      heard = [];

    const make = () => {
      const tracks = text.tracks
        .filter(track => track.type !== 'face' || (track.layer === 'mouth' ? lab.isOn('lips') : lab.isOn('face')))
        .map(track =>
          track.type === 'camera' && !lab.isOn('shake')
            ? { ...track, shots: track.shots.map(({ shake: _, ...shot }) => shot) }
            : track
        );
      return createCutscenePlayer3D(parseCutscene3D({ ...text, tracks }), {
        camera,
        ...(lab.isOn('lens') ? { lens: renderer.postProcess } : {}),
        screenHeight: lab.canvas.height,
        root: scene,
        objects: { keeperHead: keeper.figure.bones.head, messengerHead: messenger.figure.bones.head },
        actors: { keeper, messenger },
        faces,
        effects,
        sound,
        onSubtitle: line => page?.say(line),
        onEvent: event => {
          heard.push(event.name + (event.caughtUp ? ' (caught up)' : ''));
          lab.note('events / 事件', heard.join(', '));
        },
        onEnd: () => page?.show(player)
      });
    };
    const begin = (time, playing) => {
      if (player && player.state !== 'ready') player.stop();
      heard = [];
      const rate = player?.rate ?? 1;
      player = make();
      player.rate = rate;
      if (time > 0) player.seek(time);
      if (playing) player.play();
      page?.show(player);
    };

    lab.onToggle((key, on) => {
      if (key === 'sound') return sound.turn(on, player);
      if (!player || (key === 'film' && on)) {
        if (player || key === 'shake') begin(0, lab.isOn('film'));
        return;
      }
      if (key === 'film') player.stop();
      else if (lab.isOn('film')) begin(player.time, player.state === 'playing');
    });
    let clock = 0,
      spent = 0,
      frames = 0;
    lab.onFrame(dt => {
      clock += dt;
      // The game runs on by itself wherever no film is playing.
      if (player.state === 'ended' || player.state === 'ready') {
        for (const person of [keeper, messenger]) person.stand(clock);
        for (const face of Object.values(faces)) face.update(dt);
      }
      const start = performance.now();
      player.update(dt);
      spent += performance.now() - start;
      frames++;
      page?.show(player);
    });
    page?.connect(() => player);
    /** For scripts: the player of the moment, and the mean milliseconds of its update since the last call. */
    lab.film = {
      get player() {
        return player;
      },
      cost() {
        const mean = spent / Math.max(1, frames);
        spent = frames = 0;
        return mean;
      }
    };
  }
};

/** The slider, the buttons and the subtitle, over the picture. */
function controls() {
  const make = (tag, properties, ...children) => {
    const element = Object.assign(document.createElement(tag), properties);
    element.append(...children);
    return element;
  };
  document.head.append(
    make('style', {
      textContent: `
#film-line { position: fixed; inset: auto 0 9%; text-align: center; font-size: clamp(18px, 3.4vh, 40px); line-height: 1.35; pointer-events: none; text-shadow: 0 0 6px #000, 0 1px 3px #000; }
#film-line small { display: block; font-size: .62em; opacity: .85; }
#film-bar { position: fixed; inset: auto 0 0; display: flex; gap: .6rem; align-items: center; padding: .5rem .8rem; background: #12151dcc; }
#film-bar input { flex: 1; min-width: 4rem; accent-color: #b7e26e; }
#film-bar output { font-variant-numeric: tabular-nums; min-width: 6.5rem; }
#film-bar button { min-width: 2.75rem; min-height: 2.2rem; }
#film-bar select { font: inherit; background: #252b3d; color: inherit; border: 1px solid #68768d; border-radius: .25rem; min-height: 2.2rem; }`
    })
  );
  const line = make('div', { id: 'film-line', lang: 'zh-CN' }),
    play = make('button', { type: 'button', textContent: 'Play / 播放' }),
    slider = make('input', { type: 'range', min: 0, max: 15.5, step: 0.01, value: 0 }),
    time = make('output', {}),
    rate = make('select', {}, ...[0.25, 0.5, 1, 2].map(value => make('option', { value, textContent: value + '×' }))),
    skip = make('button', { type: 'button', textContent: 'Skip / 跳过' }),
    bar = make('div', { id: 'film-bar' }, play, slider, time, rate, skip);
  slider.setAttribute('aria-label', 'Time / 时间');
  rate.setAttribute('aria-label', 'Speed / 速度');
  rate.value = '1';
  bar.hidden = new URLSearchParams(location.search).get('hud') === '0';
  if (bar.hidden) bar.style.display = 'none';
  document.body.append(line, bar);
  let label = '';
  return {
    say(cue) {
      line.replaceChildren(
        ...(cue ? [cue.text, make('small', { lang: 'en', textContent: ENGLISH[cue.id] ?? '' })] : [])
      );
    },
    show(player) {
      if (document.activeElement !== slider || player.state === 'playing') slider.value = player.time;
      const next = `${player.time.toFixed(2)} / ${player.duration.toFixed(1)} s`;
      if (next !== label) time.textContent = label = next;
      play.textContent = player.state === 'playing' ? 'Pause / 暂停' : 'Play / 播放';
      skip.disabled = player.state === 'ended' || player.state === 'ready';
    },
    connect(current) {
      play.onclick = () => (current().state === 'playing' ? current().pause() : current().play());
      slider.oninput = () => current().seek(Number(slider.value));
      rate.onchange = () => (current().rate = Number(rate.value));
      skip.onclick = () => current().skip();
    }
  };
}

/** The spoken lines, made in code when sound is first turned on; off to begin with. */
function createVoices(lab) {
  let context;
  const buffers = {},
    playing = new Map();
  const port = {
    turn(on, player) {
      if (!on) {
        for (const cue of [...playing.keys()]) port.stop(cue);
        context?.close();
        context = undefined;
        return;
      }
      context = new AudioContext();
      for (const [name, line] of Object.entries(LINES)) {
        const samples = synthesize(segmentsOf(line), { pitch: line.pitch, noise: 0 });
        buffers[name] = context.createBuffer(1, samples.length, 16000);
        buffers[name].copyToChannel(samples, 0);
      }
      // The film starts its sounds again from where they should be.
      if (player?.state === 'playing') player.pause().play();
    },
    start(cue, from, rate) {
      if (!context || rate === 0) return;
      const source = context.createBufferSource(),
        gain = context.createGain();
      gain.gain.value = 0.25 * (cue.volume ?? 1);
      source.buffer = buffers[cue.sound];
      source.playbackRate.value = rate;
      source.connect(gain).connect(context.destination);
      source.start(0, from);
      playing.set(cue, source);
    },
    stop(cue) {
      playing.get(cue)?.stop();
      playing.delete(cue);
    }
  };
  void lab;
  return port;
}
