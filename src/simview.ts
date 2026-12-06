// Page « Simulation » : poser des appareils, tirer des fils et manœuvrer les commandes ; le montage est recalculé à chaque action.
// Symboles d'après la CEI 60617 (contacts, bobines, organes de commande, protections, récepteurs, mesure).
import { esc } from './schema.js';
import {
  DRIVERS, driven, driver, exampleSim, GROUPS, KINDS, NETS, newPart, newRun, parseSim, POLES, SENSES, sizeOf, solve, term, termsOf,
  type Cur, type Part, type Result, type Sim,
} from './sim.js';
import { t, _ } from './i18n.js';

const W = 2400, H = 1600, GRID = 20; // surface de dessin, assez grande pour une armoire complète
const CURS: [Cur, string][] = [['ac', _('Alternatif ~')], ['dc', _('Continu ⎓')], ['acdc', _('Universel ~ / ⎓')]];
const SIGN: Record<Cur, string> = { ac: '~', dc: '⎓', acdc: '~/⎓' };
/** Appareils manœuvrés d'un clic (bascule) ; les boutons-poussoirs restent enfoncés tant qu'on maintient la souris. */
const TOGGLE = ['reseau', 'srcdc', 'disj', 'ddr', 'disjmoteur', 'sectionneur', 'sortie', 'fusible', 'au', 'inter', 'capteur', 'vaetvient', 'permutateur', 'thermique'];
const SOURCES = ['reseau', 'srcdc'];
let run = newRun();
let sel: string | undefined; // appareil sélectionné
let from: string | undefined; // borne de départ du fil en cours
let grab: { id: string; dx: number; dy: number; x0: number; y0: number; moved: boolean } | undefined;
let pan: { x: number; y: number } | undefined; // déplacement de la vue (bouton du milieu)
let vb: number[] | undefined; // vue affichée (zoom) ; undefined : cadrer le montage au prochain affichage
let grid = true; // grille de points affichée
let waiting = false; // une temporisation tourne : on recalcule régulièrement
let ctx: { get: () => Sim; set: (s: Sim) => void; changed: () => void; head: HTMLElement; body: HTMLElement; print: (svg: string, box: number[]) => void };

const sim = () => ctx.get();
const part = (id?: string) => sim().parts.find(p => p.id === id);
const snap = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v / GRID) * GRID));
const paint = () => { ctx.body.innerHTML = simBody(); };
const paintHead = () => { ctx.head.innerHTML = simHead(); };
const options = (list: [string, string][], v: string) => list.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
const check = (prop: string, on: boolean, label: string) => `<label><input type="checkbox" data-simprop="${prop}"${on ? ' checked' : ''}> ${label}</label>`;

/** Repère affiché : celui de la bobine qui commande un contact séparé. */
const shown = (p: Part) => KINDS[p.kind].linked ? p.mode || '?' : p.label;
/** Nom de borne affiché : un contact commandé par un relais thermique porte les numéros 95-96 / 97-98. */
function termName(p: Part, n: string): string {
  if (p.kind !== 'contactNO' && p.kind !== 'contactNC') return n;
  return driver(sim(), p.mode)?.kind === 'thermique' ? ({ 13: '97', 14: '98', 21: '95', 22: '96' } as Record<string, string>)[n] : n;
}
/** Désignation courte d'un réseau : « 3N ~ 400 V ». */
const netName = (mode: string) => {
  const n = NETS[mode], ph = n.terms.filter(x => x !== 'N').length;
  return `${ph}${n.terms.includes('N') ? 'N' : ''} ~ ${n.u} V`;
};

/** Réinitialise l'état électrique (relais, appareils grillés) et la sélection, par exemple à l'ouverture d'un autre projet. */
export function resetSim() { run = newRun(); sel = from = vb = undefined; }
/** Vue qui englobe tous les appareils (avec la place des repères à droite), ou toute la page si elle est vide. */
function fitBox(): number[] {
  const ps = sim().parts;
  if (!ps.length) return [0, 0, W, H];
  const x1 = Math.min(...ps.map(p => p.x)) - 40, y1 = Math.min(...ps.map(p => p.y)) - 40;
  const x2 = Math.max(...ps.map(p => p.x + sizeOf(p)[0])) + 120, y2 = Math.max(...ps.map(p => p.y + sizeOf(p)[1])) + 40;
  return [x1, y1, x2 - x1, y2 - y1];
}

