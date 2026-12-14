import * as T from './vendor/three.module.js';
import { landscapeModels } from './scenery.js';
import { randomSeed } from './course.js';

// Phones and tablets keep the shorter view; desktops see about a third further.
export const phone=!!globalThis.matchMedia?.('(pointer:coarse)').matches;
const tile=144, horizon=phone?2200:3000, local=740;

// A sparse set of tall trees, exposed ridges and villages remains visible in
// the valley. The denser understory is only generated close to the rider.
function populate(world,i,j,distant) {
  const seed=Math.imul(i,73856093)^Math.imul(j,19349663);
  const random=randomSeed(seed+(distant?1757:0));
  const points=[];
  for(let row=0;row<12;row++) for(let col=0;col<12;col++) {
    const canopy=col%3===(seed>>>3)%3 && row%3===(seed>>>8)%3;
    if(canopy!==distant) continue;
    const x=i*tile+col*12+2+random()*8, z=j*tile+row*12+2+random()*8;
    const y=world.ground(x,z);
    const grove=.49+.29*Math.cos(x*.033+z*.019)+.26*Math.sin(z*.049-x*.015)
      +.15*Math.sin(x*.117+z*.081);
    const below=y<(world.forest?2270:2170)+grove*114-random()*181;
    const forest=below && random()<grove*(world.forest?1.12:.84);
    if(!forest && below && random()>.06) continue;
    const dx=world.ground(x+6,z)-world.ground(x-6,z);
    const dz=world.ground(x,z+6)-world.ground(x,z-6);
    const slope=Math.hypot(dx,dz)/12;
    if(slope<.01) continue;

    const angle=Math.atan2(-dx,-dz);
    const variation=random();
    const range=distant ? 1200+variation*(horizon-1200) : 248+variation**2*(local-248);
    function add(kind,x,y,z,scale,rotation,reach) {
      points.push({kind,x,y,z,scale,angle:rotation,range:reach**2,
        close:(79+variation*39)**2, middle:(244+variation*121)**2});
    }
    function clear(w,d) {
      const u=Math.cos(angle),v=Math.sin(angle);
      return !world.cleared(x+w*u,z-w*v) && !world.cleared(x-w*u,z+w*v)
        && !world.cleared(x+d*v,z+d*u) && !world.cleared(x-d*v,z-d*u);
    }
    if(forest && slope<1.04 && !world.cleared(x,z)) {
      const scale=(distant?1.28:.72)+random()*.94;
      add(random()<.54?'pine':'fir',x,y,z,scale,random()*6.28,range);
      if(grove>.58) {
        const a=random()*6.28;
        const u=x+4.4*Math.cos(a), v=z+4.4*Math.sin(a);
        if(!world.cleared(u,v)) add('fir',u,world.ground(u,v),v,scale*.73,a,range*.72);
      }
    } else {
      // Strata form long broken bands on steep faces and taper into scree.
      const seam=.34*Math.sin(.056*y+.035*x)+.22*Math.cos(.029*z-.023*x);
      const exposure=.7*Math.min(slope,1.08)+seam-(below?.43:0);
      if(exposure<.61 || world.cleared(x,z)) continue;
      if(exposure>.75 && slope>.39) {
        const size=(distant?3.7:2)+3.6*(exposure-.75)+random()*1.9;
        if(clear(2.2*size,1.3*size)) add('crag',x,y,z,size,angle+.6*(random()-.5),range);
      } else if(!distant) {
        add('rock',x,y,z,.53+random()*1.7,angle+random()-.5,Math.min(range,490));
      }
    }
  }
  return points;
}

function collides(p,x,z) {
  const dx=(x-p.x)/p.scale, dz=(z-p.z)/p.scale;
  if(p.kind==='crag') {
    const c=Math.cos(p.angle), s=Math.sin(p.angle);
    const u=dx*c-dz*s, v=dx*s+dz*c;
    return (u/2.1)**2+(v/.91)**2<1;
  }
  return dx*dx+dz*dz < (p.kind==='rock'?1.04:.46)**2;
}

