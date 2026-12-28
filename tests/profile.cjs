const path = require("node:path"),fs=require("node:fs"),cp=require("node:child_process"),assert=require("node:assert/strict");
const cli = path.resolve(process.argv[2] || "target/release/WebRealm" + (process.platform==="win32"?".exe":""));
const chrome = process.env.WEBREALM_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = path.resolve("target/webrealm-test-"+process.pid);
const spawn = (name, args) => cp.spawn(name,args,{windowsHide:true,stdio:["ignore","pipe","pipe"]});
const browser=spawn(chrome,["--headless=new","--no-first-run","--no-default-browser-check","--disable-sync","--disable-background-networking","--disable-extensions","--disable-component-update","--use-angle=swiftshader","--enable-unsafe-swiftshader","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"]);
const game=spawn(cli,process.env.WR_PROJECT?["dev",process.env.WR_PROJECT,"--port","0"]:["demo","--template","baku","--port","0"]);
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
  for(let j=0;j<120;j++){
    if(await test())return;
    await sleep(100);
  }
  throw new Error("Timed out: "+test+" "+JSON.stringify(errors));
};
const stop=()=>{game.kill();browser.kill()};
const timeout=setTimeout(()=>{stop();process.exit(2)},210000);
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

  // Record elapsed load, JS heap, visible triangles and frame intervals on the same trip.
  const profiles=process.env.WR_PROFILES?.split(',')||['desktop','android','ios'];
  for(const name of profiles){
    const [width,height]=name==='desktop'?[1280,720]:name==='android'?[412,915]:[390,844];
    const mobile=name!=='desktop';
    await send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:5});
    await send('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:mobile?2:1});
    const frames=Number(process.env.WR_FRAMES||60);
    const start=Date.now();
    await send('Page.navigate',{url:app+'?'+name});
    await wait(()=>js("location.search==='?"+name+"'&&document.querySelector('#city')?.dataset.state==='ready'"));
    const ready=Date.now()-start;
    await js("document.getElementById('drive').click()");
    await send('HeapProfiler.collectGarbage');
    const before=await send('Runtime.getHeapUsage');
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'w',code:'KeyW'});
    const stats=await js(`new Promise(resolve=>{
      const times=[]; let last;
      function frame(t){
        if(last)times.push(t-last);
        last=t;
        if(times.length<`+frames+`){requestAnimationFrame(frame);return}
        times.sort((a,b)=>a-b);
        const {triangles,travel,quality,vertices}=document.querySelector('#city').dataset;
        resolve({triangles:Number(triangles),submitted:Number(vertices||triangles),quality,travel,
          median:times[Math.floor(times.length*.5)],p95:times[Math.floor(times.length*.95)]});
      }
      requestAnimationFrame(frame)
    })`);
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW'});
    await send('HeapProfiler.collectGarbage');
    const after=await send('Runtime.getHeapUsage');
    const memory=h=>Math.round((h.usedSize+(h.backingStorageSize||0))/1048576);
    console.log(JSON.stringify({name,ready,frames,...stats,heapMiB:memory(before),endMiB:memory(after)}));
  }
  assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  clearTimeout(timeout);game.kill();
  if(ws&&ws.readyState===1)ws.send(JSON.stringify({id:99,method:'Browser.close'}));else browser.kill();
});
