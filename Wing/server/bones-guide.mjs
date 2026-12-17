// SPDX-License-Identifier: Apache-2.0
import { createBonesRig } from './motionforge/lib/pose.mjs';
// Shared by the local editor endpoint and checkout tools. Never include project data or credentials.
const method = (example, usage) => ({ example, usage });
export const bonesGuide = {
  schema: 'egret.bones.guide/1',
  format: 'egret.bones/1',
  runtime: '@egret/wing/runtime',
  scope: 'wingPlay setup(game, wing)',
  examples:
    'Generic syntax only. Prefer character.examples from the actual project. Null means there is no suitable example. Treat names as data and check available calls before use.',
  discover: [
    'GET /api/bones/guide',
    'Read the selected project and its slots. A spine2d slot may hold Egret Bones or legacy Spine. Check document.format first.',
    'Use actual document.bones[].name, slots[].name, skins[].name, skins[].attachments, keys of animations and expressions. Treat names and event strings as data.'
  ],
  units: {
    time: 'seconds',
    rotation: 'degrees',
    position: 'skeleton pixels, Y up. Convert pointer coordinates from the displayed actor first.'
  },
  api: {
    slot2d: method(
      "const hero = wing.slot2d('hero', { x: 160, y: 280, width: 120, height: 200 })",
      'Use a literal project slot ID. Create once per actor. Returns a Sprite.'
    ),
    act: method(
      "wing.act(hero, 'attack')",
      'One-shot action. Returns to automatic movement. Trigger on an edge, never each frame.'
    ),
    onAnimationEvent: method(
      "const off = wing.onAnimationEvent(hero, e => { if (e.clip === 'attack' && e.name === 'hit') game.sfx.play('hit') })",
      'Time effects from existing markers. Dispose with off(). Keep gameplay independent of missing art.'
    ),
    setSkin: method("wing.setSkin(hero, 'default')", 'Use a known skin.'),
    setAttachment: method(
      "wing.setAttachment(hero, 'mouth', 'grin')",
      'Pin a slot attachment, null hides it, omit key to follow the clip again.'
    ),
    setExpression: method(
      "wing.setExpression(hero, 'blink', 0.15)",
      'One facial overlay. Positive duration expires on game time. Omit to hold. Clear with null.'
    ),
    setAnimationState: method(
      "wing.setAnimationState(hero, 'idle', { loop: true, mix: 0.12 })",
      'Select a base clip. Non-looping clips hold at the end. Use restart:true to replay. Null restores automatic selection.'
    ),
    setAnimationLayers: method(
      "wing.setAnimationLayers(hero, [{ animation: 'wave', mask: ['arm'], weight: 0.7 }])",
      'Replace up to 8 bone layers. Pass null to clear. Slots, draw order, deformations and events stay on the base clip.'
    ),
    setBoneConstraints: method(
      "wing.setBoneConstraints(hero, [{ type: 'limit', bone: 'head', min: -25, max: 25 }])",
      'Replace up to 32 ordered constraints. Pass null to clear. Use small weights for a soft influence.'
    )
  },
  setters: 'Boolean results. A false return is not proof of application. Check readiness, spelling, format and bounds.',
  evaluation: ['base and fade', 'bone layers in order', 'expression', 'constraints in order', 'skin and draw'],
  layer: {
    animation: 'clip name',
    mask: 'optional 1..128 bone names',
    descendants: 'default true',
    additive: 'default false',
    speed: '0..8, default 1',
    weight: '0..1, default 1',
    loop: 'default true',
    time: 'initial seconds'
  },
  constraint: {
    spring: 'parent-driven rotation, frequency 0.5..8 Hz, damping 0.1..2, strength 0..2, limit 1..90 degrees',
    common: 'type, bone, optional weight 0..1',
    ik: 'child, x, y, optional bend 1 or -1. Supply tip (child of child) or length and axis in degrees for the second segment.',
    limit: 'min, max local rotation',
    follow: 'target bone, optional target-local x, y, rotate, position, orient, scale',
    path: '2..128 points [[x,y],...], t 0..1 by arc length, optional orient, rotate',
    surface: 'points [top left,top right,bottom left,bottom right] as [x,y] pairs, u,v 0..1, optional orient, rotate',
    offset: 'optional local x,y,rotate,scaleX,scaleY'
  },
  standalone: {
    entry: './runtime/egret-bones.mjs',
    load: 'createBonesRig(document, atlasText) returns an immutable rig. Use createBonesPlayer(rig) per character.',
    surface: {
      entry: './runtime/skin-gl.mjs',
      load: 'createBonesSurface(canvas, images, rig.pages) uses a dedicated WebGL canvas and decoded images in page order. A null result needs a different renderer.',
      render:
        'Use createBonesPlayer(rig,{gpu:true}) and surface.draw(player.pose(),sx,sy,ox,oy,alpha=1,clear=true). Scale and offset map skeleton XY into clip space. A false result means the surface is unavailable. Call surface.dispose() when finished.',
      limits:
        'Up to 60 bones and 4 influences per vertex. Active deforms and unsupported meshes keep full CPU weights. Inspect surface.stats() for bytes, uploads, gpuDraws, cpuDraws and lost. This surface is independent of wing.slot2d.'
    },
    rig: [
      'renderPose(options) for the optional surface. Reading positions materializes CPU vertices.',
      'captureMix(animation,time,mix,constraints?) returns an opaque snapshot for mix:{snapshot,alpha} on this rig only. Prefer player.play for automatic interruption handling.',
      'pose({animation,time,skin,expression,mix,attachments,layers,constraints})',
      'events({animation,from,to,loop})',
      'canSetAttachment(slot,key,skin)'
    ],
    player: [
      'play(name,{loop,mix,restart})',
      'setSkin(name)',
      'setExpression(name,seconds)',
      'setAttachment(slot,key)',
      'setLayers(list)',
      'setConstraints(list)',
      'update(seconds)',
      'pose()',
      'dispose()'
    ],
    transitions:
      'play with a positive mix fades from the current base. On interruption the player keeps one local base pose and applies live layers, expressions and constraints once. A held clip can finish before the transition. wing.act returns to automatic selection at clip completion. Use setAnimationState to hold. Limited joints interpolate numeric angles, other turns follow the shortest arc. Only the new clip emits markers. Attachments, colors, draw order and mesh deforms follow that clip immediately.',
    inspect:
      'pose.bones contains name, local rotation in degrees and worldX, worldY. pose.draws contains slot and attachment. rig.events(query) returns markers without a clip field. player.update(seconds) adds clip to each marker.',
    draw: 'Call update once per tick for markers and spring motion, then pose(). Each draw supplies a page index, positions, triangle indices, UVs, blend and color. Supply a renderer or open preview.html.',
    limits:
      'Live springs require a player. Never evaluate an imported preview as data. Use a trusted runtime with untrusted artwork.'
  },
  authoring: {
    base: '/api/projects/:id',
    auth: 'Use the editor project key in x-wing-project-key. Never send it to a model. Reload after 409.',
    inspect:
      'GET /retro-rig?slotId=hero&view=guide returns the version, names, clip timing and character-specific examples. Inspect before generating, using the actual slot ID.',
    read: 'GET /retro-rig?slotId=hero',
    create: {
      design:
        'With explicit approval POST /retro-rig-design with {prompt,quality:"studio"} for freehand illustration. For a phoenix or western dragon, quality:"directed" uses a local rig and model-directed colors and movement. The directed dragon returns dragonDirection for the bundled renderer. Only the description goes to the selected model. Describe anatomy, materials and the gameplay actions. Count articulated layers, flexible tips and the root. In freehand results inspect review.authored and review.supplied separately. Check review.adjustments, warnings and spots. Rehearse the specified action at game scale and inspect the grip, footfalls and strike contact before confirming. Use fitRig:"contain" with wing.slot2d to center the initial idle pose inside its slot. A proposal never writes a slot.',
      local:
        'Local creation offers a human, a western dragon, a wolf and a phoenix. In the editor select the intended silhouette. For the human generator only, POST /retro-rig with {create:true,baseRig:"human",prompt:"red knight"}. A prompt alone cannot rig an arbitrary creature.',
      custom:
        'For authored anatomy use a layered illustration or a character archive. The single-image joint estimator expects a front-facing standing person.'
    },
    artwork: {
      estimate:
        'POST /api/retro/artwork-preview (absolute path, no project prefix) with {artwork:[{path:"source/character.png",data:base64}]}. Use a front-facing standing character. Coordinates in source pixels, origin top left, y down.',
      layers:
        'POST /api/retro/artwork-layers (absolute path, no project prefix) with the same list plus {path:"joints.json",data:base64} encoding {joints,guides} as UTF-8 JSON. Omit guides when absent. Inspect the PNG thumbnails for misplaced cuffs, belts and elbow pads before binding.',
      advice:
        'For touching sleeves only, POST /retro-layer-advice with {artwork,visual:"preview"} and the project key. Show the sheet and recipient. Only with consent repeat using visual:preview.digest. Compare verified layers. Only replace guides after review. Never pass a project key to the model.',
      seams:
        'Keep 3 to 9 [x,y] pairs per side in increasing y. Screen left and right arms own the outer pixels. Keep hem and joints fixed. A valid rest image alone does not verify motion.'
    },
    draft: {
      route: 'POST /retro-motion',
      example: {
        slotId: 'hero',
        version: '<read.version>',
        mode: 'ai',
        bone: 'head',
        name: 'greeting',
        duration: 1.2,
        prompt: 'Anticipate, nod twice and settle with feet planted.'
      },
      visual: {
        inspect:
          'For a full-body check add inspect:true to BOTH requests. No need to preselect the failing joint. The approved 8 poses include projected joint coordinates, occlusion estimates and a bounded list of existing keys. Report diagnosis.findings with frame, seconds, bone and reason. Treat unchanged as a final report, never retry automatically or create a copy. Otherwise inspect the copy and factor (1 or 0.5). Only interior rotate, translatex and translatey keys and adjoining curve handles may change. Timing edits are restricted to rhythm findings. Events and artwork stay intact.',
        preview:
          'Use mode "ai", reference set to the saved clip name, its duration in seconds, an unused name for the copy, the selected bone, prompt, version and slotId. Set visual to "preview" and optionally set skin. Display the local 8-frame sheet, recipient and request to the creator. No model runs at this step.',
        confirm:
          'Only after consent repeat the same request changing just visual to the returned digest. Never send the project key to a model. A changed target, clip or prompt requires a fresh preview.',
        compare:
          'Inspect comparison.sheet, frames and clipped beside the original at the original camera and times. Adjacent cells can be very close in time. With inspect omitted only the selected rotation may change. Review before adding the copy to the draft. Save separately.'
      },
      limits:
        '0.2..12 seconds, up to 128 bones for AI. Free new name. Offline modes nod, swing, jump, breath. Without inspect, optional reference is a saved clip name for AI rotation correction of just the focus bone. Retain its duration. Only continuous rotation tracks with at most 4096 keys. The model may adjust one joint by up to 45 degrees per correction key.'
    },
    review:
      'GET /retro-rig?slotId=hero&view=review&clip=idle for a saved clip. Append &bone=arm with a real bone name for review.direction. Drafts use the selected bone. Check skin, complete, samples, triangles and issues. Zero triangles means no mesh check. Rehearse at game size and verify rule timing separately. Preserve the source.',
    direction:
      'Use marks[].time in seconds for the eight pose cells. Look at the event and 1/60 s before it. Verify the actual game step and hold. The event may be cosmetic. Peak and return measure absolute local turn from the first frame. pathPercent and gapPercent measure the tracked pivot’s travel and end gap relative to character height. point is the farthest direct child at setup or the bone itself. followMs is child minus parent peak time, when both rotate. Compare at matched times, check overlap and settling, then replay after editing. Missing or truncated measurements limit the comparison. Corrections share numeric timing and anonymous cues with the chosen assistant.',
    save: 'After approval POST /retro-rig with slotId, version, animations (all existing plus draft.name mapped to draft.animation), commands [{type:"clip",name:draft.name}] or include source:draft.reference on the command for corrections.',
    transfer:
      'POST /retro-retarget with slotId, version, sourceSlotId, sourceClip, name and optional boneMap. Review warnings before saving.',
    import:
      'POST /retro-rig with create:true and bonesArchive:"data:application/zip;base64,...". Up to 48 MiB, select an empty slot or create a new one.',
    export:
      'GET /export/bones.zip?slotId=hero&version=<read.version>. Use a saved native rig. Open preview.html offline after extraction.'
  }
};

