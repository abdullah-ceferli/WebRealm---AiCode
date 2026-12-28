// Terra materials are painted from a seed. No imagery or remote textures.
import {random,clamp,mix,Geometry} from '/webrealm.js';

export function canvas(size){
  const c=document.createElement('canvas');
  c.width=c.height=size;
  return c.getContext('2d');
}

export function grain(c,amount,r=random(47)){
  const {width:w,height:h}=c.canvas;
  const image=c.getImageData(0,0,w,h),data=image.data;
  for(let i=0;i<data.length;i+=4){
    const n=(r()-.5)*amount;
    for(let k=0;k<3;k++)data[i+k]+=n;
  }
  c.putImageData(image,0,0);
  return c.canvas;
}

const rect=(c,color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
function stone(c,r){
  rect(c,'#eadac1',0,0,1024,1024);
  for(let y=0;y<1024;y+=32){
    for(let x=y%64?-64:0;x<1024;x+=128){
      rect(c,'rgba(109,79,50,'+(.04+r()*.10)+')',x,y,128,32);
      rect(c,'#634c3533',x,y,128,1.8);rect(c,'#71563940',x,y,1.4,32);
      rect(c,'#fff6e5aa',x,y+2,128,1.4);
      for(let k=0;k<9;k++)rect(c,'#a0876026',x+r()*122,y+r()*30,r()*8,1+r()*2);
    }
  }
}

function pane(c,r,x,y,w,h,dark=false){
  const a=c.createLinearGradient(0,y,0,y+h);
  a.addColorStop(0,dark?'#12242a':r()<.4?'#38586a':'#62899a');
  a.addColorStop(.57,dark?'#33484d':'#30414b');a.addColorStop(1,'#1d2830');
  rect(c,a,x,y,w,h);
  if(r()<.62){
    const curtain=r()<.55?'#ece7ca75':'#b1c7c870';
    const k=r()*.5+.12;
    rect(c,curtain,x,y,w*k,h);
    rect(c,'#e9ede654',x+w*.83,y,w*.17,h);
  }
  const frame=dark?'#221c18':'#372f2c';
  for(const yy of [y,y+h*.28,y+h-5])rect(c,frame,x,yy,w,5);
  for(const xx of [x,x+w*.5-2,x+w-5])rect(c,frame,xx,y,5,h);
  rect(c,'#10182070',x,y,w,10);rect(c,'#10182070',x,y,8,h);
}

function facade(id){
  const c=canvas(1024),r=random(619+id);
  stone(c,r);
  const modern=id===2,shops=id===3;
  const colors=['#285458','#923c2a','#283439','#5e3d31','#213c57','#305241'];
  const names=['KİTAB','ÇAY EVİ','BAKI','SƏHƏR','QƏHVƏ','XƏZƏR','ÇİÇƏK','SƏNƏT','MARKET','NAR','SİMA','DƏNİZ'];
  for(let y=0;y<1024;y+=256)for(let x=0;x<1024;x+=256){
    c.save();c.translate(x,y);
    if(shops){
      rect(c,'#513d2e',13,31,230,225);pane(c,r,21,70,214,185,true);
      rect(c,'#554939',0,233,256,23);
      const col=colors[Math.floor(r()*colors.length)];
      rect(c,col,9,16,238,54);rect(c,'#c79c5b',9,66,238,3);
      rect(c,'#0b121dc4',12,70,231,12);
      c.fillStyle='#fff1c0';c.textAlign='center';c.font='bold 24px Georgia';
      c.fillText(names[(x/256+3*y/256)%names.length],128,51,204);
      for(let i=0;i<9;i++)rect(c,'#ffc87883',31+i*22,111+r()*2,8,7);
      for(let i=0;i<16;i++){
        const x=26+r()*191;
        rect(c,'#dbc2955a',x,185-r()*23,5+r()*6,17+r()*19);
      }
      rect(c,'#794530',25,198,208,7);
      rect(c,'#281e17',122,86,11,151);
      rect(c,'#f9d597',111,148,3,25);
      rect(c,'#cfbd99',17,245,222,4);
    } else if(modern){
      rect(c,'#4d6473',0,0,256,256);
      for(let i=0;i<3;i++){
        const g=c.createLinearGradient(0,6,64,230);
        g.addColorStop(0,r()<.3?'#436475':'#95bfcb');g.addColorStop(.55,'#608292');g.addColorStop(1,'#2d4855');
        rect(c,g,i*85,5,82,222);
        if(r()<.38)rect(c,'#e1e4cd44',i*85,5,82,r()*201);
        rect(c,'#ece6d7',i*85,0,3,241);
      }
      rect(c,'#222d39',0,232,256,8);rect(c,'#d7d4c6',0,240,256,12);
    } else {
      const wide=id===1;
      const w=wide?147:108,x=(256-w)/2;
      rect(c,'#392a223b',x-16,38,w+38,195);
      rect(c,'#ffefd4',x-13,34,w+26,181);
      rect(c,'#998675',x-6,40,w+12,175);
      pane(c,r,x,44,w,162);
      if(!wide){
        rect(c,'#7d684e',x-25,28,w+50,9);rect(c,'#ffeed3',x-26,21,w+52,9);
        rect(c,'#a98c6e',x-12,31,w+24,4);
        if((y/256)%2===1){
          c.beginPath();c.moveTo(x-25,24);c.lineTo(128,3);c.lineTo(x+w+25,24);
          c.fillStyle='#ffefd5';c.fill();
          c.beginPath();c.moveTo(x-12,21);c.lineTo(128,9);c.lineTo(x+w+12,21);
          c.fillStyle='#b39e83';c.fill();
        }
        for(const xx of [x-13,x+w+7])rect(c,'#c9b190',xx,40,5,167);
        rect(c,'#f2e0bf',119,23,18,27);
        rect(c,'#aa9377',0,247,256,9);rect(c,'#fff0d5',0,240,256,7);
      }
      rect(c,'#725e48',x-20,212,w+40,9);rect(c,'#ffeed6',x-20,205,w+40,9);
      if(r()<.14){
        rect(c,'#55493887',195,165,51,40);rect(c,'#e4ded1',190,160,51,34);
        c.beginPath();c.arc(208,177,13,0,Math.PI*2);c.fillStyle='#8e9189';c.fill();
        for(let j=0;j<10;j++)rect(c,'#767a71',227,165+j*2.5,9,1);
      }
    }
    c.restore();
  }
  return grain(c,shops?12:17,r);
}

function roof(){
  const c=canvas(512),r=random(55);
  rect(c,'#ece8e3',0,0,512,512);
  for(let x=0;x<512;x+=32){
    rect(c,'#47322224',x,0,r()*15+3,512);
    rect(c,'#1a151562',x,0,3,512);
    rect(c,'#ffffffc4',x+3,0,2,512);
  }
  for(let y=0;y<512;y+=128)rect(c,'#43281d33',0,y,512,2);
  return grain(c,28);
}

// Fill horizontal strips in pairs across all contours. The even/odd rule
// keeps mapped courtyards open and supports concave building outlines.
function roofMesh(g,rings,y,color){
  const zs=[...new Set(rings.flat().map(p=>p[1]))].sort((a,b)=>a-b);
  const edges=[];
  for(const path of rings)for(let i=0;i<path.length;i++){
    const a=path[i],b=path[(i+1)%path.length];
    if(a[1]!==b[1])edges.push([a,b]);
  }
  const uv=p=>[p[0]/8,p[2]/8];
  for(let i=1;i<zs.length;i++){
    const lo=zs[i-1],hi=zs[i],mid=(lo+hi)*.5,hits=[];
    for(const [[x,z],[u,v]] of edges){
      if((z>mid)===(v>mid))continue;
      const dx=(u-x)/(v-z);
      hits.push([x+(lo-z)*dx,x+(hi-z)*dx]);
    }
    hits.sort((a,b)=>a[0]+a[1]-b[0]-b[1]);
    for(let j=1;j<hits.length;j+=2){
      const a=hits[j-1],b=hits[j],p=[[a[0],y,lo],[b[0],y,lo],[b[1],y,hi],[a[1],y,hi]];
      g.quad(...p,color,p.map(uv));
    }
  }
}

const tones=[0xfff7eb,0xffe7bc,0xcfe1e3,0xf6f7ec,0xd9a993,0xe7dbca,0xf4e7cc,0xefbb94,0xffefcf];
const roofs=[0x968178,0xa87658,0xb9b0a3,0xc0b7ac,0xab9c8c,0x96533d,0x777875,0xbeb6a3,0x939a9c];
const TAU=Math.PI*2;

// Maiden Tower follows the mapped polygon, including its unusual projecting
// buttress. The courses, parapet and openings are a visual approximation.
function tower(mesh,f){
  const c=canvas(1024),r=random(299418016);
  c.fillStyle='#88705b';c.fillRect(0,0,1024,1024);
  for(let j=0;j<32;j++){
    for(let x=-(j%2)*32;x<1024;x+=64){
      const k=154+Math.floor(r()*58);
      rect(c,'rgb('+k+','+(k-24)+','+(k-52)+')',x+1,j*32+2,62,30);
      rect(c,'#f4dfbe55',x+1,j*32+2,62,2);
      rect(c,'#31170538',x+2,j*32+30,62,2);
    }
  }
  mesh.material({map:mesh.texture(grain(c,46,r),{repeat:true,anisotropy:4})});
  const ring=f.paths[0],height=28;
  const g=new Geometry();
  // Continuous stone banding wraps around the outline.
  const shape=(p,y,offset=0)=>{
    const x=p[0]-43.8,z=p[1]+450;
    const scale=1+(offset+(1-y/height)*.35)/Math.max(1,Math.hypot(x,z));
    return [43.8+x*scale,y,-450+z*scale];
  };
  let length=0;
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length],d=Math.hypot(a[0]-b[0],a[1]-b[1]);
    const start=length/13,end=(length+d)/13;
    mesh.quad(shape(a,height),shape(b,height),shape(b,0),shape(a,0),0xffffff,
      [[start,0],[end,0],[end,4],[start,4]]);
    for(let y=12;y<height-1;y+=.66){
      g.quad(shape(a,y,.1),shape(b,y,.1),shape(b,y+.11,.1),shape(a,y+.11,.1),0x8a6e50);
    }
    g.quad(shape(a,height,.12),shape(b,height,.12),shape(b,height-.43,.12),shape(a,height-.43,.12),0xc9b18a);
    if(i===5||i===9||i===2){
      const at=(u,y)=>shape([mix(a[0],b[0],u),mix(a[1],b[1],u)],y,.15);
      for(let y=6;y<27;y+=3.4)g.quad(at(.42,y),at(.56,y),at(.56,y+1.1),at(.42,y+1.1),0x302921);
    }
    length+=d;
  }
  mesh.material();
  roofMesh(g,f.paths,height-.6,0x9c8362);
  mesh.append(g.pack());
}
export function buildings(mesh,list,light=false){
  const walls=Array.from({length:4},()=>new Geometry()),top=new Geometry(),trim=new Geometry();
  for(const f of list){
    if(f.id===299418016 && f.name==='Qız Qalası'){tower(mesh,f);continue}
    const r=random(f.id),h=f.size,floors=f.count;
    const modern=(f.flags&4)!==0 && (f.flags&8)===0;
    const model=modern?2:(r()<.69?0:1);
    const hi=modern?0xe5ebec:tones[Math.floor(r()*tones.length)];
    const roofColor=modern?0xb5ad9e:roofs[Math.floor(r()*roofs.length)];
    roofMesh(top,f.paths,h,roofColor);
    const shop=!modern && (f.flags&8)===0 && r()>.39;
    for(const [idx,path] of f.paths.entries()){
      let area=0;
      for(let i=0;i<path.length;i++){
        const a=path[i],b=path[(i+1)%path.length];
        area+=a[0]*b[1]-a[1]*b[0];
      }
      const sign=(area>0?1:-1)*(idx===0?1:-1);
      for(let i=0;i<path.length;i++){
        const [x,z]=path[i], [u,v]=path[(i+1)%path.length];
        const len=Math.hypot(u-x,v-z);
        if(len<.07)continue;
        const ax=(u-x)/len,az=(v-z)/len;
        const pt=(a,y,b=0)=>[x+a*ax+az*b*sign,y,z+a*az-ax*b*sign];
        const band=(g,y1,y2,d,color,l=0,k=len)=>g.quad(pt(l,y2,d),pt(k,y2,d),pt(k,y1,d),pt(l,y1,d),color);
        const ledge=(y,d,color,l=0,k=len,thick=.23)=>{
          band(trim,y-thick,y,d,color,l,k);
          trim.quad(pt(l,y),pt(k,y),pt(k,y,d),pt(l,y,d),color);
          trim.quad(pt(l,y-thick),pt(k,y-thick),pt(k,y-thick,d),pt(l,y-thick,d),0x837361);
        };
        if(len<1.65 || h<2.1){band(trim,0,h,0,0xcbbcaa);continue}
        const columns=Math.max(1,Math.round(len/(modern?4.6:3.4)));
        const shopfront=shop&&len>5&&idx===0;
        const ground=shopfront?1:0;
        const fh=h/floors;
        const cover=(type,bottom,upper,cols,color)=>{
          const a=Math.floor(r()*4)/4,b=Math.floor(r()*4)/4;
          const q=a+cols/4,t=b+(upper-bottom)/4;
          const left=sign>0?a:q,right=sign>0?q:a;
          walls[type].quad(pt(0,upper*fh),pt(len,upper*fh),pt(len,bottom*fh),pt(0,bottom*fh),color,
            [[left,b],[right,b],[right,t],[left,t]]);
        };
        if(ground)cover(3,0,1,Math.max(1,Math.round(len/5.5)),0xffffff);
        if(floors>ground)cover(model,ground,floors,columns,hi);
        if(light===2 && (floors<=2 || len<10 || h>35))continue;
        if(light && (len<7 || h>45 || floors<2))continue;
        ledge(h+.10,modern?.17:.32,modern?0xd7dedb:0xe8d8bd);
        band(trim,h-.50,h-.29,.06,0xa49277);
        if(!modern && len>6){
          // Cap the facade at each corner and put shallow joints in long fronts.
          for(let j=0;j<columns;j+=4){
            const d=j*len/columns;
            band(trim,ground*fh,h-.42,.073,0xebd7b7,d,d+.29);
            band(trim,ground*fh,h-.42,.079,0xbca287,d+.28,d+.34);
          }
        }
        band(trim,0,.29,.04,0x837a6b);
        if(shopfront || floors>3)ledge(fh,.24,0xe8d3af);
        if(shopfront && r()>.34 && len<22){
          const c=[0x99412a,0x155449,0x283e50,0xe9b55d][Math.floor(r()*4)];
          trim.quad(pt(.15,fh-.25),pt(len-.15,fh-.25),pt(len-.15,fh-.64,1.2),pt(.15,fh-.64,1.2),c);
          band(trim,fh-.83,fh-.64,1.2,c,.15,len-.15);
        }
        if(!modern && !idx && len>6 && floors>=2 && r()>.24){
          const w=len/columns;
          for(let l=1;l<Math.min(floors,light?3:5);l++){
            const y=(l+.12)*fh;
            for(let j=0;j<Math.min(columns,16);j+=3){
              const a=(j+.16)*w,b=(j+.84)*w;
              ledge(y,.85,0xdbc7a5,a,b,.15);
              band(trim,y+.78,y+.86,.84,0x383534,a,b);
              band(trim,y+.14,y+.19,.84,0x444041,a,b);
              for(let k=0;k<=6;k+=light?2:1){
                const u=mix(a,b,k/6);
                band(trim,y,y+.82,.84,0x383635,u,u+.047);
              }
              for(const q of [a,b])trim.quad(pt(q,y),pt(q,y,.84),pt(q,y+.82,.84),pt(q,y+.82),0x544a41);
            }
          }
        }
        if(!idx && len>12 && r()>.45){
          const shade=modern?0x79848c:0x967962;
          const a=len*.24,b=a+Math.min(3,len*.15);
          trim.quad(pt(a,h,-1),pt(a,h+.75,-1.7),pt(b,h+.75,-1.7),pt(b,h,-1),shade);
          trim.quad(pt(a,h+.75,-1.7),pt(a,h,-2.4),pt(b,h,-2.4),pt(b,h+.75,-1.7),0xa9a69c);
          for(const k of [a,b])trim.tri(pt(k,h,-1),pt(k,h+.75,-1.7),pt(k,h,-2.4),0xbeb8a4);
          const [px,,pz]=pt(len*.47,h,-1.4);
          trim.box(px,h+.39,pz,1.35,.78,1.62,0xbaafa0);
          trim.box(px,h+.81,pz,1.44,.13,1.71,0x817c74);
        }
      }
    }
  }
  for(const [i,group] of walls.entries()){
    mesh.material({map:mesh.sharedTexture("wall"+i,()=>facade(i),{repeat:true,anisotropy:4})});mesh.append(group.pack());
  }
  mesh.material({map:mesh.sharedTexture("roof",()=>roof(),{repeat:true})});mesh.append(top.pack());
  mesh.material();mesh.append(trim.pack());
}
