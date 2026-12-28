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
const ridge=spawn(cli,["demo","--template","world","--port","0"]);
const district=spawn(cli,["demo","--template","baku","--port","0"]);
const urls=Promise.all([url(game),url(hello),url(ridge),url(district)]);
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
const stop=()=>{game.kill();hello.kill();ridge.kill();district.kill();browser.kill()};
const timeout=setTimeout(()=>{stop();process.exit(2)},210000);
(async()=>{
  const info=path.join(profile,"DevToolsActivePort");
  const [app,site,world,baku]=await urls;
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
  assert.ok(await js("!document.querySelector('#perspective').disabled"),"3D renderer failed to start");
  await capture("sunwake");
  fs.writeFileSync("target/sunwake.webp",Buffer.from((await send("Page.captureScreenshot",{format:"webp",quality:91})).data,"base64"));
  const pixels=await js(`(async()=>{
    const {Mesh,Camera}=await import('/webrealm.js');
    const m=new Mesh(document.createElement('canvas')), gl=m.gl;
    const source=document.createElement('canvas');
    source.width=source.height=4;
    const ctx=source.getContext('2d');
    ctx.fillStyle='#00ff00';ctx.fillRect(0,0,4,4);
    const map=m.texture(source,{repeat:true});
    const cam=new Camera({x:4,y:2,z:0}).lookAt(0,1,4);
    m.resize(96,96,1);
    const render=(lit,cast)=>{
      m.begin(cam,{direction:[-1,1,0],strength:0,ambient:.4,shadow:{opacity:.5}});
      m.material({map,lit,cast});
      m.box(0,1,4,1,1,1,0xffffff);m.end();
      const p=new Uint8Array(96*96*4);
      gl.readPixels(0,0,96,96,gl.RGBA,gl.UNSIGNED_BYTE,p);
      return [p[(48*96+48)*4+1],p.filter((v,i)=>i%4===3&&v>115&&v<140).length];
    };
    const base=render(false,false),lit=render(true,true);
    m.release(map);
    let invalid=false;
    try{m.material({map})}catch{invalid=true}
    return {base,lit,invalid,error:gl.getError()};
  })()`);
  assert.equal(pixels.base[0],255);
  assert.ok(Math.abs(pixels.lit[0]-102)<=1 && pixels.lit[1]>pixels.base[1],JSON.stringify(pixels));
  assert.equal(pixels.error,0);assert.equal(pixels.invalid,true);
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:5});
  const mobile=async(width,height)=>{
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:2,mobile:true});
    await sleep(300);
    const fit=await js(`document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('button:not([hidden]),#stage')].every(b=>{
        const r=b.getBoundingClientRect();
        return !r.width || (r.top>=0 && r.left>=0 && r.bottom<=innerHeight+1 &&
          r.right<=innerWidth+1 && r.height>=44 && r.width>=44);
      })`);
    assert.ok(fit,'Controls out of bounds at '+width+'x'+height);
  };
  const touch=(type,...touchPoints)=>send('Input.dispatchTouchEvent',{type,touchPoints});
  const tap=async id=>{
    const point=await js(`(()=>{const r=document.getElementById('`+id+`').getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await touch('touchStart',point);
    await touch('touchEnd');await sleep(150);
  };
  await mobile(320,568);await mobile(390,844);await capture("phone");
  await tap("camera");
  assert.equal(await js("document.querySelector('#camera span').textContent"),'High');
  await capture("high");
  await tap("camera");await tap("flat");await tap("play");
  await wait(()=>js("document.querySelector('#stage').dataset.state==='running'"));
  // Find the white wings of the 2D racer to check that a real drag steers the craft.
  const position=()=>js(`(()=>{
    const c=document.querySelector('#water'),y=Math.floor(c.height*.658);
    const p=c.getContext('2d').getImageData(0,y,c.width,1).data;
    let x=0,count=0;
    for(let i=0;i<p.length;i+=4)if(p[i]===255 && p[i+1]===244 && p[i+2]===221){x+=i/4;count++}
    return count ? x/count/c.width : 0;
  })()`);
  await touch('touchStart',{x:190,y:440});
  await touch('touchMove',{x:315,y:440});
  await wait(async()=>await position()>.62);
  await touch('touchEnd');await tap('pause');
  assert.equal(await js("document.querySelector('#stage').dataset.state"),'paused');
  const distance=await js("document.querySelector('#meters').textContent");
  await mobile(568,320);await capture('small-landscape');
  await mobile(844,390);await tap('perspective');await capture("landscape");
  assert.equal(await js("document.querySelector('#meters').textContent"),distance);
  await tap('play');
  await wait(()=>js("document.querySelector('#meters').textContent!=="+JSON.stringify(distance)));
  // Drivers can reclaim a background tab’s context. Verify the live fallback
  // and restoration of the existing run and texture resources.
  const canLose=await js(`Boolean(window.loss=document.querySelector('#world').getContext('webgl').getExtension('WEBGL_lose_context'))`);
  if(canLose){
    await js("window.loss.loseContext()");
    await wait(()=>js("document.querySelector('#perspective').disabled && document.querySelector('#world').hidden"));
    await js("window.loss.restoreContext()");
    await wait(()=>js("!document.querySelector('#perspective').disabled"));
    await tap('perspective');
    await wait(()=>js("!document.querySelector('#world').hidden"));
    assert.equal(await js("document.querySelector('#world').getContext('webgl').getError()"),0);
  }
  const noGL=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(kind,...args){
      return kind==='webgl'?null:get.call(this,kind,...args);
    };
  `});
  await send('Page.navigate',{url:app+'?fallback'});
  await wait(()=>js("location.search==='?fallback' && document.querySelector('#stage')?.dataset.state==='ready' && document.querySelector('#world').hidden"));
  assert.ok(await js("document.querySelector('#perspective').disabled && document.querySelector('#camera').disabled"));
  await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:noGL.identifier});
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  await send('Page.navigate',{url:app+'?desktop'});
  await wait(()=>js("location.search==='?desktop' && document.querySelector('#stage')?.dataset.state==='ready'"));
  console.log("Camera, texture, lighting, shadow pixels, phone layout, touch steering, rotation and Canvas fallback passed.");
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
  await size(320,568);
  await require('./world.cjs')({world,js,send,size,wait,capture,key,sleep,touch,tap});
  await require('./city.cjs')({baku,js,send,size,wait,capture,key,sleep,touch,tap});
  await size(1000,650);
  await send('Page.navigate',{url:baku+'?session'});
  await wait(()=>js("location.search==='?session' && document.querySelector('#city')?.dataset.state==='ready'"));
  await require('./room.cjs')({url:baku,send,js,wait,key,sleep,select:id=>{sid=id},first:sid});
  assert.deepEqual(errors,[]);
  console.log("Course, two views, controls, pause, resume, game over, scoring, retry, HTML and AICode API passed.");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  clearTimeout(timeout);game.kill();hello.kill();ridge.kill();district.kill();
  if(ws&&ws.readyState===1)ws.send(JSON.stringify({id:99,method:'Browser.close'}));else browser.kill();
});
