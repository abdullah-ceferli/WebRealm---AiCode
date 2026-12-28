import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {DistrictPhysics,Car} from '../engine/driving.js';
import {Network,directions} from '../engine/navigation.js';
import {Traffic,overlaps,targetSpeed} from '../engine/traffic.js';
import {Walker,dismount,touchesCar} from '../engine/foot.js';
import {approach} from '../engine/room.js';

const way=(path,kind=2,flags=0)=>({paths:[path],kind,flags,count:2,size:kind<4?7:2,name:''});
const pt=(x,z)=>({x,z});
const body={x:0,z:0,w:1,l:2.2,yaw:0,speed:9,cruise:12,walk:false};

test('partial edges, shortest turns and one-way streets',()=>{
  const route=new Network([way([[0,0],[0,20],[20,20]]),way([[0,0],[25,-25],[20,20]])])
    .route(pt(2,4),pt(17,21));
  assert.equal(route.metres,33);
  assert.equal(route.startGap,2);
  assert.equal(route.endGap,1);
  assert.equal(directions(route,0).text,'Right');
  assert.equal(directions(route,Math.PI).text,'Turn around');
  for(const flag of [8,16]){
    const n=new Network([way([[0,0],[0,25]],2,flag)]);
    const p=pt(0,4),q=pt(0,8);
    assert.equal(n.route(flag===8?p:q,flag===8?q:p).metres,4);
    assert.equal(n.route(flag===8?q:p,flag===8?p:q),null);
  }
});

test('unconnected ways, nearest access and marked pedestrian crossings',()=>{
  const a=pt(0,4),b=pt(5,10);
  const net=new Network([way([[0,0],[0,20]]),way([[-15,10],[15,10]])]);
  assert.equal(net.route(a,b),null);
  assert.equal(net.route(a,b,true).endGap,5);
  assert.equal(net.route(a,pt(390,2),true),null);
  const walk=new Network([way([[0,0],[0,10]],4),way([[0,10],[6,10]],8)],true);
  assert.equal(walk.route(a,b).metres,11);
  assert.equal(new Network([]).route(a,b,true),null);
});

test('drivers yield to crossing walkers and stop for the player',()=>{
  const crossing={...body,x:-1.9,z:4,walk:true,w:.29,l:.29,speed:1.5,yaw:Math.PI/2};
  assert.equal(targetSpeed(body,[crossing]),0);
  assert.equal(targetSpeed(body,[{...body,z:5,speed:0}]),0);
  assert.equal(targetSpeed(body,[{...body,z:4,x:4}]),12);
  assert.ok(overlaps({...body,yaw:Math.PI/2},{...body,x:3}));
  const physics=new DistrictPhysics([],[]),car=new Car(physics);
  const t=new Traffic(new Network([]),new Network([],true),physics);
  t.actors=[{...crossing,x:0,z:10}];
  physics.movingHit=(...args)=>t.movingHit(...args);
  for(let i=0;i<180;i++)car.update(1/60,0,1,false,true);
  assert.equal(car.speed,0);assert.ok(car.z>7&&car.z<7.5);
  t.actors=[];car.update(.1,0,1,false,true);assert.ok(car.speed>0);
});

test('seeded traffic follows paths without overlaps and respects phone caps',()=>{
  const ways=[way([[0,-260],[0,260]]),way([[-8,-260],[-8,260]],4)];
  const physics=new DistrictPhysics(ways,[]);
  const make=compact=>new Traffic(new Network(ways),new Network(ways,true),physics,{cars:24,walkers:40,seed:606},compact);
  const a=make(false),b=make(false),p={...body,speed:0};
  assert.deepEqual(make(true).limits,[14,24]);
  a.populate(p);b.populate(p);
  const snapshot=pop=>pop.actors.map(q=>[q.x,q.z,q.yaw,q.walk]);
  assert.deepEqual(snapshot(a),snapshot(b));
  for(let i=0;i<300;i++){
    a.update(1/30,p);
    for(const [j,q] of a.actors.entries()){
      assert.ok(!overlaps(q,p));
      for(let k=j+1;k<a.actors.length;k++)assert.ok(!overlaps(q,a.actors[k]));
    }
  }
  assert.ok(a.actors.some(q=>q.walk && q.travel>5));
  assert.ok(a.actors.some(q=>!q.walk && q.travel>20));
  a.enabled=false;a.populate(p);a.update(1,p);assert.equal(a.actors.length,0);
});

test('door clearance, parked collision, greetings and check-ins',()=>{
  assert.equal(dismount(body,()=>false),null);
  const p=dismount(body,x=>x>0);
  assert.ok(p.x>0&&!touchesCar(body,p.x,p.z));
  assert.ok(touchesCar(body,0,1));
  const w=new Walker({paint:'#ffa500',run:6});
  w.reset(p);assert.equal(w.action(body,[],[]).car,body);
  w.advance({x:2,z:4},.5);assert.ok(w.travel>=4);
  const pin=pt(2,4),npc={...pin,walk:true};
  assert.equal(w.action(null,[npc],[pin]).person,npc);
  assert.equal(w.action(null,[],[pin]).stop,pin);
  w.visits.add(pin);assert.equal(w.action(null,[],[pin]).label,'Wave');
});

test('peer interpolation wraps at the seam and snaps on teleports',()=>{
  const p={...body,mode:'drive',travel:0,yaw:3.13},q={...p,x:5,yaw:-3.13};
  approach(p,q,.05);
  assert.ok(p.x>0 && p.x<5 && Math.abs(p.yaw)>3);
  approach(p,{...q,x:100},.05);
  assert.equal(p.x,100);
});
