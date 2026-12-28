// A WRC1 vertex shared by two ways is a junction. A visual intersection
// with no shared vertex (such as a bridge over a road) is not a connection.
export const distance=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);
export const heading=(a,b)=>Math.atan2(b.x-a.x,b.z-a.z);
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function project(p,edge){
  const t=Math.min(edge.length,Math.max(0,(p.x-edge.a.x)*edge.dx+(p.z-edge.a.z)*edge.dz));
  const x=edge.a.x+t*edge.dx,z=edge.a.z+t*edge.dz;
  return {x,z,t,edge,gap:Math.hypot(x-p.x,z-p.z)};
}

// Priority queue for shortest paths. Multiple entries per vertex are fine,
// since a popped entry with an outdated distance is ignored.
export class Frontier {
  heap=[];
  push(node,d){
    const h=this.heap;
    let i=h.length;
    while(i && h[(i-1)>>1].d>d){h[i]=h[(i-1)>>1];i=(i-1)>>1}
    h[i]={node,d};
  }
  pop(){
    const h=this.heap,first=h[0],last=h.pop();
    if(h.length){
      let i=0,j;
      while((j=2*i+1)<h.length){
        if(h[j+1]?.d<h[j].d)j++;
        if(last.d<=h[j].d)break;
        h[i]=h[j];i=j;
      }
      h[i]=last;
    }
    return first;
  }
}

export class Network {
  constructor(features,walk=false){
    this.walk=walk;
    const vertices=new Map();
    const vertex=([x,z])=>{
      const key=x+','+z;
      if(!vertices.has(key))vertices.set(key,{x,z,id:vertices.size,links:[],neighbours:[]});
      return vertices.get(key);
    };
    this.edges=[];
    for(const f of features){
      if(walk?f.kind!==4&&f.kind!==8:!(f.kind===2||f.kind===3)||f.size<2.5)continue;
      for(const path of f.paths)for(let i=1;i<path.length;i++){
        const a=vertex(path[i-1]),b=vertex(path[i]),length=distance(a,b);
        if(length<.05)continue;
        const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length;
        const edge={a,b,length,dx,dz,f,forward:walk||!(f.flags&16),back:walk||!(f.flags&8)};
        this.edges.push(edge);
        a.neighbours.push(b);b.neighbours.push(a);
        if(edge.forward)a.links.push({from:a,to:b,edge,dx,dz});
        if(edge.back)b.links.push({from:b,to:a,edge,dx:-dx,dz:-dz});
      }
    }
    this.nodes=[...vertices.values()];
    let largest=0;
    for(const start of this.nodes){
      if(start.group!==undefined)continue;
      const queue=[start];start.group=start.id;
      for(const node of queue)for(const next of node.neighbours){
        if(next.group!==undefined)continue;
        next.group=start.id;queue.push(next);
      }
      if(queue.length>largest){this.main=start.id;largest=queue.length}
    }
  }
  mainRoads(){
    return new Set(this.edges.filter(e=>e.a.group===this.main).map(e=>e.f));
  }
  nearest(p,group){
    let best=null;
    for(const edge of this.edges){
      if(group!==undefined && edge.a.group!==group)continue;
      const q=project(p,edge);
      if(!best || q.gap<best.gap)best=q;
    }
    return best;
  }
  route(origin,destination,access=false){
    const a=this.nearest(origin),b=this.nearest(destination,access?a?.edge.a.group:undefined);
    if(access && (a?.gap>225 || b?.gap>225))return null;
    if(!a||!b||a.edge.a.group!==b.edge.a.group)return null;
    const weights=new Float64Array(this.nodes.length).fill(Infinity);
    const queue=new Frontier(),via=[];
    const visit=(node,cost,link)=>{
      if(cost>=weights[node.id])return;
      weights[node.id]=cost;via[node.id]=link;queue.push(node,cost);
    };
    if(a.edge.back||a.t<.001)visit(a.edge.a,a.t,null);
    if(a.edge.forward||a.edge.length-a.t<.001)visit(a.edge.b,a.edge.length-a.t,null);
    let cost=Infinity,last=null;
    if(a.edge===b.edge && (a.t===b.t||(b.t>a.t?a.edge.forward:a.edge.back)))cost=Math.abs(b.t-a.t);
    while(queue.heap.length){
      const {node,d}=queue.pop();
      if(d>=cost)break;
      if(weights[node.id]!==d)continue;
      let tail=Infinity;
      if(node===b.edge.a && (b.edge.forward||b.t<.001))tail=b.t;
      if(node===b.edge.b && (b.edge.back||b.edge.length-b.t<.001))tail=b.edge.length-b.t;
      if(d+tail<cost){cost=d+tail;last=node}
      for(const link of node.links)visit(link.to,d+link.edge.length,link);
    }
    if(!Number.isFinite(cost))return null;
    const steps=[];
    for(let node=last;node;){
      const link=via[node.id];
      steps.push({x:node.x,z:node.z,road:(link?.edge??a.edge).f});
      node=link?.from;
    }
    const points=[{x:a.x,z:a.z,road:a.edge.f}];
    for(const p of [...steps.reverse(),{x:b.x,z:b.z,road:b.edge.f}]){
      if(distance(points.at(-1),p)>.001)points.push(p);
    }
    return {points,metres:cost,startGap:a.gap,endGap:b.gap,walk:this.walk};
  }
}

