const path = require("node:path"),fs=require("node:fs"),cp=require("node:child_process"),assert=require("node:assert/strict");
const cli = path.resolve(process.argv[2] || "target/release/WebRealm" + (process.platform==="win32"?".exe":""));
const chrome = process.env.WEBREALM_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = path.resolve("target/webrealm-test-"+process.pid);
const spawn = (name, args) => cp.spawn(name,args,{windowsHide:true,stdio:["ignore","pipe","pipe"]});
const browser=spawn(chrome,["--headless=new","--no-first-run","--no-default-browser-check","--disable-sync","--disable-background-networking","--disable-extensions","--disable-component-update","--use-angle=swiftshader","--enable-unsafe-swiftshader","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"]);
const game=spawn(cli,["dev","examples/sunwake","--port","0"]);
const hello=spawn(cli,["dev","examples/hello","--port","0"]);
const url=child=>new Promise((resolve,reject)=>{
  child.stdout.once("data",data=>resolve(String(data).match(/http\S+/)[0]));
  child.stderr.on("data",d=>console.error(String(d)));
  child.once("exit",()=>reject(new Error("Server stopped")));
});
const urls=Promise.all([url(game),url(hello)]);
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
const capture=async name=>fs.writeFileSync("target/"+name+".png",Buffer.from((await send("Page.captureScreenshot",{format:"png"})).data,"base64"));
const size=async(width,height)=>{
  await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
  await sleep(300);
  assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"));
};
const stop=()=>{game.kill();hello.kill();browser.kill()};
const timeout=setTimeout(()=>{stop();process.exit(2)},75000);
(async()=>{
  const info=path.join(profile,"DevToolsActivePort");
  const [app,site]=await urls;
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
  await send('Page.navigate',{url:app});
  await wait(()=>js("document.querySelector('#stage')?.dataset.state==='ready'"));
  await size(1366,850);
  console.log("WebGL available",await js("!document.querySelector('#perspective').disabled"));
  await capture("sunwake");
  await size(390,844); await capture("phone");
  await size(1152,780);
  await js("document.querySelector('#flat').click()");
  await sleep(200);await capture("canvas");
  assert.equal(await js("document.querySelector('#world').hidden"),true);
  await js("document.querySelector('#play').click()");
  const key=(type,code)=>send('Input.dispatchKeyEvent',{type,code,key:code});
  await key("keyDown","ArrowRight");await sleep(185);await key("keyUp","ArrowRight");
  await sleep(500);
  await js("document.querySelector('#pause').click()");
  const paused=await js("document.querySelector('#meters').textContent");
  assert.ok(Number(paused)>0);
  await js("document.querySelector('#perspective').click()");
  await sleep(200);
  assert.equal(await js("document.querySelector('#meters').textContent"),paused);
  await js("document.querySelector('#play').click()");
  await wait(()=>js("document.querySelector('#stage').dataset.state==='running'"));
  await sleep(400);
  assert.ok(await js("Number(document.querySelector('#meters').textContent)>"+Number(paused)));
  // Advance a fresh run with controlled frame times. All physics, collisions
  // and score requests still use the same application code as a regular game.
  const clock=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    let queued, stamp;
    window.requestAnimationFrame=fn=>{queued=fn;return 1;};
    window.advanceFrames=n=>{
      stamp??=performance.now();
      while(n-->0){stamp+=100;queued(stamp);}
    };
  `});
  await send('Page.navigate',{url:app+'?test'});
  await wait(()=>js("typeof advanceFrames==='function' && document.querySelector('#stage')?.dataset.state==='ready'"));
  await js("document.querySelector('#flat').click();document.querySelector('#play').click();advanceFrames(170)");
  await wait(()=>js("document.querySelector('#stage').dataset.state==='ended'"));
  assert.equal(await js("document.querySelector('#title').textContent"),'Hull breached');
  assert.ok(await js("Number(document.querySelector('#best').textContent.replace(',',''))>0"));
  await js("document.querySelector('#play').click();advanceFrames(1)");
  assert.equal(await js("document.querySelectorAll('#hull i.lost').length"),0);
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:clock.identifier});
  await send('Page.navigate',{url:site});
  await wait(()=>js("document.querySelector('output')?.value==='Hello, Bakı!'"));
  await capture("greeting");
  assert.deepEqual(errors,[]);
  console.log("Course, two views, controls, pause, resume, game over, scoring, retry, HTML and AICode API passed.");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  clearTimeout(timeout);game.kill();hello.kill();
  if(ws&&ws.readyState===1)ws.send(JSON.stringify({id:99,method:'Browser.close'}));else browser.kill();
});
