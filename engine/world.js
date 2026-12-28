import {Camera,Controls,Loop,Mesh,Surface,clamp,mix,random} from '/webrealm.js';
import {Terrain} from '/terrain.js';

const $=id=>document.getElementById(id);
const stage=$('flight'), hud=new Surface($('hud')), sky=new Surface($('sky'));
const camera=new Camera(), controls=new Controls(stage);
const tau=Math.PI*2;
let mesh,glLost=false;
try {mesh=new Mesh($('land'))} catch {mesh=null}
const target=()=>cfg.points[player.index];
const angle=a=>Math.atan2(Math.sin(a),Math.cos(a));
const distance=p=>Math.hypot(p.x-player.x,p.z-player.z);
let cfg,world,mode,time=0,state='loading',frames=0,elapsed=0,ms=0,drag=null;
let player={},mobile=false,keyboard=false,started=false;
let density=1, quality=1, skyKey='';
stage.addEventListener('pointerdown',e=>{
  const p=controls.pointer;
  if(mobile && p?.id===e.pointerId) drag={x:p.x,y:p.y,turn:0,throttle:0};
});
const tell=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text};

function polygon(c,color,...points){
  c.fillStyle=color;c.beginPath();
  for(const p of points)c.lineTo(...p);
  c.closePath();c.fill();
}
function backdrop(c,w,h,yaw,overhead){
  const sky=c.createLinearGradient(0,0,0,h*.46);
  for(const [k,color] of [[0,'#399bc8'],[.50,'#8ad9e1'],[.82,'#ffebbf'],[1,'#f6c28c']])sky.addColorStop(k,color);
  c.fillStyle=sky;c.fillRect(0,0,w,h);
  if(overhead)return;
  const x=w*(.735-.56*angle(yaw)),y=h*.242,r=Math.min(w*.075,h*.064);
  const glow=c.createRadialGradient(x,y,r*.52,x,y,r*3);
  glow.addColorStop(0,'#fffbd9d1');glow.addColorStop(1,'#ffe6b100');
  c.fillStyle=glow;c.fillRect(x-r*3,y-r*3,r*6,r*6);
  c.fillStyle='#fff5ce';c.beginPath();c.arc(x,y,r,0,tau);c.fill();
  const rng=random(46);
  for(let i=0;i<19;i++){
    const cx=((rng()*2-yaw*.17%2+3)%2-.5)*w, cy=(.086+rng()*.206)*h, s=(.09+rng()*.23)*w;
    polygon(c,'#fff9e57a',[cx-s*.42,cy],[cx-s*.16,cy-s*.018],[cx,cy-s*.06],[cx+s*.17,cy-s*.036],[cx+s*.21,cy-s*.017],[cx+s*.5,cy],[cx+s*.12,cy+s*.009]);
  }
  for(let layer=0;layer<3;layer++){
    const width=h*(.17-layer*.012), shift=yaw*h*.48/width;
    for(let k=Math.floor(shift)-2;k<shift+w/width+2;k++){
      const x=(k-shift)*width, peak=h*(.205+layer*.057+.095*(.5+.5*Math.sin(k*8.7+layer*9)));
      const base=.46*h, v=[x,peak], l=[x-width*1.65,base], r=[x+width*1.65,base];
      polygon(c,['#9fbcc5','#79a8b2','#5f949e'][layer],l,v,r);
      polygon(c,['#819faf','#68949f','#4c838c'][layer],v,[x+width*.34,base],r);
      if(!layer)polygon(c,'#f7faf0',v,[x+width*.5,mix(peak,base,.30)],[x+width*.18,mix(peak,base,.19)],[x,mix(peak,base,.32)],[x-width*.21,mix(peak,base,.18)],[x-width*.6,mix(peak,base,.36)]);
    }
  }
}

