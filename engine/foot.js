import {distance,wrap} from './navigation.js';
import {overlaps} from './traffic.js';

export const parkedBody=car=>({x:car.x,z:car.z,yaw:car.yaw,w:1.04,l:2.27,speed:0,walk:false});
export const touchesCar=(car,x,z)=>overlaps(parkedBody(car),{x,z,w:.32,l:.32,yaw:0},.08);

// Sample both doors and the two bumpers. Don't step through railings or a wall.
export function dismount(car,clear){
  const s=Math.sin(car.yaw),c=Math.cos(car.yaw);
  for(const [u,v] of [[-1.86,0],[1.86,0],[-1.86,-1],[1.86,-1],[0,-3.1],[0,3.1]]){
    const x=car.x+c*u+s*v,z=car.z-s*u+c*v;
    if([.78,.9,1].every(k=>clear(car.x+(x-car.x)*k,car.z+(z-car.z)*k)) &&
      !touchesCar(car,x,z))return {x,z,yaw:car.yaw};
  }
  return null;
}

export class Walker {
  constructor(settings){
    this.paint=parseInt(settings.paint.slice(1),16);
    this.run=settings.run;
    this.style=1;this.hero=true;this.first=false;
    this.visits=new Set();this.reset({x:0,z:0,yaw:0});
  }
  reset(p){
    this.x=p.x;this.z=p.z;this.yaw=p.yaw;
    this.travel=0;this.wave=0;this.speed=0;
  }
  advance(p,dt){
    const d=distance(this,p);
    if(d>.0001){
      const dir=Math.atan2(p.x-this.x,p.z-this.z);
      this.yaw=wrap(this.yaw+wrap(dir-this.yaw)*Math.min(1,dt*16));
    }
    this.travel+=d;
    this.speed=dt?d/dt:0;
    this.x=p.x;this.z=p.z;
    this.wave=Math.max(0,this.wave-dt);
  }
  camera(cam,physics){
    if(this.first)return false;
    const s=Math.sin(cam.yaw),c=Math.cos(cam.yaw);
    const pitch=Math.max(-1.12,Math.min(.16,cam.pitch-.24));
    const boom=3.9*Math.cos(pitch);
    let d=0;
    while(d+.14<boom&&!physics.hit(this.x-s*(d+.14),this.z-c*(d+.14),0,.24,.24,true))d+=.14;
    if(d<.95)return false;
    Object.assign(cam,{x:this.x-d*s,z:this.z-d*c,y:1.23-d*Math.tan(pitch),pitch});
    return true;
  }
  action(car,traffic,points){
    if(car && distance(this,car)<3.7)return {label:'Enter car',car};
    const person=traffic.find(p=>p.walk&&distance(p,this)<3.2);
    if(person)return {label:'Say hello',person};
    const stop=points.find(p=>distance(p,this)<12&&!this.visits.has(p));
    if(stop)return {label:'Check in',stop};
    return {label:'Wave'};
  }
}
