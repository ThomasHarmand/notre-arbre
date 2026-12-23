// Disposition du chêne : calcule la place de chaque personne, en volume et à plat, avant tout dessin.
// La racine de l'arbre est dans le tronc, ses parents côte à côte au sommet. Au-dessus, l'ascendance se
// range par générations (chene-cotes.js) ; frères, sœurs et cousins se logent près de leur ancêtre.
import * as THREE from 'three';
import { alea, borne } from './scene.js';
import { COEUR, FOURCHE, vec } from './chene-commun.js';
import {
  DEMI_COUPLE,
  HAUTEUR_DU_COUPLE,
  conjointsDe,
  enfantsDe,
  estAuDessus,
  fratrieDe,
  generationDe,
  mesurerEtages,
  parentsPortes,
  rangerLesCotes,
} from './chene-cotes.js';
import { ECART_DES_CONJOINTS, detendre } from './chene-detente.js';

// Profondeur, en unités de scène : de face, elle ne change presque rien ; de côté, elle fait un arbre rond
const PROFONDEUR = {
  couple: 0.28, // les parents de la racine sont un peu en avant
  avancee: 0.85, // d'une génération à la suivante, au plus, vers l'avant ou vers l'arrière
  maximum: 1.9,
  proches: 1.0, // frères, sœurs et cousins autour de leur ancêtre
  courbure: 0.012, // les bouts de l'arbre reviennent vers l'arrière
};

const RACCOURCI_DES_POUSSES = 0.28; // deux grands-parents inconnus : leurs branches s'arrêtent plus bas

// Première place des proches, avant la détente
const PREMIER_FRERE = 0.62; // distance à leur ancêtre…
const FRERE_SUIVANT = 0.42; // … puis entre eux
const FRATRIE_DU_COUPLE = { ecart: 1.4, releve: 0.28 }; // oncles et tantes de la racine : hors du couple
const FRATRIE_DE_LA_RACINE = { ecart: 1.15, hauteur: 0.75 }; // autour du tronc, au-dessus du cœur
// Enfants de la racine : de part et d'autre du tronc ; leurs descendants se logent au-dessus du plateau
const ENFANTS_DE_LA_RACINE = { ecart: 1.15, baisse: 0.1, plancher: 0.8 };
const PLANCHER = HAUTEUR_DU_COUPLE + 2.7; // rien ne descend plus bas, à partir des arrière-grands-parents
// Parents d'un conjoint qui n'ont pas de colonne, près de la racine : juste au-dessus de lui
const LOIN_DES_COLONNES = { ecart: 0.3, hausse: 0.6 };

// Les cimes ne s'alignent pas au cordeau : chaque couple est un peu plus haut ou plus bas que sa génération
const ONDULATION = { des: 4, part: 0.1 }; // à partir de cette génération ; en part d'une génération

const MARGE_DU_TITRE = 0.35; // au-dessus du feuillage d'une grande branche

// Départ des quatre grandes branches : celles du dehors s'étendent, celles du dedans montent
const DEPART_DEHORS = [0.96, 0.22]; // vers le bord, vers le haut
const DEPART_DEDANS = [0.35, 0.94];

// Épaisseur du bois
const EPAISSEUR_DU_COUPLE = 0.25;
const EPAISSEUR_DES_TETES = [0.15, 0.3]; // d'une personne seule au côté le plus peuplé
const EPAISSEUR_DES_POUSSES = 0.115;

const { lerp } = THREE.MathUtils;
const CENTRE_RAMURE = vec(0, FOURCHE - 0.8, 0);

/** Vrai pour la famille d'un conjoint. */
export const estAllie = p => p.proximite === 'allie';

