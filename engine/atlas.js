import {decodeDistrict} from './navigation.js';
import {streets,mapTexture} from './streets.js';
import {buildings} from './buildings.js';
import {CityGraph} from './graph.js';

export function drawOverview(c,img,frame,x,y,size){
  const [cx,cz,span]=frame,[ox,oz,full]=img.frame;
  const scale=size/span;
  c.fillStyle='#79aebb';c.fillRect(x,y,size,size);
  c.drawImage(img,x+size/2+(ox-cx-full/2)*scale,y+size/2+(cz-oz-full/2)*scale,full*scale,full*scale);
}

export class Atlas {
  constructor(meta,mesh,compact){
    this.meta=meta;this.mesh=mesh;this.compact=compact;this.step=meta.step;
    this.active=new Map();this.evictions=0;this.pending=false;
    this.image=new Image();this.image.frame=meta.frame;
    this.image.src='/atlas/overview.png';
    this.ready=this.image.decode();
  }
  async graph(origin){
    if(!this.transport){
      const res=await fetch('/atlas/graph.wr');
      if(!res.ok)throw Error('Could not load transport network');
      this.transport=new CityGraph(await res.arrayBuffer(),origin);
    }
    return this.transport;
  }
  here(p){
    return this.i===Math.floor(p.x/this.step)&&this.j===Math.floor(p.z/this.step);
  }
  async fetch(i,j){
    const response=await fetch('/atlas/'+i+'/'+j+'.wr');
    if(!response.ok)throw Error('Map cell unavailable');
    const bytes=await response.arrayBuffer();
    return {i,j,x:(i+.5)*this.step,z:(j+.5)*this.step,span:this.step,
      features:bytes.byteLength?decodeDistrict(bytes):[],fixtures:[],benches:[],empty:!bytes.byteLength};
  }
  build(tile){
    if(!this.mesh || tile.empty)return;
    const {x,z,span,features}=tile;
    const blocks=features.filter(f=>f.kind===1);
    const own=blocks.filter(f=>Math.floor((f.minX+f.maxX)/2/span)===tile.i && Math.floor((f.minZ+f.maxZ)/2/span)===tile.j);
    tile.group=this.mesh.captureGroup(()=>{
      tile.fixtures=streets(this.mesh,features,blocks,this.compact,tile.benches,tile);
      buildings(this.mesh,own,this.compact||own.length>200?2:true);
    });
  }
  // A narrow ring of low-detail rooftops and roads hides the edge of
  // the collision window. The ring has no actors or high-resolution assets.
  async horizon(i,j){
    const keys=[];
    for(let r=-2;r<=2;r++)for(let s=-2;s<=2;s++){
      if(Math.max(Math.abs(r),Math.abs(s))===2)keys.push([i+r,j+s]);
    }
    const remote=await Promise.all(keys.map(([u,v])=>{
      const key=u+':'+v;
      return this.active.get(key)??this.far?.get(key)??this.fetch(u,v);
    }));
    const mesh=this.mesh;
    const far=new Map(remote.map(t=>[t.i+':'+t.j,{...t,group:null,fixtures:[],benches:[]}]));
    if(!mesh)return {far};
    const scene=mesh.captureGroup(()=>{
      const span=5*this.step,cx=(i+.5)*this.step,cz=(j+.5)*this.step;
      // Extend the horizon beyond the outermost cells to the fog limit.
      const half=3100;
      mesh.material({lit:false});
      mesh.quad([cx-half,-2,cz-half],[cx+half,-2,cz-half],[cx+half,-2,cz+half],[cx-half,-2,cz+half],0xb7c5cb);
      const roads=[],blocks=[];
      for(const t of remote)for(const f of t.features){
        if(f.kind!==1)roads.push(f);
        else if(Math.floor((f.minX+f.maxX)/2/this.step)===t.i &&
                Math.floor((f.minZ+f.maxZ)/2/this.step)===t.j)blocks.push(f);
      }
      const base=mapTexture(roads,false,cx,cz,span,true);
      mesh.material({map:mesh.texture(base,{repeat:true}),lit:false});
      const h=span/2;
      mesh.quad([cx-h,-.35,cz+h],[cx+h,-.35,cz+h],[cx+h,-.35,cz-h],[cx-h,-.35,cz-h],0xffffff);
      mesh.material();
      for(const b of blocks){
        if(b.size<5 && (b.maxX-b.minX)*(b.maxZ-b.minZ)<100)continue;
        mesh.box((b.minX+b.maxX)/2,b.size/2,(b.minZ+b.maxZ)/2,
          b.maxX-b.minX,b.size,b.maxZ-b.minZ,b.flags&4?0x8398a0:0xc2b29c);
      }
    });
    return {far,scene};
  }
  async move(p){
    if(this.pending || this.here(p))return false;
    this.pending=true;
    const i=Math.floor(p.x/this.step),j=Math.floor(p.z/this.step);
    const next=new Map(),created=[];
    try{
      const tasks=[];
      for(let r=-1;r<=1;r++)for(let s=-1;s<=1;s++){
        const key=(i+r)+':'+(j+s);
        tasks.push(this.active.get(key)??this.far?.get(key)??this.fetch(i+r,j+s));
      }
      const all=await Promise.all(tasks);
      if(all[4].empty)throw Error('Outside the mapped area');
      for(const tile of all){
        const key=tile.i+':'+tile.j;
        if(!this.active.has(key)){
          created.push(tile);
          if(this.active.size)await new Promise(resolve=>requestAnimationFrame(resolve));
          this.build(tile);
        }
        next.set(key,tile);
      }
      const {far,scene}=await this.horizon(i,j);
      if(this.distant)this.mesh.dropGroup(this.distant);
      this.far=far;this.distant=scene;
      for(const [key,t] of this.active)if(!next.has(key)){
        if(t.group)this.mesh.dropGroup(t.group);
        this.evictions++;
      }
      this.active=next;this.i=i;this.j=j;this.x=(i+.5)*this.step;this.z=(j+.5)*this.step;
      const unique=new Map();
      for(const t of all)for(const f of t.features)unique.set(f.record,f);
      this.city=[...unique.values()];
      this.fixtures=all.flatMap(t=>t.fixtures);this.benches=all.flatMap(t=>t.benches);
      this.bytes=all.reduce((n,t)=>n+(t.group?.data.byteLength??0),0);
      return true;
    }catch(error){
      for(const t of created)if(t.group)this.mesh.dropGroup(t.group);
      throw error;
    }finally{this.pending=false}
  }
  contains(x,z){
    const t=this.active.get(Math.floor(x/this.step)+':'+Math.floor(z/this.step));
    return t&&!t.empty;
  }
  draw(cam,range){
    const mesh=this.mesh;
    if(this.distant)this.mesh.drawGroup(this.distant,cam,1600);
    for(const t of this.active.values()){
      if(t.group)mesh.drawGroup(t.group,cam,range);
    }
    mesh.bindGeometry(mesh.geometryBuffer);
  }
}
