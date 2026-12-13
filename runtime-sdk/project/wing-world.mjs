// SPDX-License-Identifier: Apache-2.0
import {createPostProcessSettings3D, createPortableWorld3D} from '@egret/native-world3d';
import {createNativeWorldPageRegistry} from '@egret/native-world-pages';
import {Attribute3D, Geometry3D, Mesh3D, VolumetricFog3D, Water3D} from '@egret/engine/world3d';

import {wingWorldOptions} from './wing-profile.mjs';
import {createWingPalette} from './wing-palette.mjs';
import {createWingTextures} from './wing-textures.mjs';

function postSettings(renderer) {
  const p = renderer.postProcess;
  const {brightness, contrast, saturation, vignette} = p;
  const effects = p.enabled ? {
    brightness, contrast, saturation, vignette, fxaa: p.fxaa,
    ...(p.bloom && {bloom: {
      threshold: p.bloomThreshold, knee: p.bloomKnee, intensity: p.bloomIntensity,
      levels: Math.min(6,p.bloomLevels)
    }}),
    ...(p.ssao && {ssao: {radius: p.ssaoRadius, intensity: p.ssaoIntensity, bias: p.ssaoBias}})
  } : {};
  return {exposure: renderer.exposure, ...effects};
}

// Work with borrowed authoring resources only for the duration of synchronous
// encoding. Game updates, restarts, retained geometry replay and failed frames
// never observe a rewritten shader, shadow setting or animation source.
function borrowed(callback) {
  const changes = [];
  const set = (item,key,value) => {
    if (item[key] === value) return;
    changes.push([item,key,item[key]]);
    item[key] = value;
  };
  try { return callback(set); }
  finally {
    for (let i = changes.length-1; i >= 0; i--) {
      const [item,key,value] = changes[i];
      item[key] = value;
    }
  }
}

// Native triangle packets require indices and normals. Keep the geometry ID
// stable between frames, sharing authored buffers except for per-mesh morphs.
function geometryAdapter(report) {
  const cache = new WeakMap(), colors = new WeakMap();
  function colorAttribute(source) {
    const attr = source.getAttribute('color');
    if (!attr) return;
    const old = colors.get(attr);
    if (old?.version === attr.version) return old.result;
    let result = attr;
    if (attr.data.some(n => n > 1 || n < 0)) {
      report('normalized-vertex-color');
      const scale = attr.normalized && attr.data instanceof Uint8Array ? 255 :
        attr.normalized && attr.data instanceof Uint16Array ? 65535 : 1;
      result = new Attribute3D(Float32Array.from(attr.data,n => Math.min(1,Math.max(0,n/scale))),attr.itemSize);
    }
    colors.set(attr,{version:attr.version,result});
    return result;
  }
  return mesh => {
    const source = mesh.geometry;
    if (source.topology !== 'triangles' || !source.vertexCount || source.isDisposed) return source;
    const targets = source.morphTargets;
    const missing = !source.getAttribute('normal');
    const color = colorAttribute(source);
    if (source.index && !missing && !targets.length && color === source.getAttribute('color')) return source;
    const owner = targets.length ? mesh : source;
    let item = cache.get(owner);
    if (!item || item.source !== source || item.layout !== source.layoutVersion) {
      const geometry = new Geometry3D();
      for (const [name,attr] of source.attributes) {
        if (targets.some(t=>t[name] && (name === 'position' || name === 'normal'))) {
          geometry.setAttribute(name,new Attribute3D(new Float32Array(attr.data.length),attr.itemSize));
        } else geometry.setAttribute(name,attr);
      }
      if (source.index) geometry.setIndex(source.index.data);
      else {
        const indices = source.vertexCount > 65535 ? new Uint32Array(source.vertexCount) : new Uint16Array(source.vertexCount);
        for (let i=0; i<indices.length; i++) indices[i]=i;
        geometry.setIndex(indices);
      }
      for (const group of source.groups) geometry.addGroup(group.start,group.count,group.materialIndex);
      cache.set(owner,item={source,geometry,layout:source.layoutVersion});
    }
    const {geometry} = item;
    if (color && geometry.getAttribute('color') !== color) geometry.setAttribute('color',color);
    const position = source.getAttribute('position');
    if (targets.length) {
      for (const key of ['position','normal']) {
        const attr = geometry.getAttribute(key), base = source.getAttribute(key);
        if (!base || attr === base) continue;
        attr.data.set(base.data);
        for (let i=0; i<targets.length; i++) {
          const delta = targets[i][key], weight = mesh.morphWeights[i];
          if (weight && delta) for (let j=0; j<delta.length; j++) attr.data[j] += weight * delta[j];
        }
        attr.touch();
      }
    }
    if (targets.length || item.position !== position.version) {
      geometry.invalidateBounds();
      if (missing) geometry.computeNormals();
      item.position = position.version;
    }
    return geometry;
  };
}

function visitMaterials(scene, set, visit) {
  scene.traverse(node=>{
    if (!(node instanceof Mesh3D)) return;
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      // Data maps are sampled without the base color transfer curve.
      for (const key of ['normalMap','metallicRoughnessMap','occlusionMap']) {
        if (material[key]) set(material[key],'colorSpace','linear');
      }
      visit?.(node,material);
    }
  });
}

