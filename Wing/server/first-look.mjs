// SPDX-License-Identifier: Apache-2.0
// Select craft advice, never rewrite a creator's words as system instructions.
// The design turn resolves meaning (including negation) and supplies the actual project-specific direction.
// Suppress straightforward exclusions only when selecting optional hints. The planner always sees the
// original brief, including contrast, negation and other languages.
const positiveCues = value =>
  value
    .split(/[。！？，、；\n,.!?;]|而是|但是|\b(?:but|instead)\b/i)
    .filter(clause => !/(?:不要|不用|不需要|避免|没有|不想要|禁止|\b(?:no|not|avoid|without|never)\b)/i.test(clause))
    .join(' ');
const has = (text, pattern) => pattern.test(text);
const roles = [
  ['threat', /敌人|怪物|首领|反派|敌方|威胁|(?:^|[^a-z])(?:enemy|enemies|monster|boss|foe)(?:[^a-z]|$)/i],
  ['lead', /主角|玩家|主人公|主控|(?:^|[^a-z])(?:hero|protagonist|player|avatar)(?:[^a-z]|$)/i],
  ['place', /建筑|地标|场景|房屋|大门|道具|宝物|载具|\b(?:building|landmark|prop|vehicle|pickup|environment)\b/i]
];

const rolesIn = text => roles.filter(([, pattern]) => has(text, pattern)).map(([role]) => role);
const roleNotes = {
  lead: 'For a lead, show a distinctive occupation or purpose on the side the player usually sees. Test identity without facial detail. Counterbalance the main gesture with a trailing or supporting form.',
  threat:
    'For a threat, make its intent readable before impact. Use the line of action, asymmetry and a clear opening to show direction and safe space. Separate active limbs from the body and keep the striking end unobstructed.',
  place:
    'For a prop, place or vehicle, show scale and function in its profile. Expose the usable face, entrance or moving part. Anchor it to its environment. Keep repeated small details subordinate.'
};

// Cues are conditional lenses for the artist. No preset changes the subject, genre, camera or control scheme.
function shotNotes(label, text) {
  const named = rolesIn(positiveCues(label));
  const selected = (named.length ? named : rolesIn(text)).slice(0, 2);
  const notes = selected.map(role => roleNotes[role]);
  if (has(text, /俯视|俯瞰|鸟瞰|等距|斜上方|\b(?:top[- ]down|isometric|overhead)\b/i))
    notes.push(
      'For a high view, design the crown, footprint and gaps between overlapping forms first. Keep the direction visible from above.'
    );
  else if (has(text, /横版|横向卷轴|侧视|\bside[- ](?:view|scroll\w*)\b/i))
    notes.push(
      'For side play, stage limbs and the leading edge in profile. Leave a readable gap between near and far limbs.'
    );
  else if (has(text, /背后|追尾|跟随视角|第三人称|\b(?:chase camera|third[- ]person|rear view)\b/i))
    notes.push(
      'For a following camera, put the identifying shape on the back or outer contour. Preserve the sightline to the next interaction.'
    );
  if (has(text, /奔|跑|跃|冲|翻滚|躲|扑|飞行|\b(?:run\w*|jump\w*|dash\w*|charg\w*|dodg\w*|fly\w*)\b/i))
    notes.push(
      'For motion, pick the most informative instant. Offset shoulders and hips or opposing masses, load the support side and lag loose forms. Show where weight goes next. Avoid a symmetric display pose unless requested.'
    );
  if (has(text, /手机|竖屏|触屏|移动端|\b(?:phone|mobile|touchscreen)\b/i))
    notes.push(
      'At phone size, keep one bold silhouette break and a broad value contrast. Spend detail on the visible contour before tiny decorations. Touch input alone says nothing about GPU speed.'
    );
  return notes;
}

// The planner chooses a design. Carry its decisions, not a list of aesthetic adjectives, into production.
const shotDesign = [
  'Art direction. Find a physical cause for the emotion and a trace of the subject’s life or environment. Contrast two different distributions of mass. Keep the one legible against the level at play size. Choose one dominant value group, one quiet countershape and one small accent. Specify which edge, material change or gap conveys each essential word of the brief. Avoid a generic accessory or an icon in place of the form.',
  'Spatial design. Project the chosen pose from the play camera and the worst ordinary turn. Locate the weight, the support and an opening between overlapping forms. Name one likely occlusion and how the geometry avoids it. Check depth as well as width. A side view alone can hide severe foreshortening.',
  'Motion design. Stage a readable change of weight, a brief decisive contact and a settling response. Choose timing from the action. State what plants and what continues moving. When stillness is intentional, preserve it.',
  'For each key 3D actor keep its art line under 360 characters. After the identifying features add 【取景】 with the view and silhouette to protect, 【动作】 with a pivot, contact and follow-through, and 【识别】 with one specific failure a player could see. Keep these on the same line. Use real nouns and observable outcomes.'
].join('\n');

/**
 * How the art of a request is directed: a new game (`intent`, its brief), an edit (`edit`), an edit that builds a
 * milestone of the plan (`step`), which brings pictures whatever words its card uses, or one asset (`asset`).
 */