function glider(g,p) {
  const cs=Math.cos(p.yaw),sn=Math.sin(p.yaw),cb=Math.cos(p.bank),sb=Math.sin(p.bank);
  const at=(x,y,z)=>{
    const a=x*cb+y*sb;
    return [p.x+cs*a+sn*z,p.y+y*cb-x*sb,p.z+cs*z-sn*a];
  };
  const nose=at(0,.04,3.5),glass=at(0,.85,.14),tail=at(0,.4,-2.15);
  g.material({lit:false});
  for(const s of [-1,1]){
    const q=(x,y,z)=>at(s*x,y,z);
    const edge=q(.63,0,-1.6),root=q(.53,.2,.55),tip=q(4.45,.09,-1.25),aft=q(4.33,.14,-1.94);
    g.tri(nose,edge,root,0xff9950);g.tri(nose,root,glass,0xffefe0);
    g.tri(root,q(.53,.29,-.72),glass,s>0?0x3bacc4:0x94e8dc);
    g.tri(glass,q(.53,.29,-.72),tail,0x16516b);
    g.tri(q(.53,.29,-.72),edge,tail,0x152f46);
    g.tri(root,q(.53,.29,-.72),edge,0xec5031);
    g.quad(root,tip,aft,edge,s>0?0xfff2cb:0xfffcde);
    g.quad(q(2.82,.14,-.53),tip,aft,q(2.88,.16,-1.8),0xfa5429);
    g.tri(aft,tip,q(4.52,.77,-1.98),0x123a50);
    g.quad(q(1.66,.16,-.1),q(2.08,.14,-.33),q(2.18,.16,-1.74),q(1.82,.17,-1.72),0x1b5461);
    g.quad(q(.61,.09,-1),q(1.07,.2,-1.86),q(1.24,.96,-2.32),q(.82,.7,-1.9),0xff702b);
    g.tri(q(.45,0,-1.55),tail,q(1.35,.04,-2.12),0xffb43c);
    g.quad(q(0,.39,-2.16),q(.63,.15,-2.10),q(.54,-.19,-2.1),q(0,-.27,-2.17),0x244a5e);
    g.quad(q(.18,.34,-2.14),q(.6,.23,-2.10),q(.62,-.23,-2.12),q(.17,-.25,-2.18),0x14354a);
    g.tri(q(.23,.15,-2.2),q(.54,.12,-2.17),q(.35,0,-2.8-Math.abs(p.speed)*.044),0x61ffed);
    g.tri(q(4.3,.12,-1.94),q(4.38,.12,-1.96),q(4.34,.07,-2.9-Math.abs(p.speed)*.17),0xd3fffc);
  }
}

function gate(g,p){
  if(!p)return;
  const ground=world.height(p.x,p.z);
  if(ground===null)return;
  const a=Math.atan2(p.x-player.x,p.z-player.z),c=Math.cos(a),s=Math.sin(a);
  const y=ground+13+cfg.y;
  const pt=(i,r,d=0)=>[p.x+c*r*Math.cos(i*tau/48)+s*d,y+r*Math.sin(i*tau/48),p.z-s*r*Math.cos(i*tau/48)+c*d];
  g.material({lit:false});
  for(let i=0;i<48;i++){
    g.quad(pt(i,7),pt(i+1,7),pt(i+1,8.3),pt(i,8.3),i%6===0?0xfff8c4:0xffa020);
    g.quad(pt(i,6.7),pt(i+1,6.7),pt(i+1,7),pt(i,7),0xfff4a9);
    g.quad(pt(i,8.3),pt(i+1,8.3),pt(i+1,8.7),pt(i,8.7),0xa64726);
  }
  for(const k of [-1,1]){
    g.box(p.x+c*k*7.7,ground+6+cfg.y/2,p.z-s*k*7.7,.46,14+cfg.y,.46,0xffdc67);
    g.box(p.x+c*k*7.7,ground+3,p.z-s*k*7.7,.85,7,.85,0xd85527);
  }
}

function render3D(){
  const {width:w,height:h}=hud, p=player, top=mode==='overhead';
  const skyView=p.yaw+':'+top;
  if(skyView!==skyKey){backdrop(sky.ctx,w,h,p.yaw,top);skyKey=skyView}
  const f=Math.min(.88,.78*w/h),pitch=top?-1.48:-.22;
  const back=top?4:13, up=top?63:back*.32/f;
  const x=p.x-back*Math.sin(p.yaw),z=p.z-back*Math.cos(p.yaw);
  Object.assign(camera,{x,y:Math.max(p.y+up,(world.height(x,z)??0)+4),z,yaw:p.yaw,pitch,
     horizon:top?.48:.36-f*Math.tan(pitch),focal:f,far:490,fog:world.radius*74,fogColor:0x9ac8c6});
  mesh.begin(camera,{direction:[.55,.95,.46],color:0xfff1da,strength:cfg.sun,ambient:.54});
  world.draw(mesh,camera);
  gate(mesh,target());
  glider(mesh,p);
  mesh.end();
}

