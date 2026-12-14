import { RiderMotion } from './freestyle.js';
import { clamp } from './course.js';
import { prepareLifts } from './lifts.js';
import { chalets, placeVenues } from './venues.js';

export const resorts={
  tignes:{name:'Tignes', first:'Double M'},
  'les-arcs':{name:'Les Arcs', first:'Aiguille Rouge', forest:true}
};
const loaded=new Map();
export async function loadResort(id) {
  if(!loaded.has(id)) {
    const read=async (file,type='json')=>{
      const response=await fetch('./data/'+file);
      if(!response.ok) throw Error('Map unavailable');
      return response[type]();
    };
    loaded.set(id, Promise.all([read(id+'.json'),read(id+'-elevation.bin','arrayBuffer'),
      read(id+'-buildings.json'),read('lakes.json'),read(id+'-venues.json').catch(()=>[]),read(id+'-lift-details.json').catch(()=>({}))])
      .then(([data,grid,buildings,lakes,venues,details])=>makeResort(id,{...data,lifts:withDetails(data.lifts,details),buildings,lakes:lakes[id],venues},new Int16Array(grid)))
      .catch(error=>{loaded.delete(id);throw error;}));
  }
  return loaded.get(id);
}

// Seats, bubbles and grips from OpenStreetMap (tools/lift_details.py), keyed by the lift's way.
export function withDetails(lifts,details){
  return lifts.map(lift=>Object.assign({},...(lift.sources||[]).map(s=>details[s]||{}),lift));
}

const {sin,cos,hypot,floor,atan2,abs,exp,min}=Math;
const wrap=a=>atan2(sin(a),cos(a));
const cell=(x,z)=>floor(x/80)+512*floor(z/80);

function contains(points,x,z){
  let inside=false;
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const [a,b]=points[i], [c,d]=points[j];
    if((b>z)!==(d>z) && x<(c-a)*(z-b)/(d-b)+a) inside=!inside;
  }
  return inside;
}

// Intersect the mapped shorelines with 10 m rows once. Both scenery and the
// terrain mesh can then sample the same shoreline without testing polygons.
function waterMask(lakes){
  const mask=new Uint8Array(1801*1801);
  for(const {points} of lakes){
    const rows=points.map(p=>p[1]/10);
    const end=Math.min(901,Math.max(...rows));
    for(let j=Math.max(-900,Math.ceil(Math.min(...rows)));j<end;j++){
      const cross=[];
      for(let i=0,k=points.length-1;i<points.length;k=i++){
        if((rows[i]>j)===(rows[k]>j))continue;
        const x=points[i][0]+(points[k][0]-points[i][0])*(j-rows[i])/(rows[k]-rows[i]);
        cross.push(Math.ceil(x/10));
      }
      cross.sort((a,b)=>a-b);
      const row=(j+900)*1801+900;
      for(let k=0;k<cross.length;k+=2)mask.fill(1,row+Math.max(-900,cross[k]),row+Math.min(901,cross[k+1]));
    }
  }
  return (x,z)=>abs(x)<=9000&&abs(z)<=9000&&mask[(900+Math.round(z/10))*1801+900+Math.round(x/10)];
}

