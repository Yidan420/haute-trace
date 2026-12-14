import * as T from './vendor/three.module.js';
import { makeScenery } from './scenery.js';
import { alpineSnow, reliefShadows } from './alpine.js';
import { createLandscape, phone } from './landscape.js';
import { buildLifts } from './lifts.js';
import { createVenues } from './venue-view.js';
import { createLocals } from './locals.js';
import { colors } from './atlas.js';
import { clamp } from './course.js';

const size=400, rings=phone?6:8;   // 20 m tiles out to 2.6 or 3.4 km, then horizon strips
const {floor,cos,sin,hypot}=Math;

// Near tiles subdivide the same 20 m height cells as distant tiles.
// Both resolutions meet at every edge without skirts or vertical seams.
function terrainTile(world,shadeAt,left,top,step,edge=-1){
  const horizon=edge>=0;
  const n=horizon?261:size/step+1, rows=horizon?65:n;
  const verts=new Float32Array(n*rows*3), uv=new Float32Array(n*rows*2);
  const tints=new Float32Array(n*rows*3), normals=new Float32Array(n*rows*3);
  const piste=new Float32Array(n*rows*4);
  const faces=new Uint16Array((n-1)*(rows-1)*6);
  const snow=new T.Color(0xf8fbff), shade=new T.Color(0x92b5d7), blue=new T.Color(0x6a8ebb);
  const tint=new T.Color(), height=world.ground;
  for(let j=0,k=0,f=0;j<rows;j++)for(let i=0;i<n;i++,k++){
    let x=left+i*step,z=top+j*step;
    if(horizon){
      // The four outer strips share the 20 m seam, then widen towards the horizon.
      const depth=(rings+.5)*size+j*90,side=(i-130)*depth/130;
      x=left+[side,depth,-side,-depth][edge];
      z=top+[depth,-side,-depth,side][edge];
    }
    const y=height(x,z);
    verts[k*3]=x;verts[k*3+1]=y;verts[k*3+2]=z;
    uv[k*2]=x/13;uv[k*2+1]=z/13;
    const dx=(height(x-6,z)-height(x+6,z))/12,dz=(height(x,z-6)-height(x,z+6))/12;
    const inv=1/Math.sqrt(1+dx*dx+dz*dz);
    normals[k*3]=dx*inv;normals[k*3+1]=inv;normals[k*3+2]=dz*inv;
    const noise=sin(x*.23+z*.044)*.07+cos(z*.14+x*.056)*.064+sin(x*.67+z*.4)*.06;
    let powder=.66+noise;
    if(!horizon && step<20){
      const path=world.nearest(x,z,24);
      if(path){
        powder*=clamp((path.distance-path.piste.width+3)/5,.08,1);
        piste[4*k]=(x-path.x)*cos(path.yaw)+(z-path.z)*sin(path.yaw);
        piste[4*k+1]=path.along;
        const surface=path.piste.surface;
        const texture=surface==='mogul'?-1:surface==='backcountry'?0:1;
        piste[4*k+2]=texture*clamp((path.piste.width-path.distance+1)/4,0,1);
      }
      if(powder>.2 && world.area(x,z))powder=.10;
    }
    piste[4*k+3]=world.water(x,z)?-1:clamp((.89-inv)*3.1+noise*.34,0,1)*powder*1.4;
    tint.copy(snow).lerp(shade,powder*.83).lerp(blue,shadeAt(x,z,y)*.72).toArray(tints,k*3);
    if(i<n-1 && j<rows-1){
      faces[f++]=k;faces[f++]=k+n;faces[f++]=k+1;
      faces[f++]=k+1;faces[f++]=k+n;faces[f++]=k+n+1;
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('piste',new T.BufferAttribute(piste,4));
  geo.setAttribute('position',new T.BufferAttribute(verts,3));
  geo.setAttribute('normal',new T.BufferAttribute(normals,3));
  geo.setAttribute('color',new T.BufferAttribute(tints,3));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2));
  geo.setIndex(new T.BufferAttribute(faces,1));
  return geo;
}