// Canvas fallback for devices with no WebGL context.
function mapView(c,w,h) {
  const scale=Math.max(Math.min(w,h)/185,Math.hypot(w,h)/(world.radius*128));
  c.fillStyle='#183c4c';c.fillRect(0,0,w,h);
  c.save();c.translate(w/2,h/2);c.scale(scale,-scale);c.rotate(player.yaw);
  c.translate(-player.x,-player.z);
  for(const t of world.tiles.values()){
    if(!t.heights)continue;
    for(let i=0;i<16;i++)for(let j=0;j<16;j++){
      const y=t.heights[j*17+i];
      c.fillStyle=y<=0?'#36adc4':y<2?'#f9cc83':y<8?'#95c872':y<16?'#659c63':'#557a68';
      c.fillRect(t.x*64+i*4,t.z*64+j*4,4.1,4.1);
    }
  }
  const point=target();
  if(point){c.strokeStyle='#ff7b24';c.lineWidth=2;c.beginPath();c.arc(point.x,point.z,8,0,tau);c.stroke()}
  c.restore();
  c.save();c.translate(w/2,h/2);
  polygon(c,'#fff5c9',[0,-20],[24,12],[0,6],[-24,12]);
  polygon(c,'#f77424',[0,-18],[7,9],[0,14],[-7,9]);c.restore();
}

function overlay(c,w,h){
  const p=player, point=target(), small=w<=740, short=h<=500;
  const y=small&&!short?90:short?26:52, span=small?76:105;
  c.save();c.translate(w/2,y);c.textAlign='center';c.fillStyle='#0c2834ce';
  c.beginPath();c.roundRect(-span-15,-20,(span+15)*2,40,20);c.fill();
  for(let i=-32;i<64;i++){
    const offset=i*tau/32-p.yaw;
    if(Math.abs(offset)>1.04)continue;
    const x=offset*span;
    c.fillStyle='#fff8de';
    if(i%4===0){
      c.font='bold 13px system-ui';
      c.fillText(['N','NE','E','SE','S','SW','W','NW'][((i/4)%8+8)%8],x,5);
    } else c.fillRect(x,-3,1.4,6);
  }
  polygon(c,'#ffc14f',[-5,-18],[0,-10],[5,-18]);
  if(point){
    const a=angle(Math.atan2(point.x-p.x,point.z-p.z)-p.yaw);
    const dx=clamp(a,-1,1)*span;
    polygon(c,'#ffbe47',[dx,9],[dx+5,14],[dx,19],[dx-5,14]);
    if(Math.abs(a)>.59){
      const side=Math.sign(a);
      c.save();c.translate(side*(w/2-39),h*.45-y);c.scale(side,1);
      c.beginPath();c.arc(0,0,23,0,tau);c.fillStyle='#0c2834df';c.fill();
      polygon(c,'#ffd56b',[-6,-11],[1,-11],[11,0],[1,11],[-6,11],[3,0]);c.restore();
    }
    const b=$('objective').firstElementChild;
    if(b.textContent!==point.name)b.textContent=point.name;
    const d=Math.ceil(distance(point))+' m';
    if(b.nextElementSibling.textContent!==d)b.nextElementSibling.textContent=d;
  }
  c.restore();
  if(drag && controls.pointer){
    const x=drag.x*w,y=drag.y*h;
    c.beginPath();c.arc(x,y,40,0,tau);c.strokeStyle='#ffffffa0';c.lineWidth=2;c.stroke();
    c.beginPath();c.arc(x+drag.turn*33,y-drag.throttle*33,17,0,tau);c.fillStyle='#ffdb88';c.fill();
  }
}

