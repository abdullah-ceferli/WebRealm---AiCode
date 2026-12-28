import { Geometry, clamp, mix, random } from '/webrealm.js';

const SIZE=64, CELLS=16, STEP=SIZE/CELLS, SIDE=CELLS+1;
const key=(x,z)=>x+','+z;
const cell=x=>Math.floor(x/SIZE);
const tint=(c,f)=>[16,8,0].reduce((n,k)=>n|(Math.min(255,Math.round((c>>k&255)*f))<<k),0);

function decode(buffer,x,z) {
  const v=new DataView(buffer);
  if (v.byteLength!==16+2*SIDE*SIDE || v.getUint32(0)!==0x57525431 ||
      v.getInt32(4,true)!==x || v.getInt32(8,true)!==z || v.getInt32(12,true)!==CELLS)
    throw new Error('Invalid WebRealm tile');
  const heights=new Float32Array(SIDE*SIDE);
  for(let i=0;i<heights.length;i++) heights[i]=v.getInt16(16+2*i,true)/16;
  return heights;
}

function heightAt(tile,x,z) {
  const u=clamp((x-tile.x*SIZE)/STEP,0,CELLS), v=clamp((z-tile.z*SIZE)/STEP,0,CELLS);
  const i=Math.min(CELLS-1,Math.floor(u)), j=Math.min(CELLS-1,Math.floor(v));
  const h=tile.heights, k=j*SIDE+i;
  return mix(mix(h[k],h[k+1],u-i),mix(h[k+SIDE],h[k+SIDE+1],u-i),v-j);
}

function pine(g,x,y,z,size,shade,lod) {
  const crown=(low,high,r,color)=>{
    const tip=[x,y+size*high,z], a=size*r, b=y+size*low;
    const p=[[x-a,b,z],[x,b,z+a],[x+a,b,z],[x,b,z-a]];
    for (let i=0;i<4;i++) g.tri(p[i],p[(i+1)%4],tip,i===0?tint(color,.87):color);
  };
  if(lod===1) g.box(x,y,z,size*.064,size*.8,size*.064,0x714331);
  crown(lod===1?.13:-.1,.84,.28,shade);
  if(lod<4) crown(.43,1,.21,tint(shade,1.18));
  g.tri([x-size*.2,y+.18,z],[x+size*.2,y+.18,z],[x-size*.64,y+.12,z-size*.45],0x4c8367);
}

// A lower-detail tile still includes every sample along its outside edges.
// Connect the intermediate edge samples to a shared centre to avoid cracks.
function bake(tile,seed) {
  const g=new Geometry(8192), s=tile.lod, h=tile.heights;
  const ox=tile.x*SIZE,oz=tile.z*SIZE;
  const vertex=(i,j)=>[ox+i*STEP,h[j*SIDE+i],oz+j*STEP];
  const base=seed^Math.imul(tile.x,73856093)^Math.imul(tile.z,19349663);
  const rand=random(base);
  function face(a,b,c) {
    const y=(a[1]+b[1]+c[1])/3;
    const slope=Math.abs(a[1]-c[1])+Math.abs(a[1]-b[1]);
    const color=y<1.6?0xffd693:y>23?0xe6e3cf:y>18 || slope>4*s?0x9caba1:
      y>12?0xafd173:y>7?0x9aca67:y>4?0x82bf69:0x69b87b;
    g.tri(a,b,c,tint(color,.94+rand()*.10));
  }
  for(let j=0;j<CELLS;j+=s)for(let i=0;i<CELLS;i+=s){
    const corners=[[i,j],[i+s,j],[i+s,j+s],[i,j+s]];
    if(s===1 || (i && j && i+s<CELLS && j+s<CELLS)){
      const [a,b,c,d]=corners.map(p=>vertex(...p));
      face(a,b,c);face(c,d,a);
    } else {
      const mid=vertex(i+s/2,j+s/2);
      for(let k=0;k<4;k++){
        const [x,z]=corners[k], [u,v]=corners[(k+1)%4];
        const border=(x===u&&(x===0||x===CELLS))||(z===v&&(z===0||z===CELLS));
        const steps=border?s:1;
        let a=vertex(x,z);
        for(let n=1;n<=steps;n++){
          const b=vertex(mix(x,u,n/steps),mix(z,v,n/steps));
          face(mid,a,b);a=b;
        }
      }
    }
  }
  // Foliage positions do not change when the detail level changes.
  const foliage=random(base^0x71acb0);
  for(let i=0;i<(s===1?48:s===2?28:13);i++){
    const x=ox+foliage()*SIZE, z=oz+foliage()*SIZE, y=heightAt(tile,x,z);
    const size=2.4+foliage()*5.2, r=foliage();
    if(y<1.4 || y>20 || Math.abs(Math.sin(x*.074)+Math.cos(z*.088))<.48) continue;
    if(r<.2) {
      const peak=[x,y+size*.29,z];
      const a=[x-size*.27,y-.45,z], b=[x,y-.35,z+size*.22], c=[x+size*.22,y-.3,z], d=[x,y-.5,z-size*.26];
      g.tri(a,b,peak,0x9b9e91);g.tri(b,c,peak,0xd5c9ac);
      g.tri(c,d,peak,0xb0b4a7);g.tri(d,a,peak,0x879194);
    } else pine(g,x,y,z,size,r<.29?0xffa44c:r<.65?0x23846e:0x166960,s);
  }
  const land=g.pack();
  const water=new Geometry(512);
  if(h.some(y=>y<=0)){
    water.quad([ox,0,oz],[ox+SIZE,0,oz],[ox+SIZE,0,oz+SIZE],[ox,0,oz+SIZE],0x39b8c5);
    for(let i=0;i<55;i++){
      const x=ox+rand()*61,z=oz+rand()*64;
      water.tri([x,.045,z],[x+rand()*3,.045,z],[x+1,.045,z+.14],i%3?0x79d6d1:0xd4ede0);
    }
  }
  tile.land=land;tile.water=water.pack();
  tile.built=tile.lod;
}

