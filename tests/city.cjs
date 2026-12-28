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
  await tap('next');assert.equal(await js("document.querySelector('#name').textContent"),'Nizami küçəsi');await capture("city-phone");
  const switchTo=async mode=>{await tap(mode);await wait(async()=>await value('mode')===mode)};
  await switchTo('aerial');
  const before=await value('camera');
  await touch('touchStart',{x:96,y:460});await touch('touchMove',{x:96,y:390});
  await wait(async()=>await value('camera')!==before);await touch('touchEnd');
  await switchTo('map');
  await phone(844,390);await switchTo('street');
  await phone(568,320);await phone(320,568);
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  console.log('Bakı desktop, photos, road clearance, touch, map and rotation passed.');
};