function markers(world,scene){
  const points=[];
  for(const piste of world.pistes){
    const {points:line,width}=piste;
    let s=0,next=23;
    for(let i=1;i<line.length;i++){
      const [x,z]=line[i-1],[a,b]=line[i], len=hypot(a-x,b-z);
      for(;next<s+len;next+=31){
        const t=(next-s)/len, yaw=Math.atan2(a-x,z-b);
        for(const side of [-1,1]){
          const u=x+(a-x)*t+side*width*cos(yaw),v=z+(b-z)*t+side*width*sin(yaw);
          points.push({x:u,z:v,y:world.ground(u,v),piste,yaw,sign:side===1&&piste.name&&(next-23)%248===0});
        }
      }
      s+=len;
    }
  }
  const poles=new T.InstancedMesh(new T.CylinderGeometry(.065,.065,2.4,6),new T.MeshBasicMaterial(),points.length);
  const bands=new T.InstancedMesh(new T.CylinderGeometry(.069,.069,.22,6),new T.MeshBasicMaterial({color:0xffffff}),points.length);
  poles.frustumCulled=bands.frustumCulled=false;
  poles.castShadow=true;
  scene.add(poles,bands);
  const labels=new Map(), matrix=new T.Matrix4(), tint=new T.Color();
  function label(piste){
    if(labels.has(piste))return labels.get(piste);
    const canvas=document.createElement('canvas');
    canvas.width=512;canvas.height=96;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='white';ctx.fillRect(0,0,512,96);
    ctx.fillStyle=colors[piste.level];ctx.fillRect(5,5,502,86);
    ctx.textAlign='center';ctx.fillStyle='white';ctx.font='58px Anton, sans-serif';
    ctx.fillText(piste.name.toUpperCase(),256,71,460);
    const map=new T.CanvasTexture(canvas);
    map.colorSpace=T.SRGBColorSpace;
    const mesh=new T.Mesh(new T.PlaneGeometry(4,.75),new T.MeshBasicMaterial({map}));
    scene.add(mesh);labels.set(piste,mesh);
    return mesh;
  }
  let cx=Infinity,cz=Infinity;
  return ({x,z})=>{
    if((x-cx)**2+(z-cz)**2<18**2)return;
    cx=x;cz=z;
    let n=0;
    for(const mesh of labels.values())mesh.visible=false;
    for(const p of points){
      const d=(p.x-x)**2+(p.z-z)**2;
      if(d>390**2)continue;
      poles.setMatrixAt(n,matrix.makeTranslation(p.x,p.y+.95,p.z));
      poles.setColorAt(n,tint.set(colors[p.piste.level]));
      bands.setMatrixAt(n++,matrix.makeTranslation(p.x,p.y+1.66,p.z));
      if(p.sign && d<135**2){
        const mesh=label(p.piste);
        mesh.position.set(p.x,p.y+2.35,p.z);
        mesh.rotation.y=-p.yaw;mesh.visible=true;
      }
    }
    poles.count=bands.count=n;
    if(n)poles.instanceColor.needsUpdate=true;
    poles.instanceMatrix.needsUpdate=bands.instanceMatrix.needsUpdate=true;
  };
}

export function buildTerrain(world,scene,noise,light){
  const models=makeScenery(),land=createLandscape(world,scene,models);
  const lifts=buildLifts(world,scene,models), posts=markers(world,scene), venues=createVenues(world,scene), locals=createLocals(world,scene);
  const tiles=new Map(), material=alpineSnow(noise), shadeAt=reliefShadows(world,light);
  let ix,iz;
  function refresh(){
    const keep=new Set();
    for(let edge=0;edge<4;edge++){
      const key='sky'+ix+','+iz+','+edge;
      const geo=terrainTile(world,shadeAt,(ix+.5)*size,(iz+.5)*size,20,edge);
      const tile=new T.Mesh(geo,material);
      scene.add(tile);tiles.set(key,tile);keep.add(key);
    }
    for(let j=-rings;j<=rings;j++)for(let i=-rings;i<=rings;i++){
      const a=ix+i,b=iz+j, near=Math.max(Math.abs(i),Math.abs(j))<=1;
      const key=a+','+b+','+near;
      keep.add(key);
      if(tiles.has(key))continue;
      const tile=new T.Mesh(terrainTile(world,shadeAt,a*size,b*size,near?4:20),material);
      tile.receiveShadow=near;
      scene.add(tile);
      tiles.set(key,tile);
    }
    for(const [key,tile] of tiles)if(!keep.has(key)){
      tile.geometry.dispose();scene.remove(tile);tiles.delete(key);
    }
  }
  return run=>{
    const a=floor(run.x/size),b=floor(run.z/size);
    if(a!==ix||b!==iz){ix=a;iz=b;refresh();}
    land(run);posts(run);lifts(run);venues(run);locals(run);
  };
}
