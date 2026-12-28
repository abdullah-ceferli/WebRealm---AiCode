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
    // Avoid browser panning during a drag, without disabling zoom on the page.
    const oldAction = surface.style.touchAction;
    surface.style.touchAction = 'none';
    this.events.signal.addEventListener('abort', () => { surface.style.touchAction = oldAction; });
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

// World coordinates are X right, Y up and Z forward. All angles are radians.
export class Camera {
  constructor(options = {}) {
    Object.assign(this, {
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, focal: .85, horizon: .5,
      near: .2, far: 200, fog: 155, fogColor: 0xe3708a,
    }, options);
  }
  lookAt(x, y, z) {
    const dx = x - this.x, dy = y - this.y, dz = z - this.z;
    if (dx || dy || dz) {
      if (dx || dz) this.yaw = Math.atan2(dx, dz);
      this.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    return this;
  }
  // Column-major inverse rotation, with roll about the viewing direction.
  basis() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cr = Math.cos(this.roll), sr = Math.sin(this.roll);
    return [
      cr*cy - sr*sy*sp, -sr*cy - cr*sy*sp, sy*cp,
      sr*cp, cr*cp, sp,
      -cr*sy - sr*cy*sp, sr*sy - cr*cy*sp, cy*cp
    ];
  }
}

const vertex = `
  attribute vec3 position;
  attribute vec3 color;
  attribute vec3 normal;
  attribute vec2 uv;
  uniform vec3 eye, sun, sunlight;
  uniform mat3 view;
  uniform vec4 lens;
  uniform vec2 depth;
  uniform float ambient, plane;
  uniform bool shade, shadow;
  varying mediump vec3 tint;
  varying mediump vec2 texCoord;
  varying mediump float haze;
  varying mediump vec2 detailUV;
  void main() {
    vec3 world = position;
    if (shadow) world -= sun * (max(position.y - plane, 0.0) / max(sun.y, 0.001));
    vec3 p = view * (world - eye);
    gl_Position = vec4(p.x*lens.x, p.y*lens.y + p.z*lens.z,
                       p.z*depth.x + depth.y, p.z);
    texCoord = uv;
    detailUV = position.xz * 0.125;
    haze = smoothstep(lens.w*.20, lens.w, p.z);
    // Double-sided facets, including v0.1 geometry with mixed winding.
    vec3 n = dot(normal, eye-position) < 0.0 ? -normal : normal;
    tint = color;
    if (shade) tint *= ambient + sunlight * max(dot(n, sun), 0.0);
  }`;

const fragment = `
  precision mediump float;
  uniform sampler2D image, detail;
  uniform bool useDetail;
  uniform vec3 fogColor;
  uniform vec4 shadowColor;
  uniform bool shadow, textured;
  varying mediump vec2 texCoord;
  varying mediump vec3 tint;
  varying mediump float haze;
  varying mediump vec2 detailUV;
  void main() {
    vec4 texel = textured ? texture2D(image, texCoord) : vec4(1.0);
    if (texel.a < .5) discard;
    if (useDetail) texel.rgb *= 0.55 + texture2D(detail, detailUV).rgb * 0.90;
    if (shadow) gl_FragColor = vec4(shadowColor.rgb, shadowColor.a*(1.0-haze));
    else gl_FragColor = vec4(mix(tint*texel.rgb, fogColor, haze*.90), 1.0);
  }`;

const rgb = c => [(c >> 16 & 255)/255, (c >> 8 & 255)/255, (c & 255)/255];
const stride = 11, uv0 = [0,0], uv1 = [1,0], uv2 = [1,1], uv3 = [0,1];
const quadUV = [uv0,uv1,uv2,uv3];
const powerOfTwo = n => n > 0 && (n & (n-1)) === 0;

