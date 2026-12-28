import {wrap,distance} from './navigation.js';
import {coupe} from './coupe.js';
import {pedestrian} from './actors.js';

const colors=[0x06b3aa,0x348ce1,0xc84579,0x965ccd,0xf2b433,0x62aa52];
const color=id=>colors[(id-1)%colors.length];
const css=id=>'#'+color(id).toString(16).padStart(6,'0');
const endpoint='/_webrealm/room';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const key=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');

export function approach(p,target,dt){
  // Interpolate short updates along the shortest arc. Snap on respawns.
  const gap=distance(p,target),k=gap>13||p.mode!==target.mode?1:1-Math.exp(-dt*16);
  p.x+=(target.x-p.x)*k;p.z+=(target.z-p.z)*k;
  p.yaw=wrap(p.yaw+wrap(target.yaw-p.yaw)*k);
  if(gap<13)p.travel+=gap*k;
  p.mode=target.mode;p.speed=target.speed;
  p.parked=target.parked;p.wave=target.wave?1+Math.sin(performance.now()*.006)*.4:0;
}

export class Room {
  constructor(read,status){
    this.read=read;this.status=status;
    this.peers=new Map();this.session=null;
    window.addEventListener('pagehide',()=>this.leave());
  }
  send(session,state,options){
    const body=JSON.stringify({key:session.key,seq:++session.seq,state});
    return fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body,...options});
  }
  leave(){
    const old=this.session;
    if(!old)return;
    this.session=null;this.peers.clear();
    this.status('Solo');
    this.send(old,null,{keepalive:true}).catch(()=>{});
  }
  async join(){
    if(this.session)return;
    const session=this.session={key:key(),seq:0};
    this.status('Connecting');
    let retry=0;
    while(this.session===session){
      const start=performance.now(),abort=new AbortController();
      const timeout=setTimeout(()=>abort.abort(),1800);
      try{
        const res=await this.send(session,this.read(),{signal:abort.signal});
        if(!res.ok)throw new Error(res.status===429?'Room full':'Reconnecting');
        const {id,peers}=await res.json();
        if(this.session!==session)return;
        const present=new Set(peers.map(peer=>peer.id));
        for(const id of this.peers.keys())if(!present.has(id))this.peers.delete(id);
        for(const {id,state} of peers){
          if(!this.peers.has(id))this.peers.set(id,{...state,id,travel:0,paint:color(id),style:1,hero:true});
          this.peers.get(id).target=state;
        }
        this.status('Online',id,Math.round(performance.now()-start));
        retry=0;
      }catch(error){
        if(this.session!==session)return;
        this.peers.clear();this.status(error.message==='Room full'?'Room full':'Reconnecting');
        retry=Math.min(3000,retry?retry*2:400);
      }finally{clearTimeout(timeout)}
      await delay(retry||Math.max(12,100-(performance.now()-start)));
    }
  }
  tick(dt){
    for(const p of this.peers.values())approach(p,p.target,dt);
  }
  draw(mesh,plate,cam,hud,w,h){
    for(const p of this.peers.values()){
      const vehicle=p.mode==='drive'?p:p.parked;
      if(vehicle && distance(cam,vehicle)<260){
        coupe(mesh,{...vehicle,speed:vehicle.speed??0,paint:p.paint,steer:0,roll:0,spin:p.travel/.35,brakes:false},plate);
      }
      const d=distance(cam,p);
      if(p.mode==='away'||d>150)continue;
      if(p.mode==='walk'){mesh.material();pedestrian(mesh,p)}
      const dx=p.x-cam.x,dz=p.z-cam.z,dy=2.25-cam.y;
      const f=dx*Math.sin(cam.yaw)+dz*Math.cos(cam.yaw);
      const depth=f*Math.cos(cam.pitch)+dy*Math.sin(cam.pitch);
      if(depth<1)continue;
      const scale=h*cam.focal/depth;
      const x=w/2+(dx*Math.cos(cam.yaw)-dz*Math.sin(cam.yaw))*scale;
      const y=h/2-(dy*Math.cos(cam.pitch)-f*Math.sin(cam.pitch))*scale;
      hud.save();hud.translate(x,y);
      hud.fillStyle='#112331f2';hud.beginPath();hud.roundRect(-40,-14,80,26,9);hud.fill();
      hud.fillStyle=css(p.id);hud.beginPath();hud.arc(-28,-1,4,0,2*Math.PI);hud.fill();
      hud.font='bold 12px system-ui';hud.textAlign='center';hud.fillStyle='white';hud.fillText('Pilot '+p.id,6,3);
      hud.restore();
    }
  }
  markers(c,x,y,size){
    c.save();
    for(const p of this.peers.values()){
      const u=p.mode==='away'?p.parked:p;
      if(!u)continue;
      c.fillStyle=css(p.id);c.strokeStyle='white';c.lineWidth=3;
      c.beginPath();c.arc(x+u.x*size/1000,y-u.z*size/1000,9,0,Math.PI*2);c.fill();c.stroke();
    }
    c.restore();
  }
}
