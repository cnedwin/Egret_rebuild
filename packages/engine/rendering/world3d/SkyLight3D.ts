// SPDX-License-Identifier: Apache-2.0
// Light from far away, such as a sky, held as nine colours of a second-order expansion over directions.
// Method: Ramamoorthi and Hanrahan, "An Efficient Representation for Irradiance Environment Maps", 2001.

/**
 * The nine terms, each a colour with a fourth value of 0, in the order of the light they stand for along a unit
 * direction (x, y, z): 1, x, y, z, x² - z², y² - z², 2xy, 2xz, 2yz. Written this way rather than in normalized
 * harmonics, so that a shader needs no constants to read them.
 */
export const SKY_LIGHT_TERMS_3D = 9;

/**
 * Distant light of every direction: what light probes are lit by. Add the parts of a sky to it, and clear it before
 * adding them again. Colours are linear, in the units of lights: a surface of colour 1 that faces a directional
 * light of intensity 1 looks as bright as one under an ambient light of intensity 1.
 */
export class SkyLight3D {
  /** Nine colours, four numbers each; see `SKY_LIGHT_TERMS_3D` for their order. */
  readonly coefficients = new Float32Array(SKY_LIGHT_TERMS_3D * 4);

  clear(): this {
    this.coefficients.fill(0);
    return this;
  }
  copy(source: SkyLight3D): this {
    this.coefficients.set(source.coefficients);
    return this;
  }
  /** Adds another sky's light, `scale` times over. */
  add(source: SkyLight3D, scale = 1): this {
    for (let i = 0; i < this.coefficients.length; i++) this.coefficients[i]! += source.coefficients[i]! * scale;
    return this;
  }
  /** Adds the same light from everywhere, as an ambient light gives. */
  addAmbient(r: number, g: number, b: number): this {
    const c = this.coefficients;
    c[0]! += r;
    c[1]! += g;
    c[2]! += b;
    return this;
  }
  /** Adds what a hemisphere light gives: `sky` on surfaces that face up, `ground` on those that face down. */
  addHemisphere(sky: ArrayLike<number>, ground: ArrayLike<number>, scale = 1): this {
    const c = this.coefficients;
    for (let i = 0; i < 3; i++) {
      c[i]! += ((sky[i]! + ground[i]!) / 2) * scale;
      // A diffuse surface keeps two thirds of the second term, so this gives back exactly the light's own ramp.
      c[8 + i]! += (sky[i]! - ground[i]!) * 0.75 * scale;
    }
    return this;
  }
  /** What a diffuse surface of colour 1 that faces along the unit `normal` sends back under all of this light. */
  irradiance(out: Float32Array | number[], normal: ArrayLike<number>): Float32Array | number[] {
    const c = this.coefficients,
      x = normal[0]!,
      y = normal[1]!,
      z = normal[2]!;
    for (let i = 0; i < 3; i++) {
      const second = c[16 + i]! * (x * x - z * z) + c[20 + i]! * (y * y - z * z);
      const mixed = 2 * (c[24 + i]! * x * y + c[28 + i]! * x * z + c[32 + i]! * y * z);
      out[i] = Math.max(
        c[i]! + (2 / 3) * (c[4 + i]! * x + c[8 + i]! * y + c[12 + i]! * z) + 0.25 * (second + mixed),
        0
      );
    }
    return out;
  }
}

/** Adds one direction's share of a light to the nine terms: `weight` is its part of the whole sphere. */
export function addRadianceSample3D(
  c: Float32Array | Float64Array,
  x: number,
  y: number,
  z: number,
  r: number,
  g: number,
  b: number,
  weight: number
): void {
  for (let i = 0; i < 3; i++) {
    const light = (i === 0 ? r : i === 1 ? g : b) * weight;
    c[i]! += light;
    c[4 + i]! += light * 3 * x;
    c[8 + i]! += light * 3 * y;
    c[12 + i]! += light * 3 * z;
    c[16 + i]! += light * 7.5 * (x * x - 1 / 3);
    c[20 + i]! += light * 7.5 * (y * y - 1 / 3);
    c[24 + i]! += light * 7.5 * x * y;
    c[28 + i]! += light * 7.5 * x * z;
    c[32 + i]! += light * 7.5 * y * z;
  }
}
