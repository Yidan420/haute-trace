import * as T from './vendor/three.module.js';
import { createRider } from './rider.js';

const chair = type => type === 'chair_lift' || type === 'chairlift';
const aerial = type => chair(type) || type === 'gondola' || type === 'cable_car';

// What the lift really is, from its OpenStreetMap tags. Untagged chairs are
// taken as detachable quads and untagged gondolas as eight-seat cabins.
export function liftKind(lift) {
  const {type}=lift;
  if (chair(type)) {
    const seats=lift.seats>=1 && lift.seats<=8 ? lift.seats : 4;
    const detachable=lift.detachable ?? seats>=4;
    return {seats,bubble:!!lift.bubble,detachable,code:(detachable?'TSD':'TSF')+' '+seats};
  }
  if (type==='gondola') return {seats:lift.seats||8,code:'TC '+(lift.seats||8)};
  // Cabin size grows with capacity: 15 people is a small box, 116 a big tram.
  if (type==='cable_car') return {seats:lift.seats||60,code:'TPH',cabin:min(2.6,max(1.15,Math.sqrt((lift.seats||60)/10)*.8))};
  if (type==='funicular') return {code:'FUNI'};
  if (type==='magic_carpet') return {code:'TAPIS'};
  return {code:'TK'};
}
const lane = 5.6;
const {sin, cos, PI, min, max} = Math;

function towerStops(length) {
  const n=max(2,Math.ceil(length/88));
  const stops=Array.from({length:n+1},(_,i)=>i/n);
  // Shorter spans ease the transition to the loading platform on steep ridges.
  if(length>180) stops.push(20/length,1-20/length);
  return stops.sort((a,b)=>a-b);
}

// Distances are horizontal metres along the original line, including bends.
export function prepareLifts(world) {
  for (const lift of world.lifts) {
    const route = [];
    let length = 0;
    for (const [x,z] of lift.points) {
      const prev = route.at(-1);
      if (prev && x === prev.x && z === prev.z) continue;
      if (prev) length += Math.hypot(x-prev.x, z-prev.z);
      route.push({x,z,s:length});
    }
    lift.length = length;
    lift.underground=lift.type==='funicular' && lift.name==='Funiculaire Perce-Neige';
    function point(s) {
      let lo = 0, hi = route.length-1;
      while (hi-lo > 1) {
        const mid = (lo+hi)>>1;
        if (route[mid].s < s) lo = mid;
        else hi = mid;
      }
      const a = route[lo], b = route[hi];
      const f = (s-a.s)/(b.s-a.s || 1);
      return {x:a.x+(b.x-a.x)*f, z:a.z+(b.z-a.z)*f};
    }
    const height = s => {
      const p = point(s);
      return world.ground(p.x,p.z);
    };
    const stops = lift.underground?[0,1]:towerStops(length), n = stops.length-1, sky = aerial(lift.type);
    lift.towers = stops.slice(1,-1);
    const supports = stops.map(t => height(length*t)+(lift.underground?1.65:min(12,2.7+.23*length*min(t,1-t))));
    const cable = (i,f) => supports[i]*(1-f)+supports[i+1]*f - 4.8*f*(1-f);
    // Raise complete spans over convex ridges instead of following every bump.
    if (sky) for (let i=0; i<n; i++) {
      for (let j=1; j<32; j++) {
        const f=j/32, s=length*(stops[i]*(1-f)+stops[i+1]*f);
        const clearance=2.7+min(3, s*.07, (length-s)*.07);
        const extra=height(s)+clearance-cable(i,f);
        if (extra<=0) continue;
        if (i===0) supports[1]+=extra/f;
        else if (i===n-1) supports[i]+=extra/(1-f);
        else { supports[i]+=extra; supports[i+1]+=extra; }
      }
    }
    lift.at = t => {
      t = min(1,max(0,t));
      const s=t*length, p=point(s);
      let i=0;
      while (t>stops[i+1]) i++;
      const a=point(max(0,s-4)), b=point(min(length,s+4));
      p.yaw = Math.atan2(b.x-a.x, a.z-b.z);
      p.y = lift.underground ? supports[0]*(1-t)+supports[1]*t :
        sky ? cable(i,(t-stops[i])/(stops[i+1]-stops[i])) :
        world.ground(p.x,p.z)+(lift.type==='funicular'?1.65:1);
      return p;
    };
  }
  return world;
}

