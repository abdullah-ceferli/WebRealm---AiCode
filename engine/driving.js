// Local east/north coordinates in metres. Heading zero faces north.
const halfWidth=1.04, halfLength=2.27, axle=2.67, step=1/120;
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const turn=a=>Math.atan2(Math.sin(a),Math.cos(a));
const approach=(x,y,d)=>x+clamp(y-x,-d,d);
const cell=n=>Math.floor(n/16);
const key=(x,z)=>x*32768+z;

// Segment versus oriented rectangle. Test separation along the box axes and
// the segment normal. Even-odd fill handles courtyards and disjoint rings.
function hitsPolygon(f,x,z,c,s,w,l){
  let inside=false;
  for(const ring of f.paths){
    let a=ring[ring.length-1][0]-x,b=ring[ring.length-1][1]-z;
    let ax=a*c-b*s,az=a*s+b*c;
    for(const point of ring){
      const u=point[0]-x,v=point[1]-z,bx=u*c-v*s,bz=u*s+v*c;
      if((b>0)!==(v>0) && a-b*(u-a)/(v-b)>0)inside=!inside;
      if(Math.min(ax,bx)<=w && Math.max(ax,bx)>=-w &&
         Math.min(az,bz)<=l && Math.max(az,bz)>=-l &&
         Math.abs(ax*bz-az*bx)<=w*Math.abs(bz-az)+l*Math.abs(bx-ax))return true;
      a=u;b=v;ax=bx;az=bz;
    }
  }
  return inside;
}

export class DistrictPhysics {
  constructor(features,fixtures,half=500){
    this.half=half;
    this.grid=new Map();
    this.segments=[];
    const add=(entry,x,z,u,v)=>{
      // Expand buckets once by the car's turning radius about its centre.
      for(let i=cell(x-2.6);i<=cell(u+2.6);i++)for(let j=cell(z-2.6);j<=cell(v+2.6);j++){
        const id=key(i,j);
        if(!this.grid.has(id))this.grid.set(id,[]);
        this.grid.get(id).push(entry);
      }
    };
    for(const f of features){
      if(f.kind===1 || f.kind===6)add(f,f.minX,f.minZ,f.maxX,f.maxZ);
      if(f.kind!==2 && f.kind!==3)continue;
      for(const path of f.paths)for(let i=1;i<path.length;i++){
        const [x,z]=path[i-1],[u,v]=path[i],len=Math.hypot(u-x,v-z);
        if(len<.01)continue;
        this.segments.push({x,z,len,dx:(u-x)/len,dz:(v-z)/len,road:f});
      }
    }
    for(const p of fixtures){
      const radius=p.radius??(p.h ? .20 : .27);
      add({x:p.x,z:p.z,radius,label:p.label??(p.h?'Tree':'Lamp')},
        p.x-radius,p.z-radius,p.x+radius,p.z+radius);
    }
  }

  hit(x,z,yaw=0,w=halfWidth,l=halfLength,camera=false){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    const ex=Math.abs(c)*w+Math.abs(s)*l,ez=Math.abs(s)*w+Math.abs(c)*l;
    if(Math.abs(x)+ex>=this.half || Math.abs(z)+ez>=this.half)return 'District edge';
    const bucket=this.grid.get(key(cell(x),cell(z)));
    if(!bucket)return '';
    for(const f of bucket){
      if(f.radius){
        if(camera && f.label==='Bench')continue;
        const a=f.x-x,b=f.z-z;
        const u=Math.max(0,Math.abs(a*c-b*s)-w),v=Math.max(0,Math.abs(a*s+b*c)-l);
        if(u*u+v*v<=f.radius*f.radius)return f.label;
      }else{
        if((camera && f.kind===6) || x+ex<f.minX || z+ez<f.minZ || x-ex>f.maxX || z-ez>f.maxZ)continue;
        if(f.kind===6 && this.bridge?.(x,z,0))continue;
        if(hitsPolygon(f,x,z,c,s,w,l))return f.kind===6?'Waterfront':'Building';
      }
    }
    return '';
  }

  // Only motor streets may spawn a car. Resolve the lane and the direction
  // from the active view. Prefer a clear run-up even near a clipped road end.
  lane(x,z,yaw){
    let best=null,score=Infinity;
    for(const {x:a,z:b,len,dx,dz,road} of this.segments){
      if(road.size<2.5)continue;
      const inset=Math.min(3,len/2);
      const along=clamp((x-a)*dx+(z-b)*dz,inset,len-inset);
      const u=a+along*dx,v=b+along*dz;
      if(Math.hypot(x-u,z-v)>score+road.size/2)continue;
      const n=clamp(road.count,1,Math.max(1,Math.floor(road.size/2.5)));
      for(let i=0;i<n;i++){
        const offset=road.size*((i+.5)/n-.5);
        const px=u+dz*offset,pz=v-dx*offset;
        for(const direction of [1,-1]){
          if(road.flags & (direction===1?16:8))continue;
          const angle=Math.atan2(dx*direction,dz*direction);
          const island=this.mainRoads && !this.mainRoads.has(road);
          const cost=Math.hypot(px-x,pz-z)+Math.abs(turn(angle-yaw))*3+(island?60:0);
          if(cost>=score || this.hit(px,pz,angle))continue;
          let penalty=0;
          for(const dist of [2,4,6,9,12]){
            if(this.hit(px+direction*dx*dist,pz+direction*dz*dist,angle)){penalty=22-dist;break}
          }
          if(cost+penalty>=score)continue;
          score=cost+penalty;
          best={x:px,z:pz,yaw:angle,name:road.name||'Local street'};
        }
      }
    }
    return best;
  }
}

