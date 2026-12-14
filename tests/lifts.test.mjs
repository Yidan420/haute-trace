import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from '../dist/vendor/three.module.js';
import { makeScenery } from '../dist/scenery.js';
import { readFileSync } from 'node:fs';
import { buildLifts, prepareLifts, liftKind } from '../dist/lifts.js';
import { withDetails } from '../dist/resort.js';

test('lift travel uses horizontal distance through each bend and duplicate vertex', () => {
  const lift = {type:'chair_lift', points:[[10, 5], [10, -95], [10, -95], [310, -95]]};
  prepareLifts({lifts:[lift], ground: (x,z) => 1800 + .2*x - .1*z});
  assert.equal(lift.length, 400);
  for (const [t,x,z] of [[0,10,5], [.25,10,-95], [.5,110,-95], [1,310,-95]]) {
    const p = lift.at(t);
    assert.deepEqual([p.x,p.z], [x,z]);
    assert.ok(Number.isFinite(p.y));
  }
  assert.equal(lift.at(0).yaw, 0);
  assert.equal(lift.at(.25).yaw, Math.PI/4);
  assert.equal(lift.at(1).yaw, Math.PI/2);
});

test('only Perce-Neige passes below the ridge between the two stations', () => {
  const [tunnel, surface] = ['Funiculaire Perce-Neige', "Funiculaire Les Arcs' Express"]
    .map(name => ({type:'funicular', name, points:[[0,0],[1000,0]]}));
  const ground = x => 2100 + .25*x + 80*Math.sin(Math.PI*x/1000);
  prepareLifts({ground, lifts:[tunnel, surface]});
  for (const t of [0,1]) assert.deepEqual(tunnel.at(t), surface.at(t));
  assert.equal(tunnel.underground, true);
  assert.equal(surface.underground, false);
  assert.ok(tunnel.at(.5).y < ground(500)-70);
  assert.ok(surface.at(.5).y > ground(500));
});

test('both ends stay at boarding height and aerial spans clear convex terrain', () => {
  const ground = x => 1800 + .4*x + 24*Math.exp(-((x-130)**2)/400);
  const lift = {type:'gondola', points:[[0,0],[360,0]]};
  prepareLifts({ground, lifts:[lift]});
  for (let i=0; i<=360; i++) {
    const {x,y,z} = lift.at(i/360);
    const clearance = y - ground(x,z);
    assert.ok(clearance >= 2.6, `Clearance at ${i}m was ${clearance}`);
    if (i===0 || i===360) assert.ok(clearance < 3);
  }
});

test('chair and gondola vehicles follow the occupied lane through the last tower', t => {
  globalThis.document = {createElement: () => ({ getContext: () => ({ fillText() {}, fillRect() {} }) })};
  t.after(() => { delete globalThis.document; });
  const models = makeScenery();
  for (const type of ['chair_lift','gondola']) {
    const lift = {type, name:'Test', points:[[20,80],[30,-100],[40,-300]]};
    const world = prepareLifts({lifts:[lift], ground:(x,z) => 2100-.3*z});
    const scene = new Group();
    const update = buildLifts(world, scene, models);
    for (const fraction of [0,.5,1]) {
      const p = lift.at(fraction);
      update({...p, time:30*fraction, board:fraction>0, ride:{lift,t:fraction}});
      const vehicles = scene.children.find(o => o.isInstancedMesh && o.count>0 && /^(chairs|cabins)/.test(o.name));
      const data = vehicles.instanceMatrix.array;
      assert.ok(data.every(Number.isFinite));
      const centerY = data[13] - (type==='gondola'?2.9:0);
      assert.ok(Math.hypot(data[12]-p.x,centerY-p.y,data[14]-p.z) < .001);
    }
    update({x:9000,z:9000,time:100,ride:null});
    assert.ok(scene.children.every(o => !o.visible || o.geometry.drawRange.count===0));
  }
});