/**
 * Place tous ceux que rend « peupler » (chene-cotes.js). Chacun reçoit :
 * - total : nombre de personnes sur sa branche, elle comprise ; cote : la grande branche qui le porte ;
 * - pos, plat : sa place en volume et à plat ; direction, directionPlat : le sens de sa branche à l'arrivée ;
 *   elan : celui de son départ, pour une grande branche ;
 * - attache : de qui il dépend (chene-detente.js) ; depart : où sa branche quitte celle de son parent ;
 * - epaisseur : rayon de sa branche ; longueur : longueur de bois depuis la fourche ;
 * - etage : son rang d'apparition quand l'arbre pousse ; tombee : vrai si rien ne la relie à l'arbre.
 * Rend les grandes branches : { tete, titre }, où « titre » est la place de son nom, en volume et à plat.
 */
export function disposer(famille, gens) {
  const { racine } = famille;
  compter(famille, gens);
  const tetes = rangerLesCotes(racine);
  tetes.forEach(tete => marquerLeCote(tete, tete));
  const hauteurs = mesurerEtages(Math.max(2, ...gens.map(generationDe)));
  placerLAscendance(racine, hauteurs);
  gens.filter(p => p.ancetre).forEach(placerLesProches);
  placerLesEnfantsDeLaRacine(racine);
  gens
    .filter(p => !estAuDessus(p) && parentsPortes(p).length)
    .sort((p, q) => p.distance - q.distance) // une belle-famille peut en porter une autre
    .forEach(p => placerLaBelleFamille(p, hauteurs));
  const relies = gens.filter(p => p.pos);
  detendre(relies.filter(p => p !== racine));
  relies.forEach(p => mettreAPlat(p, famille.P));
  relies.filter(p => p.attache.role === 'fratrie').forEach(rapprocherDuFrere);
  gens.filter(p => !p.pos).forEach(poserAuSol);
  orienter(racine, tetes);
  gens.forEach(p => {
    p.etage = etageDe(famille.P, p);
  });
  return tetes.map(tete => ({ tete, titre: placerLeTitre(tete, relies) }));
}

function compter({ ancetres, racine }, gens) {
  const directs = new Set(ancetres);
  for (const p of gens) {
    p.ancetre = directs.has(p) || Boolean(p.attente);
    p.total = 1;
    p.pos = null;
    p.plat = null;
    p.cote = null;
    p.depart = 1;
    p.attache = { role: 'ancetre' };
    p.niveau = null;
    p.sens = 0;
  }
  const peser = p => {
    p.total = p.portes.reduce((somme, q) => somme + peser(q), 1);
    return p.total;
  };
  peser(racine);
}

/** Tout ce que porte la tête d'une grande branche est de ce côté. */
function marquerLeCote(p, tete) {
  p.cote = tete;
  p.portes.forEach(q => marquerLeCote(q, tete));
}

// --- Les ancêtres

function placerLAscendance(racine, hauteurs) {
  racine.pos = vec(0, COEUR, 0);
  parentsPortes(racine)
    .filter(p => !p.attente)
    .forEach(p => {
      p.abscisse = p.id === racine.mere ? DEMI_COUPLE : -DEMI_COUPLE;
    });
  placerLesParents(racine, 0, hauteurs);
}

/** Les parents de p, puis les leurs… à leur abscisse et à la hauteur de leur génération. */
function placerLesParents(p, z, hauteurs) {
  const { avancee, maximum } = PROFONDEUR;
  const pas = avancee * (2 * alea(p.id + 'n')() - 1);
  const profondeur = p.gen === 0 ? PROFONDEUR.couple : borne(z + pas, -maximum, maximum);
  const parents = parentsPortes(p);
  const ecart = ecartDuCouple(p, parents, hauteurs);
  for (const q of parents) {
    // les deux à la même profondeur : ils restent alignés à l'écran
    if (aSaColonne(q)) q.pos = vec(q.abscisse, hauteurs[generationDe(q)] + ecart, profondeur);
    else q.pos = loinDesColonnes(q, p);
    placerLesParents(q, profondeur, hauteurs);
  }
}