function props(p: Part): string {
  const k = KINDS[p.kind];
  const drivers = sim().parts.filter(x => DRIVERS.includes(x.kind)).map(x => [x.label, `${x.label} (${t(KINDS[x.kind].label)})`] as [string, string]);
  const vLabel = p.kind === 'trafo' ? t('Tension secondaire') : p.kind === 'alimdc' ? t('Tension de sortie') : t('Tension');
  return `<b>${esc(shown(p))}</b> <span class="hint">${t(k.label)}</span>
    ${k.linked ? `<label>${t('Commandé par')} <select data-simprop="mode">${options([['', '—'], ...drivers], p.mode)}</select></label>`
      : `<label>${t('Repère')} <input class="short2" data-simprop="label" value="${esc(p.label)}"></label>`}
    ${p.kind === 'reseau' ? `<label>${t('Type de réseau')} <select data-simprop="mode">${options(Object.entries(NETS).map(([m, n]) => [m, t(n.label)]), p.mode)}</select></label>
      ${check('pe', p.pe, t('Terre (PE)'))}` : ''}
    ${p.kind === 'disj' || p.kind === 'sectionneur' ? `<label>${t('Pôles')} <select data-simprop="mode">${options(Object.keys(POLES).map(m => [m, m]), p.mode)}</select></label>` : ''}
    ${p.kind === 'ddr' ? `<label>${t('Pôles')} <select data-simprop="mode">${options([['2P', '2P'], ['4P', '4P']], p.mode)}</select></label>
      <label>${t('Sensibilité')} <select data-simprop="opt">${options([['30', '30 mA'], ['300', '300 mA']], p.opt)}</select></label>` : ''}
    ${p.kind === 'trafo' ? `<label>${t('Primaire')} <select data-simprop="mode">${options([['230', '230 V'], ['400', '400 V']], p.mode)}</select></label>` : ''}
    ${k.volts ? `<label>${vLabel} <select data-simprop="v">${options(k.volts.map(v => [String(v), `${v} V`]), String(p.v))}</select></label>` : ''}
    ${k.coil && p.kind !== 'trafo' && p.kind !== 'alimdc' ? `<label>${t('Courant')} <select data-simprop="cur">${options(CURS.map(([c, l]) => [c, t(l)]), p.cur)}</select></label>` : ''}
    ${k.delay !== undefined ? `<label>${t('Temporisation')} <input type="number" min="0" step="0.5" class="short2" data-simprop="delay" value="${p.delay}"> s</label>` : ''}
    ${k.group === 'Récepteurs' ? `<label>${t('Puissance (W)')} <input type="number" min="0" step="10" class="short2" data-simprop="w" value="${p.w}"></label>` : ''}
    ${p.kind === 'moteur' || p.kind === 'moteur3' ? check('fault', p.fault, t("Défaut d'isolement")) : ''}
    ${p.kind === 'capteur' ? `<label>${t('Type de capteur')} <select data-simprop="mode">${options(Object.entries(SENSES).map(([m, l]) => [m, t(l)]), p.mode)}</select></label>` : ''}
    <button data-sim="delete">${t('Supprimer')}</button>`;
}

export function simHead(): string {
  const p = part(sel);
  const palette = GROUPS.map(g => `<div class="tools"><span class="grp">${t(g)}</span>${Object.entries(KINDS).filter(([, d]) => d.group === g)
    .map(([kind, d]) => `<button data-sim-add="${kind}">${t(d.label)}</button>`).join('')}</div>`).join('');
  const powered = sim().parts.some(x => SOURCES.includes(x.kind) && x.on);
  return `${palette}
    <div class="tools sim-tools"><button data-sim="power" class="${powered ? 'danger' : 'primary'}">${powered ? t("Couper l'alimentation") : t('Mettre sous tension')}</button>
      <button data-sim="open">${t('Ouvrir un schéma')}</button> <button data-sim="save">${t('Enregistrer le schéma')}</button> <button data-sim="pdf">${t('Exporter en PDF')}</button>
      <button data-sim="example">${t("Charger l'exemple")}</button> <button data-sim="reset">${t('Réinitialiser')}</button>
      <button data-sim="clear">${t('Tout effacer')}</button> <button data-sim="fit">${t("Vue d'ensemble")}</button> <button data-sim="full">${t('Plein écran')}</button> <button data-sim="grid"${grid ? ' class="on"' : ''}>${t('Grille')}</button>
      <span class="sep"></span>${p ? props(p) : `<span class="hint">${t('Cliquez un appareil pour régler sa tension, son type de courant ou sa temporisation.')}</span>`}</div>
    <p class="hint">${t("Cliquez une borne puis une autre pour tirer un fil. Cliquez un réseau, un disjoncteur, un interrupteur ou un capteur pour le manœuvrer ; maintenez un bouton-poussoir enfoncé. Glissez un appareil pour le déplacer, clic droit pour supprimer un appareil ou un fil. Molette : zoom ; bouton du milieu : déplacer la vue.")}</p>`;
}

// ——— Symboles ———
// Contact vertical entre top et bot à l'abscisse x : conducteurs fixes, puis lame qui pivote sur le conducteur du bas.
const leads = (x: number, top: number, bot: number) => `<path d="M${x} ${top}V${top + 25}M${x} ${bot}V${bot - 25}"/>`;
/** Contact à fermeture (NO). power : contact de puissance de contacteur (demi-cercle sur le contact fixe). */
const no = (x: number, on: boolean, top: number, bot: number, power = false) => leads(x, top, bot) +
  (power ? `<path d="M${x - 5} ${top + 25}a5 5 0 0 0 10 0"/>` : '') +
  `<path class="blade${on ? ' on' : ''}" d="M${x} ${bot - 25}${on ? `V${top + 25}` : `L${x + 13} ${top + 28}`}"/>`;
