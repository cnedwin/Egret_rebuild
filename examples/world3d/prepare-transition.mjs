// SPDX-License-Identifier: Apache-2.0
// Call for the next playable area once the current one accepts input. The scene owner keeps all resources
// alive until this promise settles, including on cancellation. This example never draws or disposes a mesh.
export async function prepareTransition(renderer, { scene, camera, target, signal, webgl = {} }) {
  signal?.throwIfAborted();
  if (typeof renderer.preparePipelines === 'function') {
    // WebGPU discovers variants on the actual scene. False means normal first-use compilation is still needed.
    const pipelinesReady = await renderer.preparePipelines(scene, camera, target);
    signal?.throwIfAborted();
    return { backend: 'webgpu', pipelinesReady };
  }

  const {
    meshes = [],
    passes = [{}],
    programOnly = [],
    includeAutoInstancing = false,
    budgetMs = 4,
    maxPerSlice = 12
  } = webgl;
  const geometries = new Set();
  const requests = [];
  for (const mesh of new Set(meshes)) {
    const { geometry } = mesh;
    geometries.add(geometry);
    const materials =
      Array.isArray(mesh.material) && geometry.groups.length
        ? new Set(geometry.groups.map(group => mesh.materialAt(group.materialIndex)))
        : [mesh.materialAt(0)];
    for (const material of materials) {
      for (const view of passes) {
        if (view.pass === 'shadow' && !mesh.castShadow) continue;
        if (view.pass === 'depth-prepass' && !material.depthWrite) continue;
        requests.push({ ...view, mesh, material });
      }
    }
  }
  // A future ordinary mesh may have a real geometry and material already. Its program needs no upload.
  for (const request of programOnly) requests.push(request);

  // Let the renderer deduplicate by shader, layout and pass. Object identity alone would merge incompatible
  // draws (for instance, an ordinary mesh and a skinned mesh can share both a material and a geometry).
  const jobs = await Promise.allSettled([
    renderer.preparePrograms(requests, { includeAutoInstancing }),
    renderer.prepareGeometries([...geometries], { budgetMs, maxPerSlice, signal })
  ]);
  const errors = jobs.filter(job => job.status === 'rejected').map(job => job.reason);
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, 'Transition preparation failed');
  signal?.throwIfAborted();
  return { backend: 'webgl2', programRequests: requests.length, uniqueGeometries: geometries.size };
}