// The endpoint is the nearest road or path, never a straight line through
// buildings. The panel separately reports any gap to the selected landmark.
export function directions(route,yaw){
  const pts=route.points;
  if(route.startGap>12)return {text:route.walk?'Join the path':'Return to road',symbol:'↗',metres:route.startGap};
  let travelled=0;
  for(let i=1;i<pts.length;i++){
    const d=distance(pts[i-1],pts[i]);
    if(d<.1)continue;
    const dir=heading(pts[i-1],pts[i]);
    if(travelled===0 && d>5 && Math.abs(wrap(dir-yaw))>2.28)return {text:'Turn around',symbol:'↶',metres:0};
    travelled+=d;
    if(i+1>=pts.length)break;
    const delta=wrap(heading(pts[i],pts[i+1])-dir);
    if(Math.abs(delta)>.63){
      const right=delta>0;
      return {text:(right?'Right':'Left')+(pts[i+1].road.name?' · '+pts[i+1].road.name:''),symbol:right?'↱':'↰',metres:travelled};
    }
  }
  return {text:route.endGap>15?'To nearest access':'Continue',symbol:'↑',metres:route.metres};
}

export function decodeDistrict(buffer){
  const v=new DataView(buffer),text=new TextDecoder();
  const wide=v.getUint32(0)===0x57525431;
  if(!wide && (v.getUint32(0)!==0x57524331 || v.getUint32(4,true)!==1000))throw new Error('Expected a WRC1 or WRT1 district');
  let p=20;
  const features=[];
  for(let k=0;k<v.getUint32(16,true);k++){
    const kind=v.getUint8(p),flags=v.getUint8(p+1),count=v.getUint8(p+2);
    const rings=v.getUint8(p+3),size=v.getUint16(p+4,true)/10,len=v.getUint16(p+6,true);
    const id=v.getUint32(p+8,true),record=v.getUint32(p+12,true);p+=16;
    const name=text.decode(new Uint8Array(buffer,p,len));p+=len;
    const f={kind,flags,count,size,id,name,record,paths:[],minX:Infinity,minZ:Infinity,maxX:-Infinity,maxZ:-Infinity};
    for(let j=0;j<rings;j++){
      const n=v.getUint16(p,true),path=[];p+=2;
      for(let i=0;i<n;i++){
        const x=(wide?v.getInt32(p,true):v.getInt16(p,true))/10;
        const z=(wide?v.getInt32(p+4,true):v.getInt16(p+2,true))/10;p+=wide?8:4;
        f.minX=Math.min(f.minX,x);f.maxX=Math.max(f.maxX,x);
        f.minZ=Math.min(f.minZ,z);f.maxZ=Math.max(f.maxZ,z);
        path.push([x,z]);
      }
      f.paths.push(path);
    }
    features.push(f);
  }
  if(p!==buffer.byteLength)throw new Error('Invalid city length');
  return features;
}
