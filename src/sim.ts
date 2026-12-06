// Simulation de schémas électriques en logique tout ou rien : réseaux, protections, commandes, relais, récepteurs et mesures.
// Pur (pas de DOM), donc testable sous Node.
import { _, t } from './i18n.js';

/** Nature du courant d'une bobine ou d'un récepteur : alternatif, continu ou universel. */
export type Cur = 'ac' | 'dc' | 'acdc';
/**
 * Appareil posé sur la page.
 * - v : tension nominale (V) ; secondaire d'un transformateur ; tension d'une source continue.
 * - mode : type de réseau, pôles d'un disjoncteur ou d'un différentiel, primaire d'un transformateur, type de capteur,
 *   ou repère de la bobine qui commande un contact séparé.
 * - opt : sensibilité d'un différentiel (mA). pe : réseau avec conducteur de protection. fault : défaut d'isolement à la masse.
 * - on : position manœuvrée (source sous tension, interrupteur fermé, disjoncteur armé, relais thermique déclenché…).
 * - w : puissance (W) d'un récepteur, pour les ampèremètres. delay : temporisation (s).
 */
export interface Part {
  id: string; kind: string; x: number; y: number; label: string; v: number; cur: Cur; delay: number; on: boolean;
  mode: string; opt: string; pe: boolean; fault: boolean; w: number;
}
/** Fil entre deux bornes, notées « idAppareil:borne ». */
export interface Wire { a: string; b: string }
export interface Sim { parts: Part[]; wires: Wire[] }
type Term = [string, number, number];

/** Réseaux : conducteurs actifs et tension entre phases. */
export const NETS: Record<string, { label: string; terms: string[]; u: number }> = {
  '1N230': { label: _('Monophasé 230 V (L + N)'), terms: ['L', 'N'], u: 230 },
  '2x230': { label: _('Bipolaire 2 × 230 V'), terms: ['L1', 'L2'], u: 230 },
  '3x230': { label: _('Triphasé 3 × 230 V'), terms: ['L1', 'L2', 'L3'], u: 230 },
  '3x400': { label: _('Triphasé 3 × 400 V sans neutre'), terms: ['L1', 'L2', 'L3'], u: 400 },
  '3N400': { label: _('Triphasé 3N × 400 V'), terms: ['L1', 'L2', 'L3', 'N'], u: 400 },
};
/** Pôles des disjoncteurs et différentiels : borne d'entrée de chaque pôle (sortie = entrée + 1, ou N2 pour le neutre). */
export const POLES: Record<string, string[]> = {
  '1P': ['1'], '1P+N': ['1', 'N'], '2P': ['1', '3'], '3P': ['1', '3', '5'], '3P+N': ['1', '3', '5', 'N'], '4P': ['1', '3', '5', '7'],
};
const outOf = (n: string) => n === 'N' ? 'N2' : String(Number(n) + 1);
const inOf = (n: string) => n === 'N' ? 'N1' : n;
/** Types de capteur (même contact, symbole différent). */
export const SENSES: Record<string, string> = {
  flotteur: _('Flotteur'), thermostat: _('Thermostat'), pressostat: _('Pressostat'), fincourse: _('Fin de course'), detecteur: _('Détecteur de mouvement'),
};

/**
 * Types d'appareils. terms : [nom, x, y] (y = 0 : borne en haut, sinon en bas) ; coil : bornes de la bobine ou du récepteur ;
 * volts : tensions proposées ; v, cur, delay, on, w : valeurs à la pose ; linked : contact séparé de sa bobine (représentation éclatée).
 */
interface Kind {
  label: string; group: string; prefix: string; w: number; h: number; terms: Term[];
  coil?: [string, string]; volts?: number[]; v?: number; cur?: Cur; delay?: number; on?: boolean; power?: number; linked?: boolean;
}
const VOLTS = [12, 24, 48, 230, 400];
const two = (w = 40, h = 80): Pick<Kind, 'w' | 'h' | 'terms'> => ({ w, h, terms: [['1', w / 2, 0], ['2', w / 2, h]] });
const power3 = (x: number, h: number): Term[] => [0, 1, 2].flatMap(i => [[`${2 * i + 1}`, x + 30 * i, 0], [`${2 * i + 2}`, x + 30 * i, h]] as Term[]);
const coilAt: Term[] = [['A1', 20, 0], ['A2', 20, 100]];
const timed = { w: 110, h: 100, terms: [...coilAt, ['15', 80, 0], ['16', 70, 100], ['18', 90, 100]] as Term[], coil: ['A1', 'A2'] as [string, string],
  volts: VOLTS, v: 230, cur: 'acdc' as Cur, delay: 3, power: 2 };
/** Barre d'alimentation horizontale : 16 points de raccordement dessus (t) et dessous (b), tous reliés. */
const RAIL = 16;

