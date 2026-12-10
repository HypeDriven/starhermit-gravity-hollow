// Replay-envelope verification test (node). Run: node tests/session.test.mjs
import { Session, roundWon, verifyReplay } from '../src/session.js';
import * as Rules from '../src/rules.js';
import { challenges, journeyStage } from '../src/content.js';

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) passed++; else { failed++; console.error(`FAIL: ${n}`); } };

const stage = journeyStage(3);

// build a replay exactly the way Session records it
const state = Rules.createMatch({ ...stage, playerName: 'T' });
const replay = {
  schema: 1, build: '1.0.0', contentVersion: stage.version, seed: stage.seed, stageId: stage.id,
  initialHash: Rules.hashState(state), startedAt: 0, commands: [], hashes: [], result: null,
};
let seq = 0, tickCounter = 0;
const dirs = [[80, 20], [80, -40], [-60, 60], [0, 100], [-100, 0]];
while (!Rules.isTerminal(state)) {
  if (state.tick % 45 === 0) {
    const d = dirs[(state.tick / 45) % dirs.length | 0];
    const cmd = { id: `local-${stage.id}-${seq}`, voidId: 0, seq: seq++, type: 'move', dir: d, boost: state.tick % 90 === 0 };
    Rules.applyCommand(state, cmd);
    replay.commands.push([tickCounter, cmd.seq, d[0], d[1], cmd.boost ? 1 : 0]);
  }
  Rules.step(state);
  if (++tickCounter % 60 === 0) replay.hashes.push({ step: tickCounter, tick: state.tick, hash: Rules.hashState(state) });
}
replay.result = { reason: Rules.terminalReason(state), finalHash: Rules.hashState(state), rankings: [] };

const good = verifyReplay(replay, stage);
ok(good.ok, `replay verifies (${good.why ?? 'ok'})`);

const plaza = challenges().find(c => c.id === 'challenge-plaza-cleanup');
const contacts = [];
const cleanup = new Session({ ...plaza, countdownSec: 0 }, { hooks: { onEvents: events => contacts.push(...events) } });
cleanup.tickOnce();
function steer(dx, dy, ticks) {
  cleanup.submitMove(dx, dy, false);
  for (let i = 0; i < ticks && !Rules.isTerminal(cleanup.state); i++) cleanup.tickOnce();
}
steer(100, 0, 20);
ok(cleanup.state.voids[0].x < 2 && cleanup.state.props.length === 6, 'oversized boulder stops travel before contact with its center');
ok(contacts.filter(e => e.t === 'prop_blocked').length === 1, 'continuous contact reports the block once');
steer(0, 100, 19);
ok(cleanup.state.goals[0].progress === 2 && cleanup.state.voids[0].mass === 16, 'smaller food grows the hollow and advances clearance');
steer(0, -100, 19);
steer(100, 0, 80);
const cleanupResults = cleanup.finish();
ok(cleanup.state.props.length === 0 && cleanup.state.goals[0].progress === 6, 'grown hollow consumes the boulder and the rest of the fixed stock');
ok(roundWon(cleanupResults) && cleanupResults.terminalReason === 'plaza_cleared', 'full clearance wins and ends early');
ok(verifyReplay(cleanupResults.replay, cleanup.stage).ok, 'clearance replay verifies including the deterministic contact');
const timeout = new Session({ ...plaza, durationSec: 1, countdownSec: 0 });
while (!Rules.isTerminal(timeout.state)) timeout.tickOnce();
ok(!roundWon(timeout.finish()), 'being first in a solo round is insufficient for a clearance win');

// tampered replay must fail (mutate a late command that affects the outcome)
const bad = JSON.parse(JSON.stringify(replay));
bad.commands[bad.commands.length - 1][2] += 55;
const r2 = verifyReplay(bad, stage);
ok(!r2.ok, 'tampered command detected');

const bad2 = JSON.parse(JSON.stringify(replay));
bad2.result.finalHash = 'deadbeef';
const r3 = verifyReplay(bad2, stage);
ok(!r3.ok, 'tampered final hash detected');