function loinDesColonnes(q, enfant) {
  const { ecart, hausse } = LOIN_DES_COLONNES;
  return enfant.pos.clone().add(vec(q.id === enfant.mere ? ecart : -ecart, hausse, 0));
}

/** Un couple entier est plus haut ou plus bas que sa génération : père et mère restent à la même hauteur. */
function ecartDuCouple(enfant, parents, hauteurs) {
  if (parents.every(q => q.attente)) return -RACCOURCI_DES_POUSSES;
  const gen = generationDe(parents[0]);
  if (gen < ONDULATION.des) return 0;
  const etage = hauteurs[gen] - hauteurs[gen - 1];
  return ONDULATION.part * etage * (2 * alea(enfant.id + 'h')() - 1);
}

// --- Frères, sœurs, conjoints, neveux et cousins

/** Pose autour d'un ancêtre, de la famille ou d'un conjoint, ses frères et sœurs, puis ses conjoints. */
function placerLesProches(a) {
  const hasard = alea(a.id + 'r');
  const premier = premierCote(a, hasard);
  const plancher = generationDe(a) > 2 ? PLANCHER : 0;
  placerLaFratrie(a, premier, hasard, plancher);
  placerLesConjoints(a, premier, hasard, plancher);
}

/**
 * Ses frères et sœurs, de part et d'autre de lui, les plus nombreux d'abord ; en file, du même côté, pour les
 * parents de la racine et pour un conjoint : de l'autre, il touche déjà quelqu'un.
 */
function placerLaFratrie(a, premier, hasard, plancher) {
  const parents = parentsPortes(a);
  const { ecart, releve } = reglagesDeLaFratrie(a);
  const enFile = a.gen === 1 || !estAuDessus(a);
  fratrieDe(a)
    .sort((p, q) => q.total - p.total)
    .forEach((p, rang) => {
      const sens = p.sens || (enFile || rang % 2 === 0 ? premier : -premier);
      const pas = enFile ? rang : Math.floor(rang / 2);
      const x = a.pos.x + sens * (ecart + FRERE_SUIVANT * pas);
      const y = a.pos.y + releve - 0.12 * pas - 0.1 * hasard();
      p.pos = vec(x, y, a.pos.z + (hasard() - 0.5) * 2 * PROFONDEUR.proches);
      p.attache = { role: 'fratrie', a, parents, plancher, releve };
      p.depart = 0.1 + 0.22 * hasard(); // sa branche quitte celle du parent tout près de l'ancêtre
      placerLaSuite(p, sens, hasard, plancher);
    });
}

function premierCote(a, hasard) {
  if (a.gen === 1) return Math.sign(a.pos.x) || 1;
  return hasard() < 0.5 ? -1 : 1;
}

function reglagesDeLaFratrie({ gen }) {
  if (gen === 0) return { ecart: FRATRIE_DE_LA_RACINE.ecart, releve: FRATRIE_DE_LA_RACINE.hauteur };
  if (gen === 1) return FRATRIE_DU_COUPLE;
  return { ecart: PREMIER_FRERE, releve: 0 };
}

/** Conjoints, enfants, puis petits-enfants d'un frère ou d'une sœur : chacun plus bas que ses parents. */
function placerLaSuite(p, sens, hasard, plancher) {
  placerLesConjoints(p, sens, hasard, plancher);
  const enfants = enfantsDe(p);
  enfants.forEach((q, rang) => {
    const ecart = (rang - (enfants.length - 1) / 2) * 0.42 + sens * 0.15;
    q.pos = p.pos.clone().add(vec(ecart, -0.38, (hasard() - 0.5) * 0.5));
    q.attache = { role: 'enfant', a: p, plancher };
    placerLaSuite(q, sens, hasard, plancher);
  });
}