test('each lift is modelled as the real one: seats, grip and cabin size', () => {
  assert.deepEqual(liftKind({type:'chair_lift', seats:8}), {seats:8, bubble:false, detachable:true, code:'TSD 8'});
  assert.deepEqual(liftKind({type:'chair_lift', seats:3, detachable:false}), {seats:3, bubble:false, detachable:false, code:'TSF 3'});
  assert.equal(liftKind({type:'chair_lift'}).code, 'TSD 4');
  assert.equal(liftKind({type:'chair_lift', seats:4, bubble:true}).bubble, true);
  assert.equal(liftKind({type:'gondola', seats:10}).code, 'TC 10');
  const small = liftKind({type:'cable_car', seats:15}), tram = liftKind({type:'cable_car', seats:116});
  assert.ok(small.cabin >= 1.15 && tram.cabin > small.cabin && tram.cabin <= 2.6);
  assert.equal(liftKind({type:'t-bar'}).code, 'TK');
});

test('lift details join their lift by OpenStreetMap way and never replace its own fields', () => {
  const lifts = [{type:'chair_lift', name:'Tommeuses', sources:['way/1']}, {type:'gondola', name:'Untagged', sources:['way/2']}];
  const [joined, bare] = withDetails(lifts, {'way/1':{seats:8, capacity:4500, name:'Wrong'}});
  assert.equal(joined.seats, 8);
  assert.equal(joined.name, 'Tommeuses');
  assert.equal(bare.seats, undefined);
  assert.equal(lifts[0].seats, undefined);
});

for (const resort of ['tignes', 'les-arcs']) test(`${resort} · chairs carry real seat counts and every tagged lift is on the map`, () => {
  const read = file => JSON.parse(readFileSync(new URL(`../dist/data/${file}`, import.meta.url)));
  const {lifts} = read(`${resort}.json`), details = read(`${resort}-lift-details.json`);
  const ways = new Set(lifts.flatMap(l => l.sources));
  for (const way of Object.keys(details)) assert.ok(ways.has(way), way);
  const chairs = withDetails(lifts, details).filter(l => l.type === 'chair_lift');
  const tagged = chairs.filter(l => l.seats);
  assert.ok(tagged.length >= chairs.length*.85, `${tagged.length} of ${chairs.length}`);
  for (const l of tagged) assert.ok(l.seats >= 2 && l.seats <= 8, `${l.name} ${l.seats}`);
});

test('bubble chairs come up closed and go down open, and trams shuttle instead of looping', t => {
  globalThis.document = {createElement: () => ({ getContext: () => ({ fillText() {}, fillRect() {} }) })};
  t.after(() => { delete globalThis.document; });
  const chair = {type:'chair_lift', name:'Lanches', seats:4, bubble:true, points:[[0,0],[0,-600]]};
  const tram = {type:'cable_car', name:'Tram', seats:116, points:[[300,0],[300,-1200]]};
  const world = prepareLifts({lifts:[chair, tram], ground:(x,z) => 2000-.3*z});
  const scene = new Group(), update = buildLifts(world, scene, makeScenery());
  const mesh = name => scene.children.find(o => o.name === name);
  update({x:0, z:-300, time:10, ride:null});
  assert.ok(mesh('bubbles-down').count > 0 && mesh('bubbles-up').count > 0);
  assert.equal(mesh('bubbles-down').count, mesh('chairs-4').count - mesh('bubbles-up').count);
  assert.ok(chair.towers.length > 2 && chair.towers.every((t,i,a) => t > 0 && t < 1 && (!i || t > a[i-1])));
  // The tram's phase passes 1 and the cabin comes back down instead of jumping to the bottom.
  const cabinZ = time => {
    update({x:300, z:-600, time, ride:null});
    const cabins = mesh('cabins'), zs = [];
    // The cabin on the first track; the other one runs 5.6 m beside it.
    for (let i=0; i<cabins.count; i++) if (cabins.instanceMatrix.array[16*i+12] < 302) zs.push(cabins.instanceMatrix.array[16*i+14]);
    assert.equal(zs.length, 1);
    return zs[0];
  };
  const lap = tram.length/5.8;
  assert.ok(Math.abs(cabinZ(lap*.95) - cabinZ(lap*1.05)) < 120);
});
