import { lens, paceAt, speedPass } from './speed.js';
import { atmosphere } from './alpine.js';
import { createTunnel } from './tunnel.js';
import * as T from './vendor/three.module.js';
import { createRider } from './rider.js';
import { buildTerrain } from './terrain.js';
import { phone } from './landscape.js';
import { buildMountain } from './mountain.js';
import { rampHeight } from './course.js';

const tau=2*Math.PI;
const aerialLift=type=>/chair|gondola|cable_car|mixed_lift/.test(type||'');
const ease=(a,b,speed,dt)=>a+(b-a)*(1-Math.exp(-speed*dt));

function powder(scene) {
  const count=560, flakes=new Float32Array(count*3);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(flakes,3));
  const sprite=document.createElement('canvas');
  sprite.width=sprite.height=32;
  const ctx=sprite.getContext('2d');
  const fade=ctx.createRadialGradient(16,16,1,16,16,16);
  fade.addColorStop(0,'white');fade.addColorStop(.35,'#ffffffcd');fade.addColorStop(1,'#ffffff00');
  ctx.fillStyle=fade;ctx.fillRect(0,0,32,32);
  const particles=new T.Points(geo,new T.PointsMaterial({map:new T.CanvasTexture(sprite),size:.14,transparent:true,opacity:.49,depthWrite:false}));
  particles.frustumCulled=false;
  scene.add(particles);
  const velocity = Array.from({length:count},()=>new T.Vector3());
  const up=new T.Vector3(0,1,0);
  let n=0;
  return (run,y,dt)=>{
    const {x,s,speed,turn,air,brake,crash}=run;
    const intensity=Math.abs(turn)*(run.slip===undefined?1:.45)+Math.min(1,Math.abs(run.slip||0)*3.2)+(brake?.8:0)+crash+(run.powder?.27:0);
    const amount=air || speed<2 ? 0 : (100+speed*14+intensity*1200)*dt;
    for(let i=0;i<amount;i++){
      n=(n+1)%count;
      const side=Math.abs(turn)<.1?(i%2?1:-1):-Math.sign(turn);
      const dx=side*(.04+Math.random()*.24),dz=.1+Math.random()*speed*dt;
      const a=run.free?run.yaw:0;
      flakes[3*n]=x+dx*Math.cos(a)-dz*Math.sin(a);
      flakes[3*n+1]=y+.1;
      flakes[3*n+2]=(run.free?run.z:-s)+dx*Math.sin(a)+dz*Math.cos(a);
      velocity[n].set(side*(.35+Math.random()*(1.1+intensity*5)),(1.6+intensity*3.6)*Math.random(),Math.random()*1.7).applyAxisAngle(up,-a);
    }
    for(let i=0;i<count;i++){
      const v=velocity[i];
      v.y-=13*dt;
      flakes[3*i]+=v.x*dt;
      flakes[3*i+1]+=v.y*dt;
      flakes[3*i+2]+=v.z*dt;
    }
    geo.attributes.position.needsUpdate=true;
    particles.visible=run.time>.06;
  };
}