export function makeResort(id,data,heights) {
  const world={id,buildings:[],lakes:[],...resorts[id],...data,venues:[],free:true};
  world.water=waterMask(world.lakes);
  world.start=data.pistes.find(p=>p.name===world.first);
  // Grid origin is 9 km northwest of the projection centre. Rows point south.
  world.ground=(x,z)=>{
    const u=clamp(x/20+450,0,900), v=clamp(z/20+450,0,900);
    const i=Math.min(899,floor(u)), j=Math.min(899,floor(v)), k=j*901+i;
    const a=heights[k]+(heights[k+1]-heights[k])*(u-i);
    const b=heights[k+901]+(heights[k+902]-heights[k+901])*(u-i);
    return a+(b-a)*(v-j);
  };

  prepareLifts(world);
  // Expand each cell by the widest groomed corridor so nearby queries need one lookup.
  const paths=new Map(), cables=new Map(), polygons=new Map(), segments=[];
  function insert(grid,item,x0,z0,x1,z1){
    for(let i=floor(x0/80);i<=floor(x1/80);i++) for(let j=floor(z0/80);j<=floor(z1/80);j++){
      const key=i+512*j;
      if(!grid.has(key)) grid.set(key,[]);
      grid.get(key).push(item);
    }
  }
  for(const area of data.areas){
    const xs=area.points.map(p=>p[0]), zs=area.points.map(p=>p[1]);
    insert(polygons,area,Math.min(...xs),Math.min(...zs),Math.max(...xs),Math.max(...zs));
  }
  for(const line of [...data.pistes,...data.lifts]){
    if(line.underground)continue;
    const {points,type,level}=line;
    if(!type) line.width=({novice:19,easy:17,intermediate:15,freeride:6})[level]||12;
    let along=0;
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[a,b]=points[i], dx=a-x, dz=b-z, len2=dx*dx+dz*dz;
      if(!len2)continue;
      const segment={x,z,dx,dz,len2,along,piste:line,yaw:atan2(dx,-dz)};
      along+=Math.sqrt(len2);
      if(!type)segments.push(segment);
      insert(type?cables:paths,segment,Math.min(x,a)-32,Math.min(z,b)-32,Math.max(x,a)+32,Math.max(z,b)+32);
    }
  }
  function nearest(lines,x,z,limit){
    let best=null, dist=limit*limit;
    if(!lines)return null;
    for(const s of lines){
      const t=clamp(((x-s.x)*s.dx+(z-s.z)*s.dz)/s.len2,0,1);
      const a=s.x+t*s.dx,b=s.z+t*s.dz;
      const d=(x-a)**2+(z-b)**2;
      if(d<=dist){
        best={piste:s.piste,x:a,z:b,yaw:s.yaw,distance:Math.sqrt(d),along:s.along+t*Math.sqrt(s.len2)};
        dist=d;
      }
    }
    return best;
  }
  world.nearest=(x,z,limit=32)=>nearest(limit>32?segments:paths.get(cell(x,z)),x,z,limit);
  world.area=(x,z)=>polygons.get(cell(x,z))?.find(area=>contains(area.points,x,z));
  const stops=new Map();
  for(const {points} of data.lifts)for(const p of [points[0],points.at(-1)]){
    const [x,z]=p;
    insert(stops,p,x-32,z-32,x+32,z+32);
  }
  const atTerminal=(x,z,r)=>stops.get(cell(x,z))?.some(([a,b])=>(a-x)**2+(b-z)**2<r*r);
  const corridor=(x,z)=>{
    const path=world.nearest(x,z,24);
    return !!(path && path.distance<path.piste.width+5 || world.area(x,z) ||
      nearest(cables.get(cell(x,z)),x,z,12) || atTerminal(x,z,32));
  };
  // Keep the playable pistes, lift structures and exits clear where simplified
  // building envelopes would otherwise extend onto the snow.
  const blocks=new Map();
  world.houses=[];
  world.houseAt=(x,z,margin=0)=>blocks.get(cell(x,z))?.some(p=>
    abs((x-p.x)*p.c-(z-p.z)*p.s)<p.w+margin && abs((x-p.x)*p.s+(z-p.z)*p.c)<p.d+margin);
  const addHouse=([x,z,width,depth,angle,height,venue=false])=>{
    const c=cos(angle),s=sin(angle),w=width/2,d=depth/2;
    if([-w,0,w].some(u=>[-d,0,d].some(v=>corridor(x+c*u+s*v,z-s*u+c*v))))return;
    const r=hypot(w,d)+2;
    const house={x,z,w,d,c,s,height,angle,venue};
    world.houses.push(house);
    insert(blocks,house,x-r,z-r,x+r,z+r);
  };
  world.buildings.forEach(addHouse);
  // Restaurants and bars whose building is gone get a chalet beside the run.
  const venues=data.venues||[];
  chalets(world,venues,(x,z)=>world.water(x,z)||corridor(x,z)).forEach(addHouse);
  world.cleared=(x,z)=>world.water(x,z)||world.houseAt(x,z,1.3)||corridor(x,z);
  // Sample actual lines around the terminal. Prefer a nearby downhill exit
  // with enough space behind the rider for the chase camera.
  world.exit=lift=>{
    const [a,b]=lift.points.at(-1);
    let best,score=Infinity;
    for(let r=14;r<=62;r+=8)for(let k=0;k<24;k++){
      const angle=k*Math.PI/12;
      const path=world.nearest(a+r*sin(angle),b-r*cos(angle),7);
      if(!path)continue;
      const {x,z,yaw,piste}=path, dx=sin(yaw), dz=-cos(yaw);
      if(atTerminal(x,z,11)||atTerminal(x-dx*6,z-dz*6,7))continue;
      const drop=world.ground(x,z)-world.ground(x+dx*18,z+dz*18);
      const cost=hypot(x-a,z-b)+(piste.name?0:8)-clamp(drop,-5,2)*9;
      if(cost<score){score=cost;best=path;}
    }
    if(best){
      const {x,z,yaw}=best;
      const ahead=angle=>world.ground(x+18*sin(angle),z-18*cos(angle));
      // On a crest, turn across the width of the same piste to avoid a short uphill start.
      if(ahead(yaw)>world.ground(x,z)){
        for(const offset of [-.35,.35,-.65,.65]){
          if(ahead(yaw+offset)<ahead(best.yaw))best.yaw=yaw+offset;
        }
      }
      return best;
    }
    const yaw=atan2(world.ground(a-8,b)-world.ground(a+8,b),world.ground(a,b+8)-world.ground(a,b-8));
    return {x:a+16*sin(yaw),z:b-16*cos(yaw),yaw};
  };
  world.venues=placeVenues(world,venues);
  return world;
}