export const GROUPS = [_('Sources'), _('Protection'), _('Commandes'), _('Relais'), _('Automate'), _('Récepteurs'), _('Mesure'), _('Câblage')];
export const KINDS: Record<string, Kind> = {
  reseau: { label: _('Réseau'), group: 'Sources', prefix: 'G', w: 0, h: 60, terms: [], on: true },
  srcdc: { label: _('Source continue'), group: 'Sources', prefix: 'G', w: 120, h: 60, terms: [['+', 20, 60], ['-', 100, 60]], volts: [12, 24, 48], v: 24, cur: 'dc', on: true },
  trafo: { label: _('Transformateur'), group: 'Sources', prefix: 'T', w: 80, h: 100, terms: [['P1', 20, 0], ['P2', 60, 0], ['S1', 20, 100], ['S2', 60, 100]],
    coil: ['P1', 'P2'], volts: [12, 24, 48, 230], v: 24, cur: 'ac' },
  alimdc: { label: _('Alimentation 230 V~ / ⎓'), group: 'Sources', prefix: 'T', w: 80, h: 100, terms: [['L', 20, 0], ['N', 50, 0], ['+', 20, 100], ['-', 60, 100]],
    coil: ['L', 'N'], volts: [12, 24, 48], v: 24, cur: 'ac' },
  disj: { label: _('Disjoncteur'), group: 'Protection', prefix: 'Q', w: 0, h: 80, terms: [], on: true },
  ddr: { label: _('Interrupteur différentiel'), group: 'Protection', prefix: 'Q', w: 0, h: 80, terms: [], on: true },
  fusible: { label: _('Fusible'), group: 'Protection', prefix: 'F', ...two(), on: true },
  thermique: { label: _('Relais thermique'), group: 'Protection', prefix: 'F', w: 100, h: 100, terms: power3(20, 100) },
  disjmoteur: { label: _('Disjoncteur moteur'), group: 'Protection', prefix: 'Q', w: 100, h: 80, terms: power3(20, 80), on: true },
  sectionneur: { label: _('Interrupteur-sectionneur'), group: 'Protection', prefix: 'Q', w: 0, h: 80, terms: [], on: true },
  inter: { label: _('Interrupteur'), group: 'Commandes', prefix: 'S', ...two() },
  vaetvient: { label: _('Va-et-vient'), group: 'Commandes', prefix: 'S', w: 60, h: 80, terms: [['L', 30, 0], ['1', 15, 80], ['2', 45, 80]] },
  permutateur: { label: _('Permutateur'), group: 'Commandes', prefix: 'S', w: 60, h: 80, terms: [['1', 15, 0], ['2', 45, 0], ['3', 15, 80], ['4', 45, 80]] },
  bp: { label: _('Bouton-poussoir marche'), group: 'Commandes', prefix: 'S', ...two() },
  bpf: { label: _('Bouton-poussoir arrêt'), group: 'Commandes', prefix: 'S', ...two() },
  au: { label: _("Arrêt d'urgence"), group: 'Commandes', prefix: 'S', ...two() },
  capteur: { label: _('Capteur'), group: 'Commandes', prefix: 'B', ...two() },
  relais: { label: _('Relais 2 inverseurs'), group: 'Relais', prefix: 'K', w: 140, h: 100, coil: ['A1', 'A2'], volts: VOLTS, v: 24, cur: 'dc', power: 1,
    terms: [...coilAt, ['11', 70, 0], ['12', 60, 100], ['14', 80, 100], ['21', 110, 0], ['22', 100, 100], ['24', 120, 100]] },
  contacteur: { label: _('Contacteur (bobine)'), group: 'Relais', prefix: 'KM', w: 40, h: 100, coil: ['A1', 'A2'], volts: VOLTS, v: 230, cur: 'ac', power: 8, terms: coilAt },
  puissance3: { label: _('Contacts de puissance 3P'), group: 'Relais', prefix: '', w: 100, h: 80, terms: power3(20, 80), linked: true },
  contactNO: { label: _('Contact auxiliaire NO'), group: 'Relais', prefix: '', w: 40, h: 80, terms: [['13', 20, 0], ['14', 20, 80]], linked: true },
  contactNC: { label: _('Contact auxiliaire NC'), group: 'Relais', prefix: '', w: 40, h: 80, terms: [['21', 20, 0], ['22', 20, 80]], linked: true },
  telerupteur: { label: _('Télérupteur'), group: 'Relais', prefix: 'K', w: 100, h: 100, coil: ['A1', 'A2'], volts: VOLTS, v: 230, cur: 'ac', power: 3,
    terms: [...coilAt, ['1', 70, 0], ['2', 70, 100]] },
  tempo: { label: _('Temporisé travail'), group: 'Relais', prefix: 'KT', ...timed },
  temporepos: { label: _('Temporisé repos'), group: 'Relais', prefix: 'KT', ...timed },
  minuterie: { label: _("Minuterie d'escalier"), group: 'Relais', prefix: 'KT', w: 100, h: 100, coil: ['A1', 'A2'], volts: VOLTS, v: 230, cur: 'ac', delay: 60, power: 3,
    terms: [...coilAt, ['1', 70, 0], ['2', 70, 100]] },
  ssr: { label: _('Relais statique'), group: 'Relais', prefix: 'K', w: 100, h: 100, coil: ['A1', 'A2'], volts: [12, 24, 48], v: 24, cur: 'dc', power: 0.5,
    terms: [...coilAt, ['1', 70, 0], ['2', 70, 100]] },
  entree: { label: _('Entrée automate'), group: 'Automate', prefix: 'I', w: 40, h: 80, terms: [['DI', 20, 0], ['M', 20, 80]], coil: ['DI', 'M'],
    volts: [24], v: 24, cur: 'dc', power: 0.1 },
  sortie: { label: _('Sortie automate (relais)'), group: 'Automate', prefix: 'Q', ...two() },
  lampe: { label: _('Lampe / voyant'), group: 'Récepteurs', prefix: 'H', ...two(), coil: ['1', '2'], volts: VOLTS, v: 230, cur: 'acdc', power: 60 },
  sonnerie: { label: _('Sonnerie'), group: 'Récepteurs', prefix: 'H', ...two(), coil: ['1', '2'], volts: VOLTS, v: 230, cur: 'ac', power: 10 },
  resistance: { label: _('Résistance chauffante'), group: 'Récepteurs', prefix: 'E', ...two(), coil: ['1', '2'], volts: VOLTS, v: 230, cur: 'acdc', power: 2000 },
  electrovanne: { label: _('Électrovanne'), group: 'Récepteurs', prefix: 'Y', ...two(60), coil: ['1', '2'], volts: VOLTS, v: 24, cur: 'ac', power: 8 },
  moteur: { label: _('Moteur monophasé'), group: 'Récepteurs', prefix: 'M', w: 80, h: 80, terms: [['1', 20, 0], ['2', 20, 80], ['PE', 60, 0]],
    coil: ['1', '2'], volts: VOLTS, v: 230, cur: 'ac', power: 750 },
  moteur3: { label: _('Moteur triphasé'), group: 'Récepteurs', prefix: 'M', w: 120, h: 80, terms: [['U', 20, 0], ['V', 50, 0], ['W', 80, 0], ['PE', 110, 0]],
    volts: [230, 400], v: 400, power: 4000 },
  voltmetre: { label: _('Voltmètre'), group: 'Mesure', prefix: 'P', ...two() },
  amperemetre: { label: _('Ampèremètre'), group: 'Mesure', prefix: 'P', ...two() },
  rail: { label: _("Barre d'alimentation"), group: 'Câblage', prefix: 'W', w: 20 + 40 * (RAIL - 1) + 20, h: 10,
    terms: Array.from({ length: RAIL }, (_x, i) => [[`t${i}`, 20 + 40 * i, 0], [`b${i}`, 20 + 40 * i, 10]] as Term[]).flat() },
  terre: { label: _('Prise de terre'), group: 'Câblage', prefix: 'E', w: 20, h: 40, terms: [['E', 10, 0]] },
  borne: { label: _('Borne'), group: 'Câblage', prefix: 'X', w: 20, h: 40, terms: [['1', 10, 0], ['2', 10, 40]] },
  /** Renvoi de potentiel : tous les renvois de même repère sont reliés, comme une flèche vers un autre folio. */
  renvoi: { label: _('Renvoi de potentiel'), group: 'Câblage', prefix: 'R', w: 20, h: 30, terms: [['R', 10, 0]] },
};
/** Récepteurs dont la masse peut être mise en défaut : la phase touche la borne PE. */
const FAULTABLE: Record<string, string> = { moteur: '1', moteur3: 'U' };

