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
  constructor({networks,points,map,state,mode,select,suspend,notice,redraw}){
    Object.assign(this,{networks,points,map,state,mode,select,suspend,notice,redraw});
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
      const x=((e.clientX-b.left)/b.width-.5)*1000,z=(.5-(e.clientY-b.top)/b.height)*1000;
      let best=Infinity;
      this.points.forEach((p,i)=>{
        const d=Math.hypot(p.x-x,p.z-z);
        if(d<best){best=d;this.index=i}
      });
      this.refresh();
      this.list[this.index].scrollIntoView({block:'nearest'});
    };
  }
  open(){
    if($('route').disabled||$('plan').open)return;
    this.suspend();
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
    return net.route(this.state,target,true);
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
    c.drawImage(this.map,0,0,size,size);
    if(route)trace(c,route,size/2,size/2,size);
    for(const [i,p] of this.points.entries()){
      const x=clampIcon(.5+p.x/1000),y=clampIcon(.5-p.z/1000);
      c.beginPath();c.arc(x,y,i===this.index?26:21,0,Math.PI*2);
      c.fillStyle=i===this.index?'#c14522':'#16384b';c.fill();
      c.strokeStyle='white';c.lineWidth=3;c.stroke();
      c.textAlign='center';c.textBaseline='middle';c.fillStyle='white';c.font='bold 24px system-ui';c.fillText(i+1,x,y);
    }
    function clampIcon(t){return Math.max(27,Math.min(size-27,t*size))}
    const x=(.5+this.state.x/1000)*size,y=(.5-this.state.z/1000)*size;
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
