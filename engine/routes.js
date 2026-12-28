import {drawOverview} from './atlas.js';
import {directions,distance} from './navigation.js';

const $=id=>document.getElementById(id);
const metres=d=>d>999?(d/1000).toFixed(1)+' km':Math.round(d)+' m';
function trace(ctx,route,x,y,size){
  ctx.save();
  ctx.lineJoin=ctx.lineCap='round';
  ctx.beginPath();
  for(const [i,p] of route.points.entries()){
    const u=x+p.x*size/1000,v=y-p.z*size/1000;
    if(i)ctx.lineTo(u,v);else ctx.moveTo(u,v);
  }
  const width=ctx.canvas.id==='mini'?8:Math.max(3,Math.min(8,size/110));
  ctx.lineWidth=width+3;ctx.strokeStyle='#103347';ctx.stroke();
  ctx.lineWidth=width;ctx.strokeStyle=route.walk?'#ffae48':'#13dec1';ctx.stroke();
  const end=route.points.at(-1);
  ctx.beginPath();ctx.arc(x+end.x*size/1000,y-end.z*size/1000,width+2,0,Math.PI*2);
  ctx.fillStyle='#e45534';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
  ctx.restore();
}

export class Navigator {
  constructor({networks,points,map,state,atlas,mode,select,suspend,notice,redraw}){
    Object.assign(this,{networks,points,map,state,atlas,mode,select,suspend,notice,redraw});
    this.active=null;this.preview=null;this.walk=false;this.last=null;this.index=0;
    this.list=points.map((p,i)=>{
      const button=document.createElement('button'),pin=document.createElement('b'),name=document.createElement('span');
      pin.textContent=i+1;name.textContent=p.name;
      button.type='button';button.append(pin,name);
      button.onclick=()=>{this.index=i;this.refresh()};
      $('places').append(button);
      return button;
    });
    $('route').onclick=()=>this.open();
    $('dismiss').onclick=()=>$('plan').close();
    $('byCar').onclick=()=>{this.walk=false;this.refresh()};
    $('onFoot').onclick=()=>{this.walk=true;this.refresh()};
    $('byCar').disabled=!networks[0].edges.length;
    $('onFoot').disabled=!networks[1].edges.length;
    $('route').disabled=$('byCar').disabled && $('onFoot').disabled;
    $('startRoute').onclick=()=>this.start();
    $('cancelRoute').onclick=()=>this.clear();
    $('previewMap').onclick=e=>{
      const b=e.currentTarget.getBoundingClientRect();
      const [mx,mz,scale]=this.frame;
      const x=mx+((e.clientX-b.left)/b.width-.5)*scale,z=mz+(.5-(e.clientY-b.top)/b.height)*scale;
      let best=Infinity;
      this.points.forEach((p,i)=>{
        const d=Math.hypot(p.x-x,p.z-z);
        if(d<best){best=d;this.index=i}
      });
      this.refresh();
      this.list[this.index].scrollIntoView({block:'nearest'});
    };
  }
  async open(){
    if($('route').disabled||$('plan').open)return;
    this.suspend();
    if(this.atlas && !this.graph){
      $('route').disabled=true;
      try{this.graph=await this.atlas.graph(this.points[0])}
      catch(error){this.notice(error.message);return}
      finally{$('route').disabled=false}
    }
    this.walk=this.active?.walk??(this.mode()!=='drive');
    if($('byCar').disabled)this.walk=true;
    if($('onFoot').disabled)this.walk=false;
    const next=this.points.findIndex(p=>distance(p,this.state)>30);
    this.index=this.active?.index??Math.max(0,next);
    $('plan').showModal();this.refresh();
    this.list[this.index].scrollIntoView({block:'nearest'});
  }
  plan(walk,index){
    const target=this.points[index],net=this.networks[+walk];
    return this.graph?this.graph.route(this.state,target,walk):net.route(this.state,target,true);
  }
  refresh(){
    const route=this.preview=this.plan(this.walk,this.index);
    this.list.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===this.index)));
    $('byCar').setAttribute('aria-pressed',String(!this.walk));
    $('onFoot').setAttribute('aria-pressed',String(this.walk));
    $('startRoute').disabled=!route;
    $('destination').textContent=this.points[this.index].name;
    $('summary').textContent=route?metres(route.metres)+(route.endGap>15?' · '+metres(route.endGap)+' from pin':' · '+(this.walk?'Walking route':'Driving route')):'No connected route';
    const c=$('previewMap').getContext('2d'),size=c.canvas.width;
    const goal=this.points[this.index];
    const local=this.atlas&&distance(goal,this.atlas)<460&&distance(this.state,this.atlas)<510;
    this.frame=!this.atlas?[0,0,1000]:local?[this.atlas.x,this.atlas.z,this.atlas.step*3]:
      [(this.state.x+goal.x)/2,(this.state.z+goal.z)/2,Math.max(2300,distance(this.state,goal)*1.35)];
    const [mx,mz,span]=this.frame;
    if(this.atlas&&!local)drawOverview(c,this.atlas.image,this.frame,0,0,size);
    else c.drawImage(this.map,0,0,size,size);
    if(route)trace(c,route,size/2-mx*size/span,size/2+mz*size/span,1000*size/span);
    const placed=[];
    for(const [i,p] of [...this.points.entries()].sort(([a],[b])=>Number(b===this.index)-Number(a===this.index))){
      if(Math.abs(p.x-mx)>span/2||Math.abs(p.z-mz)>span/2)continue;
      const x=clampIcon(.5+(p.x-mx)/span),y=clampIcon(.5-(p.z-mz)/span);
      if(this.atlas&&placed.some(q=>Math.hypot(x-q.x,y-q.y)<44))continue;
      placed.push({x,y});
      c.beginPath();c.arc(x,y,i===this.index?26:21,0,Math.PI*2);
      c.fillStyle=i===this.index?'#c14522':'#16384b';c.fill();
      c.strokeStyle='white';c.lineWidth=3;c.stroke();
      c.textAlign='center';c.textBaseline='middle';c.fillStyle='white';c.font='bold 24px system-ui';c.fillText(i+1,x,y);
    }
    function clampIcon(t){return Math.max(27,Math.min(size-27,t*size))}
    const x=(.5+(this.state.x-mx)/span)*size,y=(.5-(this.state.z-mz)/span)*size;
    c.beginPath();c.arc(x,y,11,0,Math.PI*2);c.fillStyle='#1375cc';c.fill();c.stroke();
  }
  start(){
    if(!this.preview)return;
    const desired=this.walk?'street':'drive';
    $('plan').close();
    if(this.mode()!==desired)this.select(desired);
    if(this.mode()!==desired && this.mode()!=='map')return;
    this.active={index:this.index,walk:this.walk};
    this.last=null;this.update(true);this.redraw();
  }
  clear(){
    this.active=this.route=null;this.last=null;
    this.redraw();
    $('guidance').hidden=true;delete $('city').dataset.route;
  }
  update(force=false){
    if(!this.active)return;
    const {index}=this.active;
    const walk=this.mode()==='street'?true:this.mode()==='drive'?false:this.active.walk;
    if(force || !this.last || walk!==this.active.walk || distance(this.state,this.last)>2.5){
      this.last={x:this.state.x,z:this.state.z};
      this.active.walk=walk;
      this.route=this.plan(walk,index);
      if(!this.route){this.clear();this.notice('No connected route');return}
      if(this.route.metres<7 && this.route.startGap<10){
        const endGap=this.route.endGap;
        this.clear();this.notice(endGap>15?'Route ends · '+metres(endGap)+' from pin':'Arrived · '+this.points[index].name);
        return;
      }
      $('city').dataset.route=String(index+1);
      $('guidance').hidden=false;
    }
    const next=directions(this.route,this.state.yaw);
    const label=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text};
    label('turnIcon',next.symbol);
    label('turnText',(next.metres>=5?metres(next.metres)+' · ':'')+next.text);
    label('remaining',this.points[index].name+' · '+metres(this.route.metres));
  }
  draw(ctx,x,y,size){
    if(this.route)trace(ctx,this.route,x,y,size);
  }
}