/** Bornes d'un appareil (certaines dépendent du réseau ou du nombre de pôles). */
export function termsOf(p: Part): Term[] {
  if (p.kind === 'reseau') return [...NETS[p.mode].terms, ...(p.pe ? ['PE'] : [])].map((n, i) => [n, 20 + 30 * i, 60]);
  if (POLED.includes(p.kind)) return POLES[p.mode].flatMap((n, i) => [[inOf(n), 20 + 30 * i, 0], [outOf(n), 20 + 30 * i, 80]] as Term[]);
  return KINDS[p.kind].terms;
}
/** Largeur et hauteur d'un appareil. */
export function sizeOf(p: Part): [number, number] {
  const n = p.kind === 'reseau' ? NETS[p.mode].terms.length + (p.pe ? 1 : 0) : POLED.includes(p.kind) ? POLES[p.mode].length : 0;
  return n ? [Math.max(80, 30 * n + 10), KINDS[p.kind].h] : [KINDS[p.kind].w, KINDS[p.kind].h];
}

/**
 * Appareils qui peuvent commander des contacts séparés. Relais : quand ils sont collés. Appareils manœuvrés (MANUAL) : selon leur position,
 * par exemple le contact auxiliaire d'un disjoncteur fermé ou d'un relais thermique déclenché.
 */
const MANUAL = ['thermique', 'disj', 'ddr', 'disjmoteur', 'sectionneur'];
export const DRIVERS = ['relais', 'contacteur', 'telerupteur', 'tempo', 'temporepos', 'minuterie', ...MANUAL];
/** Le contact séparé p est-il actionné par sa bobine ou son appareil ? */
export function driven(sim: Sim, r: Run, p: Part): boolean {
  const d = driver(sim, p.mode);
  return !!d && (MANUAL.includes(d.kind) ? d.on : r.on.has(d.id));
}
export const driver = (sim: Sim, label: string) => sim.parts.find(p => p.label === label && DRIVERS.includes(p.kind));
const DEFAULT_MODE: Record<string, string> = { reseau: '1N230', disj: '1P+N', ddr: '2P', sectionneur: '3P', trafo: '230', capteur: 'flotteur' };
/** Appareils dont les bornes dépendent du nombre de pôles. */
const POLED = ['disj', 'ddr', 'sectionneur'];

/** Nouvel appareil avec le repère suivant libre : K1, K2… Un contact séparé suit la dernière bobine posée. */
export function newPart(sim: Sim, kind: string, x: number, y: number): Part {
  const k = KINDS[kind], used = new Set(sim.parts.map(p => p.label));
  let n = 1;
  while (used.has(k.prefix + n)) n++;
  return {
    id: crypto.randomUUID(), kind, x, y, label: k.linked ? '' : k.prefix + n, v: k.v ?? 0, cur: k.cur ?? 'ac', delay: k.delay ?? 0, on: k.on ?? false,
    mode: k.linked ? sim.parts.findLast(p => DRIVERS.includes(p.kind))?.label ?? '' : DEFAULT_MODE[kind] ?? '',
    opt: kind === 'ddr' ? '30' : '', pe: kind === 'reseau', fault: false, w: k.power ?? 0,
  };
}

