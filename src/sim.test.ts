import test from 'node:test';
import assert from 'node:assert/strict';
import { exampleSim, KINDS, newPart, newRun, parseSim, solve, type Sim } from './sim.js';
import { newProject, parseProject } from './schema.js';

const byLabel = (sim: Sim, l: string) => sim.parts.find(p => p.label === l)!;
const GO: Record<string, [string, string]> = { '1N230': ['L', 'N'], '2x230': ['L1', 'L2'], '3x400': ['L1', 'L2'], '3N400': ['L1', 'N'], srcdc: ['+', '-'] };
/** Petit montage : réseau (ou source continue), puis appareils câblés en chaîne entre deux conducteurs (bobines par A1-A2). */
function chain(net: string, kinds: string[]) {
  const sim: Sim = { parts: [], wires: [] };
  const add = (k: string) => { const p = newPart(sim, k, 0, 0); sim.parts.push(p); return p; };
  const g = add(net === 'srcdc' ? 'srcdc' : 'reseau'), [go, back] = GO[net];
  if (g.kind === 'reseau') g.mode = net;
  let prev = `${g.id}:${go}`;
  for (const k of kinds) {
    const p = add(k), [a, b] = KINDS[k].coil ?? ['1', '2'];
    sim.wires.push({ a: prev, b: `${p.id}:${a}` });
    prev = `${p.id}:${b}`;
  }
  sim.wires.push({ a: prev, b: `${g.id}:${back}` });
  return sim;
}
/** Ajoute une lampe sur le secondaire d'un transformateur. */
function lampOn(sim: Sim, T: string, v: number) {
  const H = newPart(sim, 'lampe', 0, 0);
  H.v = v;
  sim.parts.push(H);
  sim.wires.push({ a: `${T}:S1`, b: `${H.id}:1` }, { a: `${H.id}:2`, b: `${T}:S2` });
  return H;
}

test('simulation : marche-arrêt avec auto-maintien, voyants, mesures et relais thermique', () => {
  const sim = exampleSim(), r = newRun();
  const KM = byLabel(sim, 'KM1'), M = byLabel(sim, 'M1'), S0 = byLabel(sim, 'S0'), S1 = byLabel(sim, 'S1'), F = byLabel(sim, 'F1');
  const H1 = byLabel(sim, 'H1'), H2 = byLabel(sim, 'H2'), A = byLabel(sim, 'P1'), V = byLabel(sim, 'P2');
  let res = solve(sim, r, 0);
  assert.deepEqual(res.faults, []);
  assert.ok(!res.live.has(M.id) && res.live.has(H1.id) && !res.live.has(H2.id), 'à l\'arrêt, voyant d\'arrêt allumé');
  assert.deepEqual(res.meters.get(V.id), { value: 24, ac: false });
  assert.equal(res.meters.get(A.id)!.value, 0);
  r.pressed.add(S1.id);
  res = solve(sim, r, 0);
  assert.ok(res.live.has(KM.id) && res.live.has(M.id) && res.live.has(H2.id) && !res.live.has(H1.id), 'le moteur démarre');
  assert.equal(res.dir.get(M.id), 1);
  assert.ok(Math.abs(res.meters.get(A.id)!.value! - 4000 / (400 * Math.sqrt(3))) < 0.01, 'courant du moteur');
  assert.equal(res.live.has(byLabel(sim, 'H3').id), false, 'fin de démarrage pas encore signalée');
  r.pressed.delete(S1.id);
  assert.ok(solve(sim, r, 0).live.has(M.id), 'auto-maintien');
  assert.ok(solve(sim, r, 5000).live.has(byLabel(sim, 'H3').id), 'H3 après 5 s');
  r.pressed.add(S0.id);
  assert.equal(solve(sim, r, 0).live.has(M.id), false, 'arrêt');
  r.pressed.delete(S0.id);
  assert.equal(solve(sim, r, 0).live.has(M.id), false, 'reste arrêté');
  // Thermique déclenché : impossible de redémarrer.
  F.on = true;
  r.pressed.add(S1.id);
  assert.equal(solve(sim, r, 0).live.has(M.id), false);
  // Réseau coupé : plus rien n'est alimenté.
  F.on = false;
  byLabel(sim, 'G1').on = false;
  res = solve(sim, r, 0);
  assert.equal(res.live.size, 0);
  assert.equal(res.meters.get(V.id)!.value, null);
});

