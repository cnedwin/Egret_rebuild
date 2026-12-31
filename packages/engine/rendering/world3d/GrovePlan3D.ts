// SPDX-License-Identifier: Apache-2.0
// Stateless scatter on an integer grid. No scene, resident tiles, renderer or shared random stream is needed.
import { World3DError } from './core3D.js';

/** One choice of age. Its meaning and the models to use for it belong to the game. */
export interface GroveAge3D {
  readonly age: number;
  readonly weight: number;
}

/** A kind of plant. Habitat values are integer bands [low, peak, high] on the corresponding surface samples. */
export interface GroveSpecies3D {
  readonly kind: string;
  readonly weight: number;
  /** Two plants keep at least the greater of their spacings, in centimetres. */
  readonly spacingCm: number;
  readonly ages: readonly GroveAge3D[];
  readonly habitat?: Readonly<Record<string, readonly [number, number, number]>>;
}

/** Ground at one candidate, in integer centimetres, plus integer channels named by the habitat rules. */
export interface GroveSample3D {
  readonly heightCm: number;
  /** Chance per thousand, from 0 to 1000. */
  readonly density: number;
  readonly [channel: string]: number;
}

/** World identity, placement rules and deterministic ground sampling for one layer. */
export interface GrovePlanOptions3D {
  /** Unsigned 32-bit seed. */
  readonly seed: number;
  /** Change this when changing the rules, grid or ground used for a persistent world. */
  readonly version: string;
  /** Independent scatter within this layer. Names use 1 to 48 ASCII letters, digits, underscores or hyphens. */
  readonly layer: string;
  /** 10 to 100000 centimetres. The largest spacing must fit in four cells. */
  readonly cellCm: number;
  readonly species: readonly GroveSpecies3D[];
  /**
   * Supply the same answer for the same world point, independent of load order. The search includes neighbouring
   * cells outside its bounds. Return null for bare ground and undefined for ground not yet known.
   */
  readonly sample: (xCm: number, zCm: number) => GroveSample3D | null | undefined;
}

/** An independent record. Positions and spacing are integer centimetres in world space. */
export interface GrovePoint3D {
  /** seed:version:layer:i:j:0, independent of tile dimensions, visibility, draw order and model. */
  readonly id: string;
  readonly i: number;
  readonly j: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rank: number;
  readonly spacing: number;
  readonly kind: string;
  readonly age: number;
  /** Tenths of a degree around Y. */
  readonly heading: number;
  /** Size and colour multipliers in thousandths. */
  readonly scale: number;
  readonly tint: number;
  /** Unsigned 32-bit choice for the game to map to a model or other variation. */
  readonly variant: number;
}

/** A missing surface sample, including one in the neighbour ring. No partial plan was returned. */
export class GroveTerrainUnavailable3D extends World3DError {
  constructor(
    readonly x: number,
    readonly z: number
  ) {
    super('WORLD3D_RESOURCE_FAILED', 'Grove terrain not available at ' + x + ',' + z + ' cm');
    this.name = 'GroveTerrainUnavailable3D';
  }
}

/** Queries take metres rounded to centimetres, and return new records in increasing cell row, then column. */
export interface GrovePlan3D {
  readonly prefix: string;
  /** Half-open rectangle. Include points on its low edges and exclude points on its high edges. */
  region(x: number, z: number, width: number, depth: number): readonly GrovePoint3D[];
  /** Integer tile indices, an optional side in metres (default 128). */
  tile(i: number, j: number, size?: number): readonly GrovePoint3D[];
  /** Circle including its edge. A zero radius is a point query. */
  query(x: number, z: number, radius: number): readonly GrovePoint3D[];
  /** Look up an accepted point by its canonical ID, or undefined for an invalid or foreign ID. */
  at(id: string): GrovePoint3D | undefined;
}

/** Maximum work for one query includes all neighbouring cells, even when no point survives. */
export const GROVE3D_LIMITS = Object.freeze({
  maxCells: 262_144,
  maxCoordinateCm: 100_000_000,
  maxHalo: 4,
  maxSpecies: 64,
  maxAges: 32
} as const);
const EDGE = GROVE3D_LIMITS.maxCoordinateCm;
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const invalid = (field: string) => new World3DError('WORLD3D_INPUT_INVALID', 'grove ' + field);

function integer(value: number, low: number, high: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < low || value > high) throw invalid(field);
  return value === 0 ? 0 : value;
}
const coordinate = (value: number) => integer(value, -EDGE, EDGE, 'coordinate in centimetres');
// The first excluded centimetre can lie one step past the last valid world point.
const exclusiveEnd = (value: number) => integer(value, -EDGE, EDGE + 1, 'exclusive end in centimetres');
function centimetres(value: number): number {
  if (!Number.isFinite(value)) throw invalid('metres');
  return coordinate(Math.round(value * 100));
}
function name(value: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,48}$/.test(value)) throw invalid('name');
  return value;
}

