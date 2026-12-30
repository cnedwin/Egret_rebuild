// SPDX-License-Identifier: Apache-2.0
// Turns one of the picture's effects on and off, and says on the page when this backend or build does not draw it.

/** `value` for `renderer.postProcess[field]`, with a switch and a note of what the renderer did with it. */
export function useEffect(lab, field, value) {
  const post = lab.renderer.postProcess;
  post.enabled = true;
  post.bloom = false;
  lab.onFrame(() => {
    const features = lab.renderer.info.features;
    if (post[field] === undefined) lab.note(field, 'off / 关');
    // Without this field the renderer does not know the effect at all, and leaves it out silently.
    else
      lab.note(field, features?.[field] === undefined ? 'not in this build / 当前构建没有' : String(features[field]));
  });
  return {
    on(on) {
      post[field] = on ? value : undefined;
    },
    /** The engine's atmosphere in the list of passes, or in its older place, fed with the camera every frame. */
    atmosphere(options, sun) {
      const { createAtmosphere3D } = lab.need('createAtmosphere3D');
      const atmosphere = createAtmosphere3D(options),
        travel = sun.map(value => -value);
      const pass = lab.has('postPassFromCustom3D')
        ? lab.need('postPassFromCustom3D').postPassFromCustom3D(atmosphere.post)
        : undefined;
      return {
        update: () => atmosphere.update(lab.camera, travel),
        on(on) {
          if (pass) post.passes = on ? [pass] : [];
          else post.custom = on ? atmosphere.post : undefined;
        }
      };
    }
  };
}