function clear(){controls.clear();drag=null}
function resize(){
  lastFrame=null;
  clear();
  const w=stage.clientWidth,h=stage.clientHeight;
  const small=matchMedia('(pointer:coarse)').matches || w<=740;
  density=Math.min(devicePixelRatio||1,small?1.35:1.65);
  quality=1;skyKey='';elapsed=frames=ms=0;
  const radius=Math.min(cfg.radius,small?2:4);
  if(world.radius!==radius && player.x!==undefined){
    world.radius=radius;
    world.cx=null;
    world.focus(player.x,player.z);
  }
  hud.resize(w,h,density);sky.resize(w,h,density);mesh?.resize(w,h,density);
}
function setState(next){
  state=stage.dataset.state=next;
  clear();
  $('modal').hidden=next==='flying';
  $('resume').hidden=next==='loading';
  if(next!=='flying')$('stats').hidden=true;
  $('tiles').setAttribute('aria-expanded',String(!$('stats').hidden));
  $('pause').disabled=next!=='flying';
  if(next==='paused'){
    tell('heading','Flight paused');tell('detail','Return to the same position and heading.');tell('resume','Resume flight');
  } else if(next==='complete'){
    tell('heading','Route complete');tell('detail',cfg.points.length+' gates in '+time.toFixed(1)+' seconds');tell('resume','Fly again');
  } else if(next==='loading'){
    tell('heading','Preparing terrain');tell('detail','');
  } else if(next==='failed'){
    tell('heading','Could not load world');tell('detail','Check your WebRealm connection.');tell('resume','Retry');
  }
}
function reset(){
  player={x:cfg.x,z:cfg.z,y:null,yaw:0,bank:0,index:0,speed:0};
  if(target())player.yaw=Math.atan2(target().x-player.x,target().z-player.z);
  time=0;started=false;
  setState('loading');world.focus(player.x,player.z);world.retry();
  $('hint').hidden=false;
}
function pause(){if(state==='flying')setState('paused')}
function resume(){
  if(state==='paused')setState('flying');
  else if(state==='complete')reset();
  else if(state==='failed')location.reload();
}
function update(dt){
  if(state!=='flying')return;
  const p=player;
  const axis=(a,b)=>Number(controls.keys.has(a)||controls.keys.has(b));
  let turn=keyboard?controls.axis:0;
  let throttle=keyboard?axis('KeyW','ArrowUp')-axis('KeyS','ArrowDown'):0;
  if(mobile && controls.pointer){
    const {x,y}=controls.pointer;
    drag??={x,y,turn:0,throttle:0};
    turn=drag.turn=clamp((x-drag.x)*hud.width/55,-1,1);
    throttle=drag.throttle=clamp((drag.y-y)*hud.height/55,-1,1);
  } else drag=null;
  if(throttle || turn){
    $('hint').hidden=true;
    started=true;
  }
  if(started)time+=dt;
  p.yaw=angle(p.yaw+turn*dt*1.90);
  p.bank=mix(p.bank,turn*.47,dt*6);
  p.speed=mix(p.speed,throttle*cfg.speed*(throttle<0?.46:1),dt*4);
  if(!throttle && Math.abs(p.speed)<.01)p.speed=0;
  if(!turn && Math.abs(p.bank)<.001)p.bank=0;
  const bound=cfg.size/2-1;
  const x=clamp(p.x+Math.sin(p.yaw)*dt*p.speed,-bound,bound);
  const z=clamp(p.z+Math.cos(p.yaw)*dt*p.speed,-bound,bound);
  const height=world.height(x,z);
  if(height===null){p.speed=0;return}
  p.x=x;p.z=z;p.y=Math.max(height+4,mix(p.y,height+cfg.y+13,dt*8));
  if(Math.abs(p.y-height-cfg.y-13)<.001)p.y=height+cfg.y+13;
  world.focus(x,z);
  if(target() && distance(target())<8){
    p.index++;
    if(!target())setState('complete');
  }
}