// Each channel has a fixed purpose, so a skipped draw cannot shift a later one or another cell's result.
function mix(word: number): number {
  word = Math.imul(word ^ (word >>> 16), 0x7feb352d);
  word = Math.imul(word ^ (word >>> 15), 0x846ca68b);
  return (word ^ (word >>> 16)) >>> 0;
}
function roll(salt: number, i: number, j: number, channel: number): number {
  return mix(mix(salt ^ Math.imul(i, 78193)) ^ Math.imul(j, 183317) ^ Math.imul(channel, 79521));
}

interface Band {
  key: string;
  low: number;
  peak: number;
  high: number;
}
function suitability(v: number, { low, peak, high }: Band): number {
  if (v < low || v > high) return 0;
  if (v === peak) return 1000;
  return Math.floor(1000 * (v < peak ? (v - low) / (peak - low) : (high - v) / (high - peak)));
}

function compile(species: readonly GroveSpecies3D[]) {
  if (!Array.isArray(species) || !species.length || species.length > GROVE3D_LIMITS.maxSpecies)
    throw invalid('species count');
  const kinds = new Set<string>();
  return Array.from(species, (spec: GroveSpecies3D) => {
    if (!spec) throw invalid('species');
    const kind = name(spec.kind);
    if (kinds.has(kind)) throw invalid('duplicate species ' + kind);
    kinds.add(kind);
    const spacing = integer(spec.spacingCm, 1, 100_000, 'spacing');
    const weight = integer(spec.weight, 1, 10_000, 'species weight');
    const habitat = spec.habitat;
    if (habitat !== undefined && (!habitat || typeof habitat !== 'object' || Array.isArray(habitat)))
      throw invalid('habitat');
    const bands = Object.entries(habitat ?? {})
      .map(([key, range]): Band => {
        if (!Array.isArray(range) || range.length !== 3) throw invalid('habitat band');
        const low = coordinate(range[0]),
          peak = coordinate(range[1]),
          high = coordinate(range[2]);
        if (low > peak || peak > high) throw invalid('habitat band');
        return { key: name(key), low, peak, high };
      })
      .sort((a, b) => compare(a.key, b.key));
    if (!Array.isArray(spec.ages) || !spec.ages.length || spec.ages.length > GROVE3D_LIMITS.maxAges)
      throw invalid('age count');
    const ages = Array.from(spec.ages, (entry: GroveAge3D) => {
      if (!entry) throw invalid('age');
      return { age: integer(entry.age, 1, 500, 'age'), weight: integer(entry.weight, 1, 10_000, 'age weight') };
    }).sort((a, b) => a.age - b.age);
    if (new Set(ages.map(a => a.age)).size !== ages.length) throw invalid('duplicate age');
    const totalAge = ages.reduce((sum, a) => sum + a.weight, 0);
    return { kind, weight, spacing, ages, totalAge, bands };
  }).sort((a, b) => compare(a.kind, b.kind));
}

interface Candidate {
  i: number;
  j: number;
  x: number;
  y: number;
  z: number;
  rank: number;
  rule: ReturnType<typeof compile>[number];
}

/**
 * Reproducible placement independent of tile residency. Every cell contributes at most one candidate. Neighbours
 * compete once by rank, including candidates that another neighbour will suppress. There is no recursive search.
 */