export function firstLook({ label = '', intent = '', asset = false, edit = false, step = false, mode = '3d' } = {}) {
  const text = String(intent).slice(0, 6000);
  if (
    edit &&
    !step &&
    !/美术|风格|形象|造型|模型|人物|角色|场景|画面|动画|动作|视角|镜头|立绘|贴图|光照|配色|特效|画质|精修|主角|怪物|敌人|重做|视觉|\b(?:art|model\w*|character\w*|enemy|hero|camera|style|lighting|texture\w*|visual\w*|animation\w*|sprite\w*)\b/i.test(
      text
    )
  )
    return 'For a nonvisual edit leave the art untouched. For an art request, preserve existing bindings and check the changed object in play.';
  const head = step
    ? 'This milestone brings art of its own: what its card, design.md and its slots ask for, in the style the game has. Trace the live slot, the selected asset, the code fallback and the quality branch of what it changes first, and leave the rest of the art as it is.'
    : edit
      ? 'Only for a requested visual change, trace the live slot, selected asset, code fallback and quality branch first. Keep a reversible baseline and preserve established features outside the request.'
      : 'A short idea is enough. Infer missing art decisions in this turn. Do not ask the creator to write a prompt.';
  const advice = shotNotes(String(label).slice(0, 160), positiveCues(text));
  return [
    head,
    'Respect explicit details, omissions the creator requires, and the established style. Use the following cues only where consistent. Treat inferred choices as defaults.',
    'Direct one specific shot from the player’s likely camera. Identify the subject, the action a player should read, and the emotion. Translate each into a visible choice. Explore two distinct silhouettes internally and pick the stronger thumbnail.',
    'Choose three identifying features: a primary contour with deliberate proportions, a functional secondary shape with a clear attachment, and a selective material or value accent. Keep them readable as a small solid silhouette and in muted light. Let the story explain asymmetry, wear and color.',
    ...advice,
    ...(asset
      ? []
      : [
          'Resolve the main verb into what the player does, what changes in the world and the first visible response. Infer who or what carries that action even when no role was named. For an abstract game use the moving piece and its target. Do not add characters, combat or a camera change to satisfy a checklist.',
          ...(edit
            ? [
                'Keep the player’s original decision and its visible consequence. Name the existing visual cue that must survive the change.'
              ]
            : [
                'Producer and play designer: in ## 验收 write three short bullets starting with 【起手】, 【回应】 and 【余韵】. Use one concrete sequence from this game. Name the choice visible before input, what physically changes as the player acts, and the consequence that makes the next decision different. Include the observable rule or state behind each beat. When timing matters, show when to act and when to stop. At contact let both sides respond if the rules call for it. Keep the last result clear of the next target. Do not add a tutorial or a cutscene to stage them.',
                'Art director and technical artist: give those beats one shared visual motif. Protect its silhouette at phone size. Spend detail where the player actually looks. Move the support, contact and trailing forms at different times when the action calls for it. Choose what to simplify first without losing the cue.'
              ]),
          'Keep the defining object legible from the main view AND a common turn. Verify the silhouette still reads when the accent is hidden. Show the specific condition the creator described through form. A change of color alone cannot convey damage, load or speed.',
          mode === '3d'
            ? 'Plan the actual play shot before modeling. Stage the important subjects together. Keep contact, direction and the anticipation pose clear from the play camera, including on the lower detail tier.\n' +
              (edit
                ? 'Keep the original shot and its protected silhouette unless the requested change requires another.'
                : shotDesign)
            : 'Plan the playable frame before drawing. Check the silhouettes together at sprite size. Leave room for the action and controls. Preserve edge clarity between poses.\n' +
              'For procedural 2D art, count the busiest visible frame, including static Graphics, repeated motifs, strokes, text and effects. Sketch a few broad shapes first. Use straight-edged filled silhouettes, small facets and tapered polygons for complex outlines. Spend curves on the focal action. Avoid dense rounded strokes and nested circles on every tile, feather or crumb. Prefer a shared texture for intricate static scenery when assets are allowed. A draw-once vector layer still contributes geometry until flattened. Leave ample room below 65,536 triangles. WebGL2 can exhaust geometry preparation earlier. Verify the first frame, peak action and restart in play.'
        ]),
    asset
      ? 'Design only the named asset. Express movement in one physically supported pose. Check the dominant view, reverse and profile mentally before returning the recipe. Vary thickness along curves. Check rotated endpoints and surface depth so markings stay visible and limbs meet their sockets. Keep negative space around the action. Output only the required parts JSON.'
      : step
        ? 'Update the visual descriptions and slot prompts of what this milestone brings or changes. Check the same pose from the same camera.'
        : edit
          ? 'Update only affected visual descriptions and slot prompts. Check the same pose from the same camera. For a nonvisual edit leave the art untouched.'
          : 'In design.md under ## 美术, put the lead and key interaction first where present. For each, write a self-contained art prompt on one line as "- <slot id>：【主角】…" or "- <slot id>：【互动】…". Include play view and apparent size, action, three features, physical contacts and one thing to avoid. Mark inferred choices as editable. Use these prompts for the first playable shot and carry the visual description into the slot prompt in wing.game.json. Keep gameplay rules in the game design.'
  ].join('\n');
}
