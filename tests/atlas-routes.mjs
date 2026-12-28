import fs from 'node:fs';
import assert from 'node:assert/strict';
import {CityGraph} from '../engine/graph.js';
const file=fs.readFileSync(process.argv[2]);
const base=8+file.readUInt32LE(4);
const {graph:[off,size],city}=JSON.parse(file.subarray(8,base));
const spawn={name:'Start',x:202,z:-300};
const graph=new CityGraph(file.buffer.slice(file.byteOffset+base+off,file.byteOffset+base+off+size),spawn);
const pins=[spawn,...city.districts];
for(const walk of [false,true]){
  let ok=0,gap=0;
  for(const b of pins)for(const a of pins){
    if(a===b)continue;
    const r=graph.route(a,b,walk);
    if(!r){console.warn('No link',a.name,b.name);continue}
    assert.ok(Number.isFinite(r.metres)&&r.metres>0&&r.points.length>1);
    ok++;
    gap=Math.max(gap,r.startGap,r.endGap);
  }
  console.log(walk?'Foot':'Drive',ok,'of',pins.length*(pins.length-1),'max gap (m)',gap);
  assert.equal(ok,pins.length*(pins.length-1));
}