export class Geometry {
  constructor(capacity=2048) {
    this.data = new Float32Array(capacity);
    this.used = 0;
    this.maps = new Set();
    this.batches = [];
    this.material();
  }
  material({map=null,lit=true,cast=true}={}) {
    if (map && !this.maps.has(map)) throw new Error('Unknown texture');
    this.map = map;
    this.lit = lit;
    this.cast = cast;
  }
  reserve(vertices) {
    let batch = this.batches[this.batches.length-1];
    if (!batch || batch.map!==this.map || batch.lit!==this.lit || batch.cast!==this.cast) {
      batch={map:this.map,lit:this.lit,cast:this.cast,first:this.used/stride,count:0};
      this.batches.push(batch);
    }
    batch.count+=vertices;
    const required = this.used + vertices*stride;
    if (required > this.data.length) {
      const larger = new Float32Array(Math.max(required,this.data.length * 2));
      larger.set(this.data);
      this.data = larger;
    }
  }
  // Reuse the packed vertices of a static object with the current material.
  append(data) {
    if (!data.length) return;
    if (!(data instanceof Float32Array) || data.length % (3*stride)) throw new Error('Expected complete triangles');
    this.reserve(data.length/stride);
    this.data.set(data,this.used);
    this.used+=data.length;
  }
  pack() { return this.data.slice(0,this.used); }
  tri(a,b,c,color=0xffffff,ta=uv0,tb=uv1,tc=uv2) {
    this.reserve(3);
    const ax=b[0]-a[0],ay=b[1]-a[1],az=b[2]-a[2];
    const bx=c[0]-a[0],by=c[1]-a[1],bz=c[2]-a[2];
    const nx=ay*bz-az*by,ny=az*bx-ax*bz,nz=ax*by-ay*bx;
    const inv=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1);
    const r=(color>>16&255)/255,g=(color>>8&255)/255,bl=(color&255)/255;
    const d=this.data;
    let j=this.used;
    for(let i=0;i<3;i++){
      const p=i===0?a:i===1?b:c, uv=i===0?ta:i===1?tb:tc;
      d[j++]=p[0]; d[j++]=p[1]; d[j++]=p[2];
      d[j++]=r; d[j++]=g; d[j++]=bl;
      d[j++]=nx*inv; d[j++]=ny*inv; d[j++]=nz*inv;
      d[j++]=uv[0]; d[j++]=uv[1];
    }
    this.used=j;
  }
  quad(a,b,c,d,color,uv=quadUV) {
    this.tri(a,b,c,color,uv[0],uv[1],uv[2]);
    this.tri(a,c,d,color,uv[0],uv[2],uv[3]);
  }
  box(x,y,z,w,h,d,color) {
    const p = (a,b,c) => [x+a*w/2,y+b*h/2,z+c*d/2];
    for (const i of [-1,1]) {
      this.quad(p(-1,-1,i),p(-1,1,i),p(1,1,i),p(1,-1,i),color);
      this.quad(p(i,-1,-1),p(i,1,-1),p(i,1,1),p(i,-1,1),color);
      this.quad(p(-1,i,-1),p(1,i,-1),p(1,i,1),p(-1,i,1),color);
    }
  }
}

