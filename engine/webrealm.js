// WebRealm browser runtime. No dependencies, bundler or CDN.
export const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export const mix = (a, b, t) => a + (b - a) * t;
export const overlap = (x, z, radius, bx, bz, other) =>
  (x - bx) ** 2 + (z - bz) ** 2 <= (radius + other) ** 2;

export function random(seed = 1) {
  return () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
}

// Relative API calls keep games on the application's own origin.
export async function api(path, data, { method, signal } = {}) {
  const url = new URL(path, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) {
    throw new Error('Expected a local /api/ path');
  }
  const init = { method: method ?? (data === undefined ? 'GET' : 'POST'), signal };
  if (data !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
    init.body = JSON.stringify(data);
  }
  const response = await fetch(url, init);
  const value = [204, 205].includes(response.status) ? null : await response.json();
  if (!response.ok) {
    const err = new Error(value?.error ?? 'HTTP ' + response.status);
    err.status = response.status;
    err.body = value;
    throw err;
  }
  return value;
}

// Seconds throughout. Bound catch-up after a slow frame or a suspended tab.
export class Loop {
  constructor(update, draw, hz = 60) {
    if (!Number.isFinite(hz) || hz < 1 || hz > 240) throw new RangeError('Invalid tick rate');
    this.update = update;
    this.draw = draw;
    this.dt = 1 / hz;
    this.frame = null;
  }
  start() {
    if (this.frame !== null) return;
    let last = performance.now(), lag = 0;
    const tick = now => {
      this.frame = requestAnimationFrame(tick);
      const elapsed = clamp((now - last) / 1000, 0, .15);
      last = now;
      lag += elapsed;
      while (lag >= this.dt) {
        this.update(this.dt);
        lag -= this.dt;
      }
      this.draw(lag / this.dt, elapsed);
    };
    this.frame = requestAnimationFrame(tick);
  }
  stop() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }
}

export class Controls {
  constructor(surface) {
    this.keys = new Set();
    this.pointer = null;
    this.events = new AbortController();
    const options = { signal: this.events.signal };
    window.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches('input,textarea,select,[contenteditable]')) return;
      this.keys.add(e.code);
      if (['ArrowRight','ArrowLeft'].includes(e.code)) e.preventDefault();
    }, options);
    window.addEventListener('keyup', e => this.keys.delete(e.code), options);
    window.addEventListener('blur', () => this.clear(), options);
    const move = e => {
      if (this.pointer?.id !== e.pointerId) return;
      const r = surface.getBoundingClientRect();
      this.pointer.x = clamp((e.clientX - r.left) / r.width, 0, 1);
      this.pointer.y = clamp((e.clientY - r.top) / r.height, 0, 1);
    };
    surface.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0 || e.target.closest('button,a,input')) return;
      surface.setPointerCapture(e.pointerId);
      this.pointer = { id: e.pointerId };
      move(e);
    }, options);
    surface.addEventListener('pointermove', move, options);
    for (const event of ['pointerup','lostpointercapture','pointercancel']) {
      surface.addEventListener(event, e => {
        if (e.pointerId === this.pointer?.id) this.pointer = null;
      }, options);
    }
  }
  get axis() {
    const down = (...codes) => Number(codes.some(key => this.keys.has(key)));
    return down('ArrowRight','KeyD') - down('ArrowLeft','KeyA');
  }
  clear() { this.keys.clear(); this.pointer = null; }
  dispose() { this.events.abort(); this.clear(); }
}

export class Surface {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }
  resize(width, height, ratio = Math.min(window.devicePixelRatio || 1, 2)) {
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return this.ctx;
  }
  clear() { this.ctx.clearRect(0, 0, this.width, this.height); }
  sprite(image, x, y, w, h, angle = 0) {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.drawImage(image, -w / 2, -h / 2, w, h);
    c.restore();
  }
}

// Batched flat-shaded geometry. X right, Y up, Z forward. GPU depth testing
// and perspective division handle occlusion, including intersecting triangles.
const vertex = `
  attribute vec3 position;
  attribute vec3 color;
  uniform vec3 eye;
  uniform vec4 lens;
  varying vec3 tint;
  void main(){
    vec3 p = position - eye;
    gl_Position = vec4(p.x*lens.x, p.y*lens.y+p.z*lens.z,
                       p.z*1.002 - .4004, p.z);
    tint = mix(color,vec3(.89,.44,.54),smoothstep(lens.w*.20,lens.w,p.z)*.90);
  }`;
const fragment = `
  precision mediump float;
  varying vec3 tint;
  void main(){gl_FragColor=vec4(tint,1.0);}`;

export class Mesh {
  constructor(canvas) {
    this.canvas = canvas;
    this.data = new Float32Array(65536);
    this.used = 0;
    const gl = this.gl = canvas.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) throw new Error('WebGL unavailable');
    this.init();
    canvas.addEventListener('webglcontextlost', event => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.init());
  }
  init() {
    const gl = this.gl, program = this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    for (const [name, offset] of [['position', 0], ['color', 12]]) {
      const id = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id, 3, gl.FLOAT, false, 24, offset);
    }
    this.eye = gl.getUniformLocation(program, 'eye');
    this.lens = gl.getUniformLocation(program, 'lens');
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
  }
  resize(width, height, ratio = Math.min(window.devicePixelRatio || 1, 1.75)) {
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
  }
  begin({ x = 0, y = 0, z = 0, focal = .85, horizon = .5, fog = 155 } = {}) {
    const gl = this.gl;
    this.used = 0;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(this.eye, x, y, z);
    gl.uniform4f(this.lens, 2 * focal * this.canvas.height / this.canvas.width, 2 * focal, 1 - 2 * horizon, fog);
  }
  tri(a,b,c,color) {
    if (this.used + 18 > this.data.length) {
      const larger = new Float32Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
    }
    const r = (color >> 16 & 255) / 255, g = (color >> 8 & 255) / 255, bl = (color & 255) / 255;
    const d = this.data;
    for (const p of [a,b,c]) {
      d[this.used++] = p[0]; d[this.used++] = p[1]; d[this.used++] = p[2];
      d[this.used++] = r; d[this.used++] = g; d[this.used++] = bl;
    }
  }
  quad(a,b,c,d,color) {
    this.tri(a,b,c,color);
    this.tri(a,c,d,color);
  }
  box(x,y,z,w,h,d,color) {
    const p = (a,b,c) => [x+a*w/2,y+b*h/2,z+c*d/2];
    for (const i of [-1,1]) {
      this.quad(p(-1,-1,i),p(-1,1,i),p(1,1,i),p(1,-1,i),color);
      this.quad(p(i,-1,-1),p(i,1,-1),p(i,1,1),p(i,-1,1),color);
      this.quad(p(-1,i,-1),p(1,i,-1),p(1,i,1),p(-1,i,1),color);
    }
  }
  end() {
    const gl = this.gl;
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0,this.used), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, this.used/6);
  }
}
