import { InstancedMesh3D, Object3D, Texture3D, createGeometry3D, createPlaneGeometry3D, createUnlitMaterial3D, setColor3D } from '@egret/3d';
import type { Game } from './data.ts';

// Light that fades to nothing before it ends. A small picture made in code, white in the middle and clear at the rim,
// is laid over the scene and added to it: a halo round a lamp, the pool a lamp throws on the ground, the flash of a hit.
// Every one of them is an instance of a single mesh, so a whole coast of lanterns is one draw, on a phone as well.

const SIZE = 64;
function picture(name: string, strength: (u: number, v: number) => number) {
    const data = new Uint8Array(SIZE * SIZE * 4).fill(255);
    for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++)
            data[(y * SIZE + x) * 4 + 3] = Math.round(255 * strength((x + .5) / SIZE * 2 - 1, (y + .5) / SIZE * 2 - 1));
    return new Texture3D({ width: SIZE, height: SIZE, data }, { name, wrapS: 'clamp', wrapT: 'clamp' });
}
// Bright at the source and long in the tail, as light is; the last factor brings it to nothing at the rim.
const falloff = (square: number) => square >= 1 ? 0 : (1 - square) ** 2 / (1 + 6 * square);

function lightMaterial(map: Texture3D) {
    return createUnlitMaterial3D({ map, alphaMode: 'blend', blending: 'additive', depthWrite: false, side: 'double', fog: false });
}

export interface View { x: number; y: number; z: number; tx: number; ty: number; tz: number }
interface Flash { x: number; y: number; z: number; size: number; color: number; strength: number; life: number; age: number; flat: boolean }

const round = picture('soft-round', (u, v) => falloff(u * u + v * v));
const pane = createPlaneGeometry3D({ width: 1, height: 1 });
const level = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

/**
 * A phone starts without post-processing, and light is then added to finished screen colours instead of to the light of
 * the scene, where the same amount is several times as bright. This share of it looks the same there.
 */
const ON_SCREEN = .2;

export function softLights(g: Game, capacity = 96) {
    const mesh = new InstancedMesh3D(pane, lightMaterial(round), capacity);
    mesh.name = 'soft-lights';
    mesh.castShadow = mesh.receiveShadow = mesh.pickable = mesh.frustumCulled = false;
    g.add(mesh);
    const eye = new Object3D(), toward = [0, 0, 0], tint = new Float32Array(3), at = [0, 0, 0];
    const flashes: Flash[] = [];
    let used = 0, share = 1;
    function put(x: number, y: number, z: number, size: number, color: number, strength: number, turn: ArrayLike<number>) {
        if (used >= capacity || strength <= .004 || size <= 0) return;
        at[0] = x; at[1] = y; at[2] = z;
        mesh.setTransformAt(used, at, turn, size);
        setColor3D(tint, color);
        const power = strength * share;
        mesh.setColorAt(used, tint[0] * power, tint[1] * power, tint[2] * power);
        used++;
    }
    /** A glow round what shines, turned to the camera and set a little in front of it. */
    function halo(x: number, y: number, z: number, size: number, color: number, strength: number, front = .45) {
        put(x + toward[0] * front, y + toward[1] * front, z + toward[2] * front, size, color, strength, eye.quaternion);
    }
    /** The light it throws on level ground. The roads lie at .16, so a pool at .185 covers them too. */
    function pool(x: number, z: number, size: number, color: number, strength: number, y = .185) {
        put(x, y, z, size, color, strength, level);
    }
    return {
        halo, pool,
        /** Starts a frame, for the camera that will draw it. */
        begin(view: View) {
            used = 0;
            // A packaged game leaves drawing to its player, which always adds light to the light of the scene.
            const { renderer } = g.app;
            share = 'render' in renderer && !renderer.postProcess.enabled ? ON_SCREEN : 1;
            const x = view.x - view.tx, y = view.y - view.ty, z = view.z - view.tz, far = Math.hypot(x, y, z) || 1;
            toward[0] = x / far; toward[1] = y / far; toward[2] = z / far;
            eye.lookAt(x, y, z);
        },
        /** Light that is gone within `life` seconds: a shell that bursts, a spark that lands. */
        flash(x: number, y: number, z: number, size: number, color: number, strength: number, life: number, flat = false) {
            flashes.push({ x, y, z, size, color, strength, life, age: 0, flat });
        },
        end(dt: number) {
            for (let i = flashes.length - 1; i >= 0; i--) {
                const f = flashes[i], left = 1 - f.age / f.life;
                if (left <= 0) { flashes.splice(i, 1); continue; }
                const size = f.size * (1.1 - .35 * left), strength = f.strength * left * left;
                if (f.flat) pool(f.x, f.z, size, f.color, strength, f.y);
                else halo(f.x, f.y, f.z, size, f.color, strength);
                f.age += dt;
            }
            mesh.count = used;
            mesh.visible = used > 0;
        }
    };
}
export type SoftLights = ReturnType<typeof softLights>;

// A length of light: two crossed ribbons, soft across their width, so that a bolt glows from every side.
const band = picture('soft-band', (u) => falloff(u * u));
export const ribbon = createGeometry3D({
    positions: [-.5, 0, -.5, .5, 0, -.5, .5, 0, .5, -.5, 0, .5, 0, -.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]
});
export function ribbonMaterial(color: number, strength = 1) {
    const material = lightMaterial(band);
    setColor3D(material.color, color);
    for (let i = 0; i < 3; i++) material.color[i] *= strength;
    return material;
}
