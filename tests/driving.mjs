import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {Car,DistrictPhysics} from '../engine/driving.js';

const empty=()=>new DistrictPhysics([],[]);
const rectangle=(minX,minZ,maxX,maxZ,kind=1)=>({
  kind,minX,minZ,maxX,maxZ,
  paths:[[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]]]
});
const simulate=(car,seconds,turn=0,gas=1,brake=false,hz=60,road=true)=>{
  for(let i=0;i<seconds*hz;i++)car.update(1/hz,turn,gas,brake,road);
};

test('fixed-step motion is independent of the render frequency',()=>{
  const run=hz=>{
    const car=new Car(empty());
    simulate(car,2,.5,1,false,hz);
    simulate(car,1,0,0,false,hz);
    return [car.x,car.z,car.yaw,car.speed];
  };
  const values=run(60);
  assert.deepEqual(values,run(20));
  assert.deepEqual(values,run(144));
  assert.ok(values[0]>0 && values[1]>0 && values[2]>0);
});

test('speed cap, rolling resistance, service brake, reverse and stopping',()=>{
  const car=new Car(empty(),{limit:72});
  simulate(car,8);assert.equal(car.speed,20);
  simulate(car,1,0,0);assert.ok(car.speed<20);
  simulate(car,2,0,-1);assert.ok(car.speed<0);
  simulate(car,4,0,-1);assert.equal(car.speed,-8);
  simulate(car,1,0,0,true);assert.equal(car.speed,0);
  simulate(car,2,0,1,false,60,false);assert.ok(car.speed<=7);
  simulate(car,1,0,1,true);assert.equal(car.speed,0);
});

test('body edges, thin walls, courtyards, water, props and the district boundary',()=>{
  const block=rectangle(-12,-12,12,12);
  block.paths.push(rectangle(-4,-4,4,4).paths[0]);
  const physics=new DistrictPhysics([block,rectangle(18,-9,18.05,9),rectangle(-2,20,2,22,6)],
    [{x:35,z:20,h:5},{x:45,z:25,h:0},{x:-19,z:5,radius:.46,label:'Bench'}]);
  assert.equal(physics.hit(0,0),'');
  assert.equal(physics.hit(0,2),'Building');
  assert.equal(physics.hit(8,8),'Building');
  assert.equal(physics.hit(16,0),'');
  assert.equal(physics.hit(16,0,Math.PI/2),'Building');
  assert.equal(physics.hit(0,18),'Waterfront');
  assert.equal(physics.hit(35,18),'Tree');
  assert.equal(physics.hit(45,23),'Lamp');
  assert.equal(physics.hit(-19,5),'Bench');
  assert.equal(physics.hit(-499,0),'District edge');
});

test('fast car cannot tunnel through a thin wall and can back out',()=>{
  const physics=new DistrictPhysics([rectangle(-3,6,3,6.02)],[]);
  const car=new Car(physics,{limit:200});
  car.speed=55;
  assert.equal(car.update(.12,0,1,false,true),'Building');
  assert.ok(car.z<3.74 && car.z>3);
  assert.equal(car.speed,0);
  const stop=car.z;
  assert.ok(Math.abs(3.73-stop)<.001);
  simulate(car,1,0,1);assert.equal(car.z,stop);assert.equal(car.speed,0);
  simulate(car,1,0,-1);assert.ok(car.z<stop);
  assert.equal(physics.hit(car.x,car.z,car.yaw),'');
});

test('road spawn avoids blocked lanes and the camera retracts before a wall',()=>{
  const road={kind:2,paths:[[[0,-50],[0,50]]],size:7,count:2,name:'Road'};
  const physics=new DistrictPhysics([road,rectangle(-9,-6,9,-4)], [{x:1.75,z:0,h:1}]);
  const lane=physics.lane(1,0,0);
  assert.equal(lane.x,-1.75);
  assert.equal(physics.hit(lane.x,lane.z,lane.yaw),'');
  assert.equal(new DistrictPhysics([{...road,kind:4}],[]).lane(0,0,0),null);
  const car=new Car(physics),cam={};
  car.reset(lane);car.chase(cam);
  assert.ok(cam.z>-4 && cam.y>3);
});