/** Contact à ouverture (NC) : crochet sur le contact fixe. */
const nc = (x: number, on: boolean, top: number, bot: number) => leads(x, top, bot) + `<path d="M${x} ${top + 25}H${x + 10}"/>` +
  `<path class="blade${on ? ' on' : ''}" d="M${x} ${bot - 25}L${on ? `${x + 12} ${top + 21}` : `${x - 9} ${top + 30}`}"/>`;
/** Contact inverseur : commun en haut (x), repos (x − 10, crochet) et travail (x + 10) en bas, sur 100 de haut. */
const changeover = (x: number, on: boolean) =>
  `<path d="M${x} 0V38M${x - 10} 100V64M${x + 10} 100V64M${x - 10} 64H${x - 4}"/><path class="blade" d="M${x} 38L${on ? x + 10 : x - 10} 64"/>`;
/** Organe de commande : trait pointillé depuis la lame, terminé par le symbole de l'organe. */
const actuator = (x: number, y: number, end: string) => `<path class="mech" d="M${x + 5} ${y}H${x - 14}"/>${end}`;
const OPS: Record<string, (x: number, y: number) => string> = {
  manual: (x, y) => `<path d="M${x - 14} ${y - 7}V${y + 7}"/>`,
  push: (x, y) => `<path d="M${x - 11} ${y - 7}H${x - 16}V${y + 7}H${x - 11}"/>`,
  mushroom: (x, y) => `<path class="mush" d="M${x - 14} ${y - 10}a10 10 0 0 0 0 20Z"/>`,
  flotteur: (x, y) => `<circle class="float" cx="${x - 20}" cy="${y}" r="6"/>`,
  thermostat: (x, y) => `<text class="op" x="${x - 24}" y="${y + 5}">θ</text>`,
  pressostat: (x, y) => `<text class="op" x="${x - 24}" y="${y + 5}">p</text>`,
  fincourse: (x, y) => `<path d="M${x - 14} ${y}L${x - 22} ${y - 7}V${y + 7}Z"/>`,
  detecteur: (x, y) => `<path d="M${x - 16} ${y - 7}a9 9 0 0 0 0 14M${x - 21} ${y - 4}a5 5 0 0 0 0 8"/>`,
};
/** Bobine A1-A2 (x = 20), avec le repère de son type ; trait de liaison mécanique jusqu'à x2. */
function coil(p: Part, live: boolean, x2: number): string {
  const mark = p.kind === 'tempo' ? '<rect x="-8" y="38" width="16" height="24"/><path d="M-8 38l16 24m0-24l-16 24"/>'
    : p.kind === 'temporepos' ? '<rect class="fill" x="-8" y="38" width="16" height="24"/>'
    : p.kind === 'telerupteur' ? '<path d="M15 42V58M25 42V58"/>'
    : p.kind === 'minuterie' ? '<circle cx="20" cy="50" r="7"/><path d="M20 45V50H24"/>' : '';
  return `<path d="M20 0V38M20 62V100"/><rect class="coil${live ? ' on' : ''}" x="8" y="38" width="24" height="24"/>${mark}
    <path class="mech" d="M32 50H${x2}"/>`;
}
/** Repère de temporisation (« parachute ») sur la liaison mécanique : travail ou repos. */
const parachute = (x: number, rest: boolean) => `<path d="M${x - 22} 44a6 6 0 0 ${rest ? 0 : 1} 0 12"/>`;
/** Source : cadre avec sa désignation et ses conducteurs de sortie vers le bas (y = 60). */
const source = (w: number, text: string, terms: [string, number, number][], on: boolean) =>
  `<rect class="src${on ? '' : ' off'}" x="0" y="0" width="${w}" height="38" rx="4"/><text class="mid big" x="${w / 2}" y="25">${esc(text)}</text>` +
  terms.map(([n, x]) => `<path${n === 'PE' ? ' class="pe"' : ''} d="M${x} 38V60"/>`).join('');
/** Pôles d'un disjoncteur, d'un différentiel ou d'un sectionneur : mark dessine le repère de chaque pôle sur son contact fixe. */
const poles = (p: Part, w: number, mark: (x: number, n: string) => string) => termsOf(p).filter(([, , y]) => y === 0).map(([n, x]) =>
  no(x, p.on, 0, 80) + mark(x, n)).join('') + `<path class="mech" d="M8 40H${w - 8}"/>`;
const cross = (x: number, n: string) => n === 'N1' ? '' : `<path d="M${x - 5} 20l10 10m0-10l-10 10"/>`; // disjoncteur
const bar = (x: number) => `<path d="M${x - 6} 25H${x + 6}"/>`; // sectionneur
const handle = '<rect x="-2" y="33" width="10" height="14"/>'; // manette

/** Contact séparé actionné par sa bobine ou son appareil. */
const drivenOn = (p: Part) => driven(sim(), run, p);