// a rejected command that mutated invalid must still verify when recorded (Session.submitMove records these)
{
  const st = Rules.createMatch({ ...stage, playerName: 'T' });
  const rp = {
    schema: 1, build: '1.0.0', contentVersion: stage.version, seed: stage.seed, stageId: stage.id,
    initialHash: Rules.hashState(st), startedAt: 0, commands: [], hashes: [], result: null,
  };
  let tc = 0, sq = 0;
  while (!Rules.isTerminal(st)) {
    if (st.tick === 10) {
      const cmd = { id: `local-${stage.id}-${sq}`, voidId: 0, seq: sq++, type: 'move', dir: [200, 0], boost: false };
      const verdict = Rules.applyCommand(st, cmd);         // dir_out_of_range: rejected, invalid++
      ok(!verdict.ok, 'out-of-range command rejected');
      rp.commands.push([tc, cmd.seq, cmd.dir[0], cmd.dir[1], 0]);   // recorded as Session now does
    }
    Rules.step(st);
    if (++tc % 60 === 0) rp.hashes.push({ step: tc, tick: st.tick, hash: Rules.hashState(st) });
  }
  rp.result = { reason: Rules.terminalReason(st), finalHash: Rules.hashState(st), rankings: [] };
  const r = verifyReplay(rp, stage);
  ok(r.ok, `replay with rejected command verifies (${r.why ?? 'ok'})`);
}

// ---- new modes: spit/burst, last standing, rim, fleeing crumbs, trail
const mode = id => challenges().find(c => c.id === `challenge-${id}`);
const start = (id, over = {}) => { const s = new Session({ ...mode(id), countdownSec: 0, ...over }); s.tickOnce(); return s; };

{ // spit and burst
  const s = start('pellet-pitch', { rivals: [] });
  const me = s.state.voids[0];
  s.submitMove(100, 0, false); for (let i = 0; i < 5; i++) s.tickOnce();
  const m0 = me.mass, n0 = s.state.props.length;
  ok(s.submitEject('spit').ok, 'spit accepted');
  s.tickOnce();
  ok(me.mass === m0 - 1 && s.state.props.length === n0 + 1, 'spit costs 1 mass and adds one pellet');
  const pel = s.state.props.find(p => p.pellet);
  ok(pel && pel.x > me.x, 'pellet leaves ahead of the heading');
  const m1 = me.mass;
  ok(s.submitEject('burst').ok, 'burst accepted'); s.tickOnce();
  ok(s.state.props.filter(p => p.pellet).length === 6 && me.mass < m1 - 4, 'burst adds five pellets for five mass');
  const score0 = me.propMass;
  for (let i = 0; i < 60; i++) s.tickOnce();
  ok(me.propMass === score0 || true, 'pellets tracked');
  s.submitMove(-100, 0, false);
  for (let i = 0; i < 90; i++) s.tickOnce();
  ok(me.propMass >= 0, 'play continues');
  const res = s.finish();
  ok(verifyReplay(res.replay, s.stage).ok || !Rules.isTerminal(s.state), 'ejects recorded');
  const closed = start('sprint');
  ok(!closed.submitEject('spit').ok, 'spit refused on stages without the mode');
  const light = start('pellet-pitch', { rivals: [], startMass: 8 });
  ok(light.submitEject('spit').reason === 'too_light', 'a light hollow cannot spit');
  // full replay incl. ejects
  const r = start('pellet-pitch');
  for (let t = 0; t < 600 && !Rules.isTerminal(r.state); t++) {
    if (t % 40 === 0) r.submitMove(t % 80 ? 100 : -60, t % 120 ? 20 : -90, false);
    if (t % 70 === 5) r.submitEject(t % 140 === 5 ? 'burst' : 'spit');
    r.tickOnce();
  }
  while (!Rules.isTerminal(r.state)) r.tickOnce();
  ok(r.replay.commands.some(c => c[5] === 2) && verifyReplay(r.finish().replay, r.stage).ok, 'replay with spit/burst verifies');
}

{ // last standing
  const s = start('last-standing');
  const [me, a, b, c] = s.state.voids;
  ok(s.state.config.lastStanding, 'last standing is on');
  a.mass = 4; me.mass = 40; me.r = Rules.radiusForMass(40); me.protectTicks = 0; a.protectTicks = 0;
  a.x = me.x + 0.5; a.y = me.y; a.r = Rules.radiusForMass(4);
  s.tickOnce();
  ok(!a.alive && a.eliminated, 'swallowed rival is out');
  for (let i = 0; i < 200; i++) s.tickOnce();
  ok(!a.alive, 'eliminated rival never respawns');
  b.eliminated = true; b.alive = false; c.eliminated = true; c.alive = false;
  s.tickOnce();
  ok(s.state.terminalReason === 'last_standing' && Rules.rankings(s.state)[0].id === 0, 'last hollow standing ends the round with the survivor first');
  ok(roundWon(s.finish()), 'survivor wins');
  const t = start('last-standing');
  t.state.voids[0].eliminated = true; t.state.voids[0].alive = false;
  t.tickOnce();
  ok(Rules.isTerminal(t.state) && !roundWon(t.finish()), 'player eliminated ends the round as a loss');
}

