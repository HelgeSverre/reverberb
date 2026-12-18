// One additive point pass. Geometry is generated in a 1600 x 900 coordinate space.
// A CPU path also renders small thumbnails and works with GPU acceleration off.
function particleSurface(canvas, thumbnail = false) {
  const gl = !thumbnail && canvas.getContext('webgl', { alpha: false, depth: false, antialias: false });
  const points = new Float32Array((thumbnail ? 30000 : 415000) * 7);
  let count = 0;
  function dot(x, y, radius, r, g, b, intensity) {
    if (intensity < 0.004 || radius <= 0 || count >= points.length) return;
    points[count++] = x;
    points[count++] = y;
    points[count++] = radius;
    points[count++] = r;
    points[count++] = g;
    points[count++] = b;
    points[count++] = intensity;
  }
  function thread(x, y, x1, y1, w, r, g, b, alpha) {
    const dx = x1 - x,
      dy = y1 - y;
    const steps = Math.min(95, Math.ceil(Math.sqrt(dx * dx + dy * dy) / (1.53 * w)));
    for (let i = 0; i < steps; i++) dot(x + (i * dx) / steps, y + (i * dy) / steps, w, r, g, b, alpha);
  }
  function render() {
    if (!thumbnail) {
      const width = Math.min(
        gl ? 2400 : 1440,
        Math.max(1100, Math.round(canvas.clientWidth * window.devicePixelRatio)),
      );
      if (canvas.width !== width) {
        canvas.width = width;
        canvas.height = Math.round((width * 9) / 16);
      }
    }
    paint();
    count = 0;
  }
  const api = { dot, thread, render, thumbnail };
  let paint;
  // Splat a small, soft disc per grain into one raster. The fallback uses the
  // same coordinates and light intensities, without per-grain drawing calls.
  function software(output) {
    const ctx = output.getContext('2d', { alpha: false });
    let raster, packed;
    return () => {
      const width = Math.min(canvas.width, 1440),
        height = Math.round((width * canvas.height) / canvas.width);
      if (!raster || raster.width !== width || raster.height !== height) {
        if (output !== canvas) {
          output.width = width;
          output.height = height;
        }
        raster = ctx.createImageData(width, height);
        packed = new Uint32Array(raster.data.buffer);
      }
      packed.fill(0xff000000);
      const pix = raster.data,
        sx = width / 1600,
        sy = height / 900;
      for (let i = 0; i < count; i += 7) {
        const x = points[i] * sx,
          y = points[i + 1] * sy;
        const radius = Math.max(0.94, points[i + 2] * sx * 1.32);
        const decay = 1 / (radius * radius);
        const left = Math.max(0, Math.ceil(x - radius)),
          right = Math.min(width - 1, x + radius);
        const bottom = Math.min(height - 1, y + radius);
        const gain = points[i + 6] * (thumbnail ? 170 : 255);
        const red = points[i + 3] * gain,
          green = points[i + 4] * gain,
          blue = points[i + 5] * gain;
        for (let row = Math.max(0, Math.ceil(y - radius)); row <= bottom; row++) {
          const energy = 1 - (row - y) * (row - y) * decay;
          for (let col = left; col <= right; col++) {
            const d = energy - (col - x) * (col - x) * decay;
            if (d <= 0) continue;
            const index = 4 * (col + row * width);
            pix[index] += d * d * red;
            pix[index + 1] += d * d * green;
            pix[index + 2] += d * d * blue;
          }
        }
      }
      ctx.putImageData(raster, 0, 0);
    };
  }
  if (!gl) {
    paint = software(canvas);
    return api;
  }
  function init() {
    const program = gl.createProgram();
    function shader(type, source) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(program, sh);
    }
    shader(
      gl.VERTEX_SHADER,
      `
      attribute vec3 coord;
      attribute vec4 light;
      uniform float scale;
      varying vec4 energy;
      void main(){
        gl_Position=vec4(coord.x/800.-1.,1.-coord.y/450.,0.,1.);
        gl_PointSize=max(2.,coord.z*scale*5.);
        energy=light;
      }`,
    );
    shader(
      gl.FRAGMENT_SHADER,
      `
      precision mediump float;
      varying vec4 energy;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=dot(p,p);
        float core=exp(-47.*d);
        float halo=exp(-16.*d);
        gl_FragColor=vec4(energy.rgb*energy.a*(core+.16*halo),1.);
      }`,
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const scale = gl.getUniformLocation(program, 'scale');
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, points.byteLength, gl.DYNAMIC_DRAW);
    for (const [name, size, offset] of [
      ['coord', 3, 0],
      ['light', 4, 12],
    ]) {
      const index = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, size, gl.FLOAT, false, 28, offset);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    paint = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(scale, canvas.width / 1600);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, points.subarray(0, count));
      gl.drawArrays(gl.POINTS, 0, count / 7);
    };
  }
  // A canvas cannot change from WebGL to 2D in place. Keep the original
  // in the layout so the backup can follow resizes, even while paused.
  let backup;
  function recover() {
    if (backup) return;
    backup = document.createElement('canvas');
    backup.setAttribute('aria-hidden', 'true');
    canvas.after(backup);
    canvas.style.visibility = 'hidden';
    paint = software(backup);
    canvas.parentElement.dispatchEvent(new Event('redraw'));
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    recover();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    init();
    backup?.remove();
    backup = null;
    canvas.style.visibility = '';
    canvas.parentElement.dispatchEvent(new Event('redraw'));
  });
  if (gl.isContextLost()) recover();
  else init();
  return api;
}