export const term = (sim: Sim, ref: string): [Part, Term] | undefined => {
  const i = ref.lastIndexOf(':'), p = sim.parts.find(p => p.id === ref.slice(0, i));
  const tm = p && termsOf(p).find(([n]) => n === ref.slice(i + 1));
  return p && tm && [p, tm];
};

/**
 * État de la simulation (non enregistré) : boutons maintenus, relais collés, bobines alimentées au calcul précédent,
 * horloge des temporisations, appareils grillés.
 */
export interface Run { pressed: Set<string>; on: Set<string>; coil: Set<string>; since: Map<string, number>; burnt: Set<string> }
export const newRun = (): Run => ({ pressed: new Set(), on: new Set(), coil: new Set(), since: new Map(), burnt: new Set() });

const THREE: [string, string][] = [['1', '2'], ['3', '4'], ['5', '6']];
/** Paires de bornes reliées à l'intérieur d'un appareil selon son état. */
function closed(sim: Sim, p: Part, r: Run): [string, string][] {
  const on = r.on.has(p.id), pressed = r.pressed.has(p.id);
  const act = KINDS[p.kind].linked && driven(sim, r, p);
  switch (p.kind) {
    case 'disj': case 'ddr': case 'sectionneur': return p.on ? POLES[p.mode].map(n => [inOf(n), outOf(n)]) : [];
    case 'disjmoteur': return p.on ? THREE : [];
    case 'fusible': case 'inter': case 'capteur': case 'sortie': return p.on ? [['1', '2']] : [];
    case 'au': return p.on ? [] : [['1', '2']]; // arrêt d'urgence : on = coup de poing enfoncé et verrouillé
    case 'thermique': return THREE; // laisse passer la puissance ; déclenché (on), il commande ses contacts 95-96 / 97-98 séparés
    case 'puissance3': return act ? THREE : [];
    case 'contactNO': return act ? [['13', '14']] : [];
    case 'contactNC': return act ? [] : [['21', '22']];
    case 'vaetvient': return [['L', p.on ? '2' : '1']];
    case 'permutateur': return p.on ? [['1', '4'], ['2', '3']] : [['1', '3'], ['2', '4']];
    case 'bp': return pressed ? [['1', '2']] : [];
    case 'bpf': return pressed ? [] : [['1', '2']];
    case 'relais': return on ? [['11', '14'], ['21', '24']] : [['11', '12'], ['21', '22']];
    case 'telerupteur': case 'minuterie': case 'ssr': return on ? [['1', '2']] : [];
    case 'tempo': case 'temporepos': return [['15', on ? '18' : '16']];
    case 'amperemetre': case 'borne': return [['1', '2']];
    case 'rail': return Array.from({ length: RAIL }, (_x, i) => [`t${i}`, i ? `t${i - 1}` : `b${i}`, `b${i}`]).flatMap(([a, b, c]) => [[a, b], [a, c]] as [string, string][]);
  }
  if (p.fault && FAULTABLE[p.kind]) return [[FAULTABLE[p.kind], 'PE']];
  return [];
}

/** Source électrique : pôles (noms de bornes), tension entre deux pôles, nature du courant. undefined si hors tension. */
interface Src { terms: string[]; volt: (a: string, b: string) => number; ac: boolean }
const isPhase = (n: string) => n.startsWith('L');
function srcOf(p: Part, r: Run): Src | undefined {
  switch (p.kind) {
    case 'reseau': {
      if (!p.on) return;
      const net = NETS[p.mode], hasN = net.terms.includes('N');
      // Phase-terre : tension simple du réseau (avec neutre : 230 V ; sans neutre : U / √3).
      const toEarth = hasN ? 230 : Math.round(net.u / Math.sqrt(3));
      return { terms: [...net.terms, ...(p.pe ? ['PE'] : [])], ac: true, volt: (a, b) => {
        if (a === b) return 0;
        if (isPhase(a) && isPhase(b)) return net.u;
        const other = isPhase(a) ? b : isPhase(b) ? a : '';
        return other === 'N' ? 230 : other === 'PE' ? toEarth : 0;
      } };
    }
    case 'srcdc': return p.on ? { terms: ['+', '-'], ac: false, volt: (a, b) => a === b ? 0 : p.v } : undefined;
    case 'trafo': return r.on.has(p.id) ? { terms: ['S1', 'S2'], ac: true, volt: (a, b) => a === b ? 0 : p.v } : undefined;
    case 'alimdc': return r.on.has(p.id) ? { terms: ['+', '-'], ac: false, volt: (a, b) => a === b ? 0 : p.v } : undefined;
  }
}
/** Tension et nature du courant attendues par un récepteur (primaire d'un transformateur, entrée d'une alimentation). */
const rated = (p: Part): [number, Cur] => p.kind === 'trafo' ? [Number(p.mode), 'ac'] : p.kind === 'alimdc' ? [230, 'ac'] : [p.v, p.cur];