export class Car {
  constructor(physics,options={}){
    this.physics=physics;
    this.limit=(options.limit??126)/3.6;
    this.acceleration=options.acceleration??6.8;
    this.braking=options.braking??12;
    this.paint=Number.parseInt((options.paint??'#fa5824').slice(1),16);
    this.reset({x:0,z:0,yaw:0});
  }
  reset(p){
    Object.assign(this,{x:p.x,z:p.z,yaw:p.yaw,heading:p.yaw,speed:0,steer:0,
      spin:0,roll:0,lag:0,reverseDelay:0,brakes:false,blockedDirection:0,distance:0});
  }
  // Fixed physics time, bounded catch-up and substeps under 0.47 m at 200 km/h.
  update(dt,steer,pedal,brake,onRoad){
    this.lag+=clamp(dt,0,.15);
    let impact='';
    while(this.lag+1e-10>=step){
      this.lag-=step;
      impact=this.tick(clamp(steer,-1,1),clamp(pedal,-1,1),brake,onRoad)||impact;
    }
    return impact;
  }
  tick(steer,pedal,brake,onRoad){
    let v=this.speed;
    const maxTurn=.58/(1+.008*v*v);
    this.steer=approach(this.steer,steer*maxTurn,step*(steer?1.95:2.85));
    this.brakes=brake || pedal*v<0 || (this.reverseDelay>0 && pedal<0);
    if(this.blockedDirection && Math.sign(pedal)===this.blockedDirection){
      this.brakes=true;
      this.roll*=1-step*9;
      this.heading=turn(this.heading+turn(this.yaw-this.heading)*step*8);
      return '';
    }
    this.blockedDirection=0;
    if(pedal>=0)this.reverseDelay=0;
    if(brake || pedal*v<0){
      if(pedal<0 && v>0)this.reverseDelay=.32;
      v=approach(v,0,this.braking*step*(brake?1.35:1));
    }else if(this.reverseDelay>0){
      this.reverseDelay=Math.max(0,this.reverseDelay-step);
    }else if(pedal){
      const drive=pedal>0?this.acceleration:Math.min(4,this.acceleration);
      v+=pedal*drive*(1-.65*(v/this.limit)**2)*step;
    }else v=approach(v,0,step*(1.35+.002*v*v));
    v=clamp(v,-Math.min(8,this.limit),this.limit);
    if(!onRoad && Math.abs(v)>7)v=approach(v,Math.sign(v)*7,step*(14+this.acceleration));
    // Bicycle model with the centre of mass halfway between the axles.
    const slip=Math.atan(.5*Math.tan(this.steer));
    const dyaw=2*v*Math.sin(slip)*step/axle,heading=this.yaw+slip+dyaw*.5;
    const x=this.x+v*step*Math.sin(heading),z=this.z+v*step*Math.cos(heading);
    const yaw=turn(this.yaw+dyaw);
    const wall=v?this.physics.hit(x,z,yaw):'';
    const hit=wall || (v && this.physics.movingHit?.(x,z,yaw));
    let event='';
    if(hit){
      // Refine the last safe pose. Otherwise a fast stop leaves a visible
      // gap and the remaining steps can accelerate back into the same wall.
      let low=0,high=1;
      for(let i=0;i<10;i++){
        const t=(low+high)*.5;
        const u=this.x+(x-this.x)*t,q=this.z+(z-this.z)*t,a=this.yaw+dyaw*t;
        if(this.physics.hit(u,q,a)||this.physics.movingHit?.(u,q,a))high=t;
        else low=t;
      }
      this.x+=(x-this.x)*low;this.z+=(z-this.z)*low;
      this.yaw=turn(this.yaw+dyaw*low);
      this.distance+=Math.abs(v)*step*low;
      this.blockedDirection=wall?Math.sign(v):0;
      event=hit;
      this.speed=0;this.brakes=true;
    }else{
      this.x=x;this.z=z;this.yaw=yaw;this.speed=v;
      this.spin=(this.spin+v*step/.35)%(2*Math.PI);
      this.distance+=Math.abs(v)*step;
    }
    this.roll+=(clamp(-v*dyaw/step*.005,-.055,.055)-this.roll)*step*9;
    this.heading=turn(this.heading+turn(this.yaw-this.heading)*step*8);
    return event;
  }
  chase(camera,orbit=0,lift=0,far=false){
    const angle=this.heading+orbit,dx=Math.sin(angle),dz=Math.cos(angle);
    const desired=(far?9.8:6.75)+Math.abs(this.speed)*.033;
    let behind=desired;
    // Retract and lift the boom beside a wall instead of passing through it.
    for(let d=.85;d<desired+.25;d+=.25){
      if(this.physics.hit(this.x-dx*d,this.z-dz*d,0,.32,.32,true)){
        behind=Math.max(.35,d-.52);break;
      }
    }
    const y=(far?4.75:2.88)+lift+(desired-behind)*.31;
    Object.assign(camera,{x:this.x-dx*behind,z:this.z-dz*behind,
      y,yaw:angle,pitch:-Math.atan2(y-1.05,behind+4.8*behind/desired)});
  }
}
