// SPDX-License-Identifier: Apache-2.0
// Half a kilometre of ground with twelve materials that meet along their stones, cliffs projected from the sides,
// rain and snow. Switches compare it with the four layer material, and one terrain with sixteen tiles.
import { RULES, land } from './kit/ground-land.mjs';
import { GROUND_LAYERS, paintGroundLayers } from './kit/ground-layers.mjs';

const SIZE = 512;
/** Metres between two samples of the heights, and texels of the weight map across a metre. */
const STEP = 1,
  DENSITY = 2;
const TILES = 4;
/** Where the camera stands: beside the path, high above the river, under the wall of rock, along the borders of tiles. */
const VIEWS = {
  above: [
    [-150, 62, 120],
    [20, -4, -60]
  ],
  cliff: [
    [-58, 1.7, -72],
    [-92, 14, -128]
  ],
  border: [
    [6, 3.2, 96],
    [0, -1.2, 40]
  ]
};
const GROUND_VIEW = [
  [-84, 1.7, 70],
  [-70, 0.2, 58]
];

export default {
  title: 'Layered ground / 地面分层',
  toggles: [
    { key: 'layers', label: 'Twelve layers / 十二层', on: true },
    { key: 'wet', label: 'Wet / 湿润', on: false },
    { key: 'snow', label: 'Snow / 积雪', on: false },
    { key: 'sides', label: 'Side projection / 三向投影', on: true },
    { key: 'varied', label: 'Hide repeats / 打散重复', on: true },
    { key: 'tiles', label: 'Sixteen tiles / 十六块', on: false },
    { key: 'above', label: 'View: above / 机位：高处', on: false },
    { key: 'cliff', label: 'View: cliff / 机位：悬崖', on: false },
    { key: 'border', label: 'View: tile border / 机位：地块接缝', on: false }
  ],
  setup(lab) {
    const { scene, camera, renderer, kit } = lab;
    const w = lab.need(
      'createHeightField3D',
      'createTerrain3D',
      'createTerrainLayersMaterial3D',
      'createTerrainMaterial3D',
      'createTerrainStream3D',
      'createTerrainWeights3D',
      'createTextureArray3D',
      'createWeather3D',
      'setTerrainLayers3D',
      'Texture3D'
    );
    const sun = [0.55, 0.62, 0.42];
    kit.addSky({ sun });
    kit.addSun({ direction: sun, intensity: 2.6, distance: 160, cascades: 3 });
    renderer.exposure = 0.72;
    scene.fog = { kind: 'exponential', color: [0.5, 0.57, 0.64], density: 0.0011 };
    scene.weather = w.createWeather3D();

    // The pictures of the layers are shared by every terrain and tile.
    const size = 512,
      painted = paintGroundLayers(lab.seeded, size),
      pictures = name => painted.map(layer => ({ width: size, height: size, data: layer[name] })),
      colors = w.createTextureArray3D(pictures('color'), { anisotropy: 8 }),
      surfaces = w.createTextureArray3D(pictures('surface'), { colorSpace: 'linear', anisotropy: 8 });
    const layers = GROUND_LAYERS.map(({ size: metres, heightBlend }) => ({ size: metres, heightBlend }));
    const settings = () => ({
      layers,
      triplanar: lab.isOn('sides') ? undefined : false,
      breakRepetition: lab.isOn('varied')
    });

    /** A square of the land, `tile` metres wide around a point: its heights, its weights and its material. */
    const square = (cx, cz, tile) => {
      const samples = tile / STEP + 1,
        field = w.createHeightField3D({
          columns: samples,
          rows: samples,
          width: tile,
          depth: tile,
          sample: (x, z) => land(x + cx, z + cz)
        });
      const weights = w.createTerrainWeights3D(
        field,
        // Masks are asked for points of the field; the land is wider than one tile.
        RULES.map(({ mask, ...rule }) =>
          mask ? { ...rule, mask: (x, z, height, slope) => mask(x + cx, z + cz, height, slope) } : rule
        ),
        {
          width: tile * DENSITY + 1,
          height: tile * DENSITY + 1,
          origin: [cx, cz],
          beyond: (x, z) => between(x + cx, z + cz)
        }
      );
      return {
        field,
        weights,
        material: w.createTerrainLayersMaterial3D({ colors, surfaces, weights, ...settings() })
      };
    };
    /** Height between the samples of a field, for points past its edge: the triangles of the neighbouring one. */
    const between = (x, z) => {
      const c = Math.floor(x / STEP),
        r = Math.floor(z / STEP),
        fx = x / STEP - c,
        fz = z / STEP - r,
        at = (i, j) => land((c + i) * STEP, (r + j) * STEP);
      return fx + fz <= 1
        ? at(0, 0) + (at(1, 0) - at(0, 0)) * fx + (at(0, 1) - at(0, 0)) * fz
        : at(1, 1) + (at(0, 1) - at(1, 1)) * (1 - fx) + (at(1, 0) - at(1, 1)) * (1 - fz);
    };

    const whole = square(0, 0, SIZE),
      layered = [whole.material],
      terrain = w.createTerrain3D(whole.field, whole.material, { chunkCells: 64 }).setShadows(true, true);
    scene.addChild(terrain);

    // What the older material can do with the same pictures: meadow, bare soil, gravel and rock.
    const old = () => {
      const kept = [0, 4, 6, 9],
        into = [0, 0, 0, 1, 1, 2, 2, 2, 2, 3, 3, 3],
        { width, height, pages } = whole.weights,
        data = new Uint8Array(width * height * 4);
      for (let i = 0; i < width * height; i++)
        for (let layer = 0; layer < 12; layer++) data[i * 4 + into[layer]] += pages[layer >> 2][i * 4 + (layer & 3)];
      return w.createTerrainMaterial3D({
        layers: kept.map(
          layer => new w.Texture3D({ width: size, height: size, data: painted[layer].color }, { anisotropy: 8 })
        ),
        weights: new w.Texture3D({ width, height, data }, { colorSpace: 'linear', wrapS: 'clamp', wrapT: 'clamp' }),
        repeat: kept.map(layer => SIZE / GROUND_LAYERS[layer].size)
      });
    };
    const four = old();

    const tile = SIZE / TILES;
    let stream;
    const streamed = () => {
      const made = w.createTerrainStream3D({
        tileSize: tile,
        viewDistance: SIZE,
        loadsPerUpdate: TILES * TILES,
        seamlessNormals: true,
        load: (x, z) => {
          if (x < -TILES / 2 || x >= TILES / 2 || z < -TILES / 2 || z >= TILES / 2) return undefined;
          return (pieces[x + ',' + z] = square((x + 0.5) * tile, (z + 0.5) * tile, tile)).field;
        },
        material: (x, z) => {
          const { material } = pieces[x + ',' + z];
          layered.push(material);
          return material;
        },
        terrain: { chunkCells: 64 },
        onLoad: ({ terrain: piece }) => piece.setShadows(true, true)
      });
      const pieces = {};
      made.update(0, 0);
      scene.addChild(made);
      return made;
    };

    const look = () => {
      const [from, to] = VIEWS[Object.keys(VIEWS).find(key => lab.isOn(key))] ?? GROUND_VIEW,
        lift = ([x, y, z]) => [x, y + (from[1] < 10 ? land(x, z) : 0), z];
      lab.look(lift(from), lift(to));
    };
    lab.onToggle(key => {
      if (key === 'wet') scene.weather.wetness = lab.isOn('wet') ? 1 : 0;
      else if (key === 'snow') scene.weather.snow = lab.isOn('snow') ? 0.55 : 0;
      else if (key === 'sides' || key === 'varied') for (const each of layered) w.setTerrainLayers3D(each, settings());
      else if (key === 'layers') terrain.material = lab.isOn('layers') ? whole.material : four;
      else if (key === 'tiles') {
        if (lab.isOn('tiles')) stream ??= streamed();
        if (stream) stream.visible = lab.isOn('tiles');
        terrain.visible = !lab.isOn('tiles');
      } else look();
    });
    lab.onFrame(() => lab.note('terrainLayers', renderer.info.features.terrainLayers ?? 'off / 未使用'));
    look();
    camera.far = 1200;
  }
};
