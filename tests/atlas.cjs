const path = require("node:path"),fs=require("node:fs"),cp=require("node:child_process"),assert=require("node:assert/strict");
const cli = path.resolve(process.argv[3] || "target/release/WebRealm" + (process.platform==="win32"?".exe":""));
const chrome = process.env.WEBREALM_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = path.resolve("target/webrealm-test-"+process.pid);
const spawn = (name, args) => cp.spawn(name,args,{windowsHide:true,stdio:["ignore","pipe","pipe"]});
const browser=spawn(chrome,["--headless=new","--no-first-run","--no-default-browser-check","--disable-sync","--disable-background-networking","--disable-extensions","--disable-component-update","--use-angle=swiftshader","--enable-unsafe-swiftshader","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"]);
const game=spawn(cli,["dev",path.resolve(process.argv[2] || "../Baku"),"--port","0"]);
const url=child=>new Promise((resolve,reject)=>{
  child.stdout.once("data",data=>resolve(String(data).match(/http\S+/)[0]));
  child.stderr.on("data",d=>console.error(String(d)));
  child.once("exit",()=>reject(new Error("Server stopped")));
});
const address=url(game);
let ws,n=0,queue=new Map(),sid,errors=[];
const send=(method,params={},sessionId=sid)=>new Promise((resolve,reject)=>{
  let id=++n;
  queue.set(id,m=>m.error?reject(new Error(JSON.stringify(m.error))):resolve(m.result));
  ws.send(JSON.stringify({id,method,params,sessionId}));
});
const js=async expression=>{
  const answer=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
  if(answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description || "JS error");
  return answer.result.value;
};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async test=>{
  for(let j=0;j<500;j++){
    if(await test())return;
    await sleep(100);
  }
  throw new Error("Timed out: "+test+" "+JSON.stringify(errors));
};
const size=async(width,height)=>{
  await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
  await sleep(300);
  assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"));
};
const stop=()=>{game.kill();browser.kill()};
const timeout=setTimeout(()=>{stop();process.exit(2)},260000);
(async()=>{
  const info=path.join(profile,"DevToolsActivePort");
  const app=await address;
  await wait(()=>fs.existsSync(info));
  const [port,route]=fs.readFileSync(info,'utf8').trim().split(/\r?\n/);
  ws=new WebSocket('ws://127.0.0.1:'+port+route);
  await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j});
  ws.onmessage=e=>{
    const msg=JSON.parse(e.data);
    if(queue.has(msg.id)){queue.get(msg.id)(msg);queue.delete(msg.id)}
    if(msg.method==="Runtime.exceptionThrown" || (msg.method==="Runtime.consoleAPICalled"&&msg.params.type==="error")){
      errors.push(msg.params);console.error(JSON.stringify(msg.params).slice(0,500));
    }
  };
  const {targetId}=await send('Target.createTarget',{url:'about:blank'});
  sid=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId;
  await send('Runtime.enable');await send('Page.enable');


  await size(1600,900);await send('Page.navigate',{url:app});
  await wait(()=>js("document.querySelector('#city')?.dataset.state==='ready'"));

  const shot=async(name,wide=1600,tall=900)=>{
    await sleep(350);
    const buffer=await send("Page.captureScreenshot",{format:"webp",quality:94,clip:{x:0,y:0,width:wide,height:tall,scale:1}});
    fs.writeFileSync('target/'+name+'.webp',Buffer.from(buffer.data,'base64'));
  };
  const key=(type,code)=>send('Input.dispatchKeyEvent',{type,code,key:code});
  const press=async code=>{await key('keyDown',code);await key('keyUp',code)};
  assert.equal(await js("document.querySelector('#city').dataset.mode"),'drive');
  const state=()=>js("({...document.querySelector('#city').dataset,name:document.querySelector('#name').textContent})");
  const click=id=>js(`document.querySelector('#`+id+`').click()`);
  await shot('city10');
  await click('map');await shot('map10');await click('zoomMap');await shot('all10');
  await click('drive');
  await press('KeyN');
  await wait(()=>js("document.querySelector('#plan').open"));
  await js("document.querySelector('#places button:nth-child(20)').click()");
  await shot('plan10');
  console.log('route',await js("document.querySelector('#summary').textContent"));
  await click('startRoute');
  await wait(async()=>(await state()).route==='20');
  await shot('gps10');await click('cancelRoute');
  const jump=async i=>{
    await click('map');
    await js(`(()=>{const select=document.querySelector('#jump');select.value='`+i+`';select.dispatchEvent(new Event('change'))})()`);
    await wait(async()=>{const s=await state();return s.mode==='street'&&s.streaming!=='true'&&s.name!=='Bakı'});
    await sleep(300);
    const s=await state();
    assert.equal(s.cells,'9');
    assert.equal(s.distant,'16');
    console.log(i,s.name,s.cell,s.triangles,s.geometry,s.evictions);
    assert.equal(await js("document.querySelector('#world').getContext('webgl').getError()"),0);
  };
  for(const i of [8,9,10,11,12,13,14,15,16,17,18,19,0]){
    await jump(i);
    await click('drive');
    await wait(async()=>(await state()).mode==='drive');
    if([9,14,19].includes(i))await shot('area-'+i);
    if(i===14){await click('aerial');await shot('sky10');await click('drive')}
  }
  assert.ok(Number((await state()).evictions)>=27);
  await click('aerial');
  const begin=await state();
  await key('keyDown','ShiftLeft');await key('keyDown','KeyW');
  await wait(async()=>{const s=await state();return s.cell!==begin.cell && s.streaming==='false'});
  await key('keyUp','KeyW');await key('keyUp','ShiftLeft');
  const moved=await state();
  assert.equal(Number(moved.evictions)-Number(begin.evictions),3);
  console.log('Continuous movement',begin.cell,'to',moved.cell, 'evicted 3');
  await shot('flight10');
  await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await send('Page.navigate',{url:app+'?phone'});
  await wait(()=>js("location.search==='?phone'&&document.querySelector('#city')?.dataset.state==='ready'"));
  assert.equal((await state()).touch,'true');
  assert.equal((await state()).cells,'9');
  await shot('phone10',390,844);
  await click('map');await shot('phoneMap10',390,844);
  await send('Emulation.setDeviceMetricsOverride',{width:568,height:320,deviceScaleFactor:1,mobile:true});
  await shot('wideMap10',568,320);
  await click('drive');await shot('wideDrive10',568,320);
  assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  clearTimeout(timeout);game.kill();
  if(ws&&ws.readyState===1)ws.send(JSON.stringify({id:99,method:'Browser.close'}));else browser.kill();
});