/** Réseaux électriques : chaque borne est rattachée à un représentant (union-find). open : appareil considéré comme ouvert. */
function nets(sim: Sim, r: Run, open?: string) {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    const p = parent.get(x);
    if (p === undefined || p === x) return x;
    const root = find(p);
    parent.set(x, root);
    return root;
  };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const w of sim.wires) union(w.a, w.b);
  for (const p of sim.parts) if (p.id !== open) for (const [a, b] of closed(sim, p, r)) union(`${p.id}:${a}`, `${p.id}:${b}`);
  // La terre est commune : prises de terre et conducteurs PE des réseaux.
  const earth = sim.parts.flatMap(p => p.kind === 'terre' ? [`${p.id}:E`] : p.kind === 'reseau' && p.pe ? [`${p.id}:PE`] : []);
  for (const e of earth.slice(1)) union(earth[0], e);
  const refs = new Map<string, string>();
  for (const p of sim.parts) if (p.kind === 'renvoi' && p.label) {
    const first = refs.get(p.label);
    if (first) union(first, `${p.id}:R`); else refs.set(p.label, `${p.id}:R`);
  }
  return find;
}

type Find = (x: string) => string;
/** Pôles présents sur chaque réseau, notés « idSource:borne ». */
function polesOf(sim: Sim, r: Run, find: Find, dead: Set<string>) {
  const poles = new Map<string, string[]>();
  for (const p of sim.parts) {
    const s = !dead.has(p.id) && srcOf(p, r);
    if (s) for (const tm of s.terms) { const n = find(`${p.id}:${tm}`); poles.set(n, [...poles.get(n) ?? [], `${p.id}:${tm}`]); }
  }
  return poles;
}
const srcId = (pole: string) => pole.slice(0, pole.lastIndexOf(':'));
const tmOf = (pole: string) => pole.slice(pole.lastIndexOf(':') + 1);
const isPE = (pole: string) => tmOf(pole) === 'PE';

/** Sources dont deux conducteurs actifs différents se retrouvent sur un même réseau (la terre n'est pas un conducteur actif). */
function shorted(poles: Map<string, string[]>) {
  const res = new Set<string>();
  for (const ps of poles.values()) {
    const act = ps.filter(x => !isPE(x));
    for (const a of act) if (act.some(b => b !== a && srcId(b) === srcId(a))) res.add(srcId(a));
  }
  return res;
}

/** Tension appliquée entre deux bornes : [pôle a, pôle b, source] d'une même source, ou undefined. */
function across(sim: Sim, r: Run, poles: Map<string, string[]>, find: Find, a: string, b: string) {
  const pa = poles.get(find(a)) ?? [], pb = poles.get(find(b)) ?? [];
  for (const x of pa) for (const y of pb) if (srcId(x) === srcId(y) && tmOf(x) !== tmOf(y)) {
    const src = sim.parts.find(p => p.id === srcId(x))!, s = srcOf(src, r)!;
    return { x, y, s, v: s.volt(tmOf(x), tmOf(y)) };
  }
}
/** Phases d'un même réseau sur les bornes U, V, W d'un moteur triphasé. */
function phases3(sim: Sim, poles: Map<string, string[]>, find: Find, p: Part) {
  return ['U', 'V', 'W'].map(n => (poles.get(find(`${p.id}:${n}`)) ?? []).find(x => isPhase(tmOf(x)) && sim.parts.find(s => s.id === srcId(x))?.kind === 'reseau'));
}

/** Défaut à la terre : une phase touche la terre, ou un récepteur est branché entre une phase et la terre. */
function earthFault(sim: Sim, r: Run, poles: Map<string, string[]>, find: Find): boolean {
  for (const ps of poles.values())
    if (ps.some(x => isPE(x) && ps.some(y => isPhase(tmOf(y)) && srcId(y) === srcId(x)))) return true;
  return sim.parts.some(p => {
    const c = KINDS[p.kind].coil, a = c && across(sim, r, poles, find, `${p.id}:${c[0]}`, `${p.id}:${c[1]}`);
    return !!a && ((isPE(a.x) && isPhase(tmOf(a.y))) || (isPE(a.y) && isPhase(tmOf(a.x))));
  });
}

export interface Result {
  /** Réseau d'une borne. */ net: (ref: string) => string;
  /** Pôles par réseau. */ poles: Map<string, string[]>;
  /** Récepteurs et bobines alimentés correctement. */ live: Set<string>;
  /** Sens de rotation des moteurs triphasés : 1 horaire, -1 antihoraire. */ dir: Map<string, number>;
  /** Lecture des appareils de mesure : tension (V) ou courant (A) ; null si rien à mesurer. ac : alternatif. */
  meters: Map<string, { value: number | null; ac: boolean }>;
  faults: string[];
  /** Une temporisation est en cours : il faut recalculer régulièrement. */ waiting: boolean;
}

/**
 * Calcule l'état stable du montage. Modifie la simulation (un disjoncteur, un fusible ou un différentiel qui déclenche passe à off)
 * et l'état r (relais collés, appareils grillés). now = horloge en ms, pour les temporisations.
 */
