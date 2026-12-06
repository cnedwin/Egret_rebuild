import { createPlaneGeometry3D, createUnlitMaterial3D, loadTexture3D, Mesh3D, type Material3D } from '@egret/3d';
import { bundled } from './interface.ts';
import type { Game, Wing } from './data.ts';
const twilight = createUnlitMaterial3D({ color: 0x132d49, side: 'double', fog: true });
let cloud: Material3D | undefined;
let loading: Promise<void> | undefined;
const plane = createPlaneGeometry3D({ width: 620, height: 620 });
export function loadCloud(w: Wing) {
    loading ??= loadTexture3D(w.asset('cloud-sea') ?? bundled('cloud-sea')).then(texture => {
        // Preserve the original 155-unit cloud scale as the sea fades into distant fog.
        texture.wrapS = texture.wrapT = 'mirror';
        texture.repeat.set([4, 4]);
        texture.offset.set([-1.5, -1.5]);
        cloud = createUnlitMaterial3D({ map: texture, color: 0xa9bacd, side: 'double', fog: true });
    }).catch(() => { loading = undefined; });
}

export function cloudSea(g: Game) {
    const mesh = new Mesh3D(plane, cloud ?? twilight);
    if (!cloud) void loading?.then(() => { if (cloud) mesh.material = cloud; });
    mesh.name = 'cloud-sea';
    mesh.pickable = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    const horizon = g.add(mesh, { y: -13 });
    horizon.rotationX = -90;
}