export function createGrovePlan3D(options: GrovePlanOptions3D): GrovePlan3D {
  if (!options || typeof options.sample !== 'function') throw invalid('surface sampler');
  const { sample } = options;
  const seed = integer(options.seed, 0, 0xffffffff, 'seed');
  const cell = integer(options.cellCm, 10, 100_000, 'cell size');
  const layer = name(options.layer);
  const prefix = [seed, name(options.version), layer].join(':') + ':';
  const rules = compile(options.species);
  const halo = Math.ceil(Math.max(...rules.map(s => s.spacing)) / cell);
  if (halo > GROVE3D_LIMITS.maxHalo) throw invalid('spacing exceeds four cells');
  let salt = seed;
  for (const c of layer) salt = mix(salt ^ c.charCodeAt(0));

  function candidate(i: number, j: number, weights: Uint32Array): Candidate | undefined {
    const x = i * cell + (roll(salt, i, j, 1) % cell);
    const z = j * cell + (roll(salt, i, j, 2) % cell);
    // The halo can straddle the edge of the supported world. Never ask for a sample outside it.
    if (Math.abs(x) > EDGE || Math.abs(z) > EDGE) return;
    const field = sample(x, z);
    if (field === undefined) throw new GroveTerrainUnavailable3D(x, z);
    if (field === null) return;
    const density = integer(field.density, 0, 1000, 'density');
    const y = coordinate(field.heightCm);
    if (roll(salt, i, j, 3) % 1000 >= density) return;
    let total = 0;
    for (let n = 0; n < rules.length; n++) {
      const rule = rules[n]!;
      let weight = rule.weight;
      for (const band of rule.bands) {
        weight = Math.floor((weight * suitability(coordinate(field[band.key]!), band)) / 1000);
      }
      weights[n] = total += weight;
    }
    if (total === 0) return;
    const pick = roll(salt, i, j, 4) % total;
    let n = 0;
    while (weights[n]! <= pick) n++;
    return { i, j, x, y, z, rank: roll(salt, i, j, 6), rule: rules[n]! };
  }

  function point({ i, j, x, y, z, rank, rule }: Candidate): GrovePoint3D {
    let pick = roll(salt, i, j, 5) % rule.totalAge;
    let n = 0;
    while (pick >= rule.ages[n]!.weight) pick -= rule.ages[n++]!.weight;
    return {
      id: prefix + i + ':' + j + ':0',
      i,
      j,
      x,
      y,
      z,
      rank,
      spacing: rule.spacing,
      kind: rule.kind,
      age: rule.ages[n]!.age,
      heading: roll(salt, i, j, 7) % 3600,
      scale: 890 + (roll(salt, i, j, 8) % 221),
      tint: 870 + (roll(salt, i, j, 9) % 131),
      variant: roll(salt, i, j, 10)
    };
  }

  function box(x: number, z: number, endX: number, endZ: number): GrovePoint3D[] {
    if (endX <= x || endZ <= z) throw invalid('rectangle');
    const i0 = Math.floor(x / cell),
      j0 = Math.floor(z / cell);
    const i1 = Math.ceil(endX / cell),
      j1 = Math.ceil(endZ / cell);
    const width = i1 - i0 + halo * 2;
    const count = width * (j1 - j0 + halo * 2);
    if (count > GROVE3D_LIMITS.maxCells)
      throw new World3DError('WORLD3D_BUDGET', 'Split the grove query into smaller regions');
    const cells = new Array<Candidate | undefined>(count);
    const weights = new Uint32Array(rules.length);
    let index = 0;
    for (let j = j0 - halo; j < j1 + halo; j++) {
      for (let i = i0 - halo; i < i1 + halo; i++) cells[index++] = candidate(i, j, weights);
    }
    const result: GrovePoint3D[] = [];
    for (let j = j0; j < j1; j++) {
      scan: for (let i = i0; i < i1; i++) {
        const at = (j - j0 + halo) * width + i - i0 + halo;
        const p = cells[at];
        if (!p || p.x < x || p.z < z || p.x >= endX || p.z >= endZ) continue;
        for (let dz = -halo; dz <= halo; dz++) {
          for (let dx = -halo; dx <= halo; dx++) {
            const other = cells[at + dz * width + dx];
            // On equal ranks the first cell in row-major order wins. This skips the point itself too.
            if (!other || other.rank < p.rank || (other.rank === p.rank && (dz > 0 || (dz === 0 && dx >= 0)))) continue;
            const a = p.x - other.x,
              b = p.z - other.z;
            const spacing = Math.max(p.rule.spacing, other.rule.spacing);
            if (a * a + b * b < spacing * spacing) continue scan;
          }
        }
        result.push(point(p));
      }
    }
    return result;
  }

  const plan: GrovePlan3D = {
    prefix,
    region(x, z, width, depth) {
      const a = centimetres(x),
        b = centimetres(z);
      return box(a, b, exclusiveEnd(a + centimetres(width)), exclusiveEnd(b + centimetres(depth)));
    },
    tile(i, j, size = 128) {
      coordinate(i);
      coordinate(j);
      const side = integer(centimetres(size), 1, 20_000_000, 'tile size');
      return box(
        coordinate(i * side),
        coordinate(j * side),
        exclusiveEnd((i + 1) * side),
        exclusiveEnd((j + 1) * side)
      );
    },
    query(x, z, radius) {
      if (radius < 0) throw invalid('radius');
      const a = centimetres(x),
        b = centimetres(z),
        r = integer(centimetres(radius), 0, 10_000_000, 'radius');
      // Add a centimetre after checking the last included point so that the circle can touch the world edge.
      return box(coordinate(a - r), coordinate(b - r), coordinate(a + r) + 1, coordinate(b + r) + 1).filter(
        p => (p.x - a) ** 2 + (p.z - b) ** 2 <= r * r
      );
    },
    at(id) {
      if (typeof id !== 'string' || !id.startsWith(prefix) || id.length > prefix.length + 21) return;
      const [sx, sz] = id.slice(prefix.length).split(':');
      const i = Number(sx),
        j = Number(sz);
      if (!Number.isSafeInteger(i) || !Number.isSafeInteger(j) || id !== prefix + i + ':' + j + ':0') return;
      const x = i * cell,
        z = j * cell;
      if (x > EDGE || z > EDGE || x + cell <= -EDGE || z + cell <= -EDGE) return;
      return box(x, z, x + cell, z + cell)[0];
    }
  };
  return Object.freeze(plan);
}
