import { Camera, Mesh, Surface, random, clamp, mix } from '/webrealm.js';

const tau = Math.PI * 2;
const horizon = .402;
const lanes = 3.55;
const poly = (c, color, ...points) => {
  c.fillStyle = color;
  c.beginPath();
  for (const [x,y] of points) c.lineTo(x,y);
  c.closePath(); c.fill();
};

function gradient(c, y, height, colors) {
  const g = c.createLinearGradient(0, y, 0, y + height);
  colors.forEach((color,i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
}

// Bake the distant coast into a private canvas. The near water and course move.
function skyline(w,h) {
  const image = document.createElement('canvas');
  const c = new Surface(image).resize(w,h);
  const rng = random(142);
  const edge = h * horizon;
  c.fillStyle = gradient(c,0,edge,['#282452','#5f478c','#c75e99','#ff816e','#ffc477']);
  c.fillRect(0,0,w,edge+2);
  for (let i=0;i<150;i++) {
    c.fillStyle = 'rgba(255,230,199,' + (.12+rng()*.68) + ')';
    c.fillRect(rng()*w,rng()*edge*.64,1.4,1.4);
  }
  const cx = w*.5, radius = Math.min(h*.136,w*.218), cy=edge-radius*.93;
  const glow = c.createRadialGradient(cx,cy,0,cx,cy,radius*3.1);
  glow.addColorStop(0,'#ffeb8cc4'); glow.addColorStop(.45,'#ffad5055'); glow.addColorStop(1,'#ff8d5400');
  c.fillStyle=glow; c.fillRect(0,0,w,edge);
  c.save();
  c.beginPath(); c.arc(cx,cy,radius,0,tau); c.clip();
  c.fillStyle=gradient(c,cy-radius,2*radius,['#fff9b4','#ffdc78','#ff9567']);
  c.fillRect(cx-radius,cy-radius,2*radius,radius*.97);
  for (let i=0;i<7;i++) c.fillRect(cx-radius,cy+radius*(i*.145-.02),2*radius,radius*(.137-i*.015));
  c.restore();
  for (let i=0;i<30;i++) {
    const x=rng()*w, y=edge*(.44+rng()*.46), width=rng()*w*.16, thick=1+rng()*h*.008;
    if (Math.abs(x-cx)<radius*1.2) continue;
    poly(c,'#ffcd9f48',[x-width*.6,y],[x-width*.32,y-thick],[x+width*.46,y-thick*.6],[x+width*.6,y]);
  }
  for (let j=0;j<3;j++) {
    let x=-10;
    const ridges=[[x,edge]];
    while(x<w+60) {
      const side=Math.abs(x/w-.5)*2;
      const y=edge-h*(.009 + side*(.07+.16*rng())/(j*.45+1) + rng()*.038);
      ridges.push([x,y]);
      x+=w*(.012+rng()*.045);
    }
    ridges.push([x,edge+2]);
    poly(c,['#a24c85','#753d7b','#47316d'][j],...ridges);
  }
  for (const sign of [-1,1]) {
    for (let i=0;i<45;i++) {
      const x=cx+sign*(w*.09+rng()*w*.32),width=2+rng()*h*.022;
      const height=(.014+rng()**3*.135)*h;
      c.fillStyle='#523272';
      c.fillRect(x,edge-height,width,height+2);
      c.fillRect(x+width*.45,edge-height*1.19,1,height*.21);
      c.fillStyle='#ff8c90';
      c.fillRect(x+(sign===1?0:width-1),edge-height,1,height*.86);
      for(let k=0;k<height/7;k++) if(rng()>.55)c.fillRect(x+width*.25,edge-height+4+k*6,width*.28,1.4);
    }
  }
  c.fillStyle = gradient(c,edge,h-edge,['#fc856d','#904788','#4a478d','#2364a0','#104b84','#15346d','#111a47']);
  c.fillRect(0,edge,w,h-edge);
  const reflection = c.createLinearGradient(cx-w*.24,0,cx+w*.24,0);
  ['#fe956600','#ff90742e','#ffb475bb','#ff90742e','#fe956600'].forEach((color,i)=>reflection.addColorStop(i/4,color));
  c.fillStyle=reflection;
  c.fillRect(0,edge,w,h*.094);
  for(let i=0;i<1100;i++){
    const t=rng()**2;
    const x=rng()*w,y=edge+t*h*.6;
    const size=(.06+t)*w*(.005+rng()*.055);
    const hot=Math.abs(x/w-.5)<.065+rng()*.075 && t<.38;
    const color=hot?(i%3?'#ffdf8eaa':'#ff9187aa'):(i%2?'#211d723f':'#93aeed39');
    poly(c,color,[x-size,y],[x,y-.8-t*1.6],[x+size,y],[x,y+.5+t*1.5]);
  }
  return image;
}

function shard(m,x,z,t) {
  const v=[x,2.73+Math.sin(t*2+z*.06)*.22,z], b=[x,.29,z];
  for(let i=0;i<5;i++){
    const angle=t*1.7+i*tau/5;
    const p=a=>[x+Math.sin(a)*1.02,1.5,z+Math.cos(a)*1.02];
    const a=p(angle), d=p(angle+tau/5);
    m.tri(a,d,v,[0xacfff5,0x41fff3,0xe4ffee,0x8affff,0x53ffce][i]);
    m.tri(a,d,b,[0x13cbbd,0x12e6e2,0x06a6da,0x31edcc,0x069fb0][i]);
  }
  m.box(x,.034,z,1.2,.04,.55,0x44efe6);
}

function buoy(m,x,z,t) {
  const y=Math.sin(t*2+z*.1)*.07;
  for(let i=0;i<8;i++){
    const a=tau*(i+.5)/8, b=a+tau/8;
    const point=(angle,h,r)=>[x+Math.sin(angle)*r,h+y,z+Math.cos(angle)*r];
    [[0,1.57,.38,1.57,0x512147],[.38,1.57,.94,1.3,0xef3250],[.94,1.3,1.34,1.18,0xffe8cc],
     [1.34,1.18,1.99,.93,0xff4b34],[1.99,.93,2.1,.8,0x521937]].forEach(([h,r,H,R,f])=>{
      m.quad(point(a,h,r),point(b,h,r),point(b,H,R),point(a,H,R),i%2&&f===0xff4b34?0xff763e:f);
    });
    m.tri(point(a,2.1,.8),point(b,2.1,.8),[x,2.2+y,z],0xff8c59);
  }
  m.box(x,2.32+y,z,.84,.24,.64,0xffffba);
}

// Reusable textures are uploaded once, then rebound after WebGL restoration.
function paintMap(m, painter) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  painter(canvas.getContext('2d'));
  return m.texture(canvas,{repeat:true});
}

function stone(c) {
  c.fillStyle = '#fcfaff';
  c.fillRect(0,0,128,128);
  const rng = random(49);
  for (let i=0; i<180; i++) {
    const x=rng()*130, y=rng()*128, len=rng()*65;
    for (const shift of [0,128]) {
      poly(c,i%3?'#7b649321':'#64518135',[x+shift,y],[x+shift-len,y+2],[x+shift-3,y+1+rng()*2]);
    }
  }
}

function chevrons(c) {
  c.fillStyle='#372451'; c.fillRect(0,0,128,128);
  for(const y of [0,120]){
    c.fillStyle='#ff7d57';c.fillRect(0,y,128,8);
  }
  for(const x of [0,65]){
    poly(c,'#ffefae',[x,21],[x+25,21],[x+61,64],[x+25,107],[x,107],[x+36,64]);
  }
}

function cliffs(m,travel,maps) {
  // Draw each material as one contiguous batch across the canyon.
  m.material({map:maps.stone,cast:false});
  for(let j=-1;j<11;j++){
    const index=Math.floor(travel/15)+j, z=index*15-travel;
    for(const s of [-1,1]){
      const rng=random(index*851+s*21+83);
      const x=s*(16+rng()*5), height=4+rng()*18;
      const tip=[x+s*3,height,z+1], a=[x-s*5,0,z-9], b=[x-s*5,0,z+11], c=[x+s*14,0,z-13];
      const ledge=[x-s*3,height*.56,z-rng()*6];
      m.tri(a,b,ledge,0x282353);
      m.tri(b,tip,ledge,0x824075);
      m.tri(a,ledge,c,0x1c1b48);
      m.tri(c,ledge,tip,0x432664);
      m.tri(ledge,tip,[tip[0]+s*3,tip[1]-.9,tip[2]+1],0xff8c74);
      m.tri(c,tip,[x+s*25,0,z+19],0x251f52);
      m.quad([s*11.7,0,z-8],[s*11.7,0,z+8],[s*40,0,z+9],[s*40,0,z-8],0x28204d);
    }
  }
  m.material({map:maps.sign,cast:false,lit:false});
  for(let i=0;i<4;i++){
    const z=(Math.floor(travel/45)+i)*45+7-travel;
    for (const s of [-1,1]){
      const x=s*11.23;
      m.quad([x,3.72,z-2.6],[x,3.72,z+2.6],[x,.95,z+2.6],[x,.95,z-2.6],0xffffff);
    }
  }
  m.material({cast:false,lit:false});
  for (let j=-1;j<11;j++) {
    const index=Math.floor(travel/15)+j, z=index*15-travel;
    for(const s of [-1,1]){
      const rng=random(index*851+s*21+83);
      m.box(s*11.6,.05,z,.31,.22,15,0x661c67);
      m.box(s*11.6,.24,z,.18,.14,13,0xff9663);
      m.box(s*11.35,1.08,z,.36,2.16,.43,0x282657);
      m.box(s*11.35,2.20,z,.36,1.24,.43,0xff7748);
      m.box(s*11.35,2.90,z,.36,.18,.43,0xfff4be);
      for(let k=0;k<11;k++){
        const xx=s*(rng()*10.8), zz=z+rng()*15;
        m.tri([xx,.03,zz],[xx+.025+rng()*.06,.03,zz],[xx,.03,zz+1+rng()*3],
          [0x488be4,0x425bab,0x77beea,0x856bb7][k%4]);
      }
    }
  }
}

// The hull, swept wings and two independent jet nozzles share a bank transform.
function racer(m,x,t,bank) {
  const y=.7+Math.sin(t*3.8)*.07;
  const point=(a,b,z)=>[x+a*Math.cos(bank)-b*Math.sin(bank),y+b*Math.cos(bank)+a*Math.sin(bank),z];
  const nose=point(0,.17,3.45),crown=point(0,1.13,.15), tail=point(0,.69,-1.85);
  for (const s of [-1,1]) {
    const p=(a,b,z)=>point(a*s,b,z);
    const wing=p(2.11,.22,-1.56),back=p(.86,.06,-1.82),side=p(.83,.34,.15);
    m.tri(nose,side,wing,0xfff1de);
    m.tri(nose,side,crown,s>0?0x3586b8:0x65d0ed);
    m.tri(crown,side,tail,0x253058);
    const glass=p(.62,.54,-.04);
    m.tri(crown,glass,point(0,.77,-1.63),s>0?0x23799e:0x65d1e7);
    m.tri(glass,point(0,.77,-1.63),p(.74,.38,-1.38),0x223158);
    m.tri(wing,side,tail,s>0?0xc6d7f4:0xfef4e8);
    m.tri(back,tail,wing,0x8590bd);
    m.tri(nose,p(2.2,.36,-1.48),p(1.82,.49,-1.51),0xff6140);
    m.tri(p(1.01,.43,-1.32),p(1.61,1.32,-1.63),p(1.44,.41,-.34),0xff7645);
    m.tri(p(1.01,.43,-1.32),p(1.61,1.32,-1.63),p(1.72,.32,-1.69),0xb33849);
    m.tri(back,tail,point(0,-.08,-1.88),0x222345);
    m.tri(p(0,.65,-1.91),p(.78,.18,-1.92),p(0,.29,-1.93),0xedede8);
    m.tri(p(0,.29,-1.93),p(.78,.18,-1.92),p(0,.13,-1.94),0xfe6742);
    for(const [half,depth,color] of [[.56,-1.86,0x222444],[.45,-1.9,0x089ce2],[.37,-1.95,0x77ffff],[.26,-2,0xeeffff]]){
      m.quad(p(1.21-half,.29-half*.51,depth),p(1.21+half,.29-half*.51,depth),
        p(1.21+half,.29+half*.51,depth),p(1.21-half,.29+half*.51,depth),color);
    }
    const length=3.25+Math.sin(t*37)*.18;
    m.tri(p(.88,.22,-2),p(1.54,.22,-2),p(1.27,.05,-length-.67),0x3ed8fe);
    m.tri(p(1,.30,-2.01),p(1.41,.30,-2.01),p(1.27,.16,-length),0xe5ffff);
    m.tri(p(2,.14,-1.5),p(1.94,.09,-1.34),p(3.8,.05,-5),0x58bcef);
  }
}

export class Ocean {
  constructor(canvas, overlay) {
    this.water = new Surface(canvas);
    this.camera = new Camera();
    this.high = false;
    try {
      this.mesh = new Mesh(overlay);
      this.maps = {stone:paintMap(this.mesh,stone), sign:paintMap(this.mesh,chevrons)};
    } catch (error) {
      this.mesh = null;
      console.warn('Canvas mode:',error.message);
    }
    this.overlay = overlay;
    this.resize();
  }
  resize() {
    const { clientWidth:w, clientHeight:h }=this.water.canvas;
    if (!w || !h) return;
    this.w=w;this.h=h;
    const ratio = Math.min(devicePixelRatio || 1, matchMedia('(pointer:coarse)').matches?1.5:1.75);
    this.water.resize(w,h,ratio);
    this.mesh?.resize(w,h,ratio);
    this.sky=skyline(w,h);
  }
  render(game,time,mode) {
    const { w,h,mesh:m,water:{ctx:c} }=this;
    this.overlay.hidden=mode==='2D';
    if (mode==='2D') return this.flat(c,game,time);
    c.drawImage(this.sky,0,0,w,h);
    const focal=Math.min(.97,w/h*.7);
    const eye=this.high?18:11.7, pitch=this.high?-.17:0;
    const plane=horizon-focal*Math.tan(pitch);
    const rise=(.67-plane)/focal;
    const lift=eye*(rise-Math.tan(pitch))/(1+rise*Math.tan(pitch))+.62;
    const cam=this.camera;
    Object.assign(cam,{x:game.x*(this.high ? .24 : .45),y:lift,z:-eye,focal,horizon:plane,pitch});
    const travel=game.distance;
    m.begin(cam, { ...game.course.sun, color:0xffe9d0,
      shadow:{y:0,color:0x161036,opacity:.50} });
    cliffs(m,travel,this.maps);
    m.material();
    for (const row of game.course.rows) {
      const z=row.z-travel;
      if (z>172 || z< -9) continue;
      if (!row.taken) shard(m,row.gem*lanes,z,time);
      if (!row.hit) buoy(m,row.rock*lanes,z,time);
    }
    const goal=game.course.distance-travel;
    if (goal<150) {
      for(const s of [-1,1])m.box(s*10,4,goal,.5,8,.5,0xff885f);
      for(let i=0;i<20;i++)for(let j=0;j<2;j++){
        m.box(i-9.5,7+j,goal,1,1,.4,(i+j)%2?0xffeee6:0x272847);
      }
    }
    m.material({lit:false});
    racer(m,game.x,time,-game.vx*.012);
    m.end();
  }
  flat(c,game,t){
    const {w,h}=this;
    const sx=Math.min(w/25,h/14), road=sx*10.5;
    const y0=h*.65, scale=h/102;
    c.fillStyle=gradient(c,0,h,['#4d306f','#264986','#13688c','#173568']);
    c.fillRect(0,0,w,h);
    const rng=random(62);
    for(let i=0;i<160;i++){
      c.fillStyle=i%2?'#60e4ef47':'#33266a6b';
      c.fillRect(rng()*w,(rng()*h+game.distance*scale)%h,rng()*4+1,rng()*22+3);
    }
    for(const side of [-1,1]){
      c.save();c.translate(w/2+side*road,0);c.scale(side,1);
      c.fillStyle='#221f4a';c.fillRect(0,0,w/2,h);
      const unit=h/6;
      for(let i=-1;i<7;i++){
        const y=i*unit+(game.distance*scale)%unit;
        poly(c,'#583772',[1,y],[w*.18,y-unit*.31],[7,y+unit*.97]);
        poly(c,'#a84785',[1,y],[w*.18,y-unit*.31],[w*.055,y+unit*.22]);
        c.fillStyle='#ff9771';c.fillRect(0,y,4,unit-9);
      }
      c.restore();
    }
    for(const row of game.course.rows){
      const y=y0-(row.z-game.distance)*scale;
      if(y< -50||y>h+50)continue;
      const r=clamp(sx*.72,11,24), gx=w/2+row.gem*lanes*sx;
      if(!row.taken){
        c.save();c.shadowBlur=18;c.shadowColor='#2effed';
        poly(c,'#23e0d6',[gx-r,y],[gx,y-r*1.28],[gx+r,y],[gx,y+r*1.28]);
        poly(c,'#adfff1',[gx-r,y],[gx,y-r*1.28],[gx,y+r*1.28]);c.restore();
      }
      if(!row.hit){
        const x=w/2+row.rock*lanes*sx;
        for (const [radius,color] of [[1.36,'#742651'],[1.20,'#ff5c47'],[.82,'#fff4ce'],[.54,'#ff6658']]){
          c.fillStyle=color;c.beginPath();c.arc(x,y,r*radius,0,tau);c.fill();
        }
      }
    }
    const size=clamp(sx,16,38);
    c.save();c.translate(w/2+game.x*sx,y0);c.rotate(game.vx*.012);c.scale(size,size);
    for (const side of [-1,1]){
      c.save();c.scale(side,1);
      poly(c,'#32eaff',[.32,.78],[.83,.78],[.58,2.24+Math.sin(32*t)*.1]);
      poly(c,'#fff4dd',[0,-1.5],[1.25,1],[0,.62]);
      poly(c,'#ff6635',[1.25,1],[.72,.87],[.28,-.94]);
      poly(c,'#1c3157',[0,-.81],[.41,.46],[0,.32]);
      c.restore();
    }
    c.restore();
  }
}