export function solve(sim: Sim, r: Run, now: number): Result {
  const events = new Set<string>(), dead = new Set<string>(); // déclenchements : restent signalés jusqu'à la fin du calcul
  const name = (id: string) => sim.parts.find(p => p.id === id)?.label ?? '?';
  /** Premier appareil de protection armé dont l'ouverture fait disparaître le défaut. */
  const breaker = (kinds: string[], still: (find: Find, poles: Map<string, string[]>) => boolean) => sim.parts.find(p => kinds.includes(p.kind) && p.on && (() => {
    const f = nets(sim, r, p.id);
    return !still(f, polesOf(sim, r, f, dead));
  })());
  for (let i = 0; i < 60; i++) {
    const find = nets(sim, r), poles = polesOf(sim, r, find, dead);
    // Court-circuit : le disjoncteur ou le fusible en amont coupe ; sinon la source est mise hors service.
    const short = shorted(poles);
    if (short.size) {
      const q = breaker(['disj', 'disjmoteur', 'fusible'], (_f, ps) => [...short].some(s => shorted(ps).has(s)));
      if (q) {
        q.on = false;
        events.add(q.kind === 'fusible' ? t('Court-circuit : le fusible {n} a fondu.', { n: q.label }) : t('Court-circuit : le disjoncteur {n} a déclenché.', { n: q.label }));
      } else for (const s of short) { dead.add(s); events.add(t('Court-circuit sur {n} sans protection pour le couper.', { n: name(s) })); }
      continue;
    }
    // Défaut à la terre : le différentiel en amont déclenche ; sinon la masse reste sous tension.
    if (earthFault(sim, r, poles, find)) {
      const q = breaker(['ddr'], (f, ps) => earthFault(sim, r, ps, f));
      if (q) { q.on = false; events.add(t("Défaut d'isolement : le différentiel {n} a déclenché.", { n: q.label })); continue; }
      events.add(t("Défaut d'isolement sans différentiel : la masse reste sous tension, danger d'électrocution."));
    }
    const faults = new Set(events);
    for (const ps of poles.values()) {
      const src = new Set(ps.filter(x => !isPE(x)).map(srcId));
      if (src.size > 1) faults.add(t('Deux sources sont reliées ({list}) : tensions mélangées.', { list: [...src].map(name).join(', ') }));
    }
    // Masse en défaut sans terre raccordée.
    for (const p of sim.parts) {
      const pe = p.fault && FAULTABLE[p.kind] && poles.get(find(`${p.id}:PE`));
      if (pe && pe.some(x => isPhase(tmOf(x))) && !pe.some(isPE))
        faults.add(t('{n} : masse sous tension et terre non raccordée, danger d\'électrocution.', { n: p.label }));
    }
    const live = new Set<string>(), dir = new Map<string, number>();
    for (const p of sim.parts) {
      if (p.kind === 'moteur3') {
        // Moteur triphasé : les trois phases d'un même réseau, dans un ordre qui donne le sens de rotation.
        const got = phases3(sim, poles, find, p).filter(Boolean) as string[];
        if (got.length === 3 && new Set(got.map(srcId)).size === 1 && new Set(got.map(tmOf)).size === 3) {
          const s = srcOf(sim.parts.find(x => x.id === srcId(got[0]))!, r)!, v = s.volt(tmOf(got[0]), tmOf(got[1]));
          if (v > p.v * 1.15) r.burnt.add(p.id);
          if (r.burnt.has(p.id)) faults.add(t('{n} a grillé : {v} V sur un appareil prévu pour {r} V.', { n: p.label, v, r: p.v }));
          else if (v < p.v * 0.8) faults.add(t('{n} ne fonctionne pas : {v} V pour un appareil prévu pour {r} V.', { n: p.label, v, r: p.v }));
          else {
            live.add(p.id);
            const [u, w] = got.map(x => Number(tmOf(x).slice(1)));
            dir.set(p.id, (w - u + 3) % 3 === 1 ? 1 : -1);
          }
        } else if (got.length >= 2) faults.add(t('{n} : il manque une phase, le moteur ne peut pas démarrer.', { n: p.label }));
        continue;
      }
      const c = KINDS[p.kind].coil, a = c && across(sim, r, poles, find, `${p.id}:${c[0]}`, `${p.id}:${c[1]}`);
      if (!a) continue;
      const [rv, rc] = rated(p), vars = { n: p.label, v: a.v, r: rv };
      if (a.v > rv * 1.15 || (rc === 'ac' && !a.s.ac)) r.burnt.add(p.id);
      if (r.burnt.has(p.id)) faults.add(rc === 'ac' && !a.s.ac
        ? t('{n} a grillé : bobine pour courant alternatif alimentée en continu.', vars)
        : t('{n} a grillé : {v} V sur un appareil prévu pour {r} V.', vars));
      else if (a.v < rv * 0.8) faults.add(t('{n} ne fonctionne pas : {v} V pour un appareil prévu pour {r} V.', vars));
      else if (rc === 'dc' && a.s.ac) faults.add(t('{n} vibre et ne colle pas : bobine pour courant continu alimentée en alternatif.', vars));
      else live.add(p.id);
    }
    // Relais, temporisations, transformateurs et alimentations suivent leur bobine.
    let changed = false, waiting = false;
    const set = (id: string, on: boolean) => { if (r.on.has(id) !== on) { changed = true; if (on) r.on.add(id); else r.on.delete(id); } };
    for (const p of sim.parts) {
      const coil = live.has(p.id), rising = coil && !r.coil.has(p.id), on = r.on.has(p.id), t0 = r.since.get(p.id);
      switch (p.kind) {
        case 'relais': case 'contacteur': case 'ssr': case 'trafo': case 'alimdc': set(p.id, coil); break;
        case 'telerupteur': if (rising) set(p.id, !on); break; // une impulsion = un changement d'état
        case 'tempo': // retard à l'enclenchement
          if (!coil) { r.since.delete(p.id); set(p.id, false); break; }
          if (t0 === undefined) r.since.set(p.id, now);
          if (now - (t0 ?? now) >= p.delay * 1000) set(p.id, true); else waiting = true;
          break;
        case 'temporepos': // retard à la retombée
          if (coil) { r.since.delete(p.id); set(p.id, true); break; }
          if (!on) break;
          if (t0 === undefined) r.since.set(p.id, now);
          if (now - (t0 ?? now) >= p.delay * 1000) { r.since.delete(p.id); set(p.id, false); } else waiting = true;
          break;
        case 'minuterie': // chaque impulsion relance la durée
          if (rising) { r.since.set(p.id, now); set(p.id, true); }
          else if (on && now - (t0 ?? now) >= p.delay * 1000) set(p.id, false);
          else if (on) waiting = true;
      }
      if (coil) r.coil.add(p.id); else r.coil.delete(p.id);
    }
    if (!changed) return { net: find, poles, live, dir, meters: measure(sim, r, find, poles, live, dead), faults: [...faults], waiting };
  }
  const find = nets(sim, r);
  return { net: find, poles: polesOf(sim, r, find, dead), live: new Set(), dir: new Map(), meters: new Map(), waiting: false,
    faults: [...events, t('Le montage oscille : un relais coupe sa propre alimentation.')] };
}

