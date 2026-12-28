// Work in local metres. A point beside one carriageway can still be in
// an intersecting street or the opposite carriageway. Index all of them.
const pitch=20, cell=n=>Math.floor(n/pitch), code=(x,z)=>x*32768+z;
export function roadSpace(city){
  const grid=new Map();
  for(const road of city){
    if(![2,3,4,8].includes(road.kind))continue;
    const radius=road.size/2;
    for(const path of road.paths)for(let i=1;i<path.length;i++){
      const [x,z]=path[i-1],[u,v]=path[i],dx=u-x,dz=v-z;
      const length2=dx*dx+dz*dz;
      if(length2===0)continue;
      const s={x,z,dx,dz,length2,road,radius};
      const m=radius+2;
      for(let a=cell(Math.min(x,u)-m);a<=cell(Math.max(x,u)+m);a++){
        for(let b=cell(Math.min(z,v)-m);b<=cell(Math.max(z,v)+m);b++){
          const k=code(a,b);
          if(!grid.has(k))grid.set(k,[]);
          grid.get(k).push(s);
        }
      }
    }
  }
  return (x,z,clearance=0,ignore=null,drivingOnly=false)=>{
    const nearby=grid.get(code(cell(x),cell(z)));
    if(!nearby)return false;
    for(const s of nearby){
      if(s.road===ignore || (drivingOnly&&s.road.kind>3))continue;
      const a=x-s.x,b=z-s.z;
      const t=Math.max(0,Math.min(1,(a*s.dx+b*s.dz)/s.length2));
      const d=a-t*s.dx,e=b-t*s.dz;
      if(d*d+e*e<(s.radius+clearance)**2)return true;
    }
    return false;
  };
}