/** Ceux des autres ancêtres sont les frères et sœurs du suivant ; ceux de la racine n'ont personne d'autre. */
function placerLesEnfantsDeLaRacine(racine) {
  const { ecart, baisse, plancher } = ENFANTS_DE_LA_RACINE;
  const hasard = alea(racine.id + 'e');
  enfantsDe(racine)
    .sort((p, q) => q.total - p.total)
    .forEach((p, rang) => {
      const sens = rang % 2 === 0 ? 1 : -1;
      const x = sens * (ecart + FRERE_SUIVANT * Math.floor(rang / 2));
      p.pos = vec(x, racine.pos.y - baisse, (hasard() - 0.5) * 2 * PROFONDEUR.proches);
      p.attache = { role: 'enfant', a: racine, plancher };
      placerLaSuite(p, sens, hasard, plancher);
    });
}

/** Un conjoint touche son conjoint ; un second se tient de l'autre côté. */
function placerLesConjoints(p, sens, hasard, plancher) {
  conjointsDe(p).forEach((q, rang) => {
    const cote = q.sens || (rang % 2 ? -sens : sens);
    q.pos = p.pos.clone().add(vec(cote * ECART_DES_CONJOINTS, 0, 0));
    q.attache = { role: 'conjoint', a: p, sens: cote };
    placerLaSuite(q, cote, hasard, plancher);
  });
}

/** En profondeur aussi, un frère ou une sœur d'ancêtre est plus près de lui que de leurs parents. */
function rapprocherDuFrere(p) {
  const { a, parents } = p.attache;
  const depart = p.pos.z;
  for (const part of [1, 0.6, 0.3, 0]) {
    decalerEnProfondeur(p, lerp(a.pos.z, depart, part) - p.pos.z);
    const ecart = p.pos.distanceTo(a.pos);
    if (parents.every(parent => p.pos.distanceTo(parent.pos) > ecart)) return;
  }
}

function decalerEnProfondeur(p, z) {
  p.pos.z += z;
  p.portes.filter(q => q.pos).forEach(q => decalerEnProfondeur(q, z));
}

/** Les parents d'un conjoint et leur ascendance, au-dessus de lui ; ses frères et sœurs, à côté. */
function placerLaBelleFamille(p, hauteurs) {
  placerLesParents(p, p.pos.z, hauteurs);
  const hasard = alea(p.id + 'b');
  const dehors = p.attache.sens || Math.sign(p.pos.x) || 1;
  placerLaFratrie(p, dehors, hasard, p.pos.y > PLANCHER ? PLANCHER : 0);
  const monter = enfant =>
    parentsPortes(enfant).forEach(q => {
      q.attache = { role: 'parent', a: enfant };
      placerLesProches(q);
      monter(q);
    });
  monter(p);
}

/** Vrai si « ranger » lui a donné une abscisse : tous ceux du dessus, sauf tout près de la racine. */
const aSaColonne = p => p.ancetre || p.niveau !== null;

/** Même place de face, sans profondeur ; en volume, les bouts de l'arbre reviennent vers l'arrière. */
function mettreAPlat(p, P) {
  p.plat = vec(p.pos.x, p.pos.y, 0);
  const { x } = estAuDessus(p) && p.support ? P.get(p.support).pos : p.pos; // père et mère reculent ensemble
  p.pos.z -= PROFONDEUR.courbure * x * x;
}

/** Personne que rien ne relie encore à l'arbre : une feuille tombée au pied du tronc. */
function poserAuSol(p, rang) {
  const a = 1.95 + rang * 0.28; // à droite, un peu en retrait : devant, le nom de la racine le couvrirait
  p.pos = vec(Math.sin(a) * 2.5, 0.5, Math.cos(a) * 2.5);
  // à plat, deux par rangée à gauche du plateau : à droite, le bouton « Recentrer » les couvrirait
  p.plat = vec(-4.3 - 0.65 * (rang % 2), 0.35 + 0.5 * Math.floor(rang / 2), 0);
  p.direction = vec(0.8, 0.2, 0.5).normalize();
  p.directionPlat = vec(-1, 0, 0);
  p.tombee = true;
}

