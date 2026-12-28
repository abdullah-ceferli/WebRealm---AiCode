import {distance,heading,wrap} from './navigation.js';

const palette=[0xe9eceb,0x18728a,0x303e52,0xb43d32,0xeab042,0x93b3c1,0x4c5764,0xfaf4e9];
const shirts=[0x375796,0xefc165,0xc43e49,0xf3e5d7,0x328768,0x35364d,0x876097];
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
const mix=(a,b,k)=>({x:a.x+(b.x-a.x)*k,z:a.z+(b.z-a.z)*k});
const body=(p,q)=>({x:p.x,z:p.z,yaw:p.yaw,w:q.w,l:q.l});

// Separating axes for two turning vehicles, or a vehicle and a walker.
export function overlaps(a,b,pad=0){
  const x=b.x-a.x,z=b.z-a.z;
  if(Math.abs(x)>6+pad || Math.abs(z)>6+pad)return false;
  const c=Math.abs(Math.cos(a.yaw-b.yaw)),s=Math.abs(Math.sin(a.yaw-b.yaw));
  for(const [u,v] of [[a,b],[b,a]]){
    const dx=Math.sin(u.yaw),dz=Math.cos(u.yaw);
    if(Math.abs(x*dz-z*dx)>u.w+v.w*c+v.l*s+pad ||
       Math.abs(x*dx+z*dz)>u.l+v.l*c+v.w*s+pad)return false;
  }
  return true;
}

function offset(link,walk,lane){
  const f=link.edge.f;
  if(walk)return Math.min(.44,f.size*.26);
  const n=clamp(f.count,1,Math.max(1,Math.floor(f.size/2.55)));
  if(n===1)return 0;
  // Traffic keeps right on bidirectional roads. In a one-way street,
  // distribute cars across all available lanes.
  const available=link.edge.forward&&link.edge.back?Math.floor(n/2):n;
  return f.size*(.5-(Math.floor(lane*available)+.5)/n);
}

function choose(link,walk,random){
  const candidates=link.to.links.filter(q=>q.to!==link.from &&
    (walk || link.dx*q.dx+link.dz*q.dz>-.82));
  if(!candidates.length)return walk?link.to.links[0]:null;
  if(candidates.length===1)return candidates[0];
  if(!walk && random()<.65){
    const straight=q=>link.dx*q.dx+link.dz*q.dz;
    return candidates.reduce((a,b)=>straight(a)>straight(b)?a:b);
  }
  return candidates[Math.floor(random()*candidates.length)];
}

// Offset the two centre lines separately, then connect their lane ends
// through the shared junction with a sampled quadratic curve.
function extend(actor,random){
  const {link,walk,lane,path}=actor;
  if(!link)return;
  const next=choose(link,walk,random);
  const at=(p,q,t)=>{
    const side=offset(q,walk,lane);
    return {x:p.x+q.dz*side+q.dx*t,z:p.z-q.dx*side+q.dz*t,cross:q.edge.f.kind===8};
  };
  const add=p=>{
    const prev=path.at(-1);
    if(distance(prev,p)>.015)path.push(p);
  };
  const end=link.to;
  const trim=next?Math.min(walk ? .55:4.8,actor.left*.42,next.edge.length*.42):0;
  const a=at(end,link,-trim);add(a);
  if(next){
    const b=at(end,next,trim),m=mix(at(end,link,0),at(end,next,0),.5);
    const count=walk?2:5;
    for(let i=1;i<=count;i++){
      const t=i/count;
      add({...mix(mix(a,m,t),mix(m,b,t),t),cross:a.cross||b.cross});
    }
    actor.left=next.edge.length-trim;
  }
  actor.link=next;
}

function sample(actor,d){
  let j=0;
  const path=actor.path;
  while(j+1<path.length){
    const a=path[j],b=path[j+1],len=distance(a,b);
    if(d<len)return {...mix(a,b,d/len),yaw:heading(a,b),index:j,t:d,cross:a.cross||b.cross};
    d-=len;j++;
  }
  return null;
}

// A pedestrian already crossing has priority. A car also slows for a
// pedestrian whose next step enters its lane.
export function targetSpeed(actor,others){
  const dx=Math.sin(actor.yaw),dz=Math.cos(actor.yaw);
  let speed=actor.cruise;
  for(const other of others){
    if(actor===other)continue;
    const x=other.x-actor.x,z=other.z-actor.z;
    if(Math.abs(x)>28 || Math.abs(z)>28)continue;
    const forward=x*dx+z*dz,side=x*dz-z*dx;
    if(forward<=0 || forward>28)continue;
    const v=other.speed||0,relative=other.yaw-actor.yaw;
    const lead=other.walk?Math.min(1.4,forward/Math.max(actor.speed,3)):0;
    const lateral=side+Math.sin(relative)*v*lead;
    const width=actor.w+other.w+(actor.walk && other.walk ? .09 : .23);
    if(Math.abs(side)>width && Math.abs(lateral)>width && lateral*side>0)continue;
    if(actor.walk){
      if(forward<actor.l+other.l+.6)speed=0;
    }else{
      const gap=forward-actor.l-other.l-(other.walk?2.3:1.65);
      const follow=Math.max(0,Math.cos(relative)*v);
      speed=Math.min(speed,Math.max(0,gap*1.17+follow*.6));
    }
  }
  return speed;
}

