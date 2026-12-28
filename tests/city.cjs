const assert=require('node:assert/strict');

module.exports=async({baku,js,send,size,wait,capture,key,sleep,touch,tap})=>{
  const ready=()=>wait(()=>js("document.querySelector('#city')?.dataset.state==='ready'"));
  const value=field=>js("document.querySelector('#city').dataset."+field);
  const press=async code=>{await key('keyDown',code);await key('keyUp',code)};
  await size(1280,720);
  await send('Page.navigate',{url:baku});await ready();
  assert.equal(await value('mode'),'street');
  // Independently measure every fixture against every road and path segment.
  const audit=await js(`(async()=>{
    const {inspectDistrict}=await import('/city.js');
    const {inside}=await import('/streets.js');
    const {features,fixtures,points}=inspectDistrict();
    let clearance=Infinity;
    for(const f of features)if([2,3,4,8].includes(f.kind)){
      for(const path of f.paths)for(let i=1;i<path.length;i++){
        const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z;
        for(const p of fixtures){
          const t=Math.min(1,Math.max(0,((p.x-x)*dx+(p.z-z)*dz)/(dx*dx+dz*dz)));
          clearance=Math.min(clearance,Math.hypot(x+t*dx-p.x,z+t*dz-p.z)-f.size/2);
        }
      }
    }
    const blocked=points.filter(v=>features.some(f=>[1,6].includes(f.kind)&&inside(f,v.x,v.z))
      || fixtures.some(p=>Math.hypot(v.x-p.x,v.z-p.z)**2<.46));
    return {blocked,clearance,views:points.length,trees:fixtures.filter(f=>f.h).length,lamps:fixtures.filter(f=>!f.h).length};
  })()`);
  console.log('District survey',audit);
  assert.equal(audit.views,8);
  assert.deepEqual(audit.blocked,[]);
  assert.ok(audit.trees>100 && audit.lamps>50 && audit.clearance>=.61999);
  const actors=()=>js("import('/city.js').then(m=>m.inspectTraffic())");
  await wait(async()=>{const list=await actors();return list.some(a=>a.walk && a.travel>.1)&&list.some(a=>!a.walk && a.travel>.1)});
  await press('KeyN');
  await js("document.querySelector('#places button:nth-child(6)').click()");
  assert.equal(await js("document.querySelector('#places button[aria-pressed=true]').textContent.slice(1)"),'Xəqani bağı');
  await js("document.querySelector('#startRoute').click()");
  await wait(async()=>await value('route')==='6');
  await js("document.querySelector('#cancelRoute').click()");
  assert.equal(await value('route'),undefined);
  await js("document.querySelector('#help').click();document.querySelector('#trafficToggle').click()");
  assert.equal((await actors()).length,0);
  await js("document.querySelector('#trafficToggle').click();document.querySelector('#close').click()");
  assert.ok((await actors()).length>10);
  await press('KeyC');await wait(async()=>await value('view')==='first');
  await press('KeyC');await wait(async()=>await value('view')==='follow');
  await press('KeyE');await wait(async()=>await value('visits')==='1');
  const initial=await value('camera');
  await key('keyDown','KeyW');await wait(async()=>await value('camera')!==initial);
  await key('keyUp','KeyW');await press('KeyR');
  await wait(async()=>await value('camera')===initial);
  await press('KeyH');
  assert.ok(await js("document.querySelector('#city').classList.contains('clean')"));
  await press('KeyH');
  await js(`const makeURL=URL.createObjectURL.bind(URL);
  URL.createObjectURL=blob=>{
    window.shot={mime:blob.type,bytes:blob.size};
    return makeURL(blob);
  };
  HTMLAnchorElement.prototype.click=function(){window.shot.file=this.download};true`);
  await press('KeyF');
  await wait(()=>js("window.shot?.mime==='image/png'&&window.shot.bytes>50000&&window.shot.file?.endsWith('.png')"));
  // All of the map's driving starts must be reachable and collision free.
  const lanes=await js(`(async()=>{
    const {inspectDistrict}=await import('/city.js');
    const {DistrictPhysics}=await import('/driving.js');
    const {features,fixtures,points,benches}=inspectDistrict();
    const physics=new DistrictPhysics(features,[...fixtures,...benches]);
    const {Network}=await import('/navigation.js');
    const roads=new Network(features),paths=new Network(features,true);
    physics.mainRoads=roads.mainRoads();
    for(const p of points)for(const q of points){
      if(!paths.route(p,q,true)||!roads.route(physics.lane(p.x,p.z,p.yaw),q,true))throw Error('Missing route '+p.name+' to '+q.name);
    }
    return points.map(p=>{
      const v=physics.lane(p.x,p.z,p.yaw);
      return v && !physics.hit(v.x,v.z,v.yaw) ? v : null;
    });
  })()`);
  assert.ok(lanes.length===8 && lanes.every(Boolean));
  await press('KeyV');await wait(async()=>await value('mode')==='drive');
  await wait(async()=>await value('speed')==='0.000');
  const start=await value('camera');
  await key('keyDown','KeyW');await wait(async()=>Number(await value('speed'))>2);
  await key('keyDown','KeyD');
  await wait(async()=> (await value('camera')).split(',')[3]!==start.split(',')[3]);
  await key('keyUp','KeyD');await key('keyUp','KeyW');
  await key('keyDown','Space');await wait(async()=>Number(await value('speed'))===0);
  await key('keyUp','Space');
  await key('keyDown','KeyS');await wait(async()=>Number(await value('speed'))<0);
  await key('keyUp','KeyS');await press('KeyC');
  await wait(async()=>await value('chase')==='far');
  await press('KeyR');await wait(async()=>await value('camera')===start);
  await capture('coupe');
  assert.equal(await js("document.querySelector('#world').getContext('webgl').getError()"),0);
  await press('KeyV');assert.equal(await value('mode'),'street');
  assert.ok(await value('parked'));
  await press('KeyE');await wait(async()=>await value('mode')==='drive');
  await wait(async()=>await value('camera')===start);
  await press('KeyV');
  await key('keyDown','ShiftLeft');await key('keyDown','KeyW');
  await wait(async()=>await value('gait')==='run');
  await key('keyUp','KeyW');await key('keyUp','ShiftLeft');
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:5});
  const phone=async(width,height)=>{
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:true});
    await sleep(250);
    assert.ok(await js(`[...document.querySelectorAll('button')].every(b=>{
      const r=b.getBoundingClientRect();return !r.width || (r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight);
    })`));
  };
  await phone(390,844);
  await send('Page.navigate',{url:baku+'?touch'});
  await wait(()=>js("location.search==='?touch' && document.querySelector('#city')?.dataset.state==='ready'"));
  assert.ok((await actors()).length<=38);
  await tap('route');await wait(()=>js("document.getElementById('plan').open"));
  await tap('byCar');await tap('startRoute');await wait(async()=>await value('mode')==='drive');
  await tap('cancelRoute');await tap('street');
  await tap('next');assert.equal(await js("document.querySelector('#name').textContent"),'Nizami küçəsi');await capture("city-phone");
  const switchTo=async mode=>{await tap(mode);await wait(async()=>await value('mode')===mode)};
  await switchTo('aerial');
  const before=await value('camera');
  await touch('touchStart',{x:96,y:460});await touch('touchMove',{x:96,y:390});
  await wait(async()=>await value('camera')!==before);await touch('touchEnd');
  await switchTo('map');
  await phone(844,390);await switchTo('street');
  await switchTo('drive');
  const pad=async k=>js(`(()=>{const b=document.querySelector('[data-key="Arrow'+${JSON.stringify(k)}+'"]');
    const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  const up=await pad('Up'),right=await pad('Right');
  await touch('touchStart',{...up,id:0},{...right,id:1});
  await wait(async()=>Number(await value('speed'))>1);
  assert.equal(await js("document.querySelectorAll('#pedals .held').length"),2);
  await touch('touchEnd');
  await wait(()=>js("!document.querySelector('#pedals .held')"));
  await tap('respawn');await wait(async()=>Number(await value('speed'))===0);
  await tap('chase');await wait(async()=>await value('chase')==='far');
  await phone(568,320);await phone(320,568);
  await switchTo('street');
  await phone(568,320);await phone(320,568);
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  console.log('Bakı driving, steering, braking, reverse, photos, road clearance, touch, map and rotation passed.');
};
