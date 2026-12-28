import {Mesh,Camera,random,clamp} from '/webrealm.js';
import {Car,DistrictPhysics} from '/driving.js';
import {plateTexture,coupe} from '/coupe.js';
import {roadSpace} from '/roadspace.js';
import {buildings} from '/buildings.js';
import {mapTexture,streets,sun,nearest,inside} from '/streets.js';

const $=id=>document.getElementById(id),stage=$('city');
const sky=$('sky').getContext('2d'),hud=$('overlay').getContext('2d'),mini=$('mini').getContext('2d');
const cam=new Camera({near:.24,far:2400,fogColor:0xc2d3da});
const state={x:0,y:0,z:0,yaw:0,pitch:0},keys=new Set(),pointers=new Map();
let obstacles=[],fixtures=[],lost=false;
let physics,car,plate,onRoad,far=false,orbit=0,lift=0,roadTick=0;
const held=new Map(),benches=[];
function releaseInputs(){
  keys.clear();pointers.clear();held.clear();
  for(const b of document.querySelectorAll('#pedals button'))b.classList.remove('held');
}
function suspend(){
  releaseInputs();
  if(car){car.speed=0;car.brakes=false;car.reverseDelay=0;car.lag=0;car.blockedDirection=0}
  dirty=true;
}
const touch=matchMedia('(pointer:coarse)').matches, tau=2*Math.PI;
let cfg,mesh,map,city,roads,points,cursor=0,mode='street',compact,dirty=true,ready=false;
let w,h,ratio,previous=0,toastTimer,skyCache='',mapSize=0;
function read(buffer){
  const v=new DataView(buffer),text=new TextDecoder();
  if(v.getUint32(0)!==0x57524331 || v.getUint32(4,true)!==1000)throw new Error('Expected a WRC1 district');
  let p=20;
  const features=[];
  for(let k=0;k<v.getUint32(16,true);k++){
    const kind=v.getUint8(p),flags=v.getUint8(p+1),count=v.getUint8(p+2);
    const rings=v.getUint8(p+3),size=v.getUint16(p+4,true)/10,len=v.getUint16(p+6,true);
    const id=v.getUint32(p+8,true);p+=16;
    const name=text.decode(new Uint8Array(buffer,p,len));p+=len;
    const f={kind,flags,count,size,id,name,paths:[],minX:500,minZ:500,maxX:-500,maxZ:-500};
    for(let j=0;j<rings;j++){
      const n=v.getUint16(p,true),path=[];p+=2;
      for(let i=0;i<n;i++){
        const x=v.getInt16(p,true)/10,z=v.getInt16(p+2,true)/10;p+=4;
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
// Inspection is opt-in. Return copies so tooling cannot change collision data.
export function inspectDistrict(){
  return structuredClone({features:city,fixtures,points,benches});
}
function notice(message){
  clearTimeout(toastTimer);$('notice').hidden=false;$('notice').textContent=message;
  toastTimer=setTimeout(()=>$('notice').hidden=true,1800);
}
function size(){
  w=stage.clientWidth;h=stage.clientHeight;
  ratio=Math.min(devicePixelRatio||1,touch?1.35:1.7,Math.sqrt(3000000/(w*h)));
  for(const c of [sky,hud]){
    c.canvas.width=Math.round(w*ratio);c.canvas.height=Math.round(h*ratio);
    c.setTransform(ratio,0,0,ratio,0,0);
  }
  mesh?.resize(w,h,ratio);
  skyCache='';dirty=true;releaseInputs();
}
function backdrop(){
  const sig=[cam.yaw.toFixed(3),cam.pitch.toFixed(3),cam.focal].join();
  if(skyCache===sig)return;
  skyCache=sig;
  const c=sky,base=h*(.5+Math.tan(cam.pitch)*cam.focal);
  const g=c.createLinearGradient(0,base-h*.72,0,base+h*.07);
  g.addColorStop(0,'#1e6eac');g.addColorStop(.48,'#73b4db');g.addColorStop(.89,'#f6e8d4');g.addColorStop(1,'#e7e3dd');
  c.fillStyle=g;c.fillRect(0,0,w,h);
  const r=random(292);
  for(let i=0;i<28;i++){
    const x=(((r()*2-cam.yaw/Math.PI)%2+2)%2-.5)*w,y=base-(.04+r()*.48)*h,a=(.04+r()*.14)*h;
    for(let j=0;j<19;j++){
      const px=x+(r()-.5)*a*2,py=y+(r()-.5)*a*.18;
      const cloud=c.createRadialGradient(px,py,0,px,py,a*.55);
      cloud.addColorStop(0,'#fff7ea1c');cloud.addColorStop(1,'#ffffff00');
      c.fillStyle=cloud;c.save();c.translate(px,py);c.scale(1,.22+r()*.22);c.translate(-px,-py);
      c.fillRect(px-a,py-a,2*a,2*a);c.restore();
    }
  }
}
function drawScene(){
  const high=mode==='aerial';
  Object.assign(cam,state,{focal:clamp(.68*w/h,.50,high?.89:.81),horizon:.5,fog:high?890:435});
  const driving=mode==='drive';
  if(driving)car.chase(cam,orbit,lift,far);
  backdrop();
  mesh.begin(cam,{direction:sun,ambient:.58,color:0xffedd6,strength:cfg.sun*.76,
    shadow:driving?{y:.052,opacity:.43,color:0x0d1520}:null});
  mesh.replay(false);
  if(driving){
    coupe(mesh,car,plate);mesh.drawActors();
    $('speed').textContent=Math.round(Math.abs(car.speed)*3.6);
    $('gear').textContent=car.speed<-.01?'R':car.speed>.01?'D':'N';
    $('needle').style.transform='scaleX('+Math.abs(car.speed)/car.limit+')';
    stage.dataset.speed=car.speed.toFixed(3);
    stage.dataset.travel=car.distance.toFixed(2);
    stage.dataset.chase=far?'far':'near';
  }
}
function marker(c,x,y,r){
  c.save();c.translate(x,y);c.rotate(state.yaw);
  c.beginPath();c.moveTo(0,-r);c.lineTo(r*.67,r*.76);c.lineTo(0,r*.48);c.lineTo(-r*.67,r*.76);c.closePath();
  c.strokeStyle='white';c.lineWidth=r*.27;c.stroke();c.fillStyle='#bd4022';c.fill();c.restore();
}
function drawMap(){
  skyCache='';const pad=w<=740&&h>510?128:88;
  mapSize=Math.max(120,Math.min(h-pad-80,w-26));
  const c=sky,x=(w-mapSize)/2,y=(h-mapSize)/2+(pad-80)/2;
  c.fillStyle='#21323c';c.fillRect(0,0,w,h);
  c.drawImage(map,x,y,mapSize,mapSize);
  c.fillStyle='#182f41';c.font='bold 12px system-ui';c.textAlign='center';c.fillText('N ↑',w/2,y+17);
  c.strokeStyle='#ffffff8c';c.strokeRect(x,y,mapSize,mapSize);
  state.mapLeft=x;state.mapTop=y;
  for(let i=0;i<points.length;i++){
    const a=points[i],sx=x+(.5+a.x/1000)*mapSize,sy=y+(.5-a.z/1000)*mapSize;
    c.beginPath();c.arc(sx,sy,11,0,tau);c.fillStyle='#182f41';c.fill();c.fillStyle='#fff4d9';c.textAlign='center';c.font='bold 12px system-ui';c.fillText(i+1,sx,sy+4);
  }
  marker(c,x+(.5+state.x/1000)*mapSize,y+(.5-state.z/1000)*mapSize,14);
}
function draw(){
  if(!ready)return;
  hud.clearRect(0,0,w,h);
  if(mode==='map')drawMap();
  else{
    drawScene();
    mini.fillStyle='#96b4c4';mini.fillRect(0,0,240,240);
    const zoom=mode==='aerial'?515:1050;
    mini.drawImage(map,120-(.5+state.x/1000)*zoom,120-(.5-state.z/1000)*zoom,zoom,zoom);
    marker(mini,120,120,24);
    mini.font='bold 23px system-ui';mini.textAlign='center';mini.fillStyle='#1a3242';mini.fillText('N',120,31);
    for(const p of pointers.values())if(p.move){
      hud.fillStyle='#1a344592';hud.beginPath();hud.arc(p.x,p.y,42,0,tau);hud.fill();
      hud.fillStyle='#fff6dd';hud.beginPath();hud.arc(p.x+p.a*34,p.y+p.b*34,16,0,tau);hud.fill();
    }
  }
  stage.dataset.camera=[state.x,state.y,state.z,state.yaw,state.pitch].map(n=>n.toFixed(2)).join(',');
  dirty=false;
}
function free(x,z){
  return physics?!physics.hit(x,z,0,.32,.32):!obstacles.some(b=>inside(b,x,z));
}
function clearSpawn(){
  if(free(state.x,state.z))return;
  for(let radius=1;radius<130;radius+=1.25){
    for(let i=0;i<32;i++){
      const x=state.x+radius*Math.cos(i*tau/32),z=state.z+radius*Math.sin(i*tau/32);
      if(Math.max(Math.abs(x),Math.abs(z))<498 && free(x,z)){
        Object.assign(state,{x,z});return;
      }
    }
  }
}
function placeCar(position){
  car.reset(position);orbit=0;lift=0;roadTick=0;
  Object.assign(state,{x:car.x,y:1,z:car.z,yaw:car.yaw,pitch:0});
  $('index').textContent='Driving';
  $('name').textContent=position.name;
  $('notice').hidden=true;
  dirty=true;
}
function toggleDrive(){
  if(!$('drive').disabled)select(mode==='drive'?'street':'drive');
}
function setDistance(){
  far=!far;dirty=true;
}
function select(m){
  if(!mesh||lost)m='map';
  if(mode===m && m==='drive')return;
  const lane=m==='drive'&&physics?.lane(state.x,state.z,state.yaw);
  if(m==='drive' && !lane){notice('No clear driving lane here');return}
  suspend();
  mode=stage.dataset.mode=m;
  if(m==='drive')placeCar(lane);
  else{
    delete stage.dataset.speed;delete stage.dataset.travel;delete stage.dataset.chase;
    $('notice').hidden=true;
  }
  for(const k of ['drive','street','aerial','map'])$(k).setAttribute('aria-pressed',String(k===m));
  $('world').hidden=m==='map';
  const view=points[cursor];
  const atView=state.x===view.x && state.z===view.z;
  if(m!=='drive' && !atView){
    $('index').textContent='Nearest street';
    $('name').textContent=nearest(roads,state.x,state.z).label;
  }
  if(m==='street'){
    state.y=clamp(cfg.y||2.2,1.7,10);state.pitch=.056;
    if(atView)Object.assign(state,{yaw:view.yaw,pitch:view.pitch});
    clearSpawn();
  }
  if(m==='aerial'){
    state.y=126;state.pitch=-.63;
    if(atView)state.yaw=view.aerial;
  }
  const hint=m==='map'?(mesh&&!lost?'Select a point to explore':'2D map · WebGL unavailable'):touch?'Left to move · Right to look':
    'W A S D   Move     /     Drag to look'+(m==='aerial'?'     /     Q E   Height':'');
  $('guide').textContent=m==='drive'?'W Accelerate   /   A D Steer   /   S Brake & reverse   /   C Camera':hint;
  dirty=true;
}
function spot(i){
  cursor=(i+points.length)%points.length;
  const {name:label,x,z,yaw,pitch,aerial}=points[cursor];
  if(mode==='drive'){
    const lane=physics.lane(x,z,yaw);
    if(lane){releaseInputs();placeCar(lane)}
    else notice('No clear driving lane here');
    return;
  }
  const high=mode==='aerial';
  Object.assign(state,{x,z,yaw:high?aerial:yaw,pitch:high?-.63:pitch,
    y:high?126:clamp(cfg.y||2.2,1.7,10)});
  if(mode==='street')clearSpawn();
  $('index').textContent='View '+String(cursor+1).padStart(2,'0')+' / '+String(points.length).padStart(2,'0');
  $('name').textContent=label;
  dirty=true;
}
function move(a,b,dy,dt){
  const s=cfg.speed*(mode==='aerial'?5:1)*(keys.has('ShiftLeft')?2:1)*dt;
  const c=Math.cos(state.yaw),d=Math.sin(state.yaw);
  const norm=Math.max(1,Math.hypot(a,b));
  const steps=Math.max(1,Math.ceil(s/.45));
  for(let i=0;i<steps;i++){
    const x=clamp(state.x+(a*c+b*d)*s/norm/steps,-499,499);
    const z=clamp(state.z+(b*c-a*d)*s/norm/steps,-499,499);
    if(mode!=='street'||free(x,state.z))state.x=x;
    if(mode!=='street'||free(state.x,z))state.z=z;
  }
  if(mode==='aerial'){
    state.y=clamp(state.y+dy*s*1.5,8,450);
    for(const b of obstacles)if(b.kind===1 && inside(b,state.x,state.z))state.y=Math.max(state.y,b.size+4);
  }
  $('index').textContent=mode==='aerial'?Math.round(state.y)+' m above ground':'Nearest street';
  $('name').textContent=nearest(roads,state.x,state.z).label;
  dirty=true;
}
function drive(dt,a,b,brake){
  const active=brake||a||b||car.speed||car.steer||car.brakes||Math.abs(car.roll)>.0001||
    Math.abs(Math.sin(car.heading-car.yaw))>.0001||orbit||lift;
  if(!active)return;
  if(!pointers.size){
    orbit*=Math.exp(-5*dt);lift*=Math.exp(-5*dt);
    if(Math.abs(orbit)<.001)orbit=0;
    if(Math.abs(lift)<.001)lift=0;
  }
  const asphalt=onRoad(car.x,car.z,0,null,true);
  const hit=car.update(dt,a,b,brake,asphalt);
  if(hit)notice(hit+' · Stopped');
  Object.assign(state,{x:car.x,z:car.z,yaw:car.yaw});
  if((roadTick-=dt)<=0){
    roadTick=.3;
    $('name').textContent=nearest(roads,car.x,car.z).label;
    $('index').textContent=asphalt?'Driving':'Off road';
  }
  dirty=true;
}
function frame(now){
  const dt=clamp((now-previous)/1000,0,.12);previous=now;
  if(mode!=='map' && !$('about').open){
    const key=(...codes)=>Number(codes.some(k=>keys.has(k)||(held.size && [...held.values()].includes(k))));
    let a=key('KeyD','ArrowRight')-key('KeyA','ArrowLeft');
    let b=key('KeyW','ArrowUp')-key('KeyS','ArrowDown');
    const dy=key('KeyE')-key('KeyQ');
    for(const p of pointers.values())if(p.move){a+=p.a;b-=p.b}
    if(mode==='drive')drive(dt,a,b,Boolean(key('Space')));
    else if(a||b||dy)move(a,b,dy,dt);
  }
  if(dirty)draw();
  requestAnimationFrame(frame);
}
function save(){
  draw();
  const out=document.createElement('canvas');out.width=sky.canvas.width;out.height=sky.canvas.height;
  const ctx=out.getContext('2d');
  ctx.drawImage(sky.canvas,0,0);
  if(mode!=='map')ctx.drawImage($('world'),0,0,out.width,out.height);
  const font=Math.max(11,Math.round(out.width/115)),credit='© OpenStreetMap contributors · ODbL · openstreetmap.org/copyright';
  ctx.font=font+'px sans-serif';
  const width=ctx.measureText(credit).width+14;
  ctx.fillStyle='#0a162dcc';ctx.fillRect(out.width-width,out.height-font-10,width,font+10);
  ctx.fillStyle='white';ctx.textAlign='right';ctx.fillText(credit,out.width-6,out.height-6,out.width-12);
  out.toBlob(blob=>{
    if(!blob)return notice('Photo unavailable');
    const a=document.createElement('a');a.download='WebRealm-'+mode+'-'+Date.now()+'.png';a.href=URL.createObjectURL(blob);
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);notice('Photo ready');
  });
}

function controls(){
  // A browser can suppress the first synthetic click following a drag.
  // Complete the tap on release and keep ordinary mouse and keyboard clicks.
  for(const button of stage.querySelectorAll('button:not([data-key])')){
    button.addEventListener('touchend',e=>{
      if(!e.cancelable || e.changedTouches.length!==1)return;
      const {clientX:x,clientY:y}=e.changedTouches[0];
      e.preventDefault();
      if(button.contains(document.elementFromPoint(x,y)))button.click();
    },{passive:false});
  }
  stage.dataset.touch=String(touch&&cfg.controls!=='keyboard' || cfg.controls==='mobile');
  for(const button of $('pedals').querySelectorAll('button')){
    button.addEventListener('pointerdown',e=>{
      if(mode!=='drive')return;
      e.preventDefault();button.setPointerCapture(e.pointerId);
      held.set(e.pointerId,button.dataset.key);button.classList.add('held');
    });
    const release=e=>{
      held.delete(e.pointerId);
      if(![...held.values()].includes(button.dataset.key))button.classList.remove('held');
    };
    for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,release);
    button.addEventListener('contextmenu',e=>e.preventDefault());
  }
  $('chase').onclick=setDistance;
  $('respawn').onclick=()=>spot(cursor);
  for(const m of ['drive','street','aerial','map'])$(m).onclick=()=>select(m);
  $('radar').onclick=()=>select('map');
  $('prev').onclick=()=>spot(cursor-1);$('next').onclick=()=>spot(cursor+1);
  $('photo').onclick=save;
  $('help').onclick=()=>{suspend();$('about').showModal()};
  $('close').onclick=()=>$('about').close();
  window.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||$('about').open||e.repeat)return;
    if(e.code==='KeyH'){releaseInputs();stage.classList.toggle('clean')}
    if(e.code==='Escape')stage.classList.remove('clean');
    if(e.code==='KeyF')save();
    if(e.code==='KeyR')spot(cursor);
    if(e.code==='KeyV')toggleDrive();
    if(e.code==='KeyC'&&mode==='drive')setDistance();
    if(mode==='drive'&&e.code==='Space')e.preventDefault();
    if(cfg.controls!=='mobile')keys.add(e.code);
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',suspend);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  stage.addEventListener('pointerdown',e=>{
    if(e.target.closest('a,button,dialog,header')||!ready)return;
    if(stage.classList.contains('clean')&&e.pointerType==='touch'){stage.classList.remove('clean');return}
    const x=e.clientX,y=e.clientY;
    if(mode==='map'){
      const u=(x-state.mapLeft)/mapSize,v=(y-state.mapTop)/mapSize;
      if(mesh && !lost && u>=0&&u<=1&&v>=0&&v<=1){
        const pin=points.findIndex(p=>Math.hypot((u-.5-p.x/1000)*mapSize,(v-.5+p.z/1000)*mapSize)<15);
        if(pin>=0){select('street');spot(pin);return}
        select('aerial');Object.assign(state,{x:(u-.5)*1000,z:(.5-v)*1000,pitch:-1.46});move(0,0,0,0);
      }
      return;
    }
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,{x,y,a:0,b:0,move:mode!=='drive'&&e.pointerType==='touch'&&x<w/2&&cfg.controls!=='keyboard'});
  });
  stage.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId);
    if(!p)return;
    if(mode==='drive'){
      orbit=clamp(orbit+(e.clientX-p.x)*.008,-Math.PI,Math.PI);
      lift=clamp(lift+(e.clientY-p.y)*.012,-1.1,2.4);
      p.x=e.clientX;p.y=e.clientY;
    }else if(p.move){
      p.a=clamp((e.clientX-p.x)/43,-1,1);p.b=clamp((e.clientY-p.y)/43,-1,1);
    }else{
      state.yaw+=(e.clientX-p.x)*.005;state.pitch=clamp(state.pitch-(e.clientY-p.y)*.004,-1.55,1.22);
      p.x=e.clientX;p.y=e.clientY;
    }
    dirty=true;
  });
  for(const name of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(name,e=>{pointers.delete(e.pointerId);dirty=true});
  stage.addEventListener('wheel',e=>{if(mode==='aerial')move(0,0,Math.sign(e.deltaY),.15)});
  window.addEventListener('resize',size);
}
try{
  const [config,bin]=await Promise.all([fetch('/scene.json'),fetch('/district.wr')]);
  cfg=await config.json();city=read(await bin.arrayBuffer());
  const meta=cfg.city;
  const blocks=city.filter(f=>f.kind===1);
  obstacles=city.filter(f=>f.kind===1 || f.kind===6);
  roads=city.filter(f=>[2,3,4].includes(f.kind));
  points=cfg.views??[{name:cfg.name,x:cfg.x,z:cfg.z,yaw:0,pitch:.048,aerial:0}];
  document.title=cfg.name+' · WebRealm Terra';$('title').textContent=cfg.name;
  $('facts').textContent=meta.buildings+' building features across 1 km². '+meta.heightTags+' have mapped heights, '+meta.floorTags+' use mapped floor counts and '+meta.estimated+' use estimates. Façades and street furniture are procedural.';
  compact=touch||innerWidth<740;
  map=mapTexture(city);
  try{mesh=new Mesh($('world'),{stencil:true})}catch(e){console.warn(e.message)}
  size();controls();
  const canDrive=roads.some(f=>f.kind<=3 && f.size>=2.5);
  $('drive').disabled=!mesh||!canDrive;
  $('driveHelp').hidden=!canDrive;
  if(mesh){
    mesh.begin(cam);
    fixtures=streets(mesh,city,blocks,compact,benches);
    physics=new DistrictPhysics(city,[...fixtures,...benches]);
    onRoad=roadSpace(city);
    car=new Car(physics,cfg.vehicle);
    plate=plateTexture(mesh);
    stage.dataset.trees=fixtures.filter(p=>p.h>0).length;
    stage.dataset.lamps=fixtures.filter(p=>!p.h).length;
    buildings(mesh,blocks);
    stage.dataset.triangles=mesh.used/33;
    mesh.retain();
    $('world').addEventListener('webglcontextlost',()=>{
      lost=true;$('drive').disabled=$('street').disabled=$('aerial').disabled=true;select('map');
    });
    $('world').addEventListener('webglcontextrestored',()=>{
      lost=false;$('drive').disabled=!canDrive;$('street').disabled=$('aerial').disabled=false;select('aerial');
    });
  } else {$('street').disabled=$('aerial').disabled=true}
  select('street');spot(0);
  if(cfg.vehicle?.start&&!$('drive').disabled)select('drive');
  ready=true;
  draw();$('loading').hidden=true;stage.dataset.state='ready';
  requestAnimationFrame(frame);
}catch(error){
  console.error(error);
  $('loading').textContent='Could not open this district. '+error.message;stage.dataset.state='failed';
}