function symbolOf(p: Part, res: Result, w: number): string {
  const on = run.on.has(p.id), pressed = run.pressed.has(p.id), live = res.live.has(p.id);
  switch (p.kind) {
    case 'reseau': return source(w, netName(p.mode), termsOf(p), p.on);
    case 'srcdc': return source(120, `${p.v} V ⎓`, termsOf(p), p.on);
    case 'trafo': return `<path d="M20 0V20H32M60 0V20H48M20 100V80H32M60 100V80H48"/><circle cx="40" cy="38" r="16"/><circle class="${on ? 'coil on' : ''}" cx="40" cy="62" r="16"/>
      <text class="mid small" x="40" y="42">${esc(p.mode)}</text><text class="mid small" x="40" y="66">${p.v}</text>`;
    case 'alimdc': return `<path d="M20 0V25M50 0V25M20 75V100M60 75V100"/><rect class="${on ? 'coil on' : ''}" x="8" y="25" width="64" height="50"/>
      <path d="M8 75L72 25"/><text class="small" x="14" y="42">~</text><text class="small" x="52" y="70">⎓</text>`;
    case 'disj': return poles(p, w, cross) + actuator(26, 40, handle);
    case 'sectionneur': return poles(p, w, bar) + actuator(26, 40, handle);
    // Disjoncteur moteur : déclencheurs magnétiques (I>) et thermiques sur chaque pôle.
    case 'disjmoteur': return [20, 50, 80].map(x => no(x, p.on, 0, 80) + cross(x, '')).join('') + '<path class="mech" d="M8 40H92"/>' +
      '<text class="small" x="96" y="64">I&gt; ⊐</text>' + actuator(26, 40, handle);
    case 'ddr': return poles(p, w, () => '') + `<ellipse cx="${(w - 10) / 2 + 5}" cy="64" rx="${(w - 20) / 2}" ry="6"/>` + actuator(26, 40, handle);
    case 'fusible': return p.on ? '<path d="M20 0V80"/><rect x="12" y="22" width="16" height="36"/>'
      : '<path d="M20 0V30M20 50V80"/><rect class="blown" x="12" y="22" width="16" height="36"/>';
    // Éléments thermiques (CEI : créneau) dans un cadre ; déclenché, il commande ses contacts séparés 95-96 / 97-98.
    case 'thermique': return [20, 50, 80].map(x => `<path d="M${x} 0V38h-7v14h7V100"/>`).join('') +
      `<rect class="mech" x="4" y="32" width="88" height="26"/>${p.on ? '<text class="trip" x="96" y="80">⚠</text>' : ''}`;
    case 'puissance3': {
      const on = drivenOn(p);
      return [20, 50, 80].map(x => no(x, on, 0, 80, true)).join('') + '<path class="mech" d="M8 40H92"/>';
    }
    case 'contactNO': return no(20, drivenOn(p), 0, 80) + '<path class="mech" d="M-6 40H24"/>';
    case 'contactNC': return nc(20, !drivenOn(p), 0, 80) + '<path class="mech" d="M-6 40H24"/>';
    case 'inter': return no(20, p.on, 0, 80) + actuator(26, 40, OPS.manual(26, 40));
    case 'vaetvient': return `<path d="M30 0V25M15 80V55M45 80V55"/><path class="blade" d="M30 25L${p.on ? 45 : 15} 55"/>` + `<path class="mech" d="M30 40H6"/>${OPS.manual(20, 40)}`;
    case 'permutateur': return `<path d="M15 0V25M45 0V25M15 80V55M45 80V55"/>` +
      (p.on ? '<path class="blade" d="M15 25L45 55M45 25L15 55"/>' : '<path class="blade" d="M15 25V55M45 25V55"/>') + `<path class="mech" d="M6 40H54"/>${OPS.manual(20, 40)}`;
    case 'bp': return no(20, pressed, 0, 80) + actuator(26, 40, `<g class="cap go${pressed ? ' on' : ''}">${OPS.push(26, 40)}</g>`);
    case 'bpf': return nc(20, !pressed, 0, 80) + actuator(26, 40, `<g class="cap stop${pressed ? ' on' : ''}">${OPS.push(26, 40)}</g>`);
    case 'au': return nc(20, !p.on, 0, 80) + actuator(26, 40, OPS.mushroom(26, 40));
    case 'capteur': return no(20, p.on, 0, 80) + actuator(26, 40, (OPS[p.mode] ?? OPS.flotteur)(26, 40));
    case 'relais': return coil(p, live, 120) + changeover(70, on) + changeover(110, on);
    case 'contacteur': return coil(p, live, 32);
    case 'telerupteur': case 'minuterie': return coil(p, live, 70) + no(70, on, 0, 100);
    case 'tempo': case 'temporepos': return coil(p, live, 80) + changeover(80, on) + parachute(80, p.kind === 'temporepos');
    case 'lampe': return `<path d="M20 0V26M20 54V80"/><circle class="lamp${live ? ' on' : ''}" cx="20" cy="40" r="14"/><path d="M10 30L30 50M30 30L10 50"/>`;
    case 'sonnerie': return `<path d="M20 0V24M20 80V44"/><path class="bell${live ? ' on' : ''}" d="M4 44a16 16 0 0 1 32 0Z"/>`;
    case 'electrovanne': return `<path d="M30 0V28M30 80V52"/><rect class="coil${live ? ' on' : ''}" x="18" y="28" width="24" height="24"/>
      <path class="mech" d="M42 40H50"/><path d="M50 32L62 48V32L50 48Z"/>`;
    case 'moteur': return `<path d="M20 0V18M20 80V62"/><path class="pe" d="M60 0V40H42"/><circle class="motor${live ? ' on' : ''}" cx="20" cy="40" r="22"/>
      <text class="mid big" x="20" y="40">M</text><text class="mid small" x="20" y="54">1~</text>${live ? '<circle class="rotor" cx="20" cy="40" r="17"/>' : ''}
      ${p.fault ? '<text class="trip" x="44" y="76">⚡</text>' : ''}`;
    case 'moteur3': {
      const d = res.dir.get(p.id);
      return `<path d="M20 0V20L36 34M50 0V26M80 0V20L64 34"/><path class="pe" d="M110 0V52H74"/><circle class="motor${live ? ' on' : ''}" cx="50" cy="52" r="24"/>
        <text class="mid big" x="50" y="52">M</text><text class="mid small" x="50" y="66">3~</text>
        ${live ? `<circle class="rotor${d === -1 ? ' rev' : ''}" cx="50" cy="52" r="19"/><text class="dir" x="80" y="80">${d === -1 ? '↺' : '↻'}</text>` : ''}
        ${p.fault ? '<text class="trip" x="90" y="80">⚡</text>' : ''}`;
    }
    case 'voltmetre': case 'amperemetre':
      return `<path d="M20 0V22M20 58V80"/><circle class="meter" cx="20" cy="40" r="18"/><text class="mid big" x="20" y="40">${p.kind === 'voltmetre' ? 'V' : 'A'}</text>`;
    case 'rail': return `<rect class="rail ${netClass(res, `${p.id}:t0`)}" x="0" y="2" width="${w}" height="6"/>`;
    case 'ssr': return coil(p, live, 70) + no(70, on, 0, 100) + '<text class="small" x="36" y="78">SSR</text>';
    case 'resistance': return `<path d="M20 0V20M20 60V80"/><rect class="heater${live ? ' on' : ''}" x="12" y="20" width="16" height="40"/>
      <path d="M16 26V54M24 26V54"/>`;
    case 'entree': return `<path d="M20 0V20M20 60V80"/><rect x="0" y="20" width="40" height="40"/><text class="mid small" x="20" y="33">DI</text>
      <circle class="led${live ? ' on' : ''}" cx="20" cy="47" r="5"/>`;
    case 'sortie': return no(20, p.on, 0, 80) + '<path class="mech" d="M31 40H4"/><rect x="-24" y="30" width="28" height="20"/><text class="mid small" x="-10" y="44">API</text>';
    case 'borne': return '<path d="M10 0V40"/><circle class="borne" cx="10" cy="20" r="5"/>';
    case 'renvoi': return '<path d="M10 0V12"/><path class="fill" d="M2 12H18L10 26Z"/>';
    case 'terre': return '<path class="pe" d="M10 0V18"/><path d="M0 18H20M4 24H16M7 30H13"/>';
  }
  return '';
}