// Only the current square of interest owns tiles or requests. A late response
// cannot replace a new tile with the same coordinates after a return journey.
export class Terrain {
  constructor(config,load=globalThis.fetch.bind(globalThis)) {
    this.radius=Math.min(config.radius,matchMedia('(pointer:coarse)').matches?2:4);
    this.bound=config.size/(2*SIZE);
    this.seed=config.seed;
    this.load=load;
    this.tiles=new Map();
    this.active=0;this.evicted=0;this.received=0;
  }
  focus(x,z){
    const cx=cell(x),cz=cell(z),r=this.radius;
    if(cx===this.cx && cz===this.cz)return;
    this.cx=cx;this.cz=cz;
    for(const [id,tile] of this.tiles) {
      if(Math.max(Math.abs(tile.x-cx),Math.abs(tile.z-cz))>r){
        this.tiles.delete(id);tile.request?.abort();this.evicted++;
      }
    }
    for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){
      const x=cx+i,z=cz+j;
      if(x < -this.bound || z < -this.bound || x>=this.bound || z>=this.bound)continue;
      const id=key(x,z);
      const tile=this.tiles.get(id) || {id,x,z};
      tile.distance=Math.max(Math.abs(i),Math.abs(j));
      tile.lod=tile.distance<=1?1:tile.distance===2?2:4;
      this.tiles.set(id,tile);
    }
    this.queue=[...this.tiles.values()].sort((a,b)=>a.distance-b.distance);
    this.pump();
  }
  pump(){
    while(this.active<5){
      const tile=this.queue.find(t=>!t.heights && !t.request && !t.error);
      if(!tile)break;
      this.fetchTile(tile);
    }
  }
  async fetchTile(t){
    const controller=t.request=new AbortController();
    const timer=setTimeout(()=>controller.abort(),10000);
    this.active++;
    try {
      const res=await this.load('/tiles/'+t.x+'/'+t.z+'.wr',{signal:controller.signal});
      if(!res.ok)throw new Error('Tile request failed');
      const bytes=await res.arrayBuffer();
      if(this.tiles.get(t.id)===t){
        t.heights=decode(bytes,t.x,t.z);this.received+=bytes.byteLength;
      }
    } catch (error) {
      if(this.tiles.get(t.id)===t){
        t.error=true;
        console.warn('Failed to load terrain',t.id,error.message);
      }
    } finally {
      clearTimeout(timer);this.active--;t.request=null;this.pump();
    }
  }
  retry(){
    for(const t of this.tiles.values())t.error=false;
    this.pump();
  }
  prepare(limit=2){
    for(const t of this.queue)if(t.heights && t.built!==t.lod){
      bake(t,this.seed);
      if(--limit===0)break;
    }
  }
  height(x,z){
    const t=this.tiles.get(key(cell(x),cell(z)));
    return t?.heights?Math.max(0,heightAt(t,x,z)):null;
  }
  draw(mesh,cam){
    const dx=Math.sin(cam.yaw),dz=Math.cos(cam.yaw);
    mesh.material({cast:false});
    const visible=this.queue.filter(t=>t.land && ((t.x+.5)*SIZE-cam.x)*dx+((t.z+.5)*SIZE-cam.z)*dz > -51);
    for(const t of visible)mesh.append(t.land);
    mesh.material({cast:false,lit:false});
    for(const t of visible)mesh.append(t.water);
  }
  stats(){
    let bytes=0,ready=0,errors=0;
    const lods=[0,0,0];
    for(const t of this.tiles.values()){
      if(t.land){ready++;lods[Math.log2(t.built)]++}
      bytes+=(t.heights?.byteLength||0)+(t.land?.byteLength||0)+(t.water?.byteLength||0);
      if(t.error)errors++;
    }
    return {ready,errors,lods,bytes,total:this.tiles.size,evicted:this.evicted,received:this.received};
  }
}