let lastFrame;
function draw(_,seconds){
  world.prepare();
  const t=world.stats();
  if(t.errors && state!=='failed')setState('failed');
  if(state==='loading' && t.ready===t.total){
    player.y=world.height(player.x,player.z)+13+cfg.y;
    setState('flying');
  }
  if(player.y===null)return;
  // Do not keep uploading identical landscape buffers while the view is at rest.
  const signature=[player.x,player.y,player.z,player.yaw,player.bank,player.speed,
    player.index,t.ready,t.bytes,glLost,mode,hud.width,hud.height,state,drag?.turn,drag?.throttle].join(',');
  const redraw=signature!==lastFrame;
  lastFrame=signature;
  // Keep the instrument panel crisp while reducing 3D pixel cost on slow GPUs.
  if(redraw && state==='flying' && seconds>0){
    elapsed+=seconds;frames++;
    if(elapsed>.7 && frames>=7){
      ms=1000*elapsed/frames;elapsed=frames=0;
      const next=clamp(quality+(ms>37?-.17:ms<21?.08:0),.60,1);
      if(mesh && next!==quality){
        quality=next;mesh.resize(hud.width,hud.height,density*quality);
      }
    }
  }
  if(!redraw && $('stats').hidden)return;
  const now3d=mesh&&!glLost;
  $('land').hidden=!now3d;
  $('camera').disabled=!now3d;
  const view=now3d?(mode==='overhead'?'High':'Follow'):'Map';
  if($('camera').lastElementChild.textContent!==view)$('camera').lastElementChild.textContent=view;
  if(redraw){
    if(now3d)render3D(); else {skyKey='';mapView(sky.ctx,hud.width,hud.height)}
  }
  hud.clear();overlay(hud.ctx,hud.width,hud.height);
  $('objective').hidden=!target();
  tell('route',cfg.points.length?'Gates  '+player.index+' / '+cfg.points.length:'Free flight');
  const log=$('log');log.hidden=false;
  tell('speed',String(Math.round(Math.abs(player.speed)*3.6)));
  tell('altitude',String(Math.round(player.y)));
  const title=$('tiles').lastElementChild;
  if(title.textContent!==t.ready+' tiles')title.textContent=t.ready+' tiles';
  if(!$('stats').hidden)tell('stats',[
    'Terrain  ·  '+(now3d?'3D':'Map'),
    'Near / Mid / Far     '+t.lods.join(' / '),
    'Tile cache     '+(t.bytes/1048576).toFixed(2)+' MiB',
    'Unloaded     '+t.evicted+' tiles',
    'Frame interval     '+(ms?ms.toFixed(1)+' ms':'measuring…'),
    'X  '+Math.round(player.x)+'     Z  '+Math.round(player.z),
  ].join('\n'));
}

$('resume').onclick=resume;
$('reset').onclick=()=>{if(world)reset()};
$('pause').onclick=pause;
$('camera').onclick=()=>{mode=mode==='follow'?'overhead':'follow'};
$('tiles').onclick=()=>{
  $('stats').hidden=!$('stats').hidden;
  $('tiles').setAttribute('aria-expanded',String(!$('stats').hidden));
};
window.addEventListener('keydown',e=>{
  if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||!keyboard)return;
  if(e.code==='KeyP'||e.code==='Escape'){if(state==='paused')resume();else pause()}
  if(e.code==='KeyR')reset();
  if(e.code==='KeyC')$('camera').click();
});
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
$('land').addEventListener('webglcontextlost',()=>{glLost=true});
$('land').addEventListener('webglcontextrestored',()=>{glLost=false});
try {
  const response=await fetch('/scene.json');
  if(!response.ok)throw new Error('Scene unavailable');
  cfg=await response.json();
  tell('title',cfg.name);document.title=cfg.name+' · WebRealm';
  keyboard=cfg.controls!=='mobile';
  mobile=cfg.controls!=='keyboard';
  mode=cfg.camera;
  world=new Terrain(cfg);
  const hint=()=>{
    const touch=mobile&&(!keyboard||matchMedia('(pointer:coarse)').matches);
    $('hint').innerHTML=touch?'Drag up to fly · Slide sideways to turn':
      '<kbd>W</kbd> Fly <kbd>A D</kbd> Turn <kbd>S</kbd> Reverse';
  };
  hint();resize();new ResizeObserver(()=>{resize();hint()}).observe(stage);
  reset();
  new Loop(update,draw).start();
} catch(err){
  setState('failed');console.error(err);
}