export class Traffic {
  constructor(roads,paths,physics,settings={},compact=false){
    let seed=settings.seed??606;
    this.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    this.physics=physics;
    this.networks=[roads,paths];
    this.limits=[Math.min(settings.cars??0,compact?14:48),Math.min(settings.walkers??0,compact?24:96)];
    this.actors=[];this.lag=0;this.replenish=0;this.enabled=true;
  }
  movingHit(x,z,yaw,w=1.04,l=2.27){
    if(!this.enabled)return '';
    const player={x,z,yaw,w,l};
    for(const a of this.actors)if(overlaps(player,a,.08))return a.walk?'Pedestrian':'Traffic';
    return '';
  }
  spawn(player,walk,slot,near){
    const net=this.networks[Number(walk)],r=this.random;
    if(!net.edges.length)return false;
    for(let i=0;i<9;i++){
      const front=near && i<3 && slot<(walk?10:5);
      const direction=player.yaw+(front?(walk?(slot%2 ? .42:-.42):.015):r()*Math.PI*2);
      const radius=front?(walk?14+slot*5:32+slot*26)+i*8:(near?22:90)+r()*(near?155:100);
      const q=net.nearest({x:player.x+Math.sin(direction)*radius,z:player.z+Math.cos(direction)*radius});
      if(!q || q.gap>55 || distance(q,player)>(walk?202:220))continue;
      const {edge}=q;
      let forward=front?(edge.dx*Math.sin(player.yaw)+edge.dz*Math.cos(player.yaw)>0)!==Boolean(slot%2):r()<.5;
      if(!edge.forward)forward=false;
      if(!edge.back)forward=true;
      const link=(forward?edge.a:edge.b).links.find(k=>k.edge===edge);
      if(!link)continue;
      const lane=r(),side=offset(link,walk,lane);
      const start={x:q.x+link.dz*side,z:q.z-link.dx*side,cross:edge.f.kind===8};
      const left=forward?edge.length-q.t:q.t;
      const cruise=walk?1.08+r()*.62:(edge.f.kind===2?9:6)+r()*3;
      const a={...start,link,left,lane,walk,path:[start],t:0,yaw:Math.atan2(link.dx,link.dz),
        speed:cruise*.66,cruise,w:walk ? .29:.97,l:walk ? .29:2.16,wait:0,travel:0,
        style:Math.floor(r()*6),paint:walk?shirts[Math.floor(r()*shirts.length)]:palette[Math.floor(r()*palette.length)]};
      if(distance(a,player)<(near?(walk?7:17):65) ||
        this.actors.some(p=>distance(a,p)<(walk&&p.walk?2:walk||p.walk?3:9)))continue;
      if(this.physics.hit(a.x,a.z,a.yaw,a.w,a.l)||this.parked && overlaps(a,this.parked,.1))continue;
      extend(a,r);
      if(!sample(a,.4))continue;
      this.actors.push(a);
      return true;
    }
    return false;
  }
  populate(player,parked=null){
    this.parked=parked;
    this.actors=[];this.lag=0;this.replenish=0;
    if(!this.enabled)return;
    for(const k of [0,1])for(let i=0;i<this.limits[k];i++)this.spawn(player,Boolean(k),i,true);
  }
  update(dt,player,parked=null){
    this.parked=parked;
    if(!this.enabled || !this.limits.some(Boolean))return;
    const list=this.actors;
    this.lag+=Math.min(dt,.15);
    while(this.lag>=1/30){
      this.lag-=1/30;
      const others=[...list,player];
      if(parked)others.push(parked);
      for(const a of list){
        if(a.finished)continue;
        if(a.wave>0){a.wave-=1/30;a.speed=0;continue}
        if(a.path.length<5 && a.link)extend(a,this.random);
        const desired=targetSpeed(a,others);
        a.speed+=clamp(desired-a.speed,-(a.walk?4:9)/30,(a.walk?1.6:3.8)/30);
        const step=a.speed/30;
        const p=sample(a,a.t+step);
        if(!p){a.finished=true;a.speed=0;continue}
        const look=sample(a,a.t+step+(a.walk ? .4:2.25));
        const goal=look?heading(p,look):p.yaw;
        p.yaw=wrap(a.yaw+clamp(wrap(goal-a.yaw),a.walk ? -.24:-.064,a.walk ? .24:.064));
        const blocked=this.physics.hit(p.x,p.z,p.yaw,a.w,a.l) ||
          others.some(b=>a!==b && Math.abs(p.x-b.x)<6 && Math.abs(p.z-b.z)<6 && overlaps(body(p,a),b,.09));
        a.brakes=Boolean(blocked||desired<a.speed-.15);
        if(blocked || a.speed<.01){
          a.speed=0;a.wait+=1/30;continue;
        }
        a.x=p.x;a.z=p.z;a.yaw=p.yaw;a.cross=p.cross;
        a.wait=0;a.travel+=step;a.t=p.t;
        if(p.index)a.path.splice(0,p.index);
      }
    }
    // Recycle at the edge of the simulation or after a sustained blockage.
    if((this.replenish-=dt)<=0){
      this.replenish=.45;
      this.actors=list.filter(a=>distance(a,player)<238 && !a.finished && !(a.wait>9 && distance(a,player)>45));
      for(const k of [0,1]){
        const missing=this.limits[k]-this.actors.filter(a=>Number(a.walk)===k).length;
        for(let j=0;j<Math.min(3,missing);j++)this.spawn(player,Boolean(k),0,false);
      }
    }
  }
}