const navy=0x09233d, glass=0x245772, steel=0x768fa4, white=0xf5fbff, orange=0xff4b1f;

// Combine each detailed prototype into one geometry shared by all its instances.
function model(draw) {
  const pos=[], colors=[], v=new T.Vector3(), tint=new T.Color();
  const cube=new T.BoxGeometry().toNonIndexed(), round=new T.SphereGeometry(.5,10,7).toNonIndexed();
  draw((color,x,y,z,w,h,d,rx=0,ry=0,ball=false)=>{
    const attr=(ball?round:cube).attributes.position;
    const rotation=new T.Euler(rx,ry,0,'YXZ');
    tint.set(color);
    for(let i=0;i<attr.count;i++){
      v.fromBufferAttribute(attr,i).set(v.x*w,v.y*h,v.z*d).applyEuler(rotation);
      pos.push(v.x+x,v.y+y,v.z+z);
      colors.push(tint.r,tint.g,tint.b);
    }
  });
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

function terminal(box) {
  box(navy,0,5.25,0,13.4,1.9,8.6);
  box(orange,0,4.43,0,13.6,.24,8.75);
  box(white,0,6.32,0,13.78,.34,8.98);
  box(steel,0,6.83,-1,5.8,.72,4.9);
  box(white,0,7.23,-1,6.1,.18,5.2);
  for(const s of [-1,1]){
    for(const z of [-3.1,3.1]){
      box(steel,5.85*s,.6,z,.6,8.6,.6);
      box(orange,5.85*s,.18,z,.95,2.4,.95);
    }
    box(glass,6.73*s,5.47,0,.09,.94,7.6);
    for(let z=-3;z<=3;z+=1.5) box(navy,6.75*s,5.47,z,.12,1,z===0?.19:.09);
    box(navy,5.86*s,.61,0,.17,.12,7.2);
  }
  box(navy,0,.5,0,2.67,6.1,4.6);
  box(glass,0,2.49,0,2.72,1.6,4.72);
  for(const x of [-1.25,0,1.25]) box(steel,x,2.52,0,.085,1.64,4.8);
  box(white,0,3.49,0,3,.32,5);
  for(const s of [-1,1]) box(orange,0,1.29,s*2.35,2.69,.2,.13);
}

// Seat places sit .84 m apart, so a six-pack is half again as wide as a quad.
const seatWidth = seats => seats*.84+.19;
const seatOffsets = seats => Array.from({length:seats},(_,i)=>(i-(seats-1)/2)*.84);

function seat(seats) {
  const w=seatWidth(seats), half=w/2;
  return box => {
    box(navy,0,-.08,0,w,.18,.82);
    box(navy,0,.24,.32,w,.56,.18,.15);
    box(orange,0,.43,.48,w+.01,.075,.035);
    for(const x of [-half+.215,-half+.435,half-.435,half-.215]) box(white,x,.17,.43,.125,.23,.04,.15);
    for(const x of seatOffsets(seats)) {
      box(glass,x,.03,-.05,.81,.11,.68);
      box(glass,x,.295,.195,.81,.44,.13,.15);
    }
    for(const s of [-1,1]) {
      box(steel,s*(half-.055),.76,.14,.08,1.62,.08);
      box(steel,s*(half-.055),.37,-.16,.08,.08,.68);
      box(steel,s*w*.24,-.21,-.54,.06,1.2,.06);
      box(navy,s*w*.24,-.79,-.54,w*.32,.095,.15);
    }
    box(steel,0,1.58,.14,w-.04,.1,.11);
    box(orange,0,1.48,.14,w+.11,.25,.58);
    box(steel,0,2.23,.08,.13,1.4,.14,-.095);
    box(navy,0,2.9,0,.35,.21,.56);
    box(orange,0,.38,-.54,w+.01,.075,.08);
  };
}

// A tinted bubble hinged on the top bar: pulled down over the riders on the
// way up, raised over the back of the empty chairs coming down.
function bubble(seats, closed) {
  const w=seatWidth(seats)+.12, r=1.12, cy=.48, cz=.12, steps=12;
  const [a0,a1]=closed?[-.35,2.2]:[-2.45,.1];
  const pos=[];
  for(let i=0;i<steps;i++){
    const ring=[a0+(a1-a0)*i/steps,a0+(a1-a0)*(i+1)/steps].map(a=>[cy+r*cos(a),cz-r*sin(a)]);
    const [[y0,z0],[y1,z1]]=ring;
    pos.push(-w/2,y0,z0, w/2,y0,z0, w/2,y1,z1, -w/2,y0,z0, w/2,y1,z1, -w/2,y1,z1);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geo.computeVertexNormals();
  return geo;
}

function passenger(board,jacket=board?0x008698:orange) {
  return model(box=>{
    box(jacket,0,.48,-.09,.55,.68,.44,-.16,0,true);
    box(navy,0,.81,-.15,.32,.35,.32,0,0,true);
    box(white,0,.92,-.15,.37,.31,.39,0,0,true);
    box(navy,0,.91,-.16,.39,.07,.39,0,0,true);
    box(orange,0,.89,-.285,.31,.115,.14,0,0,true);
    for(const s of [-1,1]){
      box(jacket,.26*s,.54,-.16,.19,.41,.19,.22,0,true);
      box(white,.26*s,.53,-.16,.185,.07,.195,.22);
      box(jacket,.25*s,.41,-.36,.18,.18,.4,0,0,true);
      box(navy,.23*s,.43,-.54,.15,.15,.16,0,0,true);
      box(navy,.16*s,.17,-.31,.24,.21,.61);
      box(navy,.20*s,-.106,-.63,.19,.56,.22,.21);
      box(steel,.2*s,-.4,-.73,.19,.22,.34,0,board?1.57:0);
      if(!board) box(orange,.2*s,-.52,-.82,.13,.045,1.72);
    }
    if(board) box(0x20cfc4,0,-.52,-.73,1.58,.05,.32);
  });
}

function signage(lift) {
  const canvas=document.createElement('canvas');
  canvas.width=1024; canvas.height=128;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#09233d'; ctx.fillRect(0,0,1024,128);
  ctx.fillStyle=chair(lift.type)?'#ff4b1f':aerial(lift.type)?'#0573ba':'#00796c';
  ctx.fillRect(0,0,216,128);
  ctx.fillStyle='white'; ctx.textAlign='center';
  ctx.font='44px Anton, sans-serif';
  ctx.fillText(liftKind(lift).code,108,82,186);
  ctx.font='86px Anton, sans-serif';
  const name=lift.name || (lift.type==='magic_carpet'?'Tapis':'Téléski');
  ctx.fillText(name.toUpperCase(),620,99,745);
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  const geo=new T.PlaneGeometry(12,1.5);
  const mat=new T.MeshBasicMaterial({map});
  const signs=new T.InstancedMesh(geo,mat,2);
  signs.setMatrixAt(0,new T.Matrix4().makeTranslation(0,5.36,4.33));
  signs.setMatrixAt(1,new T.Matrix4().makeRotationY(PI).setPosition(0,5.36,-4.33));
  return signs;
}

export function buildLifts(world, scene, models) {
  const material=new T.MeshLambertMaterial({vertexColors:true});
  const wire=new T.LineBasicMaterial({color:navy});
  const batches=[], dummy=new T.Object3D();
  const capacity=world.lifts.reduce((count,lift)=>count+2*Math.ceil(lift.length/65),0);
  function batch(geometry,count=capacity,paint=material) {
    const mesh=new T.InstancedMesh(geometry,paint,count);
    mesh.frustumCulled=false;
    mesh.castShadow=true;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batches.push(mesh);
    scene.add(mesh);
    return mesh;
  }
  function place(mesh,p,offset=0,rise=0,reverse=false,w=1,h=1,d=1,pitch=0) {
    dummy.position.set(p.x+offset*cos(p.yaw),p.y+rise,p.z+offset*sin(p.yaw));
    dummy.rotation.set(pitch,-p.yaw+(reverse?PI:0),0,'YXZ');
    dummy.scale.set(w,h,d);
    dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count++,dummy.matrix);
  }
  const towers=batch(models.pylon), stations=batch(model(terminal),world.lifts.length*2);
  const gondolas=batch(models.gondola);
  gondolas.name='cabins';
  // One chair batch per real seat count, plus the bubbles, made only when a lift needs them.
  const tint=new T.MeshLambertMaterial({color:0x2f6f9a,transparent:true,opacity:.42,side:T.DoubleSide,depthWrite:false});
  const chairs=new Map();
  const chairsFor=seats=>{
    if(!chairs.has(seats)){
      const set={seats,frame:batch(model(seat(seats))),
        closed:batch(bubble(seats,true),capacity,tint),open:batch(bubble(seats,false),capacity,tint)};
      set.frame.name='chairs-'+seats;set.closed.name='bubbles-down';set.open.name='bubbles-up';
      chairs.set(seats,set);
    }
    return chairs.get(seats);
  };
  const passengers=[batch(passenger(false),1),batch(passenger(true),1)];
  // Other skiers on the chairs: a few jacket colours, about two thirds of seats taken.
  const crowd=[0x1f6fff,0xf2b705,0x00a86b,0x7d3cff,0xe83e8c,0x14213d]
    .map((jacket,i)=>batch(passenger(i%3===2,jacket),capacity*2));
  const seated=(lift,seats,i,p,side,reverse)=>{
    seatOffsets(seats).forEach((offset,k)=>{
      const h=(Math.imul(lift.points.length*977+i*131+k*29+(reverse?7:0),2654435761)>>>0)%100;
      if(h<(reverse?18:62))place(crowd[h%crowd.length],p,side+(reverse?-offset:offset),0,reverse);
    });
  };
  const train=batch(model(box=>{
    box(orange,0,-.3,0,2.95,2.25,8);
    box(glass,0,.36,0,3.04,1.3,8.05);
    for(let i=-3;i<=3;i++) box(navy,0,.36,i,3.09,1.36,.1);
    box(white,0,1.17,0,3.15,.36,8.21);
  }),world.lifts.length);
  const tow=batch(model(box=>{
    box(steel,0,1.46,0,.045,2.92,.045);
    box(orange,0,0,.18,.84,.11,.13);
    box(steel,0,.03,.095,.055,.05,.22);
  }));
  const standing=[];
  const routes=world.lifts.map(lift=>{
    const {type,length}=lift, rail=type==='funicular', carpet=type==='magic_carpet';
    const sky=aerial(type);
    let scale=sky||rail?1:.52;
    const ends=[lift.at(0),lift.at(1)];
    const poles=[], stops=towerStops(length);
    if(!rail && !carpet) for(const t of stops.slice(1,-1)) {
      const p=lift.at(t);
      const y=world.ground(p.x+lane/2*cos(p.yaw),p.z+lane/2*sin(p.yaw));
      poles.push({...p,y,h:(p.y+2.9-y)/10.86});
    }
    const coords=[], segments=Math.ceil(length/(sky?8:4));
    for(let i=1;i<segments;i++) stops.push(i/segments);
    let distance=0;
    for(let i=1;i<lift.points.length-1;i++){
      const [x,z]=lift.points[i], [a,b]=lift.points[i-1];
      distance+=Math.hypot(x-a,z-b);
      stops.push(distance/length);
    }
    const samples=stops.sort((a,b)=>a-b).map(lift.at);
    for(const offset of rail||carpet?[-.82,.82]:[0,lane]){
      let prev;
      for(const p of samples){
        const point=[p.x+offset*cos(p.yaw),p.y+(rail?-1.5:carpet?-.91:2.9),p.z+offset*sin(p.yaw)];
        if(prev) coords.push(...prev,...point);
        prev=point;
      }
    }
    const cable=new T.Float32BufferAttribute(coords,3);
    const bounds=new T.Box3().setFromBufferAttribute(cable);
    const kind=liftKind(lift), set=chair(type)?chairsFor(kind.seats):null;
    const vehicle=set?set.frame:sky?gondolas:rail?train:tow;
    // Detachable lifts space their chairs further apart than fixed-grip ones.
    const count=rail||type==='cable_car'?1:Math.ceil(length/(sky?(set&&!kind.detachable?60:85):65));
    // A tram's station is bigger; a fixed-grip chair's is a small bullwheel shed.
    if(type==='cable_car') scale=1.45;
    else if(set&&!kind.detachable) scale=.72;
    return {lift,cable,bounds,ends,poles,vehicle,scale,count,sky,rail,carpet,set,kind,tram:type==='cable_car'};
  });
  // Nearby cables share one draw, including in busy villages with many short tows.
  const total=routes.reduce((sum,r)=>sum+r.cable.count,0);
  const lines=new T.BufferAttribute(new Float32Array(total*3),3).setUsage(T.DynamicDrawUsage);
  const geometry=new T.BufferGeometry().setAttribute('position',lines);
  const cables=new T.LineSegments(geometry,wire);
  cables.frustumCulled=false;
  scene.add(cables);

  return run=>{
    const {x,z,time,ride}=run, kit=run.board?1:0;
    const near=(p,r)=>(p.x-x)**2+(p.z-z)**2<r*r;
    for(const mesh of batches) mesh.count=0;
    for(const rider of standing) if(rider) rider.group.visible=false;
    let vertices=0;
    for(const {lift,cable,bounds,ends,poles,vehicle,scale,count,sky,rail,carpet,set,kind,tram} of routes){
      const on=ride?.lift===lift;
      const visible=on || (x>bounds.min.x-1600 && x<bounds.max.x+1600 &&
        z>bounds.min.z-1600 && z<bounds.max.z+1600);
      for(const p of ends) {
        if(p.sign) p.sign.visible=false;
        if(!visible || !near(p,1600)) continue;
        place(stations,p,scale*lane/2,world.ground(p.x,p.z)-p.y,false,scale,scale,scale);
        if(near(p,130*scale)) {
          if(!p.sign) {
            p.sign=signage(lift);
            p.sign.matrixAutoUpdate=false;
            p.sign.matrix.copy(dummy.matrix);
            scene.add(p.sign);
          }
          p.sign.visible=true;
        }
      }
      if(!visible || lift.underground) continue;
      lines.array.set(cable.array,vertices*3);
      vertices+=cable.count;
      for(const p of poles) if(near(p,1600)) place(towers,p,lane/2,0,false,lane/6,p.h,1);
      const phase=on?ride.t:time*(sky?5.8:3.2)/lift.length;
      // Trams shuttle: one cabin up while the other comes down, then back.
      const shuttle=u=>{u%=2;return u<1?u:2-u;};
      const cabin=tram?kind.cabin:1, hang=2.9;
      for(let i=0;i<count && !carpet;i++) {
        const t=on && !i ? ride.t : tram ? shuttle(phase) : (phase+i/count)%1;
        const p=lift.at(t);
        if(near(p,900) || (on && !i)){
          if(rail) place(train,p,0,0,false,1,1,1,grade(lift,t));
          else place(vehicle,p,0,vehicle===gondolas?hang:0,false,cabin,1+(cabin-1)*.45,cabin);
          if(set){
            if(kind.bubble) place(set.closed,p,0);
            if(on && !i) place(passengers[kit],p,seatOffsets(kind.seats)[Math.floor((kind.seats-1)/2)]);
            else if(near(p,420)) seated(lift,kind.seats,i,p,0,false);
          }
        }
        if(!rail){
          const q=lift.at(1-t);
          if(near(q,900)){
            place(vehicle,q,lane,vehicle===gondolas?hang:0,true,cabin,1+(cabin-1)*.45,cabin);
            if(set && kind.bubble) place(set.open,q,lane,0,true);
          }
          if(set && near(q,420)) seated(lift,kind.seats,i,q,lane,true);
        }
      }
      if(on && !sky && !rail){
        const p=lift.at(ride.t);
        if(!standing[kit]){
          const rider=createRider(run.board,run.board?0x008698:orange);
          standing[kit]=rider;
          scene.add(rider.group);
        }
        const rider=standing[kit];
        rider.group.visible=true;
        rider.group.position.set(p.x,p.y-.96,p.z);
        rider.group.rotation.set(grade(lift,ride.t),-p.yaw,0,'YXZ');
        rider.pose({time});
      }
    }
    geometry.setDrawRange(0,vertices);
    lines.needsUpdate=true;
    for(const mesh of batches){
      mesh.visible=mesh.count>0;
      if(mesh.visible) mesh.instanceMatrix.needsUpdate=true;
    }
  };
}

function grade(lift,t) {
  const a=lift.at(t-3/lift.length), b=lift.at(t+3/lift.length);
  return Math.atan2(b.y-a.y,Math.hypot(b.x-a.x,b.z-a.z));
}
