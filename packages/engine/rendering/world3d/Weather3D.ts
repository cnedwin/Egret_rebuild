// SPDX-License-Identifier: Apache-2.0
// The weather of a scene as numbers that surfaces, plants and water read together, so that rain wets the ground and
// the wind bends grass and drives waves the same way. It draws nothing by itself.
import { World3DError } from './core3D.js';

/** The weather to start with. What is left out is dry and still. */
export interface WeatherOptions3D {
  /** How wet surfaces are, 0 to 1. */
  readonly wetness?: number;
  /** How much snow lies, 0 to 1. */
  readonly snow?: number;
  /** How hard it rains, 0 to 1. */
  readonly rain?: number;
  /** Where the wind blows to over the ground, as x and z; any length but 0. */
  readonly windDirection?: readonly [number, number];
  /** Wind speed in meters a second: 2 stirs leaves, 10 bends branches, 25 is a storm. At most 100. */
  readonly windStrength?: number;
  /** How much the wind comes in gusts, 0 for a steady wind to 1. */
  readonly gustiness?: number;
}
type Share = 'wetness' | 'snow' | 'rain' | 'gustiness';

/** The weather of a scene; set `scene.weather` to it and change its fields at any time. */
export class Weather3D {
  readonly #values: Record<Share, number> = { wetness: 0, snow: 0, rain: 0, gustiness: 0 };
  #strength = 0;
  readonly #direction = new Float32Array([1, 0]);
  constructor(options: WeatherOptions3D = {}) {
    for (const name of ['wetness', 'snow', 'rain', 'gustiness'] as const)
      if (options[name] !== undefined) this.#set(name, options[name]);
    if (options.windStrength !== undefined) this.windStrength = options.windStrength;
    if (options.windDirection !== undefined) this.setWindDirection(options.windDirection[0], options.windDirection[1]);
  }
  #set(name: Share, value: number): void {
    if (typeof value !== 'number' || !(value >= 0 && value <= 1))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'weather ' + name + ' is 0 to 1, not ' + value);
    this.#values[name] = value;
  }
  /** How wet surfaces are, 0 to 1. Rain does not raise it: the game decides how fast the ground soaks and dries. */
  get wetness(): number {
    return this.#values.wetness;
  }
  set wetness(value: number) {
    this.#set('wetness', value);
  }
  /** How much snow lies, 0 to 1. */
  get snow(): number {
    return this.#values.snow;
  }
  set snow(value: number) {
    this.#set('snow', value);
  }
  /** How hard it rains, 0 to 1. */
  get rain(): number {
    return this.#values.rain;
  }
  set rain(value: number) {
    this.#set('rain', value);
  }
  /** How much the wind comes in gusts, 0 for a steady wind to 1. */
  get gustiness(): number {
    return this.#values.gustiness;
  }
  set gustiness(value: number) {
    this.#set('gustiness', value);
  }
  /** Wind speed in meters a second, 0 to 100. */
  get windStrength(): number {
    return this.#strength;
  }
  set windStrength(value: number) {
    if (typeof value !== 'number' || !(value >= 0 && value <= 100))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'weather windStrength is 0 to 100 meters a second, not ' + value);
    this.#strength = value;
  }
  /** Where the wind blows to: x and z of a vector of length 1. Change it with `setWindDirection`. */
  get windDirection(): readonly [number, number] {
    return this.#direction as unknown as readonly [number, number];
  }
  /** Turn the wind to blow towards (x, z), of any length but 0. */
  setWindDirection(x: number, z: number): void {
    const length = Math.hypot(x, z);
    if (!(length > 0 && length < Infinity))
      throw new World3DError('WORLD3D_INPUT_INVALID', 'weather wind direction needs a length: ' + x + ', ' + z);
    this.#direction[0] = x / length;
    this.#direction[1] = z / length;
  }
}

/** Makes the weather of a scene; dry and still unless told otherwise. */
export function createWeather3D(options: WeatherOptions3D = {}): Weather3D {
  return new Weather3D(options);
}

/** What makes the same weather again. @internal */
export function weatherOptions3D(weather: Weather3D): WeatherOptions3D {
  const { wetness, snow, rain, gustiness, windStrength, windDirection } = weather;
  return { wetness, snow, rain, gustiness, windStrength, windDirection: [windDirection[0], windDirection[1]] };
}