test('simulation : inversion de deux phases et phase manquante', () => {
  const sim = exampleSim(), r = newRun(), M = byLabel(sim, 'M1'), F = byLabel(sim, 'F1');
  const wU = sim.wires.find(w => w.b === `${M.id}:U`)!, wV = sim.wires.find(w => w.b === `${M.id}:V`)!;
  [wU.a, wV.a] = [wV.a, wU.a];
  r.pressed.add(byLabel(sim, 'S1').id);
  assert.equal(solve(sim, r, 0).dir.get(M.id), -1);
  sim.wires = sim.wires.filter(w => w.a !== `${F.id}:6`);
  const res = solve(sim, r, 0);
  assert.equal(res.live.has(M.id), false);
  assert.ok(res.faults.some(f => /il manque une phase/.test(f)));
});

test('simulation : courts-circuits, disjoncteur 2P et fusible', () => {
  const sim = chain('1N230', ['disj', 'inter']), Q = byLabel(sim, 'Q1');
  Q.mode = '2P';
  byLabel(sim, 'S1').on = true;
  let res = solve(sim, newRun(), 0);
  assert.equal(Q.on, false);
  assert.match(res.faults[0], /disjoncteur Q1 a déclenché/);
  const fu = chain('1N230', ['fusible', 'inter']);
  byLabel(fu, 'S1').on = true;
  res = solve(fu, newRun(), 0);
  assert.equal(byLabel(fu, 'F1').on, false);
  assert.match(res.faults[0], /fusible F1 a fondu/);
  const bare = chain('1N230', ['inter']);
  bare.parts[1].on = true;
  assert.match(solve(bare, newRun(), 0).faults[0], /sans protection/);
  // Deux phases reliées sur un réseau triphasé : court-circuit aussi.
  const tri = chain('3x400', ['inter']);
  tri.parts[1].on = true;
  assert.match(solve(tri, newRun(), 0).faults[0], /sans protection/);
});

test('simulation : défaut d\'isolement, différentiel et terre', () => {
  // Moteur monophasé dont la masse est reliée au PE du réseau.
  const build = (kinds: string[]) => {
    const sim = chain('1N230', kinds), g = sim.parts[0], m = sim.parts.find(p => p.kind === 'moteur')!;
    sim.wires.push({ a: `${m.id}:PE`, b: `${g.id}:PE` });
    m.fault = true;
    return sim;
  };
  const withRcd = build(['ddr', 'moteur']), res = solve(withRcd, newRun(), 0);
  assert.equal(byLabel(withRcd, 'Q1').on, false);
  assert.match(res.faults[0], /différentiel Q1 a déclenché/);
  assert.ok(solve(build(['moteur']), newRun(), 0).faults.some(f => /sans différentiel/.test(f)));
  // Exemple : le différentiel 4P déclenche quand la pompe en défaut démarre.
  const ex = exampleSim(), r = newRun();
  byLabel(ex, 'M1').fault = true;
  r.pressed.add(byLabel(ex, 'S1').id);
  assert.ok(solve(ex, r, 0).faults.some(f => /différentiel Q1 a déclenché/.test(f)));
  // Sans le fil de terre de la pompe : la masse reste sous tension.
  const nt = exampleSim(), M = byLabel(nt, 'M1'), rn = newRun();
  nt.wires = nt.wires.filter(w => w.a !== `${M.id}:PE`);
  M.fault = true;
  rn.pressed.add(byLabel(nt, 'S1').id);
  assert.ok(solve(nt, rn, 0).faults.some(f => /M1 : masse sous tension et terre non raccordée/.test(f)));
});