/** Lecture d'un appareil de mesure : « 24 V ⎓ », « 5,77 A ~ », ou « — ». */
function reading(res: Result, p: Part): string {
  const m = res.meters.get(p.id);
  if (!m || m.value === null) return '—';
  const v = p.kind === 'voltmetre' ? `${Math.round(m.value)} V` : `${m.value.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 })} A`;
  return m.value ? `${v} ${m.ac ? '~' : '⎓'}` : v;
}
/** Caractéristiques affichées sous le repère. */
function rating(p: Part, res: Result): string {
  const k = KINDS[p.kind];
  switch (p.kind) {
    case 'trafo': return `${p.mode} / ${p.v} V ~`;
    case 'alimdc': return `230 V ~ / ${p.v} V ⎓`;
    case 'disj': case 'sectionneur': return p.mode;
    case 'disjmoteur': return 'I> · Ith';
    case 'ddr': return `${p.mode} · IΔn ${p.opt} mA`;
    case 'moteur3': return `${p.v} V · ${p.w / 1000} kW`;
    case 'voltmetre': case 'amperemetre': return reading(res, p);
  }
  return [k.coil ? `${p.v} V ${SIGN[p.cur]}` : '', k.group === 'Récepteurs' ? `${p.w} W` : '', k.delay !== undefined ? `${p.delay} s` : '']
    .filter(Boolean).join(' · ');
}

type End = [number, number, number];
/** Paliers horizontaux déjà tracés, pour décaler un fil d'un autre réseau qui passerait au même endroit. */
type Lanes = { y: number; x1: number; x2: number; net: string }[];
const OFFSETS = [0, 10, -10, 20, -20, 30, -30];
function lane(lanes: Lanes, net: string, y: number, xa: number, xb: number): number {
  const x1 = Math.min(xa, xb), x2 = Math.max(xa, xb);
  const y2 = (OFFSETS.map(d => y + d).find(c => !lanes.some(l => l.net !== net && Math.abs(l.y - c) < 5 && l.x1 < x2 + 5 && x1 < l.x2 + 5)) ?? y);
  lanes.push({ y: y2, x1, x2, net });
  return y2;
}
/**
 * Tracé orthogonal d'un fil. Chaque borne a un sens de sortie (+1 vers le bas, -1 vers le haut) :
 * les fils partent du côté de la borne au lieu de traverser l'appareil.
 */
