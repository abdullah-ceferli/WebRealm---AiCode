const assert=require('node:assert/strict'),fs=require('node:fs');

module.exports=async({world,js,send,size,wait,capture,key,sleep,touch,tap})=>{
  const flying=()=>wait(()=>js("document.querySelector('#flight')?.dataset.state==='flying'"));
  const stats=()=>js("document.querySelector('#stats').textContent");
  await size(1366,850);
  await send('Page.navigate',{url:world});await flying();
  assert.ok(await js("!document.querySelector('#land').hidden && document.querySelector('#title').textContent==='Aster Ridge'"));
  assert.equal(await js("document.querySelector('#tiles span').textContent"),'49 tiles');
  await capture('ridge');
  fs.writeFileSync("target/ridge.webp",Buffer.from((await send("Page.captureScreenshot",{format:"webp",quality:92})).data,"base64"));
  await js("document.querySelector('#tiles').click()");
  await wait(async()=>/9 \/ 16 \/ 24/.test(await stats()));
  await key("keyDown","KeyW");
  await wait(()=>js("document.querySelector('#objective b').textContent==='East bluff'"));
  await key("keyUp","KeyW");
  await wait(async()=>/Unloaded\s+[1-9]/.test(await stats()));
  console.log("Desktop gate reached:",await stats());
  await key('keyDown','KeyP');await key('keyUp','KeyP');
  assert.equal(await js("document.querySelector('#flight').dataset.state"),'paused');
  await js("document.querySelector('#resume').click();document.querySelector('#reset').click()");
  await flying();
  assert.equal(await js("document.querySelector('#objective b').textContent"),'Pine pass');

  // Traverse a separate real terrain instance in both directions, then move
  // rapidly through disjoint sets of tiles while requests are still in flight.
  const cache=await js(`(async()=>{
    const {Terrain}=await import('/terrain.js');
    const cfg=await (await fetch('/scene.json')).json();
    const t=new Terrain(cfg);
    const settle=async()=>{
      for(let i=0;i<300 && t.active;i++)await new Promise(ok=>setTimeout(ok,10));
      t.prepare(100);
      const s=t.stats();
      if(s.ready!==s.total || s.errors || s.total>49 || t.active)throw new Error(JSON.stringify(s));
      return s;
    };
    t.focus(-544,-32);const first=await settle();
    const height=t.height(-544,-32);
    let peak=0;
    for(let i=-7;i<=9;i++){
      t.focus(64*i,-32);const s=await settle();peak=Math.max(peak,s.bytes);
    }
    for(const x of [-900,640,-544])t.focus(x,-32);
    const end=await settle();
    const same=height===t.height(-544,-32) && first.bytes===end.bytes;
    t.focus(-1023,-1023);const edge=await settle();
    return {peak,evicted:end.evicted,bytes:end.bytes,edge:edge.total,same};
  })()`);
  assert.ok(cache.same && cache.evicted>150 && cache.peak<6*1024*1024 && cache.edge===16,JSON.stringify(cache));
  console.log("Streaming checks",cache);

  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:5});
  const phone=async(width,height)=>{
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:true});
    await sleep(250);
    assert.ok(await js(`[...document.querySelectorAll('button:not([hidden])')].every(b=>{
      const r=b.getBoundingClientRect();return !r.width || (r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&r.height>=44);
    })`));
  };
  await phone(320,568);await phone(390,844);
  await send("Page.navigate",{url:world+"?phone"});
  await wait(()=>js("location.search==='?phone' && document.querySelector('#flight')?.dataset.state==='flying'"));
  assert.equal(await js("document.querySelector('#tiles span').textContent"),'25 tiles');
  await capture("ridge-phone");
  await tap('camera');
  assert.equal(await js("document.querySelector('#camera span').textContent"),'High');
  await tap('camera');await tap('tiles');
  await touch('touchStart',{x:195,y:560});await sleep(130);
  await touch('touchMove',{x:195,y:470});
  await wait(()=>js("Number(document.querySelector('#speed').textContent)>50"));
  await wait(async()=>/Unloaded\s+[1-9]/.test(await stats()));
  console.log('Touch flight',await stats());
  await touch('touchEnd');await tap('pause');await phone(844,390);
  assert.equal(await js("document.querySelector('#flight').dataset.state"),'paused');
  await tap('resume');await flying();
  await tap('reset');await flying();
  await phone(568,320);await capture("ridge-landscape");
  const fallback=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    const orig=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(k,...args){
      return k==='webgl'?null:orig.call(this,k,...args);
    };
  `});
  await send('Page.navigate',{url:world+'?map'});
  await wait(()=>js("location.search==='?map' && document.querySelector('#flight')?.dataset.state==='flying'"));
  assert.ok(await js("document.querySelector('#camera').disabled && document.querySelector('#land').hidden"));
  await capture('ridge-map');
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:fallback.identifier});
  await send("Emulation.setTouchEmulationEnabled",{enabled:false});
  console.log("World flight, streaming, memory bounds, phone rotation and map fallback passed.");
};