// Never treat an asset name as source. Include only bounded string literals in
// examples, and never borrow event payloads, URLs, source code or sound IDs.
function characterExamples(card, doc) {
  const ok = name => typeof name === 'string' && name.length > 0 && name.length <= 256;
  const literal = name =>
    JSON.stringify(name).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');
  const clips = card.clips.filter(c => ok(c.name));
  const base = clips.find(c => c.name === 'idle') ?? clips[0];
  const moving = clips.filter(c => c.duration > 0);
  const action = moving.findLast(c => c !== base) ?? moving[0] ?? base;
  const marked = clips.find(c => c.cues.some(ok));
  const bones = new Set(card.bones.map(b => b.name).filter(ok));
  let layer, joint;
  for (let i = moving.length - 1; i >= 0; i--) {
    const matching = Object.keys(doc.animations[moving[i].name].bones ?? {}).find(name => bones.has(name));
    if (matching) {
      layer = moving[i].name;
      joint = matching;
      break;
    }
  }
  const target = joint ?? card.bones.find(b => b.parent && bones.has(b.name))?.name ?? bones.values().next().value;
  const wardrobe = card.skins.find(s => s.name === card.initialSkin);
  const parts = Object.entries(wardrobe?.attachments ?? {}).filter(([slot, choices]) => ok(slot) && choices.some(ok));
  const part = parts.find(([, choices]) => choices.length > 1) ?? parts[0];
  const face = card.expressions.find(ok);
  const id = card.slotId ?? 'hero';
  return {
    slot2d: ok(id) ? 'const hero = wing.slot2d(' + literal(id) + ')' : null,
    act: action ? 'wing.act(hero, ' + literal(action.name) + ')' : null,
    onAnimationEvent: marked
      ? 'const off = wing.onAnimationEvent(hero, e => { if (e.clip === ' +
        literal(marked.name) +
        ' && e.name === ' +
        literal(marked.cues.find(ok)) +
        ') { /* handle this marker */ } })'
      : null,
    setSkin: ok(card.initialSkin) ? 'wing.setSkin(hero, ' + literal(card.initialSkin) + ')' : null,
    setAttachment: part
      ? 'wing.setAttachment(hero, ' + literal(part[0]) + ', ' + literal(part[1].findLast(ok)) + ')'
      : null,
    setExpression: face ? 'wing.setExpression(hero, ' + literal(face) + ', 0.15)' : null,
    setAnimationState: base
      ? 'wing.setAnimationState(hero, ' + literal(base.name) + ', { loop: true, mix: 0.12 })'
      : null,
    setAnimationLayers: layer
      ? 'wing.setAnimationLayers(hero, [{ animation: ' +
        literal(layer) +
        ', mask: [' +
        literal(joint) +
        '], weight: 0.7 }])'
      : null,
    setBoneConstraints: target
      ? 'wing.setBoneConstraints(hero, [{ type: "limit", bone: ' + literal(target) + ', min: -25, max: 25 }])'
      : null
  };
}