/**
 * Appareils de mesure. Voltmètre : tension entre ses bornes. Ampèremètre : somme des courants des récepteurs
 * qui s'arrêteraient si on l'enlevait (I = P / U, ou P / (√3 U) en triphasé) ; un transformateur ou une alimentation
 * absorbe la puissance des récepteurs qu'il alimente.
 */
function measure(sim: Sim, r: Run, find: Find, poles: Map<string, string[]>, live: Set<string>, dead: Set<string>) {
  const meters: Result['meters'] = new Map();
  /** Source qui alimente un récepteur, tension et nature du courant, dans un état donné du câblage. */
  const supply = (p: Part, f: Find, ps: Map<string, string[]>) => {
    if (p.kind === 'moteur3') {
      const got = phases3(sim, ps, f, p);
      if (!got.every(Boolean) || new Set(got.map(x => tmOf(x!))).size < 3) return;
      const src = sim.parts.find(s => s.id === srcId(got[0]!))!;
      return { src: src.id, v: srcOf(src, r)!.volt(tmOf(got[0]!), tmOf(got[1]!)) * Math.sqrt(3), ac: true };
    }
    const c = KINDS[p.kind].coil, a = c && across(sim, r, ps, f, `${p.id}:${c[0]}`, `${p.id}:${c[1]}`);
    return a && { src: srcId(a.x), v: a.v, ac: a.s.ac };
  };
  const loads = sim.parts.filter(p => live.has(p.id));
  const watts = (p: Part): number => p.kind === 'trafo' || p.kind === 'alimdc'
    ? loads.filter(l => supply(l, find, poles)?.src === p.id).reduce((s, l) => s + watts(l), 0) : p.w;
  for (const m of sim.parts) {
    if (m.kind === 'voltmetre') {
      const a = across(sim, r, poles, find, `${m.id}:1`, `${m.id}:2`);
      const any = (poles.get(find(`${m.id}:1`)) ?? []).length && (poles.get(find(`${m.id}:2`)) ?? []).length;
      meters.set(m.id, { value: a ? a.v : any ? 0 : null, ac: a ? a.s.ac : true });
    } else if (m.kind === 'amperemetre') {
      const f = nets(sim, r, m.id), ps = polesOf(sim, r, f, dead);
      let amps = 0, ac = true;
      for (const l of loads) {
        const s = supply(l, find, poles);
        if (!s || supply(l, f, ps)) continue; // le récepteur ne dépend pas de cet ampèremètre
        amps += watts(l) / s.v;
        ac = s.ac;
      }
      meters.set(m.id, { value: amps, ac });
    }
  }
  return meters;
}

const CURS: Cur[] = ['ac', 'dc', 'acdc'];
/** Valeur de mode valable pour un type d'appareil. */
function validMode(kind: string, mode: any): string {
  const ok: Record<string, Record<string, unknown>> = { reseau: NETS, disj: POLES, sectionneur: POLES, ddr: { '2P': 1, '4P': 1 }, trafo: { '230': 1, '400': 1 }, capteur: SENSES };
  if (KINDS[kind].linked) return String(mode ?? '');
  if (!ok[kind]) return '';
  return Object.hasOwn(ok[kind], mode) ? mode : DEFAULT_MODE[kind];
}
/** Lit la page de simulation d'un fichier (non fiable) ; undefined si elle est invalide. */
export function parseSim(s: any): Sim | undefined {
  if (!s || !Array.isArray(s.parts) || !Array.isArray(s.wires)) return;
  if (!s.parts.every((p: any) => typeof p?.id === 'string' && Object.hasOwn(KINDS, p.kind) && Number.isFinite(p.x) && Number.isFinite(p.y))) return;
  if (!s.wires.every((w: any) => typeof w?.a === 'string' && typeof w?.b === 'string')) return;
  return {
    parts: s.parts.map((p: any) => {
      const k = KINDS[p.kind];
      return { id: p.id, kind: p.kind, x: p.x, y: p.y, label: String(p.label ?? ''), v: Number(p.v) || (k.v ?? 0),
        cur: CURS.includes(p.cur) ? p.cur : k.cur ?? 'ac', delay: Number(p.delay) || 0, on: !!p.on, mode: validMode(p.kind, p.mode),
        opt: p.kind === 'ddr' ? (p.opt === '300' ? '300' : '30') : '', pe: !!p.pe, fault: !!p.fault, w: Number(p.w) >= 0 ? Number(p.w) : k.power ?? 0 };
    }),
    wires: s.wires.map((w: any) => ({ a: w.a, b: w.b })),
  };
}

