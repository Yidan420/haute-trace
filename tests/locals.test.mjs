import test from 'node:test';
import assert from 'node:assert/strict';
import { routes, along, spawnPoint, LOCALS } from '../dist/locals.js';

const world = {pistes:[
  {name:'Long', width:30, points:[[0,0],[0,-400],[300,-700]]},
  {name:'Narrow path', width:4, points:[[50,0],[50,-500]]},
  {name:'Stub', width:20, points:[[80,0],[80,-60]]},
]};

test('other skiers use wide pistes long enough for a few turns', () => {
  const list = routes(world);
  assert.deepEqual(list.map(r => r.piste.name), ['Long']);
  assert.ok(Math.abs(list[0].length - (400 + Math.hypot(300,300))) < 1e-9);
});

test('a skier follows the piste line and faces down it', () => {
  const [route] = routes(world);
  const start = along(route, 0), bend = along(route, 400), end = along(route, route.length + 50);
  assert.deepEqual([start.x, start.z, start.half], [0, 0, 15]);
  assert.equal(start.yaw, 0);
  assert.deepEqual([bend.x, bend.z], [0, -400]);
  assert.ok(Math.abs(end.x - 300) < 1e-9 && Math.abs(end.z + 700) < 1e-9);
  assert.ok(Math.abs(along(route, 500).yaw - Math.PI/4) < 1e-9);
});

test('new skiers appear near the rider but never on top of them', () => {
  const list = routes(world);
  let seed = 7;
  const random = () => (seed = (seed*16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) {
    const spot = spawnPoint(list, 0, -300, random);
    if (!spot) continue;
    const p = along(spot.route, spot.s), d = Math.hypot(p.x, p.z + 300);
    assert.ok(d > LOCALS.gap && d < LOCALS.near, `spawned ${d} m away`);
  }
  assert.equal(spawnPoint(list, 5000, 5000, random), null);
});