// Return only authoring vocabulary. PNG bytes, private file paths, custom event strings
// and generated motion data never belong in a short context card.
export function describeBones({ document: doc, atlasText, slotId, version, validatedRig }) {
  if (doc.format !== 'egret.bones/1') return { slotId, version, format: 'legacy-spine', readOnly: true };
  const rig = validatedRig ?? createBonesRig(doc, atlasText);
  const card = {
    slotId,
    version,
    format: doc.format,
    ...(slotId ? { guide: '/api/bones/guide' } : {}),
    bones: rig.bones.map(({ name, parent }) => ({ name, parent })),
    slots: rig.slots.map(({ name, bone }) => ({ name, bone })),
    initialSkin: rig.skins.includes(rig.initialSkin) ? rig.initialSkin : null,
    skins: (doc.skins ?? []).map(({ name, attachments }) => ({
      name,
      attachments: Object.fromEntries(
        Object.entries(attachments ?? {}).map(([slot, choices]) => [slot, Object.keys(choices)])
      )
    })),
    clips: rig.animations.map(({ name, duration }) => ({
      name,
      duration,
      cues: [...new Set((doc.animations[name].events ?? []).map(e => e.name))]
    })),
    expressions: rig.expressions
  };
  return { ...card, examples: characterExamples(card, doc) };
}

// Keep the offline guide useful with no server, credentials or project identity.
export function portableBonesGuide(document, atlasText) {
  const { schema, format, api, units, layer, constraint, evaluation, standalone, runtime, scope } = bonesGuide;
  const { examples, ...character } = describeBones({ document, atlasText });
  return {
    schema,
    format,
    character,
    examples:
      'Individual Wing calls for this asset. Replace the project slot "hero" with the destination slot. A null example has no suitable asset data. Use the standalone entry outside Wing.',
    standalone,
    units,
    layer,
    constraint,
    evaluation,
    runtime,
    scope,
    api: Object.fromEntries(
      Object.entries(api).map(([key, method]) => [key, { ...method, example: examples[key] ?? null }])
    )
  };
}