// --- Titres des grandes branches

/** Au-dessus du feuillage ; si la branche ne porte que sa tête, à côté d'elle (« seul »). */
function placerLeTitre(tete, relies) {
  const gens = relies.filter(p => p.cote === tete);
  if (gens.length === 1) return { seul: true, pos: tete.pos, plat: tete.plat };
  const haut = Math.max(...gens.map(p => p.pos.y));
  const cime = gens.filter(p => p.pos.y > haut - 1.2);
  const x = cime.reduce((somme, p) => somme + p.pos.x, 0) / cime.length;
  const place = vec(x, haut + MARGE_DU_TITRE, 0);
  return { seul: false, pos: place, plat: place };
}

// --- Branches : direction, épaisseur, longueur de bois

function orienter(racine, tetes) {
  const pied = vec(0, FOURCHE, 0);
  const plusPeuple = Math.max(1, ...tetes.map(tete => tete.total));
  racine.direction = vec(0, 1, 0);
  racine.directionPlat = vec(0, 1, 0);
  racine.longueur = 0;
  racine.epaisseur = 0.45;
  const suivre = p => {
    for (const q of p.portes) {
      // un proche part de la branche de son parent, tout près de l'ancêtre dont il est le frère
      const base = q.attache.role === 'fratrie' ? q.attache.a : p;
      q.direction = directionVers(q.pos, base === racine ? pied : base.pos, 0.65, 0.35);
      q.directionPlat = directionVers(q.plat, base === racine ? pied : base.plat, 0.7, 0.3);
      q.epaisseur = tetes.includes(q) ? epaisseurDeTete(q, plusPeuple) : epaisseurDe(q);
      q.longueur = p.longueur + q.pos.distanceTo(p === racine ? pied : p.pos);
      suivre(q);
    }
  };
  suivre(racine);
  tetes.forEach(ouvrirLaBranche);
}

/** « elan » : le sens où part une grande branche ; les deux d'un même parent s'écartent d'emblée. */
function ouvrirLaBranche(tete, rang, tetes) {
  const bord = Math.sign(tete.pos.x) || 1;
  const voisine = tetes.find(q => q !== tete && q.support === tete.support);
  const dedans = voisine && Math.abs(voisine.pos.x) > Math.abs(tete.pos.x);
  const [cote, haut] = dedans ? DEPART_DEDANS : DEPART_DEHORS;
  tete.elan = vec(bord * cote, haut, 0).normalize();
}

/** Mélange du sens de la branche et de la direction du bord de l'arbre. */
function directionVers(place, base, partBranche, partBord) {
  const branche = place.clone().sub(base).normalize().multiplyScalar(partBranche);
  const bord = place.clone().sub(CENTRE_RAMURE).normalize().multiplyScalar(partBord);
  return branche.add(bord).normalize();
}

/** Une charpentière est toujours une grosse branche, même si elle ne porte encore personne d'autre. */
function epaisseurDeTete(tete, plusPeuple) {
  if (tete.attente) return EPAISSEUR_DES_POUSSES;
  return lerp(...EPAISSEUR_DES_TETES, Math.sqrt(tete.total / plusPeuple));
}

/** Plus une branche porte de monde, plus elle est épaisse. */
function epaisseurDe(p) {
  if (p.ancetre && p.gen === 1) return EPAISSEUR_DU_COUPLE;
  if (p.ancetre) return Math.max(0.06, 0.022 + 0.0212 * Math.sqrt(p.total));
  return 0.013 + 0.0075 * Math.sqrt(p.total);
}

/** Rang d'apparition pendant la pousse : la génération, puis un tiers de cran par rameau latéral. */
function etageDe(P, p) {
  if (p.tombee) return 1;
  let q = p;
  let ecart = 0;
  while (!q.ancetre) {
    ecart += 0.35;
    q = P.get(q.support);
  }
  return q.gen + ecart;
}