export const liftName=(world,lift)=>lift.name||'Lift '+(world.lifts.indexOf(lift)+1);

export class FreeRide extends RiderMotion {
  constructor(course,board,signal=()=>{},start=course.start){
    super();
    Object.assign(this,{course,board,signal,free:true,time:0,falls:0,score:0,topSpeed:0,start});
    const [[x,z],[a,b]]=start.points;
    const yaw=atan2(a-x,z-b);
    if(start.type){
      this.place(x-18*sin(yaw)+2.8*cos(yaw),z+18*cos(yaw)+2.8*sin(yaw),yaw);
      this.station=start;
    }else{this.place(x,z,yaw);this.piste=start;}
  }
  place(x,z,yaw){
    this.clearMoves();
    Object.assign(this,{x,z,yaw,heading:yaw,speed:0,crash:0,immune:1,air:0,vy:0,grab:0,spin:0,flip:0,
      turn:0,edge:0,slip:0,brake:false,brakeAmount:0,tuck:0,charge:0,previousJump:false,previousTurn:0,ride:null,station:null});
    this.locate();
  }
  locate(){
    const {course:c,x,z}=this;
    const path=c.nearest(x,z);
    this.piste=path && path.distance<=path.piste.width ? path.piste : c.area(x,z);
    this.powder=!this.piste||this.piste.surface==='backcountry';
    this.altitude=c.ground(x,z)+this.air;
    if(this.station && this.speed===0)return;
    let closest=45**2;
    this.station=null;
    for(const lift of c.lifts){
      const [a,b]=lift.points[0], d=(a-x)**2+(b-z)**2;
      if(d<closest){ this.station=lift; closest=d; }
    }
  }
  recover(){
    if(this.ride)return;
    const {x,z,yaw}=this.course.nearest(this.x,this.z,Infinity);
    this.place(x,z,yaw);
  }
  boardLift(){
    if(this.ride){this.unload();return;}
    if(!this.station||this.air||this.crash)return;
    const lift=this.station;
    this.place(...lift.points[0],lift.at(0).yaw);
    this.ride={lift,t:0,seconds:clamp(lift.length/52,7,55)};
    this.travel(0);
  }
  travel(dt){
    const r=this.ride;
    r.t=Math.min(1,r.t+dt/r.seconds);
    const {x,y,z,yaw}=r.lift.at(r.t);
    Object.assign(this,{x,z,yaw,heading:yaw,altitude:y});
    if(r.t>=1)this.unload();
  }
  unload(){
    const {lift}=this.ride;
    const {x,z,yaw}=this.course.exit(lift);
    this.place(x,z,yaw);
    this.signal('land','Summit',liftName(this.course,lift));
  }
  step(dt,keys){
    this.time+=dt;
    if(this.ride)return this.travel(dt);
    const {course:c,board,x,z}=this;
    const steer=keys.steer||0;
    this.immune-=dt;
    if(this.crash){
      this.crash=Math.max(0,this.crash-dt);
      if(!this.crash)this.recover();
      return;
    }
    // The skis point along yaw; the rider travels along heading. On a hard pivot
    // the two split and the skis skid, scrubbing speed. A patient edge at speed
    // keeps them together, which is a carve.
    const surface=a=>c.ground(x+a*sin(this.heading),z-a*cos(this.heading));
    const grade=(surface(-5)-surface(5))/10;
    const flying=this.air>0;
    if(flying){
      const ds=this.flightSpeed*dt;
      this.inAir(dt,keys,steer,surface(ds)-surface(0));
      this.edge*=exp(-dt*3);
    }
    else{
      // Edges bite in over a fraction of a second and let go a little faster.
      const engage=steer && steer*this.turn>=0;
      const rate=engage?(board?4.4:5.4):(board?7.5:9);
      this.turn+=(steer-this.turn)*(1-exp(-dt*rate));
      const yawRate=this.turn*(board?1.88:1.75)/(1+.031*this.speed);
      this.yaw+=yawRate*dt;
      if(this.speed<3)this.heading=this.yaw;
      else{
        // Without input the skis drift toward the fall line on a traverse.
        const rx=cos(this.heading), rz=sin(this.heading);
        const lateral=(c.ground(x-rx*5,z-rz*5)-c.ground(x+rx*5,z+rz*5))/10;
        const drift=lateral*.22*Math.max(0,1-abs(this.turn)*3)*dt;
        this.yaw+=drift; this.heading+=drift;
        const grip=(board?5.6:6.6)*(1+this.speed/15)*(1.2-.45*abs(this.turn));
        this.heading+=wrap(this.yaw-this.heading)*(1-exp(-dt*grip));
      }
      this.slip=wrap(this.yaw-this.heading);
      const lateralG=this.speed*yawRate/9.81;
      const lean=clamp(this.turn*.7+(lateralG*1.6-this.turn*.7)*min(1,this.speed/12),-1,1);
      this.edge+=(lean-this.edge)*(1-exp(-dt*7));
      this.brake=!!keys.brake;
      this.brakeAmount+=((this.brake?1:0)-this.brakeAmount)*(1-exp(-dt*9));
      this.tuck+=((keys.tuck&&!keys.brake?1:0)-this.tuck)*(1-exp(-dt*5));
      const resistance=this.powder?.8:this.piste.surface==='mogul'?1.1:0;
      const scrub=abs(sin(this.slip))*(2+this.speed*.35);
      const drag=.32+resistance+abs(this.turn)*.5+scrub+this.speed**2*(.009-.004*this.tuck);
      // A push sustains a slow traverse over flats and small uphill DEM steps.
      const accel=10*grade/hypot(1,grade)-drag+(keys.tuck?1.6+Math.max(0,12-2*this.speed):0);
      // Braking builds over about a quarter second and fades as you let go,
      // up to 20 m/s². Gravity and tuck don't push while the key is held.
      const braking=20*this.brakeAmount;
      if(this.speed||keys.tuck)this.speed=clamp(this.speed+dt*((this.brake?0:accel)-braking),0,39);
      this.jumpInput(dt,keys,grade);
    }
    this.topSpeed=Math.max(this.speed,this.topSpeed);
    if(!this.speed&&!this.air&&!flying)return;
    const ds=flying?this.flightSpeed*dt:this.speed*dt/hypot(1,grade);
    this.x+=sin(this.heading)*ds;
    this.z-=cos(this.heading)*ds;
    if(Math.max(abs(this.x),abs(this.z))>8900){
      this.recover();this.signal('click','Map edge','Back on piste');return;
    }
    this.locate();
    if(this.immune<=0 && this.air<1.6 && c.obstacle?.(this.x,this.z))this.fall();
  }
}
