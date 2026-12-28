import {Geometry,random,clamp} from '/webrealm.js';
import {canvas,grain} from '/buildings.js';

import {roadSpace} from '/roadspace.js';

export const sun=[-.86,1,.40];
const tau=Math.PI*2;
function trace(c,paths,closed=false,x=0,z=0){
  c.beginPath();
  for(const p of paths){
    c.moveTo(p[0][0]+x,p[0][1]+z);
    for(let i=1;i<p.length;i++)c.lineTo(p[i][0]+x,p[i][1]+z);
    if(closed)c.closePath();
  }
}
function line(c,paths,color,width){
  trace(c,paths);c.lineWidth=width;c.strokeStyle=color;c.stroke();
}
function fill(c,paths,color,x=0,z=0){
  trace(c,paths,true,x,z);c.fillStyle=color;c.fill('evenodd');
}

export function inside(f,x,z){
  if(x<f.minX||x>f.maxX||z<f.minZ||z>f.maxZ)return false;
  let result=false;
  for(const path of f.paths)for(let i=0,j=path.length-1;i<path.length;j=i++){
    const [a,b]=path[i],[p,q]=path[j];
    if((b>z)!==(q>z) && x < (p-a)*(z-b)/(q-b)+a)result=!result;
  }
  return result;
}

function sections(f,draw){
  for(const path of f.paths)for(let i=1;i<path.length;i++){
    const [x,z]=path[i-1],[u,v]=path[i],length=Math.hypot(u-x,v-z);
    if(length<.1)continue;
    const dx=(u-x)/length,dz=(v-z)/length;
    draw((s,b,y=0)=>[x+s*dx+b*dz,y,z+s*dz-b*dx],length,dx,dz);
  }
}

export function nearest(roads,x,z){
  let best=Infinity,label='',yaw=0;
  for(const f of roads){
    if(!f.name)continue;
    sections(f,(at,len,a,b)=>{
      const [p,,q]=at(0,0),along=Math.max(0,Math.min(len,(x-p)*a+(z-q)*b));
      const [tx,,tz]=at(along,0),d=Math.hypot(tx-x,tz-z);
      if(d<best){best=d;label=f.name;yaw=Math.atan2(a,b)}
    });
  }
  return {label:best<85?label:'Bakı',yaw};
}

export function mapTexture(city,detailed=false,x=0,z=0,span=1000,ground=false){
  const c=canvas(1024);
  const k=1024/span;
  c.setTransform(k,0,0,-k,512-k*x,512+k*z);
  c.fillStyle=ground?'#cfc5b1':'#e9dfc9';c.fillRect(x-span/2,z-span/2,span,span);
  for(const f of city){
    if(f.kind===5)fill(c,f.paths,'#96ba85');
    if(f.kind===6)fill(c,f.paths,'#73b5c2');
    if(f.kind===1)fill(c,f.paths,detailed?'#bdae98':'#b9ac93');
  }
  for(const f of city){
    if(f.kind===2||f.kind===3)line(c,f.paths,ground?'#555457':'#fffff3',f.size+1);
    if(f.kind===4)line(c,f.paths,'#f5eada',f.size);
  }
  return c.canvas;
}

