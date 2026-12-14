// Other people on the mountain: skiers and snowboarders carving S-turns down
// the pistes around you. They only live near the rider, respawn ahead when
// they finish or fall behind, and share two instanced meshes, so a busy
// slope costs two draw calls.
import * as T from './vendor/three.module.js';
import { phone } from './landscape.js';

export const LOCALS={count:phone?24:40,near:360,far:560,gap:30};
const jackets=[0xe8452c,0x1f6fff,0xf2b705,0x00a86b,0x7d3cff,0xff7a00,0xe83e8c,0x14213d,0x00b3b3,0xffffff];

// The piste network as segments with lengths, for spawning and following.
export function routes(world){
  return world.pistes.filter(p=>p.points.length>1 && p.width>=6).map(p=>{
    const marks=[0];
    for(let i=1;i<p.points.length;i++)
      marks.push(marks[i-1]+Math.hypot(p.points[i][0]-p.points[i-1][0],p.points[i][1]-p.points[i-1][1]));
    return {piste:p,marks,length:marks.at(-1)};
  }).filter(r=>r.length>120);
}

// Position, travel direction and half-width at distance `s` down a route.
export function along(route,s){
  const {piste:{points,width},marks}=route;
  let i=1;
  while(i<marks.length-1 && marks[i]<s)i++;
  const t=Math.min(1,Math.max(0,(s-marks[i-1])/(marks[i]-marks[i-1]||1)));
  const [a,b]=points[i-1],[c,d]=points[i];
  return {x:a+(c-a)*t,z:b+(d-b)*t,yaw:Math.atan2(c-a,b-d),half:width/2};
}

// A random point on the network between `gap` and `near` metres from (x,z),
// favouring the nearer slopes so the people you pass are close enough to see.
export function spawnPoint(list,x,z,random=Math.random,{near,gap}=LOCALS){
  const close=list.filter(r=>r.piste.points.some(([a,b])=>Math.hypot(a-x,b-z)<near+200));
  for(let attempt=0;attempt<60 && close.length;attempt++){
    const route=close[Math.floor(random()*close.length)];
    const s=random()*route.length*.85, p=along(route,s);
    const d=Math.hypot(p.x-x,p.z-z);
    if(d>gap && d<near && random()<1.15-d/near)return {route,s};
  }
  return null;
}

function figure(board){
  // White parts take the instance colour (jacket, helmet, skis); dark parts stay dark.
  const parts=[], add=(geo,color,x,y,z,rx=0,ry=0,rz=0)=>{
    geo.rotateX(rx);geo.rotateY(ry);geo.rotateZ(rz);geo.translate(x,y,z);
    const tint=new T.Color(color), n=geo.attributes.position.count, colors=new Float32Array(n*3);
    for(let i=0;i<n;i++)tint.toArray(colors,i*3);
    geo.setAttribute('color',new T.BufferAttribute(colors,3));
    parts.push(geo.index?geo.toNonIndexed():geo);
  };
  const white=0xffffff, pants=0x1c2433, skin=0xe7b596;
  add(new T.CapsuleGeometry(.2,.42,3,8),white,0,1.12,0,-.25);
  add(new T.SphereGeometry(.15,10,8),white,0,1.62,-.08);
  add(new T.SphereGeometry(.1,8,6),skin,0,1.55,-.2);
  for(const s of [-1,1]){
    add(new T.CapsuleGeometry(.085,.52,2,6),pants,s*.14,.55,.08,.35);
    add(new T.CapsuleGeometry(.06,.4,2,6),white,s*.27,1.05,-.12,-.6,0,s*.15);
    if(!board)add(new T.BoxGeometry(.09,.03,1.7),white,s*.14,.05,0);
    if(!board)add(new T.CylinderGeometry(.012,.012,1.1,4),0x9aa7b8,s*.36,.62,-.3,-.3);
  }
  if(board)add(new T.BoxGeometry(.3,.04,1.5),white,0,.05,0,0,Math.PI/2);
  const merged=new T.BufferGeometry();
  const count=parts.reduce((n,g)=>n+g.attributes.position.count,0);
  for(const name of ['position','normal','color']){
    const array=new Float32Array(count*3);
    let k=0;
    for(const g of parts){array.set(g.attributes[name].array,k);k+=g.attributes[name].array.length;}
    merged.setAttribute(name,new T.BufferAttribute(array,3));
  }
  return merged;
}

export function createLocals(world,scene){
  const list=routes(world);
  if(!list.length)return ()=>{};
  const material=new T.MeshLambertMaterial({vertexColors:true});
  const meshes=[false,true].map(board=>{
    const mesh=new T.InstancedMesh(figure(board),material,LOCALS.count);
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.castShadow=true;
    mesh.frustumCulled=false;
    mesh.count=0;
    scene.add(mesh);
    return mesh;
  });
  const people=Array.from({length:LOCALS.count},(_,i)=>({
    board:i%4===3, color:new T.Color(jackets[i%jackets.length]), route:null,
    speed:7+(i*7919%60)/10, swing:5+(i*104729%40)/10, phase:i*1.3, s:0,
  }));
  const dummy=new T.Object3D();
  let last=performance.now()/1000;
  return run=>{
    const now=performance.now()/1000, dt=Math.min(.1,now-last);
    last=now;
    for(const mesh of meshes)mesh.count=0;
    if(!run.free)return;
    for(const p of people){
      const here=p.route&&along(p.route,p.s);
      if(!here || p.s>=p.route.length-2 || Math.hypot(here.x-run.x,here.z-run.z)>LOCALS.far){
        const spot=spawnPoint(list,run.x,run.z);
        if(!spot){p.route=null;continue;}
        Object.assign(p,spot);
        continue;
      }
      p.s+=p.speed*dt;
      p.phase+=dt*p.speed/p.swing/2;
      // S-turns across the piste: lateral offset swings, the body leans into each turn.
      const at=along(p.route,p.s), width=Math.min(at.half*.65,9);
      const offset=Math.sin(p.phase)*width, drift=Math.cos(p.phase)*width/p.swing*2;
      const x=at.x+Math.cos(at.yaw)*offset, z=at.z+Math.sin(at.yaw)*offset;
      dummy.position.set(x,world.ground(x,z)+.02,z);
      dummy.rotation.set(0,-at.yaw-Math.atan(drift)*.8,-Math.sin(p.phase+Math.PI/2)*.35,'YXZ');
      if(p.board)dummy.rotation.y+=Math.PI/2*.85;   // sideways stance, board along the line
      dummy.updateMatrix();
      const mesh=meshes[p.board?1:0];
      mesh.setMatrixAt(mesh.count,dummy.matrix);
      mesh.setColorAt(mesh.count,p.color);
      mesh.count++;
    }
    for(const mesh of meshes){
      mesh.visible=mesh.count>0;
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
    }
  };
}