/**
 * Exemple en représentation éclatée.
 * Puissance (à gauche) : réseau 3N × 400 V avec terre, différentiel 4P, disjoncteur 3P, contacts KM1, relais thermique,
 * ampèremètre et pompe triphasée raccordée à la terre.
 * Commande (à droite) : disjoncteur 1P+N, alimentation 24 V continu, barres +24 V et 0 V, puis les échelons :
 * thermique → arrêt → marche (auto-maintien par KM1) → bobine KM1 ; voyants d'arrêt et de marche ; voltmètre ;
 * temporisé KT1 qui allume H3 cinq secondes après le démarrage.
 */
export function exampleSim(): Sim {
  const sim: Sim = { parts: [], wires: [] };
  const add = (kind: string, x: number, y: number, set: Partial<Part> = {}) => {
    const p = Object.assign(newPart(sim, kind, x, y), set);
    sim.parts.push(p);
    return p.id;
  };
  // Les bobines d'abord : leurs repères servent aux contacts séparés.
  const KM = add('contacteur', 400, 750, { v: 24, cur: 'dc' }), F = add('thermique', 40, 580);
  const G = add('reseau', 40, 40, { mode: '3N400' }), D = add('ddr', 40, 160, { mode: '4P', opt: '300' }), Q = add('disj', 40, 300, { mode: '3P' });
  const P = add('puissance3', 40, 440, { mode: 'KM1' }), A = add('amperemetre', 40, 720), M = add('moteur3', 40, 840), E = add('terre', 180, 880);
  const Q2 = add('disj', 300, 160, { mode: '1P+N' }), T = add('alimdc', 300, 280);
  const R1 = add('rail', 400, 420, { label: '+24 V' }), R0 = add('rail', 400, 870, { label: '0 V' });
  const FC = add('contactNC', 400, 450, { mode: 'F1' }), S0 = add('bpf', 400, 550, { label: 'S0' }), S1 = add('bp', 400, 650, { label: 'S1' });
  const KA = add('contactNO', 480, 650, { mode: 'KM1' }), KR = add('contactNC', 600, 450, { mode: 'KM1' }), H1 = add('lampe', 600, 550, { v: 24, label: 'H1', w: 1 });
  const KB = add('contactNO', 720, 450, { mode: 'KM1' }), H2 = add('lampe', 720, 550, { v: 24, label: 'H2', w: 1 }), V = add('voltmetre', 840, 600);
  const KC = add('contactNO', 960, 450, { mode: 'KM1' }), KT = add('tempo', 960, 570, { v: 24, delay: 5 }), H3 = add('lampe', 1030, 720, { v: 24, label: 'H3', w: 1 });
  const w = (a: string, b: string) => sim.wires.push({ a, b });
  // Puissance.
  w(`${G}:L1`, `${D}:1`); w(`${G}:L2`, `${D}:3`); w(`${G}:L3`, `${D}:5`); w(`${G}:N`, `${D}:7`);
  w(`${D}:2`, `${Q}:1`); w(`${D}:4`, `${Q}:3`); w(`${D}:6`, `${Q}:5`);
  w(`${Q}:2`, `${P}:1`); w(`${Q}:4`, `${P}:3`); w(`${Q}:6`, `${P}:5`);
  w(`${P}:2`, `${F}:1`); w(`${P}:4`, `${F}:3`); w(`${P}:6`, `${F}:5`);
  w(`${F}:2`, `${A}:1`); w(`${A}:2`, `${M}:U`); w(`${F}:4`, `${M}:V`); w(`${F}:6`, `${M}:W`); w(`${M}:PE`, `${E}:E`);
  // Alimentation de la commande.
  w(`${G}:L1`, `${Q2}:1`); w(`${G}:N`, `${Q2}:N1`); w(`${Q2}:2`, `${T}:L`); w(`${Q2}:N2`, `${T}:N`);
  w(`${T}:+`, `${R1}:t0`); w(`${T}:-`, `${R0}:b0`);
  // Échelons entre +24 V (points b) et 0 V (points t).
  const rung = (x: number) => [`${R1}:b${(x - 420) / 40}`, `${R0}:t${(x - 420) / 40}`];
  const [p1, n1] = rung(420), [p3, n3] = rung(620), [p4, n4] = rung(740), [p5, n5] = rung(860);
  w(p1, `${FC}:21`); w(`${FC}:22`, `${S0}:1`); w(`${S0}:2`, `${S1}:1`); w(`${S1}:2`, `${KM}:A1`); w(`${KM}:A2`, n1);
  w(`${S0}:2`, `${KA}:13`); w(`${KA}:14`, `${S1}:2`); // auto-maintien : KM1 13-14 ponte le bouton marche
  w(p3, `${KR}:21`); w(`${KR}:22`, `${H1}:1`); w(`${H1}:2`, n3); // voyant d'arrêt
  w(p4, `${KB}:13`); w(`${KB}:14`, `${H2}:1`); w(`${H2}:2`, n4); // voyant de marche
  w(p5, `${V}:1`); w(`${V}:2`, n5);
  // Fin de démarrage : KM1 alimente KT1, qui allume H3 après 5 s.
  const [p6, n6] = rung(980), [p7, n7] = rung(1020);
  w(p6, `${KC}:13`); w(`${KC}:14`, `${KT}:A1`); w(`${KT}:A2`, n6);
  w(p7, `${KT}:15`); w(`${KT}:18`, `${H3}:1`); w(`${H3}:2`, n7);
  return sim;
}