export function createLandscape(world,scene,models) {
  const material=new T.MeshLambertMaterial({vertexColors:true});
  const batches={}, matrix=new T.Matrix4();
  const budgets=phone?{pine:[140,860,3500],fir:[182,1120,4400],rock:[110,390,310],
    crag:[96,420,2100],chalet:[110,640,2400],residence:[60,420,1800]}:
    {pine:[140,860,6000],fir:[182,1120,7600],rock:[110,390,310],
    crag:[96,420,3400],chalet:[110,640,3400],residence:[60,420,2600]};
  for(const [kind,levels] of Object.entries(landscapeModels(models))) {
    batches[kind]=levels.map((geometry,lod)=>{
      const mesh=new T.InstancedMesh(geometry,material,budgets[kind][lod]);
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      mesh.frustumCulled=false;
      mesh.castShadow=mesh.receiveShadow=lod===0;
      mesh.count=0;
      scene.add(mesh);
      return mesh;
    });
  }
  const meshes=Object.values(batches).flat();
  const nearby=[];
  world.obstacle=(x,z)=>world.houseAt(x,z)||nearby.some(p=>collides(p,x,z));
  let lastX=Infinity,lastZ=Infinity,patches=new Map();
  return ({x,z})=>{
    if((lastX-x)**2+(lastZ-z)**2<24**2) return;
    lastX=x;
    lastZ=z;
    nearby.length=0;
    for(const mesh of meshes) mesh.count=0;

    for(const house of world.houses){
      const {x:a,z:b,c,s,w,d,height}=house;
      const distance=(x-a)**2+(z-b)**2;
      if(distance>(phone?3600:5200)**2)continue;
      const block=w>11||d>9||height>12;
      const levels=block?batches.residence:batches.chalet;
      let lod=distance<120**2?0:distance<(phone?550:650)**2?1:2;
      while(lod<3 && levels[lod].count===levels[lod].instanceMatrix.count)lod++;
      if(lod===3)continue;
      const mesh=levels[lod];
      const sx=w/(block?12:4.8),sy=height/(block?15:6.6),sz=d/(block?7:3.6);
      matrix.set(c*sx,0,s*sz,a, 0,sy,0,world.ground(a,b), -s*sx,0,c*sz,b, 0,0,0,1);
      mesh.setMatrixAt(mesh.count++,matrix);
    }

    // Drop patches beyond the horizon and spend the instance budget nearest first.
    const visible=new Map(), order=[];
    for(let j=Math.floor((z-horizon)/tile);j<=Math.floor((z+horizon)/tile);j++)
      for(let i=Math.floor((x-horizon)/tile);i<=Math.floor((x+horizon)/tile);i++) {
        const distance=(x-(i+.5)*tile)**2+(z-(j+.5)*tile)**2;
        if(distance>(horizon+103)**2) continue;
        const key=i+512*j;
        const patch=patches.get(key)||{outer:populate(world,i,j,true)};
        if(distance<(local+103)**2) patch.inner ||= populate(world,i,j,false);
        else if(distance>(local+tile)**2) patch.inner=null;
        visible.set(key,patch);
        order.push({distance,patch});
      }
    patches=visible;
    order.sort((a,b)=>a.distance-b.distance);
    for(const {patch} of order) for(const points of [patch.outer,patch.inner]) {
      if(!points) continue;
      for(const p of points) {
        const d=(x-p.x)**2+(z-p.z)**2;
        if(d>p.range) continue;
        const lod=d<p.close?0:d<p.middle?1:2;
        const mesh=batches[p.kind][lod];
        if(mesh.count===mesh.instanceMatrix.count) continue;
        const c=p.scale*Math.cos(p.angle), s=p.scale*Math.sin(p.angle);
        const cliff=p.kind==='crag';
        const height=cliff?.55+.38*Math.sin(p.x*3.71+p.z):1;
        const lean=cliff?.22*Math.cos(p.z):0;
        matrix.set(c,0,s,p.x, lean*c,p.scale*height,-lean*s,p.y-.08, -s,0,c,p.z, 0,0,0,1);
        mesh.setMatrixAt(mesh.count++,matrix);
        if(!lod) nearby.push(p);
      }
    }
    for(const mesh of meshes) {
      mesh.visible=mesh.count>0;
      if(mesh.visible) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);
        mesh.instanceMatrix.needsUpdate=true;
      }
    }
  };
}