function route(a: End, b: End, lanes: Lanes, net: string): string {
  if (a[2] < 0 && b[2] > 0) [a, b] = [b, a];
  const [ax, ay, ad] = a, [bx, by, bd] = b;
  if (ax === bx && ad !== bd && by > ay) return `M${ax} ${ay}V${by}`;
  if (ad === bd) {
    const y = lane(lanes, net, ad > 0 ? Math.max(ay, by) + 20 : Math.min(ay, by) - 20, ax, bx);
    return `M${ax} ${ay}V${y}H${bx}V${by}`;
  }
  if (by >= ay + 10) {
    const y = lane(lanes, net, Math.round((ay + by) / 2 / 10) * 10, ax, bx);
    return `M${ax} ${ay}V${y}H${bx}V${by}`;
  }
  // Borne d'arrivée au-dessus du départ : on descend, on se décale entre les deux, on remonte.
  const mx = ax === bx ? ax + 60 : (ax + bx) / 2, y1 = lane(lanes, net, ay + 20, ax, mx), y2 = lane(lanes, net, by - 20, mx, bx);
  return `M${ax} ${ay}V${y1}H${mx}V${y2}H${bx}V${by}`;
}

/** Couleur d'un réseau selon le conducteur présent : L1, L2, L3, phase ou +, neutre ou −, terre ; hors tension sinon. */
function netClass(res: Result, ref: string): string {
  const ps = res.poles.get(res.net(ref)) ?? [], pole = ps.find(x => !x.endsWith(':PE')) ?? ps[0];
  if (!pole) return '';
  const n = pole.slice(pole.lastIndexOf(':') + 1);
  return n === 'PE' ? 'pe' : n === 'N' || n === '-' || n === 'S2' ? 'ret' : /^L\d$/.test(n) ? `ph${n[1]}` : 'hot';
}
const isPE = (ref: string) => /:(PE|E)$/.test(ref);

/** Fils et appareils dessinés dans l'état calculé res. */
function drawing(s: Sim, res: Result): string {
  const end = ([p, [, x, y]]: [Part, [string, number, number]]): End => [p.x + x, p.y + y, y === 0 ? -1 : 1];
  const lanes: Lanes = [];
  const wires = s.wires.map((w, i) => {
    const a = term(s, w.a), b = term(s, w.b);
    if (!a || !b) return '';
    const d = route(end(a), end(b), lanes, res.net(w.a));
    return `<g data-wire="${i}"><path class="wire ${isPE(w.a) || isPE(w.b) ? 'pe' : netClass(res, w.a)}" d="${d}"/><path class="wire-hit" d="${d}"/></g>`;
  }).join('');
  const parts = s.parts.map(p => {
    const [w, h] = sizeOf(p), small = ['rail', 'terre', 'borne', 'renvoi'].includes(p.kind);
    const terms = termsOf(p).map(([n, x, y]) => {
      const ref = `${p.id}:${n}`, name = termName(p, n);
      return `<circle class="term ${isPE(ref) ? 'pe' : netClass(res, ref)}${from === ref ? ' from' : ''}" data-term="${esc(ref)}" cx="${x}" cy="${y}" r="${small ? 3 : 5}"><title>${esc(shown(p))} : ${esc(name)}</title></circle>
        ${small ? '' : `<text class="tn" x="${x + 6}" y="${y === 0 ? 13 : y - 5}">${esc(name)}</text>`}`;
    }).join('');
    const cls = ['part', p.id === sel ? 'sel' : '', res.live.has(p.id) ? 'live' : '', run.burnt.has(p.id) ? 'burnt' : ''].join(' ');
    const meter = p.kind === 'voltmetre' || p.kind === 'amperemetre';
    return `<g class="${cls}" data-part="${p.id}" transform="translate(${p.x} ${p.y})">
      <rect class="box" x="-10" y="-8" width="${w + 20}" height="${h + 16}" rx="8"/>
      <text class="lbl" x="${w + 12}" y="12">${esc(shown(p))}</text><text class="${meter ? 'reading' : 'volt'}" x="${w + 12}" y="${meter ? 32 : 26}">${esc(rating(p, res))}</text>
      ${symbolOf(p, res, w)}${terms}</g>`;
  }).join('');
  return wires + parts;
}

