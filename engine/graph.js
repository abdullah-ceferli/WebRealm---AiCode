// Sparse, directed transport graph. Edges are tagged for cars and walkers.
// A reverse shortest-path tree is reusable as the player moves or misses a turn.
import {Frontier,distance} from './navigation.js';

export class CityGraph {
  constructor(buffer,origin){
    const a=this.a=new Int32Array(buffer);
    if(a[0]!==0x31475257)throw Error('Invalid city route graph');
    const n=this.n=a[1],m=a[2],offset=this.offset=3+3*n;
    if(offset+m!==a.length)throw Error('Incomplete city route graph');
    this.head=new Int32Array(n+1);
    this.rev=new Int32Array(m);
    this.grid=new Map();
    for(let i=0;i<n;i++){
      const k=Math.floor(a[i*3+3]/2000)*4096+Math.floor(a[i*3+4]/2000);
      if(!this.grid.has(k))this.grid.set(k,[]);
      this.grid.get(k).push(i);
    }
    for(let j=offset;j<a.length;j++)this.head[(a[j]&0x3fffffff)+1]++;
    for(let i=0;i<n;i++)this.head[i+1]+=this.head[i];
    const cursor=this.head.slice();
    for(let i=0;i<n;i++){
      for(let j=offset+a[i*3+5],end=i===n-1?a.length:offset+a[i*3+8];j<end;j++){
        const link=a[j];
        this.rev[cursor[link&0x3fffffff]++]=(link&0xc0000000)|i;
      }
    }
    this.main=[this.component(origin,1),this.component(origin,2)];
    this.cost=new Float64Array(n);
    this.next=new Int32Array(n);
  }
  point(i){return {x:this.a[3+3*i]/10,z:this.a[4+3*i]/10,road:{name:''}}}
  near(p,valid,max=280){
    const x=Math.floor(p.x/200),z=Math.floor(p.z/200);
    let best=-1,d=max*max;
    for(let i=x-2;i<=x+2;i++)for(let j=z-2;j<=z+2;j++){
      const list=this.grid.get(i*4096+j);
      if(!list)continue;
      for(const u of list){
        const v=(this.a[3+3*u]/10-p.x)**2+(this.a[4+3*u]/10-p.z)**2;
        if(v<d&&valid(u)){best=u;d=v}
      }
    }
    return best;
  }
  component(origin,mode){
    // Intersect the forward and reverse reachable sets so snapping to a
    // service spur cannot strand a route on an isolated set of roads.
    const {n,a,offset,head,rev}=this;
    const mask=mode<<30;
    const seen=new Uint8Array(n),queue=new Int32Array(n);
    const seed=this.near(origin,u=>{
      for(let j=head[u];j<head[u+1];j++)if(rev[j]&mask)return true;
      return false;
    },450);
    if(seed<0)return seen;
    for(const bit of [1,2]){
      let end=1;
      queue[0]=seed;seen[seed]|=bit;
      for(let t=0;t<end;t++){
        const i=queue[t];
        const stop=bit===2?head[i+1]:i===n-1?a.length:offset+a[i*3+8];
        for(let j=bit===2?head[i]:offset+a[i*3+5];j<stop;j++){
          const link=bit===2?rev[j]:a[j],v=link&0x3fffffff;
          if(!(link&mask)||seen[v]&bit)continue;
          seen[v]|=bit;queue[end++]=v;
        }
      }
    }
    return seen;
  }
  compute(dest,walk){
    const {a,cost,next,head,rev}=this,mask=(walk?2:1)<<30;
    cost.fill(Infinity);next.fill(-1);
    const heap=new Frontier();
    cost[dest]=0;heap.push(dest,0);
    while(heap.heap.length){
      const {node:i,d}=heap.pop();
      if(cost[i]!==d)continue;
      const x=a[3+i*3],z=a[4+i*3];
      for(let j=head[i];j<head[i+1];j++){
        const link=rev[j],u=link&0x3fffffff;
        if(!(link&mask))continue;
        const value=d+Math.sqrt((x-a[3+u*3])**2+(z-a[4+u*3])**2);
        if(value>=cost[u])continue;
        cost[u]=value;next[u]=i;heap.push(u,value);
      }
    }
    this.dest=dest;this.walk=walk;
  }
  route(origin,target,walk){
    const main=this.main[+walk];
    const dest=this.near(target,i=>main[i]===3);
    if(dest<0)return null;
    if(dest!==this.dest||walk!==this.walk)this.compute(dest,walk);
    const start=this.near(origin,i=>Number.isFinite(this.cost[i]));
    if(start<0)return null;
    const points=[];
    for(let u=start;u!==-1;u=this.next[u])points.push(this.point(u));
    let metres=this.cost[start]/10;
    if(points.length>1 && distance(points[0],points[1])>0){
      const [a,b]=points,len=distance(a,b);
      const t=Math.min(1,Math.max(0,((origin.x-a.x)*(b.x-a.x)+(origin.z-a.z)*(b.z-a.z))/(len*len)));
      a.x+=(b.x-a.x)*t;a.z+=(b.z-a.z)*t;metres-=t*len;
    }
    return {points,metres,walk,startGap:distance(origin,points[0]),endGap:distance(target,points.at(-1))};
  }
}