/** A Play3D surface submits scene resources on the same player tick as the HUD. */
export function wingWorld(services, width, height, report, hooks) {
  const pages = createNativeWorldPageRegistry({signal:services.signal, lastSlot:95});
  let view, fitEye, quality = 'high';
  const palette = createWingPalette();
  const textures = createWingTextures(report);
  const geometry = geometryAdapter(report), hidden = new WeakMap(), shaderKeys = new Set();
  const renderer = {
    shadowsEnabled:true, exposure:1, toneMapping:'aces', postProcess:createPostProcessSettings3D(),
    renderReflectionPass(scene, camera, pass) {
      if (scene !== view?.scene) throw Error('Expected the active Wing world for reflection');
      hidden.set(pass.target, pass.hidden);
      return true;
    }
  };
  const app = {
    renderer, engine:services.engine,
    get quality() { return quality; },
    setQuality(value) {
      if (!['low','medium','high'].includes(value)) throw TypeError('Invalid Wing world quality');
      quality = value;
    },
    show(scene, camera, options) {
      camera.aspect = width / height;
      fitEye = options?.onUpdate;
      fitEye?.();
      view = {scene,camera};
    },
    dispose() { pages.dispose(); fitEye = view = undefined; }
  };
  function prepare({scene,sun,reflection},set) {
    scene.traverse(node => {
      if (node instanceof VolumetricFog3D && node.visible) {
        report('volume-as-distance-fog');
        if (!scene.fog) set(scene,'fog',{kind:'exponential',
          color:[...node.material.shader.uniforms.subarray(0,3)],density:node.density});
        set(node,'visible',false);
      }
      if (node.lightType === 'spot') {
        report('spot-light-as-point');
        // The packet carries points. Preserve the cone's integrated power.
        set(node,'lightType','point');
        set(node,'castShadow',false);
        set(node,'intensity',node.intensity*(1-Math.cos(node.angle))/2);
      }
      if (node instanceof Mesh3D) {
        set(node,'geometry',geometry(node));
        palette(node,set);
      }
    });
    visitMaterials(scene,set,(node,material) => {
      if (node instanceof VolumetricFog3D) return;
      if (Number.isFinite(material.roughness) && (material.roughness > 1 || material.roughness < 0)) {
        report('normalized-roughness');
        set(material,'roughness',Math.max(0,Math.min(1,material.roughness)));
      }
      if (material.flatShading) {
        // Wing procedural models supply independent face normals on triangle arrays.
        set(material,'flatShading',false);
      }
      if (material.shading === 'lambert' || material.shading === 'phong') {
        const phong = material.shading === 'phong';
        report(phong ? 'phong-as-standard' : 'lambert-as-rough-standard');
        set(material,'shading','standard');
        set(material,'roughness',phong ? Math.sqrt(2 / (2 + Math.max(0,material.shininess))) : 1);
        set(material,'metallic',0);
      }
      if (material.alphaMode === 'opaque' && (!material.depthWrite || material.blending === 'additive'))
        set(material,'alphaMode','blend');
      if (material.alphaMode === 'blend') {
        set(node,'castShadow',false);
        if (material.blending === 'multiply') {
          report('multiply-as-normal');
          set(material,'blending','normal');
        }
      }
      if (!material.toneMapped) {
        report('unified-tone-mapping');
        set(material,'toneMapped',true);
      }
      if (node instanceof Water3D && material.transmission === 0) {
        // Opaque metallic surfaces retain the actual reflected view.
        report('opaque-water-as-reflector');
        set(material,'shader',undefined);
        set(material,'softness',0);
      } else if (!(node instanceof Water3D)) {
        if (material.softness) {
          report('hard-particle-edges');
          set(material,'softness',0);
        }
        if (material.shader && !shaderKeys.has(material.shader.key)) {
          report('custom-shader-base-material');
          set(material,'shader',undefined);
        }
      }
      if (reflection && material.reflectionMap && material.reflectionMap !== reflection.mirror.texture) {
        report('single-planar-reflection');
        set(material,'reflectionMap',reflection.mirror.texture);
      }
    });
    if (reflection && sun?.shadow.cascades > 1) {
      // Main-view cascades do not cover the reflected view.
      set(reflection.mirror,'shadows',false);
    }
  }
  return {
    attach: () => ({ready:Promise.resolve(app)}),
    worldPages() {
      return borrowed(set => {
        visitMaterials(view.scene,set);
        textures.plan(view.scene,set);
        return pages.capture(view.scene);
      });
    },
    compose(current) {
      let snapshot;
      const options = wingWorldOptions();
      if (hooks) {
        options[hooks.flag] = hooks.declarations;
        for (const {shader} of hooks.declarations) shaderKeys.add(shader.key);
      }
      const native = createPortableWorld3D(()=>snapshot,options);
      return {...native,encode(...args){
        snapshot = current();
        try {
          return borrowed(set => {
            prepare(snapshot,set);
            textures.apply(set);
            return native.encode(...args);
          });
        } finally { snapshot = undefined; }
      }};
    },
    world3D(sun) {
      fitEye?.();
      const {scene} = view;
      const shadows = renderer.shadowsEnabled && sun?.castShadow ? {mapSize:sun.shadow.mapSize || 1024} : undefined;
      let reflection;
      const receivers = new Set();
      scene.traverse(node => {
        if (node.material?.reflectionMap) receivers.add(node);
        if (reflection || !(node instanceof Water3D) || !node.reflection || !node.visible) return;
        node.updateWorldMatrix();
        reflection = {mirror:node.reflection, plane:[0,1,0,-node.matrixWorld[13]]};
      });
      if (reflection) {
        for (const node of hidden.get(reflection.mirror.target) ?? []) receivers.add(node);
        reflection.hidden = [...receivers];
      }
      return {...view,sun,shadows,reflection,post:postSettings(renderer)};
    },
    dispose:app.dispose
  };
}