export class Mesh extends Geometry {
  constructor(canvas,{stencil=false}={}) {
    super(65536);
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl', {
      antialias: true, alpha: true, premultipliedAlpha: false, stencil
    });
    if (!gl) throw new Error('WebGL unavailable');
    this.init();
    canvas.addEventListener('webglcontextlost', event => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.init());
  }
  init() {
    const gl = this.gl, program = this.program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      const high=gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT).precision>0;
      gl.shaderSource(shader,high?source.replaceAll('varying mediump vec2','varying highp vec2'):source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    this.geometryBuffer=gl.createBuffer();
    this.actorBuffer=gl.createBuffer();
    this.attributes=[['position',3,0],['color',3,3],['normal',3,6],['uv',2,9]]
      .map(([name,count,offset])=>[gl.getAttribLocation(program,name),count,offset]);
    this.bindGeometry(this.geometryBuffer);
    this.u = {};
    for (const name of ['eye','view','lens','depth','sun','sunlight','ambient','plane',
                        'shade','shadow','fogColor','shadowColor','textured','image','detail','useDetail']) {
      this.u[name] = gl.getUniformLocation(program, name);
    }
    gl.uniform1i(this.u.image, 0);
    gl.uniform1i(this.u.detail, 1);
    this.stencil=gl.getParameter(gl.STENCIL_BITS)>0;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    // WebGL requires a complete sampler even for untextured draw calls.
    this.white = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,this.white);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,this.white);
    gl.activeTexture(gl.TEXTURE0);
    for (const map of this.maps) this.upload(map);
    for(const group of this.groups??[])this.uploadGroup(group);
    this.bindGeometry(this.geometryBuffer);
    if (this.staticScene) gl.bufferData(gl.ARRAY_BUFFER,this.staticScene.data,gl.STATIC_DRAW);
  }
  bindGeometry(buffer) {
    const gl=this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    for(const [id,count,offset] of this.attributes){
      gl.enableVertexAttribArray(id);
      gl.vertexAttribPointer(id,count,gl.FLOAT,false,stride*4,offset*4);
    }
  }
  sharedTexture(key,make,options){
    this.cache??=new Map();
    if(!this.cache.has(key))this.cache.set(key,this.texture(make(),options));
    return this.cache.get(key);
  }
  uploadGroup(group){
    const gl=this.gl;
    group.buffer=gl.createBuffer();
    this.bindGeometry(group.buffer);
    gl.bufferData(gl.ARRAY_BUFFER,group.data,gl.STATIC_DRAW);
  }
  captureGroup(make){
    this.groups??=new Set();
    this.used=0;this.batches=[];this.material();
    const before=new Set(this.maps);
    make();
    const group=this.partition();
    const shared=new Set(this.cache?.values());
    group.maps=[...this.maps].filter(t=>!before.has(t)&&!shared.has(t));
    this.uploadGroup(group);
    this.groups.add(group);
    this.used=0;this.batches=[];this.data=new Float32Array(65536);
    this.bindGeometry(this.geometryBuffer);
    return group;
  }
  dropGroup(group){
    if(!this.groups.delete(group))return;
    for(const t of group.maps)this.release(t);
    this.gl.deleteBuffer(group.buffer);
  }
  drawGroup(group,cam,range){
    this.bindGeometry(group.buffer);
    this.drawBatches(this.visible(group.batches,cam,range),false);
  }
  texture(source, {repeat=false,anisotropy=1}={}) {
    const w = source.naturalWidth ?? source.width, h = source.naturalHeight ?? source.height;
    if (!w || !h || Math.max(w,h)>this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE))
      throw new RangeError('Use a loaded image or canvas within the GPU size limit');
    if (repeat && !(powerOfTwo(w) && powerOfTwo(h)))
      throw new RangeError('Repeating WebGL 1 textures need power-of-two dimensions');
    const map = {source,repeat,anisotropy};
    this.upload(map);
    this.maps.add(map);
    return map;
  }
  upload(map) {
    const gl = this.gl;
    map.handle = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,map.handle);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,map.source);
    const wrap = map.repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, map.repeat ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (map.repeat) gl.generateMipmap(gl.TEXTURE_2D);
    const ext=map.anisotropy>1 && gl.getExtension('EXT_texture_filter_anisotropic');
    if(ext)gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(map.anisotropy,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  }
  release(map) {
    if (this.maps.delete(map)) this.gl.deleteTexture(map.handle);
  }
  resize(width, height, ratio = Math.min(window.devicePixelRatio || 1, 1.75)) {
    const scale = Math.min(ratio, Math.sqrt(3000000 / Math.max(1,width*height)));
    this.canvas.width = Math.max(1,Math.round(width*scale));
    this.canvas.height = Math.max(1,Math.round(height*scale));
  }
  begin(camera={}, light=null) {
    const cam = camera instanceof Camera ? camera : new Camera(camera);
    const {x,y,z,focal,horizon,fog,near,far,fogColor} = cam;
    if (!(near>0 && far>near && focal>0 && fog>0)) throw new RangeError('Invalid camera lens');
    const gl = this.gl, u = this.u;
    this.used = 0;
    this.batches.length = 0;
    this.material();
    gl.viewport(0,0,this.canvas.width,this.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3f(u.eye,x,y,z);
    gl.uniformMatrix3fv(u.view,false,cam.basis());
    gl.uniform4f(u.lens,2*focal*this.canvas.height/this.canvas.width,2*focal,1-2*horizon,fog);
    gl.uniform2f(u.depth,(far+near)/(far-near),-2*near*far/(far-near));
    gl.uniform3fv(u.fogColor,rgb(fogColor));
    const sun = light?.direction ?? [0,1,0];
    const length = Math.hypot(...sun);
    if (sun.length!==3 || !Number.isFinite(length) || !length) throw new RangeError('Invalid light direction');
    gl.uniform3fv(u.sun,sun.map(v=>v/length));
    gl.uniform3fv(u.sunlight,rgb(light?.color ?? 0xffffff).map(v=>v*(light?.strength ?? .65)));
    gl.uniform1f(u.ambient,light?.ambient ?? .52);
    this.lighting = Boolean(light);
    const shadow = light?.shadow;
    this.shadows = Boolean(shadow) && sun[1]/length > .01;
    if (this.shadows) {
      gl.uniform1f(u.plane,shadow.y ?? 0);
      gl.uniform4f(u.shadowColor,...rgb(shadow.color ?? 0x10162c),clamp(shadow.opacity ?? .40,0,1));
    }
  }
  // Bin static triangles once. Each bin keeps the complete triangle bounds,
  // including tall roofs and long segments straddling a cell boundary.
  partition(width=96) {
    const out=new Float32Array(this.used),batches=[];
    let dst=0;
    for(const batch of this.batches){
      if(batch.count<3000){
        out.set(this.data.subarray(batch.first*stride,(batch.first+batch.count)*stride),dst);
        batches.push({...batch,first:dst/stride});
        dst+=batch.count*stride;
        continue;
      }
      const cells=new Map();
      for(let i=batch.first*stride;i<(batch.first+batch.count)*stride;i+=33){
        const k=Math.floor(this.data[i]/width)*65536+Math.floor(this.data[i+2]/width);
        let cell=cells.get(k);
        if(!cell){cell=[];cells.set(k,cell)}
        cell.push(i);
      }
      for(const indices of cells.values()){
        const first=dst/stride;
        let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity,high=0;
        for(const i of indices){
          for(let j=i;j<i+33;j+=11){
            const x=this.data[j],z=this.data[j+2];
            minX=Math.min(minX,x);minZ=Math.min(minZ,z);high=Math.max(high,this.data[j+1]);
            maxX=Math.max(maxX,x);maxZ=Math.max(maxZ,z);
          }
          out.set(this.data.subarray(i,i+33),dst);dst+=33;
        }
        const x=(minX+maxX)*.5,z=(minZ+maxZ)*.5,r=Math.hypot(maxX-x,maxZ-z);
        batches.push({...batch,first,count:dst/stride-first,bounds:{x,z,r,high}});
      }
    }
    return {data:out,batches};
  }
  visible(batches,cam,range){
    const {yaw,pitch,focal}=cam,s=Math.sin(yaw),c=Math.cos(yaw);
    const slope=this.canvas.width/(2*focal*this.canvas.height),pad=Math.hypot(1,slope);
    const up=Math.sin(pitch),forward=Math.cos(pitch);
    const list=[];
    for(const b of batches){
      if(b.bounds){
        const {x,z,r,high}=b.bounds,dx=x-cam.x,dz=z-cam.z;
        if(dx*dx+dz*dz>(range+r)**2)continue;
        const depth=(dx*s+dz*c)*forward+Math.max(-cam.y*up,(high-cam.y)*up);
        if(depth+r<0||Math.abs(dx*c-dz*s)>slope*depth+pad*r)continue;
      }
      this.submitted+=b.count/3;
      list.push(b);
    }
    return list;
  }
  // Reuse one GPU upload for a static city. begin() still updates the view,
  // sunlight and fog. A normal end() returns to streaming geometry.
  retain(spatial=false) {
    const gl=this.gl;
    this.staticScene=spatial?this.partition():{data:this.pack(),batches:this.batches.slice()};
    gl.bufferData(gl.ARRAY_BUFFER,this.staticScene.data,gl.STATIC_DRAW);
    this.data=new Float32Array(65536);
    this.batches=[];
    this.used=0;
  }
  // Draw moving geometry over the retained world without replacing its GPU
  // buffer. The second buffer uses the same view and the same depth test.
  drawActors() {
    if(!this.staticScene)throw new Error('Call retain before drawActors');
    const gl=this.gl;
    this.bindGeometry(this.actorBuffer);
    gl.bufferData(gl.ARRAY_BUFFER,this.data.subarray(0,this.used),gl.STREAM_DRAW);
    if(this.shadows){
      // Actor shadows blend into the opaque world already in the depth buffer.
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.depthFunc(gl.LESS);
    }
    this.drawBatches(this.batches,this.shadows,this.stencil);
    if(this.shadows){gl.disable(gl.BLEND);gl.depthFunc(gl.LEQUAL)}
    this.bindGeometry(this.geometryBuffer);
  }
  replay(castShadows=this.shadows,cam=null,range=Infinity) {
    if(!this.staticScene)throw new Error('Call retain before replay');
    this.submitted=0;
    const batches=this.staticScene.batches;
    this.drawBatches(cam?this.visible(batches,cam,range):batches,castShadows);
  }
  end() {
    const gl=this.gl;
    this.staticScene=null;
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0,this.used), gl.DYNAMIC_DRAW);
    this.drawBatches(this.batches);
  }
  drawBatches(batches,castShadows=this.shadows,mask=false) {
    const gl=this.gl,u=this.u;
    // Project casters before the opaque pass. Depth resolves the silhouette
    // once, so overlapping faces do not darken the same shadow repeatedly.
    for (let pass=castShadows?1:0; pass>=0; pass--) {
      if(pass && mask){
        // Every shadowed sample is tinted once even if many projected faces
        // overlap. Do not write the shadow plane into the opaque depth buffer.
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL,0,0xff);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.INCR);
        gl.depthMask(false);
      }
      gl.uniform1i(u.shadow,pass);
      for (const batch of batches) {
        if (pass && !batch.cast) continue;
        gl.uniform1i(u.shade,!pass && this.lighting && batch.lit);
        gl.uniform1i(u.textured,Boolean(batch.map));
        gl.uniform1i(u.useDetail,Boolean(batch.map?.detail));
        if(batch.map?.detail){
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D,batch.map.detail.handle);
          gl.activeTexture(gl.TEXTURE0);
        }
        gl.bindTexture(gl.TEXTURE_2D,batch.map?.handle ?? this.white);
        gl.drawArrays(gl.TRIANGLES,batch.first,batch.count);
      }
      if(pass && mask){
        gl.disable(gl.STENCIL_TEST);
        gl.depthMask(true);
      }
    }
  }
}
