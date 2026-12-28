// Low-poly traffic uses the current frame's actor buffer. No extra GL contexts.
const ink=0x192430,glass=0x385167,chrome=0xbdc5c8;
function model(mesh,a){
  const c=Math.cos(a.yaw),s=Math.sin(a.yaw);
  const point=(x,y,z)=>[a.x+x*c+z*s,y,a.z+z*c-x*s];
  const box=(x,y,z,w,h,l,col,angle=0)=>{
    const co=Math.cos(angle),si=Math.sin(angle);
    const vertex=(u,v,t)=>point(x+u*w*.5,y+v*h*.5*co-t*l*.5*si,z+v*h*.5*si+t*l*.5*co);
    const p=vertex(-1,-1,1),q=vertex(1,-1,1),r=vertex(1,-1,-1),t=vertex(-1,-1,-1);
    const b=vertex(-1,1,1),d=vertex(1,1,1),e=vertex(1,1,-1),f=vertex(-1,1,-1);
    mesh.quad(p,q,d,b,col);mesh.quad(t,r,e,f,col);
    mesh.quad(p,b,f,t,col);mesh.quad(q,d,e,r,col);mesh.quad(b,d,e,f,col);
  };
  return {point,box};
}

function motor(mesh,a,near){
  const {point:p,box}=model(mesh,a);
  const wagon=a.style%3===0,roof=wagon?1.63:1.42,back=wagon?-1.78:-1.07;
  const body=a.style===4?0xe7ad2c:a.paint;
  const ring=(x,y,z,u)=>[p(-x,y,z),p(x,y,z),p(x,y,u),p(-x,y,u)];
  const skin=(lower,upper,col)=>{
    for(let i=0;i<4;i++){
      const k=(i+1)%4;
      mesh.quad(lower[i],lower[k],upper[k],upper[i],col);
    }
  };
  const sill=ring(.862,.21,-2.09,2.03),belt=ring(.927,.73,-2.10,2.09),hood=ring(.845,.898,-2.035,1.948);
  skin(sill,belt,body);skin(belt,hood,body);mesh.quad(...hood,body);
  const windows=ring(.814,.899,wagon?-1.949:-1.66,1.36),top=ring(.681,roof,back,.629);
  skin(windows,top,glass);mesh.quad(...top,body);
  box(0,roof+.018,(back+.629)*.5,1.38,.046,.629-back,body);
  box(0,.265,-2.075,1.73,.147,.106,ink);
  box(0,.47,2.074,.974,.314,.085,ink);
  box(0,.518,-2.117,.52,.135,.028,0xfdf9e5);
  if(a.style===4)box(0,roof+.138,0,.501,.18,.216,0xffda5a);
  for(const side of [-1,1]){
    box(side*.61,.69,-2.109,.488,.142,.05,a.brakes?0xff7951:0xbd1725);
    box(side*.634,.665,2.076,.422,.121,.088,0xfff0bb);
    if(near){
      box(side*.894,1.019,.85,.235,.116,.143,body);
      for(const [z,k] of [[-.349,-.21],[wagon?-1.95:-1.66,back],[1.36,.629]]){
        mesh.quad(p(side*.828,.887,z),p(side*.828,.887,z+.079),p(side*.696,roof,k+.079),p(side*.696,roof,k),body);
      }
      box(side*.916,.76,-.878,.027,.037,.198,chrome);
    }
    for(const z of [-1.29,1.29]){
      const tire=(x,i,r)=>p(side*x,.334+Math.cos(i)*r,z+Math.sin(i)*r);
      const n=near?10:6;
      for(let i=0;i<n;i++){
        const u=i*2*Math.PI/n,v=(i+1)*2*Math.PI/n;
        mesh.quad(tire(.72,u,.338),tire(.963,u,.338),tire(.963,v,.338),tire(.72,v,.338),ink);
        mesh.tri(tire(.965,0,0),tire(.963,u,.338),tire(.963,v,.338),ink);
        mesh.tri(tire(.97,0,0),tire(.97,u,.196),tire(.97,v,.196),chrome);
      }
    }
  }
}

