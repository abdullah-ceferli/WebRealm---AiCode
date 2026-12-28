// WebRealm coupe. Model coordinates use +Z forward and +X to the right.
const tau=Math.PI*2;
const dark=0x182334,black=0x10151f,silver=0xd1d6d4;
function tint(color,k){
  const channel=n=>Math.min(255,Math.round((color>>n&255)*k));
  return channel(16)<<16|channel(8)<<8|channel(0);
}

export function plateTexture(mesh){
  const c=document.createElement('canvas');c.width=512;c.height=128;
  const g=c.getContext('2d');
  g.fillStyle='#17202e';g.fillRect(0,0,512,128);
  g.fillStyle='#f5f4e5';g.fillRect(5,5,502,118);
  g.fillStyle='#182233';g.font='bold 91px Arial';g.textAlign='center';
  g.fillText('90-WR-005',288,98,413);
  g.font='bold 39px Arial';g.fillText('AZ',41,103);
  for(const [i,col] of ['#348ed0','#d34235','#359353'].entries()){
    g.fillStyle=col;g.fillRect(17,23+i*12,48,12);
  }
  return mesh.texture(c,{repeat:true,anisotropy:4});
}

export function coupe(mesh,car,plate){
  const c=Math.cos(car.yaw),s=Math.sin(car.yaw),paint=car.paint;
  const bright=tint(paint,1.17),shade=tint(paint,.73),deep=tint(paint,.48);
  const point=([x,y,z],roll=car.roll)=>[car.x+c*x+s*z,y+x*roll,car.z-s*x+c*z];
  const quad=(a,b,d,e,color)=>mesh.quad(point(a),point(b),point(d),point(e),color);
  const tri=(a,b,d,color)=>mesh.tri(point(a),point(b),point(d),color);
  const slab=(x,y,z,w,h,l,color)=>{
    const a=x-w/2,b=x+w/2,u=y-h/2,v=y+h/2,p=z-l/2,q=z+l/2;
    quad([a,v,p],[b,v,p],[b,v,q],[a,v,q],color);
    quad([a,u,p],[b,u,p],[b,v,p],[a,v,p],color);
    quad([a,u,q],[b,u,q],[b,v,q],[a,v,q],color);
    for(const k of [a,b])quad([k,v,p],[k,v,q],[k,u,q],[k,u,p],color);
  };
  mesh.material();
  // Longitudinal body sections. The lower edge follows each wheel arch.
  const sections=[
    [-2.19,.84,.88,.24],[-2.06,.956,.944,.20],[-1.76,.998,.97,.19],
    [-1.69,1,.98,.52],[-1.55,1,.99,.689],[-1.32,1,.992,.747],
    [-1.1,.994,.98,.69],[-.97,.986,.97,.535],[-.9,.976,.965,.18],
    [-.38,.935,.929,.17],[.90,.937,.89,.17],[.98,.955,.89,.53],
    [1.11,.966,.891,.69],[1.34,.978,.881,.747],[1.56,.966,.854,.69],
    [1.7,.95,.836,.52],[1.77,.938,.817,.18],[2.05,.91,.74,.17],[2.19,.80,.633,.23]
  ];
  for(const side of [-1,1]){
    const section=([z,w,h,low])=>[
      [0,h+.022,z],[side*(w-.18),h+.036,z],[side*(w-.045),h,z],
      [side*w,h-.086,z],[side*(w-.018),Math.min(h-.098,low+.075),z],
      [side*(w-.075),low,z],[side*(w-.27),low,z]
    ];
    const colors=[paint,bright,paint,paint,shade,black];
    for(let j=1;j<sections.length;j++){
      const a=section(sections[j-1]),b=section(sections[j]);
      for(let k=0;k<colors.length;k++)quad(a[k],b[k],b[k+1],a[k+1],colors[k]);
    }
    slab(side*.905,.192,0,.10,.089,1.83,dark);
    slab(side*.935,.73,-.56,.028,.033,.23,deep);
    // Window sills, roof rails, door glass and swept rear pillars.
    const sidePt=(x,y,z)=>[side*x,y,z];
    const a=sidePt(.79,.955,-1.44),b=sidePt(.626,1.386,-.56),
      d=sidePt(.62,1.393,.31),e=sidePt(.742,.94,1.19);
    quad(a,b,d,e,black);
    const win=(x,y,z)=>sidePt(x+.012,y,z);
    quad(win(.768,1,-1.22),win(.635,1.35,-.51),win(.637,1.35,-.29),win(.766,.995,-.34),0x32546d);
    quad(win(.77,.99,-.265),win(.639,1.35,-.21),win(.634,1.35,.29),win(.746,.97,1.046),0x365874);
    tri(win(.758,1.01,-.26),win(.64,1.347,.28),win(.737,1.01,.94),0x476a80);
    quad(sidePt(.83,.964,-1.62),b,win(.639,1.36,-.53),win(.8,.99,-1.17),paint);
    quad(a,sidePt(.84,.935,-1.44),sidePt(.816,.916,1.19),e,shade);
    slab(side*.852,1.015,.845,.28,.058,.09,black);
    slab(side*.998,1.06,.81,.18,.11,.205,paint);
    slab(side*.998,1.052,.701,.155,.084,.018,0x43667b);
    // Front running lights and side intakes.
    quad(sidePt(.39,.686,2.17),sidePt(.846,.79,1.994),sidePt(.855,.68,1.992),sidePt(.39,.603,2.2),0xd7f8ff);
    slab(side*.647,.367,2.18,.255,.157,.059,black);
    slab(side*.94,.337,-.736,.03,.17,.265,black);
  }
  // Smoked glass, roof panel and a reflection band on each window.
  const cross=(z,y,w)=>[[-w,y,z],[w,y,z]];
  const roof=[[-1.59,1.015,.792],[-1.50,1.064,.769],[-1.09,1.242,.701],
    [-.57,1.402,.63],[-.43,1.431,.617],[.20,1.432,.613],[.324,1.406,.625],
    [.655,1.269,.68],[1.144,.969,.75],[1.236,.935,.75]];
  mesh.material({lit:false});
  const roofColors=[dark,0x203342,0x35516a,black,0x1b2837,black,0x537689,0x354c60,black];
  for(let i=1;i<roof.length;i++){
    const [a,b]=cross(...roof[i-1]),[d,e]=cross(...roof[i]);
    quad(a,b,e,d,roofColors[i-1]);
    for(const side of [0,1]){
      const p=[a,b][side],q=[d,e][side];
      const outer=([x,y,z])=>[x+(side?.045:-.045),y-.028,z];
      quad(p,q,outer(q),outer(p),paint);
    }
  }
  mesh.material();
  slab(0,.465,2.166,1.63,.46,.053,paint);
  slab(0,.405,2.204,.927,.287,.038,dark);
  slab(0,.196,2.181,1.735,.058,.116,black);
  // Rear fascia, ducktail lip and diffuser.
  slab(0,.555,-2.174,1.722,.646,.046,paint);
  slab(0,.904,-2.093,1.76,.054,.204,shade);
  slab(0,.943,-2.132,1.815,.038,.157,black);
  slab(0,.755,-2.202,1.748,.19,.031,black);
  slab(0,.286,-2.19,1.681,.204,.077,dark);
  slab(0,.181,-2.162,1.784,.046,.174,black);
  for(let i=-2;i<=2;i++)slab(i*.157,.23,-2.218,.024,.154,.102,black);
  mesh.material({lit:false});
  const led=car.brakes?0xff7550:0xf82424;
  slab(0,.79,-2.228,1.692,.024,.02,led);
  slab(0,.807,-2.236,1.68,.008,.009,car.brakes?0xffedd5:0xff8575);
  slab(0,1.061,-1.521,.61,.026,.018,car.brakes?0xff2e1a:0x661723);
  for(const side of [-1,1]){
    for(let i=0;i<3;i++){
      const x=(.484+i*.127)*side;
      quad([x,.763,-2.23],[x+.092*side,.763,-2.23],[x+.045*side,.697,-2.23],[x-.046*side,.697,-2.23],led);
    }
    slab(.34*side,.72,-2.228,.13,.028,.015,car.speed<-.02?0xfffee7:0x56474c);
    slab(.76*side,.434,-2.205,.123,.037,.026,0xad1c18);
    slab(.598*side,.297,-2.238,.291,.112,.037,silver);
    slab(.598*side,.297,-2.261,.247,.077,.013,black);
  }
  mesh.material({map:plate,lit:false});
  quad([-.274,.615,-2.205],[.274,.615,-2.205],[.274,.476,-2.205],[-.274,.476,-2.205],0xffffff);

  // Wheels turn about their axles. Front hubs follow the steering rack.
  mesh.material();
  for(const sign of [-1,1])for(const front of [-1,1]){
    const theta=front>0?car.steer:0,co=Math.cos(theta),si=Math.sin(theta);
    const rim=(a,r,x)=>{
      const z=r*Math.sin(a),u=x*sign;
      return point([sign*.85+u*co+z*si,.35+r*Math.cos(a),front*1.335+z*co-u*si],0);
    };
    for(let i=0;i<20;i++){
      const a=i*tau/20,b=(i+1)*tau/20;
      mesh.quad(rim(a,.349,-.117),rim(a,.349,.117),rim(b,.349,.117),rim(b,.349,-.117),0x191c21);
      mesh.quad(rim(a,.349,.117),rim(a,.26,.121),rim(b,.26,.121),rim(b,.349,.117),0x22262c);
      mesh.quad(rim(a,.26,.121),rim(a,.236,.124),rim(b,.236,.124),rim(b,.26,.121),silver);
      mesh.tri(rim(0,0,.115),rim(a,.238,.118),rim(b,.238,.118),0x2f3338);
    }
    for(let i=0;i<7;i++){
      const a=i*tau/7+car.spin;
      mesh.quad(rim(a-.42,.043,.134),rim(a,.244,.13),rim(a+.19,.244,.13),rim(a+.42,.043,.134),silver);
      mesh.tri(rim(0,0,.14),rim(a,.07,.14),rim(a+tau/7,.07,.14),dark);
    }
  }
}
