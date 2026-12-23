// La détente : frères, sœurs, conjoints et cousins se partagent la place autour de leurs ancêtres.
// Tout se joue de face, en largeur et en hauteur : deux bourgeons ne se cachent pas l'un l'autre.
import { borne } from './scene.js';

// Distances de face, en unités de scène
export const ECART_DES_CONJOINTS = 0.27; // ils se touchent
const ECART = 0.44; // entre deux personnes…
const ECART_ENTRE_COTES = 1.05; // … et si elles sont de deux grandes branches différentes
const ECART_AU_COUPLE = 1.15; // rien n'est plus près des parents de la racine qu'eux-mêmes l'un de l'autre
const ECART_A_L_ENFANT = [0.36, 0.95]; // entre un parent éloigné et ses enfants, au moins et au plus

// Hauteurs, en unités de scène : on ne dépasse pas la génération d'avant
const AU_DESSUS_DU_FRERE = 0.06; // un frère ou une sœur d'ancêtre, au plus
const SOUS_LE_FRERE = 0.95;
const SUR_L_ENFANT = [0.4, 0.95]; // un parent de conjoint sans colonne, au-dessus de son enfant
const SOUS_LE_PARENT = [0.05, 0.55]; // un enfant est plus bas que son parent, d'au moins et d'au plus

const MARGE_DU_FRERE = 0.1; // il est plus près de son frère ancêtre que de leurs parents, de tant au moins
const MOBILITE_D_UN_ANCETRE = 0.4; // part de l'écart qu'il cède, contre 1 pour un proche
const PASSES = 160;
const RELEVE = 8; // passes entre deux relevés des voisins : comparer tout le monde à chaque fois serait long

/**
 * Écarte les voisins trop proches, en gardant à chacun son rang. Chaque membre de `gens` porte `pos` et
 * `attache` : { role, a, sens, plancher }. role vaut 'ancetre', 'fratrie', 'enfant', 'conjoint', ou 'parent'
 * pour celui d'un conjoint : avec un « niveau », il tient sa place comme un ancêtre. a est celui dont il
 * dépend, sens (−1 ou 1) le côté où se tient un conjoint, plancher la hauteur sous laquelle il ne descend pas.
 * `cote` : la grande branche qui le porte.
 */
export function detendre(gens) {
  const points = alleger(gens);
  const ancetres = points.filter(p => p.estAncetre);
  const proches = points.filter(({ role, estAncetre }) => !estAncetre && role !== 'conjoint');
  const conjoints = points.filter(({ role }) => role === 'conjoint');
  let couples = [];
  for (let passe = 0; passe < PASSES; passe++) {
    if (passe % RELEVE === 0) couples = releverLesVoisins(points);
    couples.forEach(repousser);
    conjoints.forEach(suivreSonConjoint);
    ancetres.forEach(revenirASonAbscisse); // d'abord eux : les autres se règlent sur leur place
    proches.forEach(garderSonRang);
    conjoints.forEach(rejoindreSonConjoint);
  }
  gens.forEach(({ pos }, i) => pos.set(points[i].x, points[i].y, pos.z));
}

/**
 * Un point léger par personne, tous faits pareil : relus des milliers de fois, ils vont bien plus vite que
 * les personnes elles-mêmes, qui n'ont pas toutes les mêmes champs.
 */
function alleger(gens) {
  const points = new Map();
  const pointDe = p => {
    if (!points.has(p)) points.set(p, creerPoint(p));
    return points.get(p);
  };
  for (const p of gens) {
    const { a, parents } = p.attache;
    if (a) pointDe(p).a = pointDe(a);
    if (parents) pointDe(p).parents = parents.map(pointDe);
  }
  return gens.map(pointDe);
}

function creerPoint({ pos, gen, niveau, cote, abscisse = 0, attache = {} }) {
  const { role = '', sens = 0, plancher = 0, releve = 0 } = attache;
  const estAncetre = role === 'ancetre' || (role === 'parent' && niveau !== null);
  return {
    x: pos.x,
    y: pos.y,
    a: null,
    parents: null,
    role,
    cote,
    sens,
    plancher,
    releve,
    abscisse,
    estAncetre,
    estDuCouple: estAncetre && gen === 1,
    mobilite: mobiliteDe(estAncetre, gen ?? niveau),
  };
}

/** Les deux premières générations tiennent la forme ; les autres ancêtres ne bougent qu'en largeur. */
function mobiliteDe(estAncetre, niveau) {
  if (!estAncetre) return 1;
  return niveau <= 2 ? 0 : MOBILITE_D_UN_ANCETRE;
}