// Tracks pressed into the snow behind free riders: two grooves for skis, one
// wide one for a board, deeper and darker in powder. A ring of quads, so the
// oldest track gives way to the newest.
export const TRACK={segments:1600,step:.7,gap:3};
export function tracks(scene){
  const {segments}=TRACK, quads=segments*2;
  const positions=new Float32Array(quads*12), colors=new Float32Array(quads*12), index=new Uint32Array(quads*6);
  for(let q=0;q<quads;q++)index.set([q*4,q*4+1,q*4+2,q*4+1,q*4+3,q*4+2],q*6);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));
  geo.setAttribute('color',new T.BufferAttribute(colors,3).setUsage(T.DynamicDrawUsage));
  geo.setIndex(new T.BufferAttribute(index,1));
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.5,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4}));
  mesh.frustumCulled=false;
  mesh.renderOrder=1;
  scene.add(mesh);
  let last=null, next=0;
  return run=>{
    const {x,z,course:c}=run;
    if(run.air||run.ride||run.speed<1.5||run.crash){last=null;return;}
    if(!last){last={x,z};return;}
    const d=Math.hypot(x-last.x,z-last.z);
    if(d<TRACK.step)return;
    if(d>TRACK.gap){last={x,z};return;}
    const nx=-(z-last.z)/d, nz=(x-last.x)/d, deep=run.powder;
    const lines=run.board?[[0,deep?.3:.16]]:[[-.13,deep?.09:.05],[.13,deep?.09:.05]];
    const shade=deep?[.55,.66,.82]:[.72,.8,.9];
    for(let l=0;l<2;l++){
      const q=next*2+l, line=lines[l];
      if(!line){positions.fill(0,q*12,q*12+12);continue;}
      const [off,half]=line;
      let k=q*12;
      for(const [px,pz] of [[last.x,last.z],[x,z]])for(const side of [-1,1]){
        const u=px+nx*(off+side*half), v=pz+nz*(off+side*half);
        positions[k]=u;positions[k+1]=c.ground(u,v)+.03;positions[k+2]=v;
        colors.set(shade,k);
        k+=3;
      }
    }
    for(const name of ['position','color']){
      const attr=geo.attributes[name];
      attr.clearUpdateRanges();
      attr.addUpdateRange(next*24,24);
      attr.needsUpdate=true;
    }
    next=(next+1)%segments;
    last={x,z};
  };
}

// Soft clouds of powder: a rooster tail off-piste, puffs on hard edging and a
// burst when landing or crashing. Each puff grows and fades over its life.
function cloud(scene){
  const count=260;
  const position=new Float32Array(count*3), size=new Float32Array(count), alpha=new Float32Array(count);
  const velocity=Array.from({length:count},()=>new T.Vector3()), life=new Float32Array(count), age=new Float32Array(count).fill(9);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(position,3));
  geo.setAttribute('size',new T.BufferAttribute(size,1));
  geo.setAttribute('alpha',new T.BufferAttribute(alpha,1));
  const material=new T.ShaderMaterial({transparent:true,depthWrite:false,
    uniforms:{scale:{value:600}},
    vertexShader:`attribute float size; attribute float alpha; varying float fade; uniform float scale;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); fade=alpha; gl_PointSize=size*scale/-mv.z; gl_Position=projectionMatrix*mv; }`,
    fragmentShader:`varying float fade;
      void main(){ vec2 p=gl_PointCoord-.5; float r=dot(p,p)*4.; if(r>1.)discard;
        // Lit tops, cool shaded undersides: white powder still reads against white snow.
        float soft=(1.-r)*(1.-r), lit=clamp(.5-p.y*1.6,0.,1.);
        gl_FragColor=vec4(mix(vec3(.66,.75,.88),vec3(1.),lit*(1.-r*.5)),soft*fade); }`});
  const points=new T.Points(geo,material);
  points.frustumCulled=false;
  scene.add(points);
  let n=0, debt=0, airborne=0;
  const emit=(run,y,spread,lift)=>{
    n=(n+1)%count;
    const a=run.yaw, back=.4+Math.random()*.8, side=(Math.random()-.5)*spread;
    position[3*n]=run.x-Math.sin(a)*back+Math.cos(a)*side;
    position[3*n+1]=y+.2;
    position[3*n+2]=run.z+Math.cos(a)*back+Math.sin(a)*side;
    velocity[n].set((Math.random()-.5)*2.4,lift*(.8+Math.random()*1.2),(Math.random()-.5)*2.4);
    velocity[n].x-=Math.sin(a)*run.speed*.25;velocity[n].z+=Math.cos(a)*run.speed*.25;
    life[n]=1.1+Math.random()*.9;age[n]=0;
  };
  return (run,y,dt,height)=>{
    material.uniforms.scale.value=height*.5/Math.tan(T.MathUtils.degToRad(57)/2);
    const landing=airborne>.35&&!run.air;
    airborne=run.air?airborne+dt:0;
    const edge=Math.min(1,Math.abs(run.slip||0)*2.5+Math.abs(run.turn)*.6+(run.brakeAmount||0)*.7);
    const rate=run.air||run.ride||run.speed<4?0:(run.powder?18+run.speed*2.2:0)+edge*run.speed*(run.powder?1.6:.55);
    debt+=rate*dt;
    for(;debt>=1;debt--)emit(run,y,1.6,1.2+edge*1.6);
    if(landing||run.crash>.5&&Math.random()<.3)for(let i=0;i<(landing?26:8);i++)emit(run,y,3,2.2);
    for(let i=0;i<count;i++){
      age[i]+=dt;
      const t=age[i]/life[i];
      if(t>=1){alpha[i]=0;continue;}
      const v=velocity[i], drag=Math.exp(-2.2*dt);
      v.x*=drag;v.z*=drag;v.y=v.y*drag-.6*dt;
      position[3*i]+=v.x*dt;position[3*i+1]+=v.y*dt;position[3*i+2]+=v.z*dt;
      size[i]=.5+2.2*Math.sqrt(t);
      alpha[i]=(run.powder?.62:.4)*(1-t)**1.5*Math.min(1,t*8);
    }
    for(const name of ['position','size','alpha'])geo.attributes[name].needsUpdate=true;
  };
}