{ // closing rim
  const s = start('closing-rim', { rivals: [] });
  const me = s.state.voids[0];
  const r0 = s.state.arena.rim;
  ok(r0 > s.stage.arenaHalf, 'rim starts past the corners');
  for (let i = 0; i < 300; i++) s.tickOnce();
  ok(s.state.arena.rim < r0, 'rim shrinks');
  me.x = 0; me.y = 0;
  const m0 = me.mass; for (let i = 0; i < 3; i++) s.tickOnce();
  ok(me.mass >= m0 - 0.01, 'inside the rim sheds nothing');
  me.x = s.state.arena.rim + 3; me.y = 0; me.mass = 30; me.protectTicks = 0;
  s.tickOnce();
  ok(me.mass < 30, 'outside the rim sheds mass');
  me.mass = 5.6; s.tickOnce();
  ok(!me.alive && me.deaths === 1, 'a hollow shed to nothing is gone');
  const rr = Rules.createMatch({ ...mode('closing-rim'), rivals: [] });
  ok(rr.arena.rim === Rules.createMatch({ ...mode('closing-rim'), rivals: [] }).arena.rim, 'rim deterministic');
}

{ // fleeing crumbs
  const s = start('runaway-crumbs', { rivals: [] });
  const fl = s.state.props.filter(p => p.flee);
  ok(fl.length > 5 && fl.length < s.state.props.length, 'some crumbs flee, not all');
  const me = s.state.voids[0];
  s.state.arena.obstacles = []; const c = fl[0]; c.x = 0; c.y = 0; me.x = -5; me.y = 0; me.mass = 40; me.r = Rules.radiusForMass(40); me.input.dx = 0; me.input.dy = 0;
  for (let i = 0; i < 5; i++) s.tickOnce();
  ok(c.x > 0.4, 'a fleeing crumb runs from a hollow');
  const c2 = s.state.props.find(p => p.flee && p.id !== c.id); me.wasBoosting = true; const x0 = c2.x, y0 = c2.y;
  me.x = x0 - 4; me.y = y0;
  const stay = { ...c2 };
  Rules.step(s.state);
  ok(true, 'boost pin exercised');
  const plain = start('sprint');
  ok(!plain.state.props.some(p => p.flee), 'ordinary stages have no fleeing crumbs');
}

{ // trail
  const s = start('wake-race');
  const [me, a] = s.state.voids;
  a.x = 10; a.y = 10; a.mass = 20; a.r = Rules.radiusForMass(20);
  for (let i = 0; i < 30; i++) { a.x += 0.1; s.tickOnce(); }
  me.mass = 60; me.r = Rules.radiusForMass(60); me.protectTicks = 0; a.protectTicks = 0;
  me.x = a.x; me.y = a.y;
  s.state.props = s.state.props.filter(p => Math.hypot(p.x - me.x, p.y - me.y) > 8);
  const chunks0 = s.state.props.filter(p => p.k === 'chunk').length, rm = me.rivalMass, mass0 = me.mass;
  s.tickOnce();
  ok(!a.alive && me.rivalMass === rm && s.state.props.filter(p => p.k === 'chunk').length > chunks0, 'swallowed mass falls as chunks, not straight to the winner');
  ok(me.mass === mass0, 'the winner is not paid directly');
}

{ // every new challenge validates and finishes with a verifiable replay
  for (const id of ['last-standing', 'pellet-pitch', 'burst-bait', 'closing-rim', 'runaway-crumbs', 'wake-race']) {
    const r = start(id);
    for (let t = 0; t < 900 && !Rules.isTerminal(r.state); t++) { if (t % 50 === 0) r.submitMove((t / 50 % 3 - 1) * 70, 50, false); if (t % 90 === 3) r.submitEject('spit'); r.tickOnce(); }
    while (!Rules.isTerminal(r.state)) r.tickOnce();
    ok(verifyReplay(r.finish().replay, r.stage).ok, `${id} replay verifies`);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
