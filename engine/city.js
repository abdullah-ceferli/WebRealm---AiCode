import {Mesh,Camera,random,clamp} from '/webrealm.js';
import {Atlas,drawOverview} from '/atlas.js';
import {Network,decodeDistrict} from '/navigation.js';
import {Traffic} from '/traffic.js';
import {drawTraffic,pedestrian} from '/actors.js';
import {Room} from '/room.js';
import {Walker,parkedBody,touchesCar,dismount} from '/foot.js';
import {Navigator} from '/routes.js';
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
let networks,population,planner,lastTrafficFrame=0;
let walker,parked=null,running=false,room,atlas,travelling=false;
let mapLevel=1,frameMap=[0,0,1000],mapPins=[],retryAfter=0;
function localScene(){
  city=atlas.city;
  roads=city.filter(f=>[2,3,4].includes(f.kind));
  obstacles=city.filter(f=>f.kind===1||f.kind===6);
  networks=[new Network(city),new Network(city,true)];
  map=mapTexture(city,false,atlas.x,atlas.z,atlas.step*3);
  fixtures=atlas.fixtures;
  benches.length=0;benches.push(...atlas.benches);
  physics=new DistrictPhysics(city,[...fixtures,...benches],131072);
  physics.bridge=roadSpace(roads.filter(f=>f.flags&32));
  physics.mainRoads=networks[0].mainRoads();
  const hit=physics.hit.bind(physics);
  physics.hit=(x,z,...rest)=>atlas.contains(x,z)?hit(x,z,...rest):'Map edge';
  onRoad=roadSpace(city);
  if(car)car.physics=physics;
  if(population){
    population.physics=physics;population.networks=networks;
    physics.movingHit=(...args)=>population.movingHit(...args);
  }
  stage.dataset.cell=atlas.i+':'+atlas.j;
  stage.dataset.cells=atlas.active.size;
  stage.dataset.distant=atlas.far.size;
  stage.dataset.geometry=Math.round((atlas.bytes+(atlas.distant?.data.byteLength??0))/1048576);
  stage.dataset.evictions=atlas.evictions;
  stage.dataset.triangles=atlas.bytes/132;
  stage.dataset.trees=fixtures.filter(p=>p.h>0).length;
  stage.dataset.lamps=fixtures.filter(p=>!p.h).length;
  $('drive').disabled=!mesh||lost||!physics.segments.length;
  dirty=true;
}
async function relocate(target,finish){
  if(atlas.pending||travelling)return;
  const jump=Boolean(finish);
  if(jump){
    suspend();travelling=true;
    $('loading').textContent='Loading streets…';$('loading').hidden=false;
  }
  stage.dataset.streaming='true';
  try{
    if(await atlas.move(target))localScene();
    if(jump)finish();
  }catch(e){
    notice(e.message);retryAfter=performance.now()+2000;
  }finally{
    stage.dataset.streaming='false';
    if(jump){travelling=false;$('loading').hidden=true}
    dirty=true;
  }
}
function goTo(index,desired='street'){
  const p=points[index];
  const finish=()=>{
    if(mode!==desired)select(desired);
    spot(index);
  };
  if(atlas&&!atlas.here(p))relocate(p,finish);else finish();
}
function atlasControls(){
  $('area').textContent='Terra / '+Math.round(atlas.meta.areaM2/1e6).toLocaleString('en-US')+' km²';
  $('cityGuide').hidden=false;
  if(atlas.meta.supplemental){
    $('cityGuide').append(' Additional buildings from Microsoft Global ML Building Footprints (CDLA Permissive 2.0).');
  }
  for(const [i,p] of points.entries())$('jump').add(new Option((i+1)+' · '+p.name,i));
  $('jump').onchange=()=>{
    if($('jump').value!=='')goTo(Number($('jump').value));
    $('jump').value='';
  };
  $('zoomMap').onclick=()=>{mapLevel=(mapLevel+1)%3;dirty=true};
}
function drawAtlasMap(){
  skyCache='';
  const c=sky,upper=h<=510?85:w<=740?154:140,lower=h<=510?80:w<=740?94:116;
  const height=Math.max(100,h-upper-lower);
  mapSize=Math.min(w-28,height*(mapLevel===2?1.25:1.58));
  const x=(w-mapSize)/2,y=upper+(height-mapSize)/2;
  const [mx,mz,span]=frameMap=mapLevel===0?[atlas.x,atlas.z,atlas.step*3]:
    mapLevel===1?[state.x,state.z,33500]:atlas.meta.frame;
  $('zoomMap').textContent=['City','Full map','Local'][mapLevel];
  const scale=mapSize/span,ox=w/2-mx*scale,oy=y+mapSize/2+mz*scale;
  state.mapLeft=x;state.mapTop=y;
  c.fillStyle='#192e3b';c.fillRect(0,0,w,h);
  const top=Math.max(y,upper),bottom=Math.min(y+mapSize,upper+height);
  state.mapClip=[top,bottom];
  c.save();c.beginPath();c.roundRect(x,top,mapSize,bottom-top,13);c.clip();
  if(!mapLevel)c.drawImage(map,x,y,mapSize,mapSize);
  else drawOverview(c,atlas.image,frameMap,x,y,mapSize);
  planner.draw(c,ox,oy,1000*scale);room?.markers(c,ox,oy,1000*scale);
  mapPins=[];
  for(let i=points.length-1;i>=0;i--){
    const p=points[i],u=ox+p.x*scale,v=oy-p.z*scale;
    if(u<x+9||u>x+mapSize-9||v<top+9||v>bottom-9||
      mapPins.some(q=>Math.hypot(q.x-u,q.y-v)<25)||Math.hypot(p.x-state.x,p.z-state.z)*scale<17)continue;
    mapPins.push({x:u,y:v,i});
    c.fillStyle='#153448';c.beginPath();c.arc(u,v,12,0,tau);c.fill();c.strokeStyle='white';c.stroke();
    c.fillStyle='white';c.textAlign='center';c.font='bold 12px system-ui';c.fillText(i+1,u,v+4);
    if(i>=cfg.views?.length && mapLevel===1 && w>860){
      const label=c.measureText(p.name).width+14;
      if(!mapPins.some(q=>q.i!==i&&Math.abs(q.y-v)<28&&Math.abs(q.x-u)<label+24)){
        const dir=u+label+16>x+mapSize?-1:1;
        c.fillStyle='#19384cdd';c.beginPath();c.roundRect(u+dir*14-(dir<0?label:0),v-10,label,20,6);c.fill();
        c.fillStyle='#ffebce';c.fillText(p.name,u+dir*(14+label/2),v+4);
      }
    }
  }
  marker(c,ox+state.x*scale,oy-state.z*scale,14);
  c.restore();
  c.fillStyle='#f6c381';c.textAlign='center';c.font='600 13px system-ui';
  c.fillText(['Local streets','City view','Bakı · 12 districts'][mapLevel]+'    /    N ↑',w/2,upper-9);
}
function pose(){
  const driving=mode==='drive',walking=mode==='street';
  const yaw=walking&&walker?walker.yaw:state.yaw;
  return {x:state.x,z:state.z,yaw:Math.atan2(Math.sin(yaw),Math.cos(yaw)),
    mode:driving?'drive':walking?'walk':'away',
    speed:driving?car.speed:walking?Math.min(12,walker?.speed||0):0,
    wave:Boolean(walking&&walker?.wave),parked:parked&&{x:parked.x,z:parked.z,yaw:parked.yaw}};
}
export function inspectPlayers(){
  return Array.from(room?.peers.values()??[],({id,x,z,mode,parked,speed})=>({id,x,z,mode,parked:parked&&{...parked},speed}));
}
// Move a new arrival only when another player already occupies the spawn.
function separateStart(){
  if(mode!=='street' && mode!=='drive')return;
  const occupied=[];
  for(const {target:p} of room.peers.values()){
    if(p.mode!=='away')occupied.push(p);
    if(p.parked)occupied.push(p.parked);
  }
  const clear=p=>occupied.every(q=>Math.hypot(p.x-q.x,p.z-q.z)>(mode==='drive'||q.mode!=='walk'?5.4:1.3));
  if(clear(state))return;
  if(mode==='drive' && !car.speed){
    for(const d of [7,-7,14,-14,21,-21,28,-28]){
      const lane=physics.lane(state.x+d*Math.sin(state.yaw),state.z+d*Math.cos(state.yaw),state.yaw);
      if(lane && clear(lane) && !population.movingHit(lane.x,lane.z,lane.yaw)){placeCar(lane);return}
    }
  }
  if(mode==='street'){
    for(const d of [2,4,6])for(let i=0;i<12;i++){
      const p={x:state.x+d*Math.cos(i*tau/12),z:state.z+d*Math.sin(i*tau/12)};
      if(canWalk(p.x,p.z)&&clear(p)){Object.assign(state,p);refreshArea();return}
    }
  }
}
function setupRoom(){
  if(!cfg.multiplayer || !mesh)return;
  $('session').hidden=false;
  $('help').title='Multiplayer (M) and controls';
  $('help').setAttribute('aria-label',$('help').title);
  $('capacity').textContent=cfg.multiplayer;
  room=new Room(pose,(status,id,ping)=>{
    const n=room.peers.size+1,online=status==='Online';
    if(online && !room.session.started){room.session.started=true;separateStart()}
    stage.dataset.network=status;stage.dataset.peers=room.peers.size;
    const line=online?'Pilot '+id+' · '+n+'/'+cfg.multiplayer+' · '+ping+' ms':status;
    $('sessionState').textContent=line;
    $('connected').textContent=line;
    $('connected').hidden=!room.session;
    $('join').textContent=room.session?'Leave':'Join';
    dirty=true;
  });
  $('connected').onclick=()=>$('help').click();
  $('join').onclick=()=>{
    if(room.session)room.leave();else{room.join();$('about').close()}
  };
}
function updateAction(){
  if(!walker||mode!=='street')return;
  const label=walker.action(parked,population.actors,points).label;
  if($('act').textContent!==label)$('act').textContent=label;
}
function act(){
  if(!walker || mode!=='street')return;
  const {car,person,stop}=walker.action(parked,population.actors,points);
  if(car){select('drive');return}
  walker.wave=1.6;
  if(person){person.wave=1.8;notice('Salam!')}
  if(stop){
    walker.visits.add(stop);
    notice(stop.name+' · '+walker.visits.size+' / '+points.length);
  }
  updateAction();dirty=true;
}
function toggleView(){
  if(mode==='drive')setDistance();
  if(mode==='street' && walker){walker.first=!walker.first;dirty=true}
}
function player(){
  const drive=mode==='drive';
  return {x:state.x,z:state.z,yaw:drive?state.yaw:0,speed:drive?car.speed:0,
    walk:!drive,w:drive?1.04:.32,l:drive?2.27:.32};
}
function refreshArea(teleport=false){
  if(!ready || !population || mode==='map')return;
  const p=player();
  if(mode==='street' && walker)walker.reset(state);
  if(teleport || population.movingHit(p.x,p.z,p.yaw,p.w,p.l))population.populate(p,parked);
}
export function inspectTraffic(){
  return (population?.actors??[]).map(({x,z,yaw,w,l,walk,travel,speed,cross})=>({x,z,yaw,w,l,walk,travel,speed,cross}));
}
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
let quality='auto',renderScale=1,frameSum=0,frameCount=0,average=0;
function trackFrame(ms){
  if(ms<=0 || ms>800 || document.hidden)return;
  frameSum+=ms;
  if(++frameCount<45)return;
  average=frameSum/frameCount;frameCount=frameSum=0;
  if(quality!=='auto')return;
  const next=clamp(renderScale+(average>39?-.1:average<19?.05:0),.68,1);
  if(next!==renderScale){
    renderScale=next;
    mesh.resize(w,h,ratio*renderScale);
    dirty=true;
  }
}
let w,h,ratio,previous=0,toastTimer,skyCache='',mapSize=0;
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
  mesh?.resize(w,h,ratio*renderScale);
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
  Object.assign(cam,state,{focal:clamp(.68*w/h,.50,high?.89:.81),horizon:.5,fog:high?(atlas?790:890):435});
  const driving=mode==='drive',moving=population?.actors.length;
  if(driving)car.chase(cam,orbit,lift,far);
  const hero=mode==='street'&&walker?.camera(cam,physics);
  const dynamic=driving||moving||hero||parked||room?.peers.size;
  backdrop();
  mesh.begin(cam,{direction:sun,ambient:.58,color:0xffedd6,strength:cfg.sun*.76,
    shadow:dynamic&&quality!=='eco'?{y:.052,opacity:.43,color:0x0d1520}:null});
  const range=high?1100:quality==='high'?850:quality==='eco'?295:compact?355:460;
  mesh.replay(false,cam,range);
  atlas?.draw(cam,range);
  stage.dataset.vertices=mesh.submitted;
  if(moving)drawTraffic(mesh,population,cam);
  if(hero){mesh.material();pedestrian(mesh,walker)}
  if(driving||parked)coupe(mesh,car,plate);
  room?.draw(mesh,plate,cam,hud,w,h);
  if(dynamic)mesh.drawActors();
  if(walker && mode==='street'){
    stage.dataset.gait=walker.speed>.01?(walker.speed>3.5?'run':'walk'):'idle';
    stage.dataset.view=walker.first?'first':'follow';
    stage.dataset.visits=walker.visits.size;
    updateAction();
  }
  if(driving){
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
  if(atlas)return drawAtlasMap();
  skyCache='';const pad=w<=740&&h>510?128:88;
  mapSize=Math.max(120,Math.min(h-pad-80,w-26));
  const c=sky,x=(w-mapSize)/2,y=(h-mapSize)/2+(pad-80)/2;
  c.fillStyle='#21323c';c.fillRect(0,0,w,h);
  c.drawImage(map,x,y,mapSize,mapSize);
  planner.draw(c,x+mapSize/2,y+mapSize/2,mapSize);
  c.fillStyle='#182f41';c.font='bold 12px system-ui';c.textAlign='center';c.fillText('N ↑',w/2,y+17);
  c.strokeStyle='#ffffff8c';c.strokeRect(x,y,mapSize,mapSize);
  state.mapLeft=x;state.mapTop=y;
  for(let i=0;i<points.length;i++){
    const a=points[i],sx=x+(.5+a.x/1000)*mapSize,sy=y+(.5-a.z/1000)*mapSize;
    c.beginPath();c.arc(sx,sy,11,0,tau);c.fillStyle='#182f41';c.fill();c.fillStyle='#fff4d9';c.textAlign='center';c.font='bold 12px system-ui';c.fillText(i+1,sx,sy+4);
  }
  room?.markers(c,x+mapSize/2,y+mapSize/2,mapSize);
  marker(c,x+(.5+state.x/1000)*mapSize,y+(.5-state.z/1000)*mapSize,14);
}
function draw(){
  if(!ready)return;
  planner.update();
  hud.clearRect(0,0,w,h);
  if(mode==='map')drawMap();
  else{
    drawScene();
    mini.fillStyle='#96b4c4';mini.fillRect(0,0,240,240);
    const zoom=mode==='aerial'?515:planner.route?1850:1050;
    const span=atlas?atlas.step*3:1000,dx=state.x-(atlas?.x??0),dz=state.z-(atlas?.z??0);
    mini.drawImage(map,120-(span/2+dx)*zoom/1000,120-(span/2-dz)*zoom/1000,span*zoom/1000,span*zoom/1000);
    planner.draw(mini,120-state.x*zoom/1000,120+state.z*zoom/1000,zoom);
    room?.markers(mini,120-state.x*zoom/1000,120+state.z*zoom/1000,zoom);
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
  return physics?!physics.hit(x,z,0,.32,.32) && !(parked && touchesCar(parked,x,z)):!obstacles.some(b=>inside(b,x,z));
}
function clearSpawn(){
  if(free(state.x,state.z))return;
  for(let radius=1;radius<130;radius+=1.25){
    for(let i=0;i<32;i++){
      const x=state.x+radius*Math.cos(i*tau/32),z=state.z+radius*Math.sin(i*tau/32);
      if(Math.max(Math.abs(x),Math.abs(z))<(atlas?131070:498) && free(x,z)){
        Object.assign(state,{x,z});return;
      }
    }
  }
}
function placeCar(position){
  parked=null;delete stage.dataset.parked;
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
  const reuse=parked && Math.hypot(state.x-car.x,state.z-car.z)<3.7;
  const lane=m==='drive'&&(reuse?{...parked,name:nearest(roads,car.x,car.z).label}:physics?.lane(state.x,state.z,state.yaw));
  if(walker && mode==='drive' && m!=='drive'){
    const safe=dismount(car,canWalk);
    if(!safe && m==='street'){notice('No clear exit · Move the car');return}
    parked=parkedBody(car);stage.dataset.parked=[car.x,car.z,car.yaw].join(',');
    if(m==='street')Object.assign(state,safe);
  }
  running=false;$('run').setAttribute('aria-pressed','false');
  if(m==='drive' && !lane){notice('No clear driving lane here');return}
  suspend();
  mode=stage.dataset.mode=m;
  $('mapTools').hidden=!(atlas && m==='map');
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
  refreshArea();
  if(m==='aerial'){
    state.y=126;state.pitch=-.63;
    if(atView)state.yaw=view.aerial;
  }
  $('onStreet').hidden=m!=='street'||!walker;
  const hint=m==='street'&&walker?'W A S D   Walk    /    Shift   Run    /    E   Interact    /    C   Camera':m==='map'?(mesh&&!lost?'Select a point to explore':'2D map · WebGL unavailable'):touch?'Left to move · Right to look':
    'W A S D   Move     /     Drag to look'+(m==='aerial'?'     /     Q E   Height':'');
  $('guide').textContent=m==='drive'?'W Accelerate   /   A D Steer   /   S Brake & reverse   /   C Camera':hint;
  dirty=true;
}
function spot(i){
  cursor=(i+points.length)%points.length;
  const {name:label,x,z,yaw,pitch,aerial}=points[cursor];
  if(atlas&&!atlas.here(points[cursor])){
    const index=cursor;relocate(points[index],()=>spot(index));return;
  }
  if(mode==='drive'){
    const lane=physics.lane(x,z,yaw);
    if(lane){releaseInputs();placeCar(lane);refreshArea(true)}
    else notice('No clear driving lane here');
    return;
  }
  const high=mode==='aerial';
  Object.assign(state,{x,z,yaw:high?aerial:yaw,pitch:high?-.63:pitch,
    y:high?126:clamp(cfg.y||2.2,1.7,10)});
  if(mode==='street')clearSpawn();
  $('index').textContent='View '+String(cursor+1).padStart(2,'0')+' / '+String(points.length).padStart(2,'0');
  $('name').textContent=label;
  refreshArea(true);
  dirty=true;
}
function canWalk(x,z){
  return free(x,z) && !population.movingHit(x,z,0,.32,.32);
}
function move(a,b,dy,dt){
  const fast=keys.has('ShiftLeft')||keys.has('ShiftRight')||running;
  const s=mode==='street'&&walker?(fast?walker.run:cfg.speed)*dt:
    cfg.speed*(mode==='aerial'?5:1)*(fast?2:1)*dt;
  const c=Math.cos(state.yaw),d=Math.sin(state.yaw);
  const norm=Math.max(1,Math.hypot(a,b));
  const steps=Math.max(1,Math.ceil(s/.45)),edge=atlas?131070:499;
  for(let i=0;i<steps;i++){
    const x=clamp(state.x+(a*c+b*d)*s/norm/steps,-edge,edge);
    const z=clamp(state.z+(b*c-a*d)*s/norm/steps,-edge,edge);
    if(atlas && !atlas.contains(x,z))break;
    if(mode!=='street'||canWalk(x,state.z))state.x=x;
    if(mode!=='street'||canWalk(state.x,z))state.z=z;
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
  if(hit && ($('notice').hidden || $('notice').textContent!==hit+' · Stopped'))notice(hit+' · Stopped');
  Object.assign(state,{x:car.x,z:car.z,yaw:car.yaw});
  if((roadTick-=dt)<=0){
    roadTick=.3;
    $('name').textContent=nearest(roads,car.x,car.z).label;
    $('index').textContent=asphalt?'Driving':'Off road';
  }
  dirty=true;
}
function frame(now){
  const elapsed=now-previous,dt=clamp(elapsed/1000,0,.12);previous=now;
  room?.tick(dt);
  if(!travelling && mode!=='map' && !$('about').open && !$('plan').open && !document.hidden){
    const key=(...codes)=>Number(codes.some(k=>keys.has(k)||(held.size && [...held.values()].includes(k))));
    let a=key('KeyD','ArrowRight')-key('KeyA','ArrowLeft');
    let b=key('KeyW','ArrowUp')-key('KeyS','ArrowDown');
    const dy=key('KeyE')-key('KeyQ');
    for(const p of pointers.values())if(p.move){a+=p.a;b-=p.b}
    if(mode==='drive')drive(dt,a,b,Boolean(key('Space')));
    else if(a||b||dy)move(a,b,dy,dt);
    if(mode==='street' && walker){
      if(walker.speed||walker.wave)dirty=true;
      walker.advance(state,dt);
    }
    if(atlas && !atlas.here(state) && !atlas.pending && now>retryAfter)relocate(state);
    population.update(dt,player(),parked);
    if(dirty||population.actors.length)trackFrame(elapsed);
    if((population.actors.length||room?.peers.size) && now-lastTrafficFrame>=32)dirty=true;
    if(dirty)lastTrafficFrame=now;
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
  const font=Math.max(11,Math.round(out.width/115)),credit='© OpenStreetMap contributors · ODbL · openstreetmap.org/copyright'+(atlas?.meta.supplemental?' · Microsoft footprints · CDLA 2.0':'');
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
  for(const button of stage.querySelectorAll('button:not([data-key]):not(#plan button)')){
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
  $('act').onclick=act;
  $('run').onclick=()=>{running=!running;$('run').setAttribute('aria-pressed',String(running))};
  $('look').onclick=toggleView;
  $('chase').onclick=setDistance;
  $('respawn').onclick=()=>spot(cursor);
  for(const m of ['drive','street','aerial','map'])$(m).onclick=()=>select(m);
  $('radar').onclick=()=>select('map');
  $('prev').onclick=()=>spot(cursor-1);$('next').onclick=()=>spot(cursor+1);
  $('photo').onclick=save;
  $('quality').value=stage.dataset.quality=quality;
  $('quality').onchange=e=>{
    stage.dataset.quality=quality=e.target.value;
    renderScale=quality==='eco'?.7:1;
    frameCount=frameSum=0;size();
    try{localStorage.setItem('webrealm.graphics',quality)}catch{}
  };
  $('help').onclick=()=>{
    suspend();
    $('metrics').textContent=mesh?[mesh.canvas.width+' × '+mesh.canvas.height,
      average?Math.round(average)+' ms / frame':'Sampling',Math.round(mesh.submitted/1000)+'k static triangles'].join(' · '):'2D map';
    $('about').showModal();
  };
  $('close').onclick=()=>$('about').close();
  window.addEventListener('keydown',e=>{
    if(travelling||e.altKey||e.metaKey||e.ctrlKey||$('about').open||$('plan').open||e.repeat)return;
    if(e.code==='KeyH'){releaseInputs();stage.classList.toggle('clean')}
    if(e.code==='Escape')stage.classList.remove('clean');
    if(e.code==='KeyM' && room){$('help').click();return}
    if(e.code==='KeyN'){planner.open();return}
    if(e.code==='KeyF')save();
    if(e.code==='KeyR')spot(cursor);
    if(e.code==='KeyV')toggleDrive();
    if(e.code==='KeyC')toggleView();
    if(e.code==='KeyE'&&mode==='street'){act();return}
    if(mode==='drive'&&e.code==='Space')e.preventDefault();
    if(cfg.controls!=='mobile')keys.add(e.code);
  });
  window.addEventListener('keyup',e=>keys.delete(e.code));
  window.addEventListener('blur',suspend);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend()});
  stage.addEventListener('pointerdown',e=>{
    if(e.target.closest('a,button,dialog,header,select,#mapTools')||!ready)return;
    if(stage.classList.contains('clean')&&e.pointerType==='touch'){stage.classList.remove('clean');return}
    const x=e.clientX,y=e.clientY;
    if(mode==='map'){
      const u=(x-state.mapLeft)/mapSize,v=(y-state.mapTop)/mapSize;
      if(mesh && !lost && u>=0&&u<=1&&v>=0&&v<=1){
        if(atlas){
          if(y<state.mapClip[0]||y>state.mapClip[1])return;
          const pin=mapPins.find(p=>Math.hypot(x-p.x,y-p.y)<16);
          if(pin){goTo(pin.i);return}
          const [mx,mz,span]=frameMap;
          const p={x:mx+(u-.5)*span,z:mz+(.5-v)*span};
          relocate(p,()=>{select('aerial');Object.assign(state,p,{pitch:-1.36});move(0,0,0,0);refreshArea(true)});
          return;
        }
        const pin=points.findIndex(p=>Math.hypot((u-.5-p.x/1000)*mapSize,(v-.5+p.z/1000)*mapSize)<15);
        if(pin>=0){select('street');spot(pin);return}
        select('aerial');Object.assign(state,{x:(u-.5)*1000,z:(.5-v)*1000,pitch:-1.46});move(0,0,0,0);refreshArea(true);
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
  cfg=await (await fetch('/scene.json')).json();
  city=cfg.city.tiles?[]:decodeDistrict(await (await fetch('/district.wr')).arrayBuffer());
  const meta=cfg.city;
  const blocks=city.filter(f=>f.kind===1);
  obstacles=city.filter(f=>f.kind===1 || f.kind===6);
  roads=city.filter(f=>[2,3,4].includes(f.kind));
  points=cfg.views??[{name:cfg.name,x:cfg.x,z:cfg.z,yaw:0,pitch:.048,aerial:0}];
  document.title=cfg.name+' · WebRealm Terra';$('title').textContent=cfg.name;
  $('facts').textContent=meta.buildings.toLocaleString('en-US')+' building features across '+Math.round(meta.areaM2/1e6).toLocaleString('en-US')+' km². '+meta.heightTags+' have mapped heights, '+meta.floorTags+' use mapped floor counts and '+meta.estimated+' use estimates. Façades and street furniture are procedural.';
  try{
    const saved=localStorage.getItem('webrealm.graphics');
    if(['high','eco','auto'].includes(saved))quality=saved;
  }catch{}
  renderScale=quality==='eco'?.7:1;
  compact=touch||innerWidth<740;
  map=mapTexture(city);
  networks=[new Network(city),new Network(city,true)];
  try{mesh=new Mesh($('world'),{stencil:true})}catch(e){console.warn(e.message)}
  if(meta.tiles){
    points=[...points,...meta.districts.map(p=>({...p,pitch:.056,aerial:p.yaw}))];
    atlas=new Atlas(meta,mesh,compact);
    if(mesh){mesh.begin(cam);mesh.retain()}
    await Promise.all([atlas.ready,atlas.move(points[0])]);
    localScene();atlasControls();
  }
  size();controls();
  const canDrive=roads.some(f=>f.kind<=3 && f.size>=2.5);
  $('drive').disabled=!mesh||!canDrive;
  $('driveHelp').hidden=!canDrive;
  $('walkHelp').hidden=!cfg.walker;
  if(mesh){
    mesh.begin(cam);
    if(!atlas){
      fixtures=streets(mesh,city,blocks,compact,benches);
      physics=new DistrictPhysics(city,[...fixtures,...benches]);
    }
    physics.mainRoads=networks[0].mainRoads();
    population=new Traffic(...networks,physics,cfg.traffic,compact);
    physics.movingHit=(...args)=>population.movingHit(...args);
    $('trafficOption').hidden=!population.limits.some(Boolean);
    $('trafficToggle').onchange=e=>{
      population.enabled=e.target.checked;population.populate(player(),parked);dirty=true;
    };
    onRoad=roadSpace(city);
    car=new Car(physics,cfg.vehicle);
    if(cfg.walker)walker=new Walker(cfg.walker);
    plate=plateTexture(mesh);
    stage.dataset.trees=fixtures.filter(p=>p.h>0).length;
    stage.dataset.lamps=fixtures.filter(p=>!p.h).length;
    if(!atlas){
      buildings(mesh,blocks,compact);
      stage.dataset.triangles=mesh.used/33;
      mesh.retain(true);
    }
    $('world').addEventListener('webglcontextlost',()=>{
      lost=true;$('drive').disabled=$('street').disabled=$('aerial').disabled=true;select('map');
    });
    $('world').addEventListener('webglcontextrestored',()=>{
      lost=false;$('drive').disabled=!canDrive;$('street').disabled=$('aerial').disabled=false;select('aerial');
    });
  } else {$('street').disabled=$('aerial').disabled=true}
  planner=new Navigator({networks,points,map,state,atlas,mode:()=>mode,select,suspend,notice,
    redraw:()=>{dirty=true}});
  if(atlas)Object.assign(state,{x:points[0].x,z:points[0].z});
  select('street');spot(0);
  if(cfg.vehicle?.start&&!$('drive').disabled)select('drive');
  ready=true;refreshArea(true);setupRoom();
  draw();$('loading').hidden=true;stage.dataset.state='ready';
  requestAnimationFrame(frame);
}catch(error){
  console.error(error);
  $('loading').textContent='Could not open this district. '+error.message;stage.dataset.state='failed';
}