// Elliptical sections for clothing and limbs. The joint positions below
// follow each foot's stride and keep the supporting sole on the pavement.
function character(mesh,a){
  const {point,box}=model(mesh,a);
  const running=a.speed>3.5,moving=a.speed>.035;
  const phase=moving?a.travel*(running?3.25:4.35):0;
  const y=.856+(moving?Math.cos(phase*2)*(running?.037:.021):0);
  const skin=0xbc825d,hair=0x302521,denim=0x23364e;
  const rings=(x,z,color,levels)=>{
    let prev;
    for(const [h,w,d,offset=0] of levels){
      const pts=[];
      for(let i=0;i<10;i++){
        const t=(i+.5)*Math.PI/5;
        pts.push(point(x+Math.sin(t)*w,h,z+offset+Math.cos(t)*d));
      }
      if(prev)for(let i=0;i<10;i++){
        const j=(i+1)%10;
        mesh.quad(prev[i],prev[j],pts[j],pts[i],color);
      }
      prev=pts;
    }
    for(let i=2;i<10;i++)mesh.tri(prev[0],prev[i-1],prev[i],color);
  };
  const limb=(x,h,z,end,depth,r1,r2,col)=>{
    const angle=Math.atan2(depth-z,h-end),c=Math.cos(angle),s=Math.sin(angle);
    const vertex=(i,r,u,v)=>{
      const t=i*Math.PI/4;
      return point(x+Math.sin(t)*r,u+Math.cos(t)*s*r,v+Math.cos(t)*c*r);
    };
    for(let i=0;i<8;i++)mesh.quad(vertex(i,r2,end,depth),vertex(i+1,r2,end,depth),
      vertex(i+1,r1,h,z),vertex(i,r1,h,z),col);
  };
  rings(0,0,denim,[[y-.097,.174,.117],[y+.06,.208,.15]]);
  rings(0,0,a.paint,[[y-.015,.212,.154],[y+.135,.194,.143],[y+.41,.244,.161],[y+.483,.232,.141],[y+.544,.103,.109]]);
  rings(0,0,ink,[[y-.026,.211,.154],[y+.021,.218,.161]]);
  rings(0,.005,skin,[[y+.498,.082,.083],[y+.61,.075,.089],[y+.625,.085,.123,.03],[y+.72,.119,.138,.015],[y+.826,.112,.126]]);
  rings(0,-.031,hair,[[y+.621,.089,.096],[y+.719,.128,.126],[y+.8,.13,.163,.027],[y+.877,.108,.134,.023],[y+.898,.056,.077,.018]]);
  rings(0,-.064,a.paint,[[y+.413,.121,.148],[y+.51,.207,.183],[y+.567,.182,.164]]);
  rings(0,-.072,ink,[[y+.535,.158,.176],[y+.551,.189,.174]]);
  rings(0,-.192,0x1d3246,[[y+.024,.119,.072],[y+.065,.161,.09],[y+.357,.168,.109],[y+.424,.135,.079],[y+.443,.075,.059]]);
  box(0,y+.158,-.29,.242,.164,.061,0x334f62);
  box(0,y+.21,-.322,.235,.017,.01,0xffc269);
  box(0,y+.328,-.302,.053,.039,.01,0xe3d6c2);
  for(const side of [-1,1]){
    box(side*.141,y+.356,.117,.044,.309,.055,ink);
    box(side*.141,y+.5,0,.047,.046,.261,ink);
    box(side*.052,y+.723,.145,.025,.018,.016,hair);
    box(side*.117,y+.699,.018,.027,.063,.044,skin);
    const x=.105*side;
    const fz=side*(moving?Math.sin(phase)*(running?.42:.307):.027);
    const fy=.102+(moving?Math.max(0,side*Math.cos(phase))*(running?.245:.124):0);
    const d=Math.hypot(y-fy,fz),knee=Math.sqrt(Math.max(0,.413**2-(d/2)**2));
    const ky=(y+fy)/2+knee*fz/d,kz=fz/2+knee*(y-fy)/d;
    limb(x,y+.025,0,ky-.047,kz,.108,.084,denim);
    limb(x,ky+.037,kz,fy,-.009+fz,.086,.062,0x1f3045);
    box(x,fy-.024,fz+.046,.14,.116,.252,ink);
    box(x,fy-.077,fz+.046,.143,.031,.26,0xe4ded2);
    box(x,fy+.02,fz+.091,.128,.022,.041,0xffb34a);
    const wave=a.wave>0&&side===1;
    const angle=wave?2.46+.17*Math.sin(a.wave*17):fz*(running?1.83:1.37);
    const bend=wave?angle+.17:angle-(running?1.06:.26);
    const u=side*(wave?.302:.246),v=y+.427;
    const ey=v-.305*Math.cos(angle),ez=-.305*Math.sin(angle);
    const hy=ey-.27*Math.cos(bend),hz=ez-.27*Math.sin(bend);
    rings(u,0,a.paint,[[v-.053,.083,.091],[v+.025,.081,.076],[v+.071,.039,.042]]);
    limb(u,v+.023,0,ey,ez,.091,.068,a.paint);
    limb(u,ey,ez,hy,hz,.071,.051,a.paint);
    limb(u,hy+.036*Math.cos(bend),hz+.036*Math.sin(bend),hy,hz,.059,.054,ink);
    rings(u,hz-.044*Math.sin(bend),skin,[[hy-.046*Math.cos(bend)-.063,.031,.038],[hy-.046*Math.cos(bend),.051,.055],[hy-.046*Math.cos(bend)+.061,.032,.039]]);
  }
}