test('simulation : réseaux et transformateurs', () => {
  // Bipolaire 2 × 230 V : une lampe 230 V entre L1 et L2 fonctionne ; en 3 × 400 V elle grille.
  const bi = chain('2x230', ['lampe']);
  assert.ok(solve(bi, newRun(), 0).live.has(byLabel(bi, 'H1').id));
  assert.match(solve(chain('3x400', ['lampe']), newRun(), 0).faults[0], /400 V sur un appareil prévu pour 230 V/);
  // Transformateur 230 / 24 V et 400 / 230 V.
  const t24 = chain('1N230', ['trafo']), H24 = lampOn(t24, byLabel(t24, 'T1').id, 24);
  assert.ok(solve(t24, newRun(), 0).live.has(H24.id));
  const t400 = chain('3x400', ['trafo']), T = byLabel(t400, 'T1');
  T.mode = '400';
  T.v = 230;
  const H230 = lampOn(t400, T.id, 230);
  assert.ok(solve(t400, newRun(), 0).live.has(H230.id));
  T.mode = '230'; // primaire 230 V sur 400 V : grille
  assert.ok(solve(t400, newRun(), 0).faults.some(f => /T1 a grillé/.test(f)));
  // Réseau coupé.
  const off = chain('1N230', ['lampe']);
  off.parts[0].on = false;
  assert.equal(solve(off, newRun(), 0).live.size, 0);
});

test('simulation : tension et nature du courant des bobines', () => {
  const sim = chain('1N230', ['lampe']), r = newRun(), H = byLabel(sim, 'H1');
  assert.ok(solve(sim, r, 0).live.has(H.id));
  H.v = 24;
  assert.match(solve(sim, r, 0).faults[0], /H1 a grillé : 230 V/);
  assert.match(solve(chain('srcdc', ['lampe']), newRun(), 0).faults[0], /ne fonctionne pas : 24 V/);
  // Relais 24 V continu (défaut) : fonctionne en continu ; un relais 230 V continu vibre sur le réseau.
  const dc = chain('srcdc', ['relais']);
  assert.ok(solve(dc, newRun(), 0).live.has(byLabel(dc, 'K1').id));
  const ac = chain('1N230', ['relais']);
  byLabel(ac, 'K1').v = 230;
  assert.match(solve(ac, newRun(), 0).faults[0], /vibre et ne colle pas/);
  // Bobine de contacteur alternative dans l'exemple en 24 V continu : grille au démarrage.
  const ex = exampleSim(), rr = newRun();
  byLabel(ex, 'KM1').cur = 'ac';
  rr.pressed.add(byLabel(ex, 'S1').id);
  assert.ok(solve(ex, rr, 0).faults.some(f => /KM1 a grillé : bobine pour courant alternatif alimentée en continu/.test(f)));
  // Bobine universelle.
  const uni = chain('srcdc', ['tempo']);
  byLabel(uni, 'KT1').v = 24;
  assert.deepEqual(solve(uni, newRun(), 0).faults, []);
});

test('simulation : va-et-vient et permutateur', () => {
  // Réseau → va-et-vient S1 → (2 navettes) → permutateur S2 → (2 navettes) → va-et-vient S3 → lampe → retour.
  const sim: Sim = { parts: [], wires: [] };
  const add = (k: string) => { const p = newPart(sim, k, 0, 0); sim.parts.push(p); return p; };
  const g = add('reseau'), a = add('vaetvient'), m = add('permutateur'), b = add('vaetvient'), h = add('lampe');
  const w = (x: string, y: string) => sim.wires.push({ a: x, b: y });
  w(`${g.id}:L`, `${a.id}:L`); w(`${a.id}:1`, `${m.id}:1`); w(`${a.id}:2`, `${m.id}:2`);
  w(`${m.id}:3`, `${b.id}:1`); w(`${m.id}:4`, `${b.id}:2`); w(`${b.id}:L`, `${h.id}:1`); w(`${h.id}:2`, `${g.id}:N`);
  const lit = () => solve(sim, newRun(), 0).live.has(h.id);
  assert.equal(lit(), true);
  // Chaque commande inverse l'état de la lampe.
  for (const s of [a, m, b, a, m]) { const before = lit(); s.on = !s.on; assert.equal(lit(), !before); }
});