/** Paires assez proches pour se gêner bientôt, avec l'écart qu'il leur faut. */
function releverLesVoisins(points) {
  const couples = [];
  const tries = [...points].sort((p, q) => p.x - q.x);
  for (let i = 0; i < tries.length; i++) {
    const p = tries[i];
    for (let j = i + 1; j < tries.length; j++) {
      const q = tries[j];
      if (q.x - p.x > ECART_AU_COUPLE + ECART) break;
      if (Math.abs(q.y - p.y) > ECART_AU_COUPLE + ECART) continue;
      const ecart = ecartVoulu(p, q);
      if (ecart && p.mobilite + q.mobilite) couples.push({ p, q, ecart });
    }
  }
  return couples;
}

function ecartVoulu(p, q) {
  if ((p.role === 'conjoint' && p.a === q) || (q.role === 'conjoint' && q.a === p)) return 0;
  if (p.estAncetre && q.estAncetre) return p.cote === q.cote ? 0 : ECART_ENTRE_COTES;
  if (p.estDuCouple || q.estDuCouple) return ECART_AU_COUPLE;
  return p.cote === q.cote ? ECART : ECART_ENTRE_COTES;
}

function repousser({ p, q, ecart }) {
  let dx = q.x - p.x;
  const dy = q.y - p.y;
  if (Math.abs(dx) + Math.abs(dy) < 1e-4) dx = 0.01; // superposés : on choisit une direction
  const distance = Math.sqrt(dx * dx + dy * dy);
  if (distance >= ecart) return;
  const force = (0.45 * (ecart - distance)) / (distance * (p.mobilite + q.mobilite));
  pousser(p, -dx * force * p.mobilite, -dy * force * p.mobilite);
  pousser(q, dx * force * q.mobilite, dy * force * q.mobilite);
}

function pousser(p, dx, dy) {
  p.x += dx;
  if (!p.estAncetre) p.y += dy;
}

/** Ce qui pousse quelqu'un pousse aussi son conjoint. */
function suivreSonConjoint({ x, y, a, sens }) {
  pousser(a, 0.5 * a.mobilite * (x - a.x - sens * ECART_DES_CONJOINTS), 0.5 * a.mobilite * (y - a.y));
}

function rejoindreSonConjoint(p) {
  p.x = p.a.x + p.sens * ECART_DES_CONJOINTS;
  p.y = p.a.y;
}

function revenirASonAbscisse(p) {
  p.x += (p.abscisse - p.x) * 0.1;
}

function garderSonRang(p) {
  if (p.role === 'fratrie') resterPresDuFrere(p);
  else if (p.role === 'parent') resterSurLEnfant(p);
  else resterSousLeParent(p);
}

/** Un frère ou une sœur d'ancêtre reste à sa hauteur ou dessous, et plus près de lui que de leurs parents. */
function resterPresDuFrere(p) {
  const { a, parents, plancher, releve } = p;
  p.x += (a.x - p.x) * 0.015;
  p.y = borne(p.y, Math.max(plancher, a.y - SOUS_LE_FRERE), a.y + AU_DESSUS_DU_FRERE + releve);
  for (let tour = 0; tour < 2; tour++) {
    // deux fois : l'un des parents peut le repousser vers l'autre
    for (const parent of parents) tenirLoinDuParent(p, a, parent);
  }
}

function tenirLoinDuParent(p, a, parent) {
  const dx = a.x - parent.x;
  const dy = a.y - parent.y;
  const longueur = Math.sqrt(dx * dx + dy * dy);
  // de combien il est du côté du parent, par rapport au milieu entre les deux
  const enTravers = (p.x - (a.x + parent.x) / 2) * dx + (p.y - (a.y + parent.y) / 2) * dy;
  const depassement = MARGE_DU_FRERE - enTravers / longueur;
  if (depassement <= 0) return;
  p.x += (dx / longueur) * depassement;
  p.y += (dy / longueur) * depassement;
}

function resterSurLEnfant(p) {
  p.x += (p.a.x - p.x) * 0.02;
  p.y = borne(p.y, p.a.y + SUR_L_ENFANT[0], p.a.y + SUR_L_ENFANT[1]);
}

function resterSousLeParent(p) {
  const { a, plancher } = p;
  const haut = a.y - SOUS_LE_PARENT[0];
  p.y = borne(p.y, Math.min(haut, Math.max(plancher, a.y - SOUS_LE_PARENT[1])), haut);
  const dx = p.x - a.x;
  const dy = p.y - a.y;
  const distance = Math.sqrt(dx * dx + dy * dy) || 0.01;
  const trop = distance - borne(distance, ...ECART_A_L_ENFANT);
  p.x -= (dx / distance) * trop * 0.3;
  p.y -= (dy / distance) * trop * 0.3;
}