// Bake an irregular crown once per species. Keep clear gaps at the edges
// and group the leaf highlights by twig, so they remain visible at a distance.
function foliage(species,compact){
  const c=canvas(compact?512:1024),r=random(905+species*671);
  if(compact)c.scale(.5,.5);
  const clusters=[],green=species===1?13:0;
  c.lineCap='round';
  for(let i=0;i<23;i++){
    const angle=i*2.39996,reach=i<10?.84+.12*r():.16+.57*r();
    const x=512+Math.cos(angle)*reach*(species===1?343:373);
    const y=439+Math.sin(angle)*reach*308;
    const knee=496+32*r();
    c.strokeStyle=i%2?'#594630':'#423826';
    c.lineWidth=10+14*r();c.beginPath();c.moveTo(512,923);
    c.quadraticCurveTo(knee,675,x,y);c.stroke();
    for(let k=0;k<6;k++){
      const a=k*tau/6+r(),d=Math.sqrt(r())*78;
      const tx=x+d*Math.cos(a),ty=y+d*Math.sin(a);
      c.strokeStyle='#4e4028';c.lineWidth=4;
      c.beginPath();c.moveTo(x,y);c.lineTo(tx,ty);c.stroke();
      clusters.push({x:tx,y:ty,radius:45+r()*55,light:r()*.32});
    }
  }
  const palette=Array.from({length:64},(_,i)=>{
    const v=i/63;
    return 'rgb('+Math.round(18+125*v*v+green*v)+','+Math.round(50+123*v)+','+Math.round(22+43*v)+')';
  });
  for(const {x,y,radius,light} of clusters){
    const shade=.12+(1-y/850)*.39+light-(x-512)*.00015;
    c.fillStyle=palette[clamp(Math.floor(shade*50-12),0,63)];
    c.beginPath();c.ellipse(x,y,radius*.64,radius*.58,0,0,tau);c.fill();
    for(let j=0;j<86;j++){
      const a=r()*tau,d=Math.sqrt(r())*radius;
      const px=x+d*Math.cos(a),py=y+.88*d*Math.sin(a);
      const tone=shade-(py-y)/radius*.23+(r()-.5)*.26;
      for(const side of [-1,1]){
        const slope=a+side*.62+(r()-.5)*.38,long=7+r()*10;
        const u=Math.cos(slope)*long,v=Math.sin(slope)*long;
        c.fillStyle=palette[clamp(Math.round(63*tone+side*4),0,63)];
        c.beginPath();c.moveTo(px,py);
        c.quadraticCurveTo(px+u*.83-v*.88,py+v*.83+u*.88,px+2*u,py+2*v);
        c.quadraticCurveTo(px+u*.82+v*.75,py+v*.82-u*.75,px,py);c.fill();
      }
    }
  }
  return c.canvas;
}

function asphalt(){
  const c=canvas(512),r=random(37);
  c.fillStyle='#808080';c.fillRect(0,0,512,512);
  for(let i=0;i<165;i++){
    const x=r()*512,y=r()*512;
    const g=c.createRadialGradient(x,y,0,x,y,26+r()*64);
    g.addColorStop(0,r()<.5?'#0000001b':'#ffffff18');g.addColorStop(1,'#80808000');
    c.fillStyle=g;c.fillRect(x-92,y-92,184,184);
  }
  for(let i=0;i<10;i++){
    let x=r()*512,y=r()*512;
    c.beginPath();c.moveTo(x,y);
    for(let j=0;j<28;j++){x+=r()*5-2;y+=r()*3-1;c.lineTo(x,y)}
    c.strokeStyle='#403b3642';c.lineWidth=.5;c.stroke();
  }
  for(let k=0;k<27000;k++){
    const a=r()*512,b=r()*512;
    c.fillStyle=r()>.5?'#efe4d255':'#231d1c55';
    c.fillRect(a,b,.35+r()*1.5,.3+r()*1.2);
  }
  return grain(c,113,r);
}

function streetPlate(name){
  const c=canvas(512);
  c.fillStyle='#15416a';c.fillRect(0,0,512,512);
  c.strokeStyle='#fdf7ef';c.lineWidth=9;c.strokeRect(11,26,490,460);
  const parts=name.split(' '),ending=parts.pop();
  c.textAlign='center';c.fillStyle='#f6f2e3';c.font='bold 222px "Segoe UI",sans-serif';
  c.fillText(parts.join(' ').toLocaleUpperCase('az'),256,240,448);
  c.font='170px "Segoe UI",sans-serif';c.fillText(ending,256,422,420);
  return c.canvas;
}

function lamp(g,x,z){
  const col=0x344244;
  g.box(x,2.7,z,.105,5.4,.105,col);
  g.box(x,.48,z,.23,.96,.23,col);
  g.box(x,.08,z,.39,.16,.39,0x38454a);
  for(const y of [1,4.96,5.25])g.box(x,y,z,.19,.10,.19,0xba9256);
  g.box(x,5.4,z,.60,.14,.60,col);
  g.box(x,5.77,z,.42,.65,.42,0xffe5ad);
  for(const i of [-1,1])for(const j of [-1,1])g.box(x+i*.22,5.77,z+j*.22,.05,.66,.05,col);
  g.box(x,6.13,z,.69,.12,.69,col);
  g.box(x,6.26,z,.43,.16,.43,col);
  g.box(x,6.46,z,.092,.28,.092,col);
}