export function simBody(): string {
  const s = sim(), res = solve(s, run, performance.now());
  waiting = res.waiting;
  vb ??= fitBox();
  const empty = s.parts.length ? '' : `<text class="mid empty" x="${W / 2}" y="${H / 2}">${t("Ajoutez des appareils avec les boutons ci-dessus, ou chargez l'exemple.")}</text>`;
  const status = res.faults.length ? `<ul class="sim-faults">${res.faults.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : '';
  return `<div class="sim-page">${status}
    <svg class="sim" viewBox="${vb.join(' ')}"><defs><pattern id="sim-grid" width="${GRID}" height="${GRID}" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="1"/></pattern></defs><rect class="grid${grid ? '' : ' off'}" width="${W}" height="${H}"/>
      ${drawing(s, res)}${empty}<path class="preview"/></svg>
    <p class="hint legend"><span class="sw hot"></span> ${t('Phase / +')} <span class="sw ph1"></span> L1 <span class="sw ph2"></span> L2 <span class="sw ph3"></span> L3
      <span class="sw ret"></span> ${t('Neutre / −')} <span class="sw pe"></span> ${t('Terre')} <span class="sw"></span> ${t('Hors tension')}</p></div>`;
}

/** Première place libre sur une grille de 250 × 170. */
function freeSpot(n: Part): [number, number] {
  const [nw, nh] = sizeOf(n);
  for (let i = 0; i < 90; i++) {
    const x = 40 + (i % 9) * 250, y = 60 + Math.floor(i / 9) * 170;
    if (y + nh > H) break;
    if (!sim().parts.some(p => { const [w, h] = sizeOf(p); return x < p.x + w + 60 && p.x < x + nw + 60 && y < p.y + h + 50 && p.y < y + nh + 50; })) return [x, y];
  }
  return [40, 60];
}

const toSvg = (svg: SVGSVGElement, e: MouseEvent) => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());

function remove(id: string) {
  const s = sim();
  s.parts = s.parts.filter(p => p.id !== id);
  s.wires = s.wires.filter(w => !w.a.startsWith(id + ':') && !w.b.startsWith(id + ':'));
  if (sel === id) sel = undefined;
  paintHead();
  ctx.changed();
}

const ACTIONS: Record<string, () => void> = {
  power() {
    const srcs = sim().parts.filter(p => SOURCES.includes(p.kind)), on = !srcs.some(p => p.on);
    for (const p of srcs) p.on = on;
    paintHead();
    ctx.changed();
  },
  /** Schéma seul, dans un fichier .elksim, pour le réutiliser dans un autre projet. */
  save() { window.api.saveText(t('Schéma de simulation') + '.elksim', JSON.stringify(sim()), 'elksim'); },
  open() {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.elksim,.json' });
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      let s;
      try { s = parseSim(JSON.parse(await f.text())); } catch { s = undefined; }
      if (!s) return alert(t('Schéma de simulation illisible : {f}', { f: f.name }));
      if (sim().parts.length && !confirm(t('Remplacer le montage actuel par {f} ?', { f: f.name }))) return;
      ctx.set(s);
      resetSim();
      paintHead();
      ctx.changed();
    };
    input.click();
  },
  example() {
    if (sim().parts.length && !confirm(t("Remplacer le montage actuel par l'exemple ?"))) return;
    ctx.set(exampleSim());
    resetSim();
    paintHead();
    ctx.changed();
  },
  reset() { run = newRun(); paint(); },
  clear() {
    if (!sim().parts.length || !confirm(t('Effacer tout le montage ?'))) return;
    ctx.set({ parts: [], wires: [] });
    resetSim();
    paintHead();
    ctx.changed();
  },
  fit() { vb = undefined; paint(); },
  grid() { grid = !grid; paintHead(); paint(); },
  pdf() { ctx.print(drawing(sim(), solve(sim(), run, performance.now())), fitBox()); },
  full() {
    if (document.fullscreenElement) return void document.exitFullscreen();
    document.body.classList.add('sim-full');
    document.documentElement.requestFullscreen().catch(() => document.body.classList.remove('sim-full'));
  },
  delete() { if (sel) remove(sel); },
};

export function initSim(get: () => Sim, set: (s: Sim) => void, changed: () => void, head: HTMLElement, body: HTMLElement,
  print: (svg: string, box: number[]) => void) {
  ctx = { get, set, changed, head, body, print };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('sim-full'); });

  head.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('button');
    if (b?.dataset.simAdd) {
      const p = newPart(sim(), b.dataset.simAdd, 0, 0);
      [p.x, p.y] = freeSpot(p);
      sim().parts.push(p);
      sel = p.id;
      paintHead();
      ctx.changed();
    } else if (b?.dataset.sim) ACTIONS[b.dataset.sim]();
  });
  head.addEventListener('input', e => {
    const el = e.target as HTMLInputElement, p = part(sel), k = el.dataset.simprop, s = sim();
    if (!p || !k) return;
    if (k === 'label') {
      for (const c of s.parts) if (KINDS[c.kind].linked && c.mode === p.label) c.mode = el.value; // les contacts suivent leur bobine
      p.label = el.value;
    }
    else if (k === 'v') p.v = Number(el.value);
    else if (k === 'cur') p.cur = el.value as Cur;
    else if (k === 'delay') p.delay = Math.max(0, Number(el.value) || 0);
    else if (k === 'w') p.w = Math.max(0, Number(el.value) || 0);
    else if (k === 'mode' || k === 'opt') p[k] = el.value;
    else if (k === 'pe' || k === 'fault') p[k] = el.checked;
    // Réseau ou nombre de pôles changé : les fils des bornes disparues sont retirés.
    s.wires = s.wires.filter(w => term(s, w.a) && term(s, w.b));
    run.burnt.delete(p.id); // appareil remplacé par un modèle à la bonne tension
    ctx.changed();
  });

  body.addEventListener('wheel', e => {
    const svg = (e.target as Element).closest<SVGSVGElement>('svg.sim');
    if (!svg) return;
    e.preventDefault();
    if (!vb) return;
    const pt = toSvg(svg, e), f = e.deltaY > 0 ? 1.15 : 1 / 1.15, w = Math.min(W * 2, Math.max(300, vb[2] * f)), r = w / vb[2];
    vb = [pt.x - (pt.x - vb[0]) * r, pt.y - (pt.y - vb[1]) * r, w, vb[3] * r];
    svg.setAttribute('viewBox', vb.join(' '));
  }, { passive: false });
  body.addEventListener('mousedown', e => {
    const tg = e.target as Element, svg = tg.closest<SVGSVGElement>('svg.sim'), g = tg.closest<SVGGElement>('[data-part]');
    if (svg && e.button === 1) { e.preventDefault(); pan = { x: e.clientX, y: e.clientY }; return; }
    if (!svg || !g || e.button !== 0 || tg.closest('[data-term]')) return;
    e.preventDefault();
    const p = part(g.dataset.part)!, pt = toSvg(svg, e);
    grab = { id: p.id, dx: pt.x - p.x, dy: pt.y - p.y, x0: e.clientX, y0: e.clientY, moved: false };
    if (p.kind === 'bp' || p.kind === 'bpf') { run.pressed.add(p.id); paint(); }
  });
  document.addEventListener('mousemove', e => {
    const svg = body.querySelector<SVGSVGElement>('svg.sim');
    if (!svg) return;
    if (pan && vb) {
      const k = 1 / svg.getScreenCTM()!.a;
      vb = [vb[0] - (e.clientX - pan.x) * k, vb[1] - (e.clientY - pan.y) * k, vb[2], vb[3]];
      pan = { x: e.clientX, y: e.clientY };
      return svg.setAttribute('viewBox', vb.join(' '));
    }
    if (grab) {
      if (!grab.moved && Math.hypot(e.clientX - grab.x0, e.clientY - grab.y0) < 4) return;
      grab.moved = true;
      run.pressed.delete(grab.id); // on déplace le bouton, on ne l'actionne pas
      const p = part(grab.id)!, pt = toSvg(svg, e), [w, h] = sizeOf(p);
      p.x = snap(pt.x - grab.dx, W - w);
      p.y = snap(pt.y - grab.dy, H - h);
      return paint();
    }
    // Aperçu du fil en cours de tracé.
    const a = from && term(sim(), from);
    if (!a) return;
    const pt = toSvg(svg, e);
    svg.querySelector('.preview')!.setAttribute('d', `M${a[0].x + a[1][1]} ${a[0].y + a[1][2]}L${pt.x} ${pt.y}`);
  });
  document.addEventListener('mouseup', () => {
    pan = undefined;
    if (!grab) return;
    const { id, moved } = grab, p = part(id)!;
    grab = undefined;
    if (!moved) {
      if (TOGGLE.includes(p.kind)) p.on = !p.on;
      run.pressed.delete(id);
      if (sel !== id || SOURCES.includes(p.kind)) { sel = id; paintHead(); }
    }
    ctx.changed();
  });
  body.addEventListener('click', e => {
    const tg = e.target as Element, ref = tg.closest<SVGElement>('[data-term]')?.dataset.term;
    // Un clic sur un appareil est traité au relâchement de la souris (sélection, manœuvre).
    if (!tg.closest('svg.sim') || (!ref && tg.closest('[data-part]'))) return;
    if (ref && from && ref !== from) {
      if (!sim().wires.some(w => (w.a === from && w.b === ref) || (w.a === ref && w.b === from))) sim().wires.push({ a: from, b: ref });
      from = undefined;
      return ctx.changed();
    }
    from = ref && ref !== from ? ref : undefined;
    if (!ref && sel) { sel = undefined; paintHead(); }
    paint();
  });
  body.addEventListener('contextmenu', e => {
    const tg = e.target as Element;
    if (!tg.closest('svg.sim')) return;
    e.preventDefault();
    const w = tg.closest<SVGGElement>('[data-wire]'), g = tg.closest<SVGGElement>('[data-part]');
    if (w) { sim().wires.splice(Number(w.dataset.wire), 1); ctx.changed(); } else if (g) remove(g.dataset.part!);
  });
  addEventListener('keydown', e => {
    if (!body.querySelector('svg.sim') || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === 'Escape' && from) { from = undefined; paint(); }
    if (e.key === 'Delete' && sel) remove(sel);
  });
  // Temporisations : recalcul tous les dixièmes de seconde tant qu'une est en cours.
  setInterval(() => { if (waiting && !grab && body.querySelector('svg.sim')) paint(); }, 100);
}