test('simulation : télérupteur, temporisations et minuterie', () => {
  const sim = chain('1N230', ['bp', 'telerupteur']), r = newRun();
  const S = byLabel(sim, 'S1'), K = byLabel(sim, 'K1');
  const pulse = (now = 0) => { r.pressed.add(S.id); solve(sim, r, now); r.pressed.delete(S.id); solve(sim, r, now); return r.on.has(K.id); };
  assert.equal(pulse(), true);
  assert.equal(pulse(), false);
  // Temporisé travail de 3 s.
  const ts = chain('1N230', ['inter', 'tempo']), tr = newRun(), KT = byLabel(ts, 'KT1');
  byLabel(ts, 'S1').on = true;
  assert.equal(solve(ts, tr, 1000).waiting, true);
  solve(ts, tr, 3999);
  assert.equal(tr.on.has(KT.id), false);
  solve(ts, tr, 4000);
  assert.equal(tr.on.has(KT.id), true);
  // Temporisé repos de 3 s : colle tout de suite, retombe 3 s après la coupure.
  const rs = chain('1N230', ['inter', 'temporepos']), rr = newRun(), KR = byLabel(rs, 'KT1'), SR = byLabel(rs, 'S1');
  SR.on = true;
  solve(rs, rr, 0);
  assert.equal(rr.on.has(KR.id), true);
  SR.on = false;
  assert.equal(solve(rs, rr, 1000).waiting, true);
  solve(rs, rr, 3999);
  assert.equal(rr.on.has(KR.id), true);
  solve(rs, rr, 4000);
  assert.equal(rr.on.has(KR.id), false);
  // Minuterie de 60 s : une impulsion allume, une nouvelle impulsion relance la durée.
  const ms = chain('1N230', ['bp', 'minuterie']), mr = newRun(), KM = byLabel(ms, 'KT1'), SM = byLabel(ms, 'S1');
  const push = (now: number) => { mr.pressed.add(SM.id); solve(ms, mr, now); mr.pressed.delete(SM.id); solve(ms, mr, now); };
  push(0);
  push(50_000);
  solve(ms, mr, 100_000);
  assert.equal(mr.on.has(KM.id), true);
  solve(ms, mr, 110_000);
  assert.equal(mr.on.has(KM.id), false);
});

test('simulation : sources mélangées et oscillation', () => {
  const sim = exampleSim(), G = byLabel(sim, 'G1'), T = byLabel(sim, 'T1');
  sim.wires.push({ a: `${G.id}:L2`, b: `${T.id}:-` });
  assert.ok(solve(sim, newRun(), 0).faults.some(f => /Deux sources sont reliées \(G1, T1\)/.test(f)));
  const osc: Sim = { parts: [], wires: [] };
  const g = newPart(osc, 'srcdc', 0, 0), k = newPart(osc, 'relais', 0, 0);
  osc.parts.push(g, k);
  osc.wires.push({ a: `${g.id}:+`, b: `${k.id}:11` }, { a: `${k.id}:12`, b: `${k.id}:A1` }, { a: `${k.id}:A2`, b: `${g.id}:-` });
  assert.match(solve(osc, newRun(), 0).faults.at(-1)!, /oscille/);
});