export class View {
  constructor(canvas,sky) {
    this.sky=sky;
    this.crew=new Map();
    this.others=[];
    this.reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.type=T.PCFShadowMap;
    this.camera=new T.PerspectiveCamera(57,1,.08,360);
    this.resize();
  }

  resize() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.7,Math.sqrt(2350000/(innerWidth*innerHeight))));
    this.renderer.setSize(innerWidth,innerHeight,false);
    this.camera.aspect=innerWidth/innerHeight;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    if(!this.scene) return;
    this.sun.shadow.dispose();
    this.pass.dispose();
    this.noise?.dispose();
    this.ghost=null;
    this.crew=new Map();
    this.gate=null;
    const resources=new Set();
    for(const scene of [this.scene,this.tunnel?.scene])scene?.traverse(o=>{
      if(o.isInstancedMesh) o.dispose();
      if(o.geometry) resources.add(o.geometry);
      if(o.material) {
        resources.add(o.material);
        if(o.material.map) resources.add(o.material.map);
      }
    });
    resources.forEach(r=>r.dispose());
    this.scene=this.mountain=this.tunnel=null;
  }

  load(c,board) {
    this.dispose();
    const scene=this.scene=new T.Scene();
    scene.fog=new T.FogExp2(c.forest?0xe0c3cd:0xbad7f6,c.free?(phone?.000185:.000138):.0068);
    this.camera.far=c.free?(phone?12500:14000):360;
    this.pass=speedPass(this.renderer);
    this.lightOffset=c.forest?new T.Vector3(72,38,-36):new T.Vector3(-64,57,32);
    this.noise=c.free?atmosphere(scene,this.lightOffset,c.forest):null;
    this.mountain=c.free?buildTerrain(c,scene,this.noise,this.lightOffset):buildMountain(c,scene);
    const sun=this.sun=new T.DirectionalLight(c.forest?0xffcca2:0xfff1de,c.forest?3.5:2.55);
    sun.castShadow=true;
    sun.shadow.mapSize.set(1536,1536);
    Object.assign(sun.shadow.camera,{left:-43,right:43,top:43,bottom:-43,near:.1,far:190});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias=.035;
    sun.shadow.bias=-.00015;
    scene.add(sun,sun.target,new T.HemisphereLight(c.forest?0xb9c9ff:0xc6deff,0xd3deff,1.66));
    this.rider=createRider(board,board?0x008698:0xff3914);
    this.rider.group.traverse(o=>{ if(o.isMesh) o.castShadow=true; });
    this.pivot=new T.Group();
    this.rider.group.position.y=-.83;
    this.pivot.add(this.rider.group);
    scene.add(this.pivot);
    this.spray=powder(scene);
    this.trail=c.free?tracks(scene):null;
    this.puffs=c.free?cloud(scene):null;
    this.sky.classList.toggle('forest',!!c.forest);
    this.reset();
  }

  reset() {
    this.camYaw=0; this.lean=0; this.pace=0; this.camJump=0;
    this.camPitch=0; this.camX=null; this.tilt=null;
  }

  drawGhost(frame,run) {
    if(!this.ghost) {
      this.ghost=createRider(run.board);
      const mat=new T.MeshBasicMaterial({color:0x128cc4,transparent:true,opacity:.24,depthWrite:false});
      this.ghost.group.traverse(o=>{ if(o.isMesh) o.material=mat; });
      this.scene.add(this.ghost.group);
    }
    const {x,s,yaw,air,flip,spin}=frame;
    const c=run.course;
    const group=this.ghost.group;
    const ramp=c.ramps.find(r=>r.s>=s);
    const y=c.ground(x,s)+air+rampHeight(ramp,x,s);
    group.visible=true;
    group.position.set(x,y+.03,-s);
    group.rotation.set(-Math.atan(c.grade)+flip*tau,-yaw-spin*tau,0,'ZXY');
    this.ghost.pose(frame);
  }

  follow(run,dt,mode,y,refPitch,heading){
    const {x,air,ride,speed,course:c}=run, turn=run.edge??run.turn;
    const z=run.free?run.z:-run.s;
    const {camera}=this, {sin,cos,atan2,max,min}=Math;
    const init=this.camX===null||this.onLift!==!!ride||Math.hypot(x-this.camX,z-this.camZ)>12;
    this.onLift=!!ride;
    this.camX=x;this.camZ=z;
    const delta=heading-this.camYaw;
    this.camYaw=init?heading:this.camYaw+ease(0,atan2(sin(delta),cos(delta)),mode===1?16:10,dt);
    const u=sin(this.camYaw),v=cos(this.camYaw);
    const helmet=mode===1&&!ride;
    for(const child of this.rider.group.children){
      child.visible=!helmet||(!run.spin&&!run.flip&&this.rider.equipment.includes(child));
    }
    // A hard landing pushes the camera down for a moment, more after a longer flight.
    if(this.flight>.35&&!air&&!ride)this.kick=min(.9,this.flight*.4);
    this.flight=air?(this.flight||0)+dt:0;
    this.kick=max(0,(this.kick||0)-dt*2.6);
    const thud=this.reduced?0:this.kick*this.kick;
    const fast=ride?0:paceAt(speed);
    this.pace=init?fast:ease(this.pace,fast,4,dt);
    const strength=this.reduced?0:this.pace;
    const {back,rise,fov}=lens(ride?0:mode,strength,camera.aspect<.87);
    if(ride){
      const size=[1,.72,.82,1.65][mode];
      const px=x-(9*u+6*v)*size,pz=z+(9*v-6*u)*size;
      camera.position.set(px,max(c.ground(px,pz)+2.2,run.altitude+3.1*size),pz);
      camera.lookAt(x+u*3,run.altitude+.9,z-v*3);
      this.lean=0;
    }else{
      const px=x-u*back,pz=z+v*back;
      this.camPitch=init?refPitch:ease(this.camPitch,refPitch,helmet?9:7,dt);
      this.camJump=init?0:ease(this.camJump,air*(helmet?1:.64),helmet?20:10,dt);
      this.lean=ease(this.lean,turn*(this.reduced?0:helmet?.13:.043+.046*strength),6,dt)+thud*.03*sin(run.time*41);
      const dip=run.charge*.16+run.tuck*.09+thud*.7;
      const bumps=run.piste?.surface==='mogul'?.052:.009;
      const hum=strength*(air?0:bumps)*(sin(run.time*37)+.5*sin(run.time*62));
      const ground=c.ground(px,run.free?pz:-pz);
      if(helmet){
        camera.position.set(px,y+rise+this.camJump-dip+hum,pz);
        camera.rotation.set(this.camPitch-.245-hum*.18,-this.camYaw,-this.lean,'YXZ');
      }else{
        const py=max(ground+.94,y+rise-Math.tan(this.camPitch)*back+this.camJump+hum-dip);
        camera.position.set(px,py,pz);
        const aim=y+rise*.66+this.camJump*1.14-dip;
        camera.rotation.set(atan2(aim-py,back),-this.camYaw,-this.lean,'YXZ');
      }
    }
    camera.fov=init?fov:ease(camera.fov,fov,10,dt);
    camera.updateProjectionMatrix();
    if(!run.free)this.sky.style.transform='translate3d('+(-this.camYaw*25)+'%, '+((this.camPitch+.3)*46+this.camJump*1.6)+'%, 0) rotate('+this.lean+'rad)';
    this.pass.render(this.scene,camera,strength,turn);
  }

  // Friends in the same room. Each gets its own rider model and a name tag that
  // stays readable at any distance and shows through terrain, so you can find them.
  makeMate(o){
    const rider=createRider(o.board,o.color);
    rider.group.traverse(m=>{ if(m.isMesh) m.castShadow=true; });
    rider.group.position.y=-.83;
    const pivot=new T.Group();
    pivot.add(rider.group);
    const canvas=document.createElement('canvas');
    canvas.width=256;canvas.height=64;
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const tag=new T.Sprite(new T.SpriteMaterial({map,depthTest:false,depthWrite:false,transparent:true,sizeAttenuation:false}));
    tag.renderOrder=10;
    tag.center.set(.5,0);
    this.scene.add(pivot,tag);
    return {rider,pivot,tag,canvas,map,board:o.board,text:''};
  }
  dropMate(m){
    for(const o of [m.pivot,m.tag]){
      this.scene.remove(o);
      o.traverse(n=>{n.geometry?.dispose();n.material?.map?.dispose();n.material?.dispose();});
    }
  }
  label(m,o,distance){
    const text=o.name+(distance>40?'  ·  '+(distance<1000?Math.round(distance/10)*10+' m':(distance/1000).toFixed(1)+' km'):'');
    if(text===m.text)return;
    m.text=text;
    const ctx=m.canvas.getContext('2d');
    ctx.clearRect(0,0,256,64);
    ctx.font='800 30px Barlow, system-ui, sans-serif';
    const w=Math.min(250,ctx.measureText(text).width+28);
    ctx.fillStyle='#071323cc';
    ctx.beginPath();ctx.roundRect((256-w)/2,10,w,44,22);ctx.fill();
    ctx.fillStyle='#'+o.color.toString(16).padStart(6,'0');
    ctx.beginPath();ctx.arc((256-w)/2+18,32,7,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#fffcf1';ctx.textBaseline='middle';ctx.textAlign='left';
    ctx.fillText(text,(256-w)/2+32,33,w-40);
    m.map.needsUpdate=true;
  }
  drawCrew(run,others=[]){
    const c=run.course, seen=new Set(), {atan}=Math;
    const eye=this.camera.position;
    for(const o of others){
      seen.add(o.id);
      let m=this.crew.get(o.id);
      if(m && m.board!==o.board){this.dropMate(m);m=null;}
      if(!m){m=this.makeMate(o);this.crew.set(o.id,m);}
      const s=o.state, {pivot,rider,tag}=m;
      let x=s.x, z=s.z, y=c.ground(x,z)+.05, body=true;
      if(s.l>=0){
        const lift=c.lifts[s.l];
        if(!lift || lift.underground){pivot.visible=tag.visible=false;continue;}
        const p=lift.at(s.lt);
        x=p.x;z=p.z;y=p.y-.96;
        body=!aerialLift(lift.type) && lift.type!=='funicular';
        pivot.position.set(x,y+.83,z);
        pivot.rotation.set(0,-p.yaw,0,'YXZ');
        rider.pose({time:run.time});
        if(!body)y=p.y-2.4;
      }else{
        const fx=Math.sin(s.yaw), fz=-Math.cos(s.yaw);
        const pitch=atan((c.ground(x+fx*3,z+fz*3)-c.ground(x-fx*3,z-fz*3))/6);
        const roll=atan((c.ground(x-fz*3,z+fx*3)-c.ground(x+fz*3,z-fx*3))/6*Math.cos(pitch));
        const rise=Math.min(1,s.air*2);
        pivot.position.set(x,y+s.air+.82,z);
        pivot.rotation.set(pitch*(1-rise*.7)+s.flip*tau,-s.yaw-s.spin*tau,roll*(1-rise)+s.cork,'YXZ');
        if(!s.air){pivot.position.y=y;pivot.translateY(.83);}
        rider.pose({time:run.time,turn:s.edge,tuck:s.tuck,brake:s.brake,air:s.air,grab:s.grip,
          grabDir:s.gd,trickDir:s.td,crash:Math.min(1,s.crash*3),speed:s.speed});
      }
      const distance=Math.hypot(x-eye.x,z-eye.z);
      pivot.visible=body && distance<1800;
      tag.visible=distance<6000;
      tag.position.set(x,y+s.air+2.15,z);
      tag.scale.set(.2,.05,1);
      this.label(m,o,distance);
    }
    for(const [id,m] of this.crew)if(!seen.has(id)){this.dropMate(m);this.crew.delete(id);}
  }

  // A chequered finish arch across the line from the start, at the lift base.
  drawGate(run){
    const race=this.race, want=race && race.resort===run.course.id ? race.id : null;
    if(this.gate?.id===want)return;
    if(this.gate){
      this.scene.remove(this.gate.group);
      this.gate.group.traverse(n=>{n.geometry?.dispose();n.material?.map?.dispose();n.material?.dispose();});
      this.gate=null;
    }
    if(!want)return;
    const c=run.course, group=new T.Group(), width=22;
    const across=race.heading()+Math.PI/2, ax=Math.sin(across), az=-Math.cos(across);
    const pole=new T.MeshLambertMaterial({color:0xff3914});
    const canvas=document.createElement('canvas');
    canvas.width=512;canvas.height=64;
    const ctx=canvas.getContext('2d');
    for(let i=0;i<32;i++)for(let j=0;j<4;j++){ctx.fillStyle=(i+j)%2?'#071323':'#fffcf1';ctx.fillRect(i*16,j*16,16,16);}
    ctx.fillStyle='#ff3914';ctx.fillRect(176,6,160,52);
    ctx.fillStyle='#fffcf1';ctx.font='400 40px Anton, Impact, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText('FINISH',256,34);
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    let top=-Infinity;
    for(const side of [-1,1]){
      const x=race.fx+ax*side*width/2, z=race.fz+az*side*width/2, y=c.ground(x,z);
      const post=new T.Mesh(new T.CylinderGeometry(.16,.2,8.4,8),pole);
      post.position.set(x,y+4.2,z);
      group.add(post);
      top=Math.max(top,y+7.6);
    }
    const banner=new T.Mesh(new T.PlaneGeometry(width,2.75),new T.MeshBasicMaterial({map,side:T.DoubleSide}));
    banner.position.set(race.fx,top,race.fz);
    banner.rotation.y=-race.heading();
    group.add(banner);
    this.scene.add(group);
    this.gate={id:want,group};
  }

  drawFree(run,dt,mode){
    const {x,z,yaw,ride,air,course:c}=run;
    if(ride?.lift.underground){
      this.tunnel ||= createTunnel();
      this.tunnel.update(ride.t,this.camera.aspect);
      this.camX=null;
      return this.renderer.render(this.tunnel.scene,this.tunnel.camera);
    }
    const {pivot,sun}=this, {sin,cos,atan}=Math;
    this.mountain(run);
    const y=c.ground(x,z), fx=sin(yaw), fz=-cos(yaw);
    const slope=d=>(c.ground(x+fx*d,z+fz*d)-c.ground(x-fx*d,z-fz*d))/(2*d);
    // The terrain is bilinear over a 20 m grid, so its slope jumps at cell edges.
    // Sample wider and ease the board's tilt so the rider rolls over them.
    const rawPitch=atan(slope(3)), rawRoll=atan((c.ground(x-fz*3,z+fx*3)-c.ground(x+fz*3,z-fx*3))/6*cos(rawPitch));
    const snap=!this.tilt||Math.hypot(x-this.tilt.x,z-this.tilt.z)>12;
    this.tilt=snap?{x,z,pitch:rawPitch,roll:rawRoll}:{x,z,pitch:ease(this.tilt.pitch,rawPitch,9,dt),roll:ease(this.tilt.roll,rawRoll,9,dt)};
    const {pitch,roll}=this.tilt;
    const trickRise=Math.min(1,air*2);
    pivot.visible=!ride;
    pivot.position.set(x,y+air+.87,z);
    pivot.rotation.set(pitch*(1-trickRise*.7)+run.flip*tau,-yaw-run.spin*tau,roll*(1-trickRise)+run.cork,'YXZ');
    if(!air){
      pivot.position.y=y+.05;
      pivot.translateY(.83);
    }
    this.pose(run);
    this.drawCrew(run,this.others);
    this.drawGate(run);
    this.spray(run,y,dt);
    this.trail?.(run);
    this.puffs?.(run,y,dt,this.renderer.domElement.height);
    sun.target.position.set(x+fx*10,run.altitude-3,z+fz*10);
    sun.position.copy(this.lightOffset).add(sun.target.position);
    this.follow(run,dt,mode,y,atan(slope(10)),run.heading??yaw);
  }

  pose(run){
    const {time,turn,brake,air,crash,speed,grip,grabDir,trickDir}=run;
    this.rider.pose({time,turn:run.edge??turn,tuck:Math.max(run.tuck,run.charge*.83),brake:run.brakeAmount??+brake,air,
      grab:grip,grabDir,trickDir,crash:Math.min(1,crash*3),speed});
  }

  draw(run,dt,mode=0,ghost){
    if(run.free)return this.drawFree(run,dt,mode);
    const {course:c,s,x,turn,yaw,time,air}=run;
    const {pivot,sun}=this;
    const ramp=c.ramps[run.nextRamp];
    const y=c.ground(x,s)+rampHeight(ramp,x,s);
    const grade=(c.ground(x,s+1)-c.ground(x,s-1))*.5;
    const roll=(c.ground(x+1,s)-c.ground(x-1,s))*.5;
    const pitch=Math.atan(grade)+(rampHeight(ramp,x,s)?(s-ramp.s+10)*.036:0);
    const trickRise=Math.min(1,air*2);
    pivot.position.set(x,y+air+.86,-s);
    pivot.rotation.set(pitch*(1-trickRise*.7)+run.flip*tau,-yaw-run.spin*tau,Math.atan(roll)+run.cork,'YXZ');
    this.pose(run);
    if(ghost && ghost.s>run.s-2 && Math.hypot(ghost.x-x,ghost.s-s)>1.65) this.drawGhost(ghost,run);
    else if(this.ghost) this.ghost.group.visible=false;
    this.spray(run,y,dt);
    this.mountain(s,time);
    const refPitch=Math.atan((c.base(s+16)-c.base(s-8))/24);
    const path=Math.atan((c.center(s+15)-c.center(s))/15);
    sun.target.position.set(x,y-4,-s-16);
    sun.position.copy(this.lightOffset).add(sun.target.position);
    this.follow(run,dt,mode,c.ground(x,s),refPitch,path+(mode===1?.44:.22)*turn);
  }
}