export function pedestrian(mesh,a,near=true){
  if(a.hero)return character(mesh,a);
  const {box}=model(mesh,a),skin=[0xca9469,0xe0ab83,0x996c4b][a.style%3];
  const running=a.speed>3.5;
  const moving=a.speed>.035;
  const phase=moving?a.travel*(running?3.1:4.35):0;
  const step=Math.sin(phase)*(running?.84:.48),bob=Math.abs(Math.sin(phase))*(running?.087:.042);
  const jeans=a.style%2?0x263953:0x49443e;
  box(0,1.126+bob,0,.423,.58,.256,a.paint);
  box(0,1.579+bob,.011,.245,.293,.237,skin);
  box(0,1.708+bob,-.027,.264,.121,.253,a.style%3?0x382b26:0x70533a);
  if(near)box(0,1.61+bob,-.107,.237,.208,.091,ink);
  for(const side of [-1,1]){
    const swing=side*step,knee=moving?Math.max(0,-side*Math.cos(phase))*(running?.75:.42):0;
    const x=side*.116,y=.886+bob;
    box(x,y-.209*Math.cos(swing),-.209*Math.sin(swing),.164,.45,.177,jeans,swing);
    const ky=y-.417*Math.cos(swing),kz=-.417*Math.sin(swing),shin=swing+knee;
    box(x,ky-.204*Math.cos(shin),kz-.204*Math.sin(shin),.135,.431,.151,jeans,shin);
    box(x,ky-.412*Math.cos(shin),kz-.412*Math.sin(shin)+.049,.16,.118,.248,ink);
    const wave=a.wave>0 && side===1;
    const arm=wave?2.58+Math.sin(a.wave*17)*.22:-swing;
    const bend=wave?arm-.41:arm-(running?1.07:.29);
    const u=side*(wave?.346:.27),v=1.342+bob;
    const ey=v-.305*Math.cos(arm),ez=-.305*Math.sin(arm);
    box(u,(v+ey)/2,ez/2,.143,.352,.15,a.paint,arm);
    box(u,ey-.146*Math.cos(bend),ez-.146*Math.sin(bend),.119,.307,.118,skin,bend);
    box(u,ey-.322*Math.cos(bend),ez-.322*Math.sin(bend),.11,.13,.119,skin,bend);
  }
}

export function drawTraffic(mesh,traffic,cam){
  mesh.material();
  const s=Math.sin(cam.yaw),c=Math.cos(cam.yaw);
  for(const a of traffic.actors){
    const x=a.x-cam.x,z=a.z-cam.z,d=x*x+z*z;
    if(cam.pitch>-.45 && x*s+z*c<-4)continue;
    if(a.walk){
      if(d<130*130)pedestrian(mesh,a,d<1200);
    }else motor(mesh,a,d<4100);
  }
}