test('simulation : composants d\'armoire (disjoncteur moteur, sectionneur, automate, relais statique, bornes, renvois)', () => {
  // Disjoncteur moteur + contact auxiliaire : retour de marche vers une entrée automate 24 V.
  const sim: Sim = { parts: [], wires: [] };
  const add = (k: string, set = {}) => { const p = Object.assign(newPart(sim, k, 0, 0), set); sim.parts.push(p); return p; };
  const G = add('srcdc'), Q = add('disjmoteur'), aux = add('contactNO', { mode: 'Q1' }), X = add('borne'), I = add('entree');
  const w = (a: string, b: string) => sim.wires.push({ a, b });
  w(`${G.id}:+`, `${aux.id}:13`); w(`${aux.id}:14`, `${X.id}:1`); w(`${X.id}:2`, `${I.id}:DI`); w(`${I.id}:M`, `${G.id}:-`);
  assert.ok(solve(sim, newRun(), 0).live.has(I.id), 'disjoncteur moteur fermé : entrée active');
  Q.on = false;
  assert.equal(solve(sim, newRun(), 0).live.has(I.id), false, 'disjoncteur ouvert : entrée inactive');
  // Entrée 24 V sur 230 V : grillée.
  const ac = chain('1N230', ['entree']);
  assert.match(solve(ac, newRun(), 0).faults[0], /I1 a grillé : 230 V/);
  // Sortie automate → relais statique 24 V ⎓ → résistance 230 V, avec renvois de potentiel.
  const h: Sim = { parts: [], wires: [] };
  const a2 = (k: string, set = {}) => { const p = Object.assign(newPart(h, k, 0, 0), set); h.parts.push(p); return p; };
  const N = a2('reseau'), D = a2('srcdc'), O = a2('sortie'), K = a2('ssr'), E = a2('resistance'), R1 = a2('renvoi', { label: 'L' }), R2 = a2('renvoi', { label: 'L' });
  const x = (a: string, b: string) => h.wires.push({ a, b });
  x(`${D.id}:+`, `${O.id}:1`); x(`${O.id}:2`, `${K.id}:A1`); x(`${K.id}:A2`, `${D.id}:-`);
  x(`${N.id}:L`, `${R1.id}:R`); x(`${R2.id}:R`, `${K.id}:1`); x(`${K.id}:2`, `${E.id}:1`); x(`${E.id}:2`, `${N.id}:N`);
  assert.equal(solve(h, newRun(), 0).live.has(E.id), false);
  O.on = true;
  assert.ok(solve(h, newRun(), 0).live.has(E.id), 'sortie forcée : la résistance chauffe');
  R2.label = 'L2';
  assert.equal(solve(h, newRun(), 0).live.has(E.id), false, 'renvois de repères différents : pas reliés');
  // Sectionneur 4P : bornes selon les pôles ; un court-circuit derrière lui n'est pas coupé par lui.
  const sc = chain('1N230', ['sectionneur', 'inter']);
  byLabel(sc, 'S1').on = true;
  assert.match(solve(sc, newRun(), 0).faults[0], /sans protection/);
});

test('simulation : lecture de fichier', () => {
  const sim = exampleSim();
  assert.deepEqual(parseSim(JSON.parse(JSON.stringify(sim))), sim);
  assert.deepEqual(parseProject(JSON.stringify({ ...newProject(), sim })).sim, sim, 'enregistrée avec le projet');
  assert.deepEqual(parseProject(JSON.stringify({ ...newProject(), sim: undefined })).sim, { parts: [], wires: [] }, 'anciens fichiers');
  assert.throws(() => parseProject(JSON.stringify({ ...newProject(), sim: { parts: 1 } })));
  assert.equal(parseSim({ parts: [{ id: 'x', kind: 'constructor', x: 0, y: 0 }], wires: [] }), undefined);
  assert.equal(parseSim({ parts: [], wires: [{ a: 1 }] }), undefined);
  const p = parseSim({ parts: [{ id: 'x', kind: 'relais', x: 0, y: 0, cur: 'xx' }, { id: 'y', kind: 'reseau', x: 0, y: 0, mode: '__proto__' }], wires: [] })!.parts;
  assert.equal(p[0].cur, 'dc');
  assert.equal(p[1].mode, '1N230');
});