export function streets(mesh,city,blocks,compact,benches=[],tile=null){
  const x0=tile?.x??0,z0=tile?.z??0,span=tile?.span??1000,half=span/2;
  const owns=(x,z)=>x>=x0-half && z>=z0-half && x<x0+half && z<z0+half;
  const surfaces=city.filter(f=>f.kind===6);
  const crowns=[new Geometry(),new Geometry()],props=new Geometry(),r=random(9348);
  const parks=city.filter(f=>f.kind===5),roads=city.filter(f=>f.kind===2||f.kind===3);
  const max=mesh.gl.getParameter(mesh.gl.MAX_TEXTURE_SIZE);
  const size=Math.min(max,tile?(compact?512:1024):compact?2048:4096);
  const c=canvas(size),scale=size/span;
  c.setTransform(scale,0,0,scale,size/2-x0*scale,size/2-z0*scale);
  c.fillStyle='#cfc5b1';c.fillRect(x0-half,z0-half,span,span);
  c.lineJoin='round';c.lineCap='round';
  // Paving joints and weathered parks.
  c.strokeStyle='#77675242';c.lineWidth=.115;c.beginPath();
  for(let n=-half;n<half;n+=1.5){
    c.moveTo(x0+n,z0-half);c.lineTo(x0+n,z0+half);
    c.moveTo(x0-half,z0+n);c.lineTo(x0+half,z0+n);
  }
  c.stroke();
  for(const f of city){
    if(f.kind===5)fill(c,f.paths,'#7d9c54');
    if(f.kind===6){
      const water=c.createLinearGradient(f.minX,f.minZ,f.maxX,f.maxZ);
      water.addColorStop(0,'#357b98');water.addColorStop(.55,'#53989d');water.addColorStop(1,'#387995');
      fill(c,f.paths,water);
      c.save();trace(c,f.paths,true);c.clip();
      const ripple=random(2481);
      const ripples=Math.min(7800,(f.maxX-f.minX)*(f.maxZ-f.minZ)*.16);
      for(let i=0;i<ripples;i++){
        c.fillStyle=i%4?'#d3fffb36':'#16587350';
        c.fillRect(f.minX+ripple()*(f.maxX-f.minX),f.minZ+ripple()*(f.maxZ-f.minZ),.45+ripple()*4.3,.17+ripple()*.19);
      }
      c.restore();
      if(!tile)line(c,f.paths,'#ddd7c2',1.2);
    }
    if(f.kind===7)fill(c,f.paths,'#ded0b3');
  }
  for(const f of city)if(f.kind===4){
    line(c,f.paths,'#a9a08d',f.size+.32);
    line(c,f.paths,(f.flags&4)?'#dcc8ab':'#d5c9b1',f.size);
  }
  for(const f of roads){
    line(c,f.paths,'#a29a88',f.size+1.38);
    line(c,f.paths,'#ded6c4',f.size+.88);
  }
  for(const f of roads)line(c,f.paths,'#4b4c4d',f.size);
  const occupied=[],inRoad=roadSpace(city),plates=new Map();
  const paint=new Geometry(),stone=new Geometry();
  const strip=(pt,start,end,b,width,shade,y=.021)=>{
    const u=b-width/2,v=b+width/2;
    paint.quad(pt(start,u,y),pt(end,u,y),pt(end,v,y),pt(start,v,y),shade);
  };
  const blocked=(x,z)=>!owns(x,z)||(!tile&&Math.max(Math.abs(x),Math.abs(z))>498)||surfaces.some(f=>inside(f,x,z))||inRoad(x,z,.62)||blocks.some(b=>inside(b,x,z))||
    occupied.some(t=>Math.abs(t.x-x)<2.4&&Math.abs(t.z-z)<2.4);
  const tree=(x,z,h)=>{
    if(blocked(x,z))return;
    occupied.push({x,z,h});
    const w=h*(.59+r()*.29);
    const hue=[0xe9f4bd,0xfffaeb,0xd7e5bc,0xdabe82,0xe4f4cc][Math.floor(w*7)%5];
    const kind=Math.floor(17*w)%2;
    for(let i=0;i<3;i++){
      const a=i*Math.PI/3+x*.13,x1=.5*w*Math.cos(a),z1=.5*w*Math.sin(a);
      const top=h*(1-.045*i);
      crowns[(kind+i)%2].quad([x-x1,top,z-z1],[x+x1,top,z+z1],[x+x1,h*.19,z+z1],[x-x1,h*.19,z-z1],i===1?0xd3e2b7:hue);
    }
    // A sloping cap fills the crown from above, leaving room below for branches.
    const k=.37*w;
    crowns[kind].quad([x-k,h*.65,z-k],[x+k,h*.69,z-k],[x+k,h*.60,z+k],[x-k,h*.56,z+k],hue,[[0,0],[1,0],[1,.80],[0,.80]]);
    for(let i=0;i<6;i++){
      const edge=(a,y,d)=>[x+Math.cos(a*tau/6)*d,y,z+Math.sin(a*tau/6)*d];
      props.quad(edge(i,0,.185),edge(i+1,0,.185),edge(i+1,h*.38,.098),edge(i,h*.38,.098),i%2?0x69523e:0x604936);
    }
    for(const span of [.58,.86,1.25]){
      c.beginPath();c.arc(x,z,span,0,tau);c.fillStyle='#3a301e36';c.fill();
    }
  };
  for(const f of parks){
    const n=Math.min(390,(f.maxX-f.minX)*(f.maxZ-f.minZ)/56);
    for(let k=0;k<n;k++){
      const x=f.minX+r()*(f.maxX-f.minX),z=f.minZ+r()*(f.maxZ-f.minZ);
      if(inside(f,x,z))tree(x,z,5+r()*7);
    }
  }
  // A bench is only placed if both ends clear the neighbouring paths.
  for(const f of city)if(f.kind===4 && (f.flags&4)){
    sections(f,(at,len,dx,dz)=>{
      for(let s=10;s<len-2;s+=29){
        const d=f.size/2+1.26;
        const samples=[-1,0,1].map(i=>at(s+i,d));
        if(samples.some(([x,,z])=>blocked(x,z)))continue;
        const [x,,z]=samples[1];
        for(const offset of [-.72,0,.72]){
          benches.push({x:x+dx*offset,z:z+dz*offset,radius:.46,label:'Bench'});
        }
        const plank=(o,y,w,h,color)=>{
          const a=s-1,b=s+1,k=d+o;
          props.quad(at(a,k,y),at(b,k,y),at(b,k,y+h),at(a,k,y+h),color);
          props.quad(at(a,k,y+h),at(b,k,y+h),at(b,k+w,y+h),at(a,k+w,y+h),color);
          props.quad(at(a,k+w,y),at(b,k+w,y),at(b,k+w,y+h),at(a,k+w,y+h),color);
        };
        for(const a of [-.83,.83]){
          const [u,,v]=at(s+a,d+.22);
          props.box(u,.48,v,.11,.96,.11,0x293c41);
          props.box(u,.2,v,.31,.4,.31,0x283537);
        }
        for(let j=0;j<4;j++)plank(-.26+j*.13,.45,.117,.055,0xac6532);
        for(let j=0;j<3;j++)plank(.18,.61+.13*j,.10,.11,0xaf6f3f);
        line(c,[[[x-dx,z-dz],[x+dx+.6,z+dz]]],'#2826345e',.68);
      }
    });
  }
  c.lineCap='butt';
  for(const f of roads){
    const width=f.size/2;
    sections(f,(at,len,dx,dz)=>{
      if(len<2)return;
      const [mx,,mz]=at(len*.5,0),paintHere=owns(mx,mz);
      // True metre-wide strokes keep paint independent of the 1 km ground atlas.
      const free=(s,b,margin=.25)=>{
        const [x,,z]=at(s,b);
        return !inRoad(x,z,margin,f,true);
      };
      if(paintHere && (f.kind===2 || f.flags&2)){
        for(let i=1;i<f.count;i++){
          const b=i*f.size/f.count-width;
          for(let s=.5;s<len-.4;s+=7.1){
            const end=Math.min(s+3.4,len);
            if(free((s+end)/2,b,-.65))strip(at,s,end,b,.15,0xf1ecdb);
          }
        }
      }
      if(f.kind!==2)return;
      if(paintHere)for(const side of [-1,1]){
        const b=width*side,out=(width+.28)*side;
        for(let s=0;s<len;s+=1.65){
          const end=Math.min(s+1.62,len),mid=(s+end)*.5;
          if(!free(mid,b,.34))continue;
          if(free(mid,(width-.24)*side,-.15))strip(at,s,end,(width-.24)*side,.125,0xeee7ce);
          // Granite kerb stones and a recessed channel along the carriageway.
          stone.quad(at(s,b),at(end,b),at(end,b,.16),at(s,b,.16),0x82796b);
          stone.quad(at(s,b,.16),at(end,b,.16),at(end,out,.16),at(s,out,.16),0xc9c0ab);
          strip(at,s,end,(width-.056)*side,.117,0x444342);
          if(s>0 && Math.round(s/1.65)%16===0){
            strip(at,s,s+.59,(width-.39)*side,.46,0x343536,.029);
            for(let k=1;k<9;k++)strip(at,s+k*.064,s+k*.064+.026,(width-.39)*side,.43,0x6a6862,.038);
          }
        }
      }
      for(const side of [-1,1]){
        for(let a=6;a<len-2;a+=23){
          const [x,,z]=at(a,(width+1.05)*side);
          if(!blocked(x,z)){
            lamp(props,x,z);occupied.push({x,z,h:0});
            if(f.name.includes(' ') && a===6 && (plates.has(f.name)||plates.size<10)){
              if(!plates.has(f.name))plates.set(f.name,new Geometry());
              const sign=plates.get(f.name);
              const b=side*(width+1.05);
              for(const facing of [-1,1]){
                const d=a-facing*.087;
                const l=b-facing*1.08, u=b+facing*1.08;
                sign.quad(at(d,l,3.82),at(d,u,3.82),at(d,u,3.15),at(d,l,3.15),0xffffff);
              }
            }
            line(c,[[[x,z],[x-sun[0]*6,z-sun[2]*6]]],'#1a1f2e55',.20);
          }
          if(a+9<len){
            const [u,,v]=at(a+9,(width+2.35)*side);
            tree(u,v,6+r()*4);
          }
        }
      }
    });
  }
  for(const f of city)if(f.kind===8){
    sections(f,(at,len)=>{
      for(let s=0;s<len;s+=1.05){
        const [x,,z]=at(s+.25,0);
        if(owns(x,z)&&inRoad(x,z,.15,null,true))strip(at,s,Math.min(s+.54,len),0,Math.max(2.8,f.size),0xf2eedc,.046);
      }
    });
  }
  // Paint the union of projected silhouettes once so overlapping shadows
  // don't darken the same intersection multiple times.
  const mask=canvas(size);
  mask.setTransform(scale,0,0,scale,size/2-x0*scale,size/2-z0*scale);
  for(const f of blocks){
    const dx=-f.size*sun[0],dz=-f.size*sun[2];
    fill(mask,f.paths,'#18253b',dx,dz);
    for(const path of f.paths){
      for(let i=0;i<path.length;i++){
        const a=path[i],b=path[(i+1)%path.length];
        fill(mask,[[a,b,[b[0]+dx,b[1]+dz],[a[0]+dx,a[1]+dz]]],'#18253b');
      }
    }
    trace(c,f.paths,true);
    c.strokeStyle='#412e173d';c.lineWidth=1.15;c.stroke();
  }
  for(const {x,z,h} of occupied)if(h){
    mask.fillStyle='#222e36';
    for(let n=0;n<25;n++){
      mask.beginPath();mask.arc(x-h*sun[0]*.63+(r()-.5)*h*.54,z-h*sun[2]*.63+(r()-.5)*h*.51,h*.16*r()+.6,0,tau);mask.fill();
    }
  }
  c.resetTransform();c.globalAlpha=.47;c.drawImage(mask.canvas,0,0);c.globalAlpha=1;
  mask.canvas.width=1;
  const base=mesh.texture(c.canvas,{repeat:true,anisotropy:8});
  base.detail=mesh.sharedTexture("asphalt",asphalt,{repeat:true});
  mesh.material({map:base,lit:false});
  mesh.quad([x0-half,0,z0-half],[x0+half,0,z0-half],[x0+half,0,z0+half],[x0-half,0,z0+half],0xffffff);
  mesh.material({lit:false});mesh.append(paint.pack());
  mesh.material();mesh.append(stone.pack());mesh.append(props.pack());
  crowns.forEach((trees,i)=>{
    mesh.material({map:mesh.sharedTexture("tree"+i,()=>foliage(i,compact),{repeat:true,anisotropy:4}),lit:false});
    mesh.append(trees.pack());
  });
  for(const [name,group] of plates){
    mesh.material({map:mesh.texture(streetPlate(name),{repeat:true,anisotropy:4}),lit:false});
    mesh.append(group.pack());
  }
  return occupied;
}
