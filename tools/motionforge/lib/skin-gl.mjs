// SPDX-License-Identifier: Apache-2.0
// Dedicated canvas only. The shared game renderer retains its own context,
// mesh ownership and exact CPU poses. No extensions or vertex textures needed.
export function createBonesSurface(canvas, images, pages) {
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!gl || gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) < 121) return null;
  const maxBytes = 4 * 1024 * 1024;
  const cache = new Map();
  const rows = new Float32Array(60 * 6);
  let program, stream, textures, uniforms;
  let bytes = 0,
    uploads = 0,
    gpuDraws = 0,
    cpuDraws = 0,
    disposed = false,
    lost = false;
  function shader(type, text) {
    const shader = gl.createShader(type);
    if (!shader) throw Error('Shader allocation failed');
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  function allocate() {
    const mesh = { position: gl.createBuffer(), uv: gl.createBuffer(), index: gl.createBuffer() };
    if (!mesh.position || !mesh.uv || !mesh.index) {
      release(mesh);
      throw Error('Mesh allocation failed');
    }
    return mesh;
  }
  function release(mesh) {
    gl.deleteBuffer(mesh.position);
    gl.deleteBuffer(mesh.uv);
    gl.deleteBuffer(mesh.index);
  }
  function reset() {
    if (program) gl.deleteProgram(program);
    if (stream) release(stream);
    textures?.forEach(texture => gl.deleteTexture(texture));
    for (const mesh of cache.values()) release(mesh);
    cache.clear();
    bytes = 0;
    program = stream = textures = uniforms = null;
  }
  function init() {
    try {
      program = gl.createProgram();
      if (!program) throw Error('Program allocation failed');
      shader(
        gl.VERTEX_SHADER,
        `
      attribute vec4 i0,i1,i2,i3;
      attribute vec2 texcoord;
      uniform vec3 joints[120];
      uniform vec4 view;
      uniform bool weighted;
      varying vec2 uv;
      vec2 applyJoint(vec4 v){
        int i=int(v.w)*2;
        vec3 p=vec3(v.xy,1.);
        return v.z*vec2(dot(joints[i],p),dot(joints[i+1],p));
      }
      void main(){
        vec2 p=i0.xy;
        if(weighted) p=applyJoint(i0)+applyJoint(i1)+applyJoint(i2)+applyJoint(i3);
        gl_Position=vec4(p*view.xy+view.zw,0.,1.);
        uv=texcoord;
      }`
      );
      shader(
        gl.FRAGMENT_SHADER,
        `
      precision mediump float;
      varying vec2 uv;
      uniform sampler2D page;
      uniform vec4 tint;
      uniform float pma;
      void main(){
        vec4 tex=texture2D(page,uv);
        vec3 rgb=clamp(tex.rgb/mix(1.,max(tex.a,1./255.),pma),0.,1.);
        float a=tex.a*tint.a;
        gl_FragColor=vec4(rgb*tint.rgb*a,a);
      }`
      );
      ['i0', 'i1', 'i2', 'i3', 'texcoord'].forEach((name, i) => gl.bindAttribLocation(program, i, name));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Skinning shader unavailable');
      gl.useProgram(program);
      uniforms = Object.fromEntries(
        ['view', 'weighted', 'joints[0]', 'pma', 'tint'].map(name => [name, gl.getUniformLocation(program, name)])
      );
      stream = allocate();
      textures = [];
      const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      for (const [i, image] of images.entries()) {
        if ((image.naturalWidth ?? image.width) > limit || (image.naturalHeight ?? image.height) > limit)
          throw Error('Page exceeds texture size');
        const texture = gl.createTexture();
        if (!texture) throw Error('Texture allocation failed');
        textures.push(texture);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        const filter = pages[i].filter[0] === 'Nearest' ? gl.NEAREST : gl.LINEAR;
        for (const param of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, param, filter);
        for (const param of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
          gl.texParameteri(gl.TEXTURE_2D, param, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      }
      gl.enable(gl.BLEND);
      if (gl.getError() !== gl.NO_ERROR) throw Error('Surface initialization failed');
      return true;
    } catch {
      reset();
      return false;
    }
  }
  function upload(mesh, positions, uvs, indices, usage) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.position);
    gl.bufferData(gl.ARRAY_BUFFER, positions, usage);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.uv);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, usage);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, usage);
    mesh.count = indices.length;
  }
  function resident(binding) {
    if (!binding || binding.bytes > maxBytes) return null;
    let mesh = cache.get(binding);
    if (mesh) cache.delete(binding);
    else {
      while (cache.size >= 128 || bytes + binding.bytes > maxBytes) {
        const oldest = cache.keys().next().value;
        release(cache.get(oldest));
        cache.delete(oldest);
        bytes -= oldest.bytes;
      }
      const data = binding.buffers();
      try {
        mesh = allocate();
      } catch {
        return null;
      }
      upload(mesh, data.influences, data.uvs, data.triangles, gl.STATIC_DRAW);
      if (gl.getError() !== gl.NO_ERROR) {
        release(mesh);
        return null;
      }
      bytes += binding.bytes;
      uploads++;
    }
    cache.set(binding, mesh);
    return mesh;
  }
  function palette(bones) {
    let i = 0;
    for (const b of bones) {
      rows[i++] = b.a;
      rows[i++] = b.b;
      rows[i++] = b.worldX;
      rows[i++] = b.c;
      rows[i++] = b.d;
      rows[i++] = b.worldY;
    }
    gl.uniform3fv(uniforms['joints[0]'], rows.subarray(0, i));
  }
  function draw(pose, sx, sy, ox, oy, alpha = 1, clear = true) {
    if (disposed || lost || !program || gl.isContextLost()) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (clear) gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(uniforms.view, sx, sy, ox, oy);
    let sent = false;
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(4);
    for (const d of pose.draws) {
      const cached = resident(d.binding);
      const mesh = cached || stream;
      if (cached) {
        if (!sent) palette(pose.bones);
        sent = true;
        gpuDraws++;
      } else {
        upload(mesh, d.positions, d.uvs, d.triangles, gl.STREAM_DRAW);
        cpuDraws++;
      }
      gl.uniform1i(uniforms.weighted, cached ? 1 : 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.position);
      for (let i = 1; i <= 3; i++) {
        if (cached) gl.enableVertexAttribArray(i);
        else gl.disableVertexAttribArray(i);
      }
      if (cached) for (let i = 0; i < 4; i++) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16);
      else gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.uv);
      gl.vertexAttribPointer(4, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
      const [r, g, b, a] = d.color;
      gl.uniform4f(uniforms.tint, r, g, b, a * alpha);
      gl.uniform1f(uniforms.pma, pages[d.page].pma ? 1 : 0);
      gl.blendFuncSeparate(
        d.blend === 'multiply' ? gl.DST_COLOR : gl.ONE,
        d.blend === 'additive' ? gl.ONE : d.blend === 'screen' ? gl.ONE_MINUS_SRC_COLOR : gl.ONE_MINUS_SRC_ALPHA,
        gl.ONE,
        d.blend === 'additive' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA
      );
      gl.bindTexture(gl.TEXTURE_2D, textures[d.page]);
      gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    }
    return true;
  }
  if (!init()) return null;
  function lose(event) {
    event.preventDefault();
    lost = true;
    reset();
  }
  function restore() {
    if (!disposed) lost = !init();
  }
  canvas.addEventListener('webglcontextlost', lose);
  canvas.addEventListener('webglcontextrestored', restore);
  return {
    draw,
    stats: () => ({ bytes, uploads, gpuDraws, cpuDraws, lost }),
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', lose);
      canvas.removeEventListener('webglcontextrestored', restore);
      reset();
    }
  };
}
