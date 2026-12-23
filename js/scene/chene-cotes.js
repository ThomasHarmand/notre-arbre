// L'ascendance, charpente de l'arbre : une grande branche par grand-parent de la racine, avec un vide entre
// elles. La hauteur dit la génération, et les deux parents de chacun sont au même niveau. Un grand-parent
// inconnu garde sa branche, en attente : une « pousse ».
import { borne } from './scene.js';
import { FOURCHE } from './chene-commun.js';

// Hauteurs, en unités de scène
export const HAUTEUR_DU_COUPLE = FOURCHE + 0.85; // les parents de la racine, à l'ouverture du tronc
const PREMIER_ETAGE = 1.65; // des parents aux grands-parents
const DEUXIEME_ETAGE = 1.6; // puis un étage libre, pour que le feuillage du dessus ne touche pas les voisines
const CIME = 11.4; // hauteur du plus lointain ancêtre, quand il y a assez de générations
const ETAGE_MAXIMAL = 1.05; // entre deux générations, quand il y en a peu
const RESSERREMENT = 0.3; // les étages du bas sont plus hauts que ceux du haut, de cette part

// Largeurs, en unités de scène
export const DEMI_COUPLE = 0.38; // les parents de la racine sont à un pas l'un de l'autre
const DEMI_PLACE = 0.3; // place d'un ancêtre seul, de chaque côté…
const DEMI_PLACE_PAR_PROCHE = 0.12; // … et ce qu'ajoute chaque frère, sœur, neveu ou conjoint
const DEMI_PLACE_MAXIMALE = 2.1;
const ECART_DES_COTES = 1.15; // vide entre deux grandes branches, chacune dans sa colonne
// entre deux grands-parents, au moins :
const ECART_DES_TETES = 2.7;
const ECART_DES_TETES_CONNUES = 3.8;
const ECART_DES_POUSSES = 2.4; // tous deux inconnus
const PART_DU_LEGER = [0.22, 0.78]; // la plus grande ascendance monte plus droit, l'autre s'écarte davantage
const ETALEMENT_MAXIMAL = 1.5; // une ramure étroite s'étale au plus d'autant…
const DEMI_LARGEUR_VOULUE = 8.6; // … pour atteindre cette largeur, ou moins si l'arbre est encore bas :
const DEMI_LARGEUR_D_UN_ARBRE_BAS = { base: 2.8, parGeneration: 0.7 };

/**
 * Tous ceux que l'arbre dessine : les personnes, puis une pousse par grand-parent inconnu. Chacun reçoit
 * « portes », la liste de ceux qu'il porte, pousses comprises. La famille elle-même n'est pas modifiée.
 */
export function peupler({ P, lignees }) {
  const gens = [...P.values()];
  for (const p of gens) p.portes = p.rameaux.map(id => P.get(id));
  const pousses = lignees.filter(({ attente }) => attente).map(lignee => creerPousse(lignee, P));
  for (const pousse of pousses) P.get(pousse.support).portes.push(pousse);
  return [...gens, ...pousses];
}

/** Une pousse se dessine comme un ancêtre ; « attente » dit qui il reste à ajouter à la famille. */
function creerPousse({ index, titre, precision, attente }, P) {
  const enfant = P.get(attente.enfant);
  return {
    id: `attente-${index}`,
    attente,
    nomComplet: titre,
    vie: precision,
    lignee: index,
    support: enfant.id,
    gen: enfant.gen + 1,
    siecle: enfant.siecle,
    ancetre: true,
    portes: [],
  };
}

// --- Qui porte qui

const estMereDe = (q, p) => q.id === p.mere || q.attente?.lien === 'mere';

/** Vrai pour un ancêtre, et pour celui d'un conjoint : il se tient au-dessus de l'enfant qui le porte. */
export const estAuDessus = p => p.ancetre || p.lien === 'parent';

/** Le père et la mère que porte cette personne, dans cet ordre, connus ou en attente. */
export function parentsPortes(p) {
  return p.portes.filter(estAuDessus).sort((a, b) => estMereDe(a, p) - estMereDe(b, p));
}

/** Sa génération, comptée depuis la racine ; 0 pour un proche qui n'est pas dans une colonne. */
export const generationDe = p => p.gen ?? p.niveau ?? 0;

export const conjointsDe = p => p.portes.filter(q => !q.ancetre && q.lien === 'conjoint');
export const enfantsDe = p => p.portes.filter(q => !estAuDessus(q) && q.lien !== 'conjoint');

/** Frères et sœurs : les autres enfants que portent ses parents. */
export function fratrieDe(p) {
  return parentsPortes(p).flatMap(enfantsDe);
}

/** Ceux qui se logent autour de cette personne. Les enfants d'un ancêtre se logent autour de leur frère. */
function autourDe(p) {
  return [...conjointsDe(p), ...fratrieDe(p), ...(estAuDessus(p) ? [] : enfantsDe(p))];
}

/** Nombre de personnes à loger autour de celle-ci. */
function compterLesProches(p) {
  return autourDe(p).reduce((somme, q) => somme + 1 + compterLesProches(q), 0);
}

/**
 * Les belles-familles de p : ceux de ses proches, conjoints le plus souvent, qui portent leurs parents.
 * premier : le proche de p par qui elles sont entrées. Leurs parents se tiennent à la hauteur de ceux de p.
 */
function bellesFamillesDe(p, premier = null) {
  return autourDe(p).flatMap(q => {
    const entree = premier ?? q;
    if (parentsPortes(q).length) return [{ conjoint: q, premier: entree }];
    return bellesFamillesDe(q, entree);
  });
}

// --- Hauteurs et largeurs

/** Hauteur de chaque génération à partir de la première ; celle de la racine n'en dépend pas. */
export function mesurerEtages(generations) {
  const grandsParents = HAUTEUR_DU_COUPLE + PREMIER_ETAGE;
  const hauteurs = [0, HAUTEUR_DU_COUPLE, grandsParents, grandsParents + DEUXIEME_ETAGE];
  const nombre = Math.max(1, generations - 3);
  const etage = Math.min(ETAGE_MAXIMAL, (CIME - hauteurs[3]) / nombre);
  for (let gen = 4; gen <= generations; gen++) {
    const part = nombre > 1 ? (gen - 4) / (nombre - 1) : 0.5;
    hauteurs[gen] = hauteurs[gen - 1] + etage * (1 + RESSERREMENT * (1 - 2 * part));
  }
  return hauteurs;
}

/**
 * Donne à chaque ancêtre sa place en largeur, « abscisse », de part et d'autre du tronc, et son « niveau »,
 * sa génération. De même pour les parents, grands-parents… d'un conjoint, qui montent dans leur colonne.
 * Rend les têtes des grandes branches, de gauche à droite.
 */
export function rangerLesCotes(racine) {
  const parents = parentsPortes(racine);
  const tetes = parents.flatMap(parent => (parent.attente ? [parent] : parentsPortes(parent)));
  if (!tetes.length) return tetes;
  let bord = 0; // le plus à droite de ce qui est déjà rangé
  let precedente = null;
  for (const tete of tetes) {
    // rien d'une branche ne surplombe la voisine : on ne pourrait plus dire à qui sont ces ancêtres
    const { gauche, droite } = rangerAscendance(tete);
    const sansSurplomb = bord + ECART_DES_COTES - Math.min(...gauche);
    const x = precedente ? Math.max(precedente.abscisse + ecartDesTetes(precedente, tete), sansSurplomb) : 0;
    etendre(tete, x, tete.gen);
    bord = x + Math.max(...droite);
    precedente = tete;
  }
  centrer(racine, tetes);
  return tetes;
}

function ecartDesTetes(a, b) {
  if (a.attente && b.attente) return ECART_DES_POUSSES;
  return a.attente || b.attente ? ECART_DES_TETES : ECART_DES_TETES_CONNUES;
}

/**
 * Range au-dessus de p, comme s'il était à zéro, l'ascendance de son père, ses belles-familles, puis
 * l'ascendance de sa mère : de gauche à droite, sans que rien ne se touche. Rend ses bords, par génération.
 */
function rangerAscendance(p) {
  const demi = Math.min(DEMI_PLACE_MAXIMALE, DEMI_PLACE + DEMI_PLACE_PAR_PROCHE * compterLesProches(p));
  const parents = parentsPortes(p);
  p.belles = bellesFamillesDe(p);
  const colonnes = [
    ...parents.filter(q => !estMereDe(q, p)).map(q => ({ parent: q, bords: rangerAscendance(q) })),
    ...p.belles.map(belle => ({ belle, bords: sansLui(rangerAscendance(belle.conjoint)) })),
    ...parents.filter(q => estMereDe(q, p)).map(q => ({ parent: q, bords: rangerAscendance(q) })),
  ];
  let reunis = { gauche: [], droite: [] };
  for (const colonne of colonnes) {
    colonne.x = reunis.droite.length ? chevauchement(reunis.droite, colonne.bords.gauche) : 0;
    reunis = {
      gauche: fusionner(
        reunis.gauche,
        colonne.bords.gauche.map(x => x + colonne.x),
        Math.min,
      ),
      droite: fusionner(
        reunis.droite,
        colonne.bords.droite.map(x => x + colonne.x),
        Math.max,
      ),
    };
  }
  const milieu = milieuDesColonnes(p, colonnes);
  p.ecarts = parents.map(parent => colonnes.find(colonne => colonne.parent === parent).x - milieu);
  for (const { belle, x } of colonnes.filter(colonne => colonne.belle)) {
    belle.ecart = x - milieu;
    belle.premier.sens = Math.sign(belle.ecart) || 1; // le proche par qui elle est entrée est du même côté
  }
  return {
    gauche: [-demi, ...reunis.gauche.map(x => x - milieu)],
    droite: [demi, ...reunis.droite.map(x => x - milieu)],
  };
}

/** Les bords des parents d'un conjoint et de leur ascendance ; lui se loge parmi les proches. */
function sansLui({ gauche, droite }) {
  return { gauche: gauche.slice(1), droite: droite.slice(1) };
}

/** Où se tient p sous ces colonnes : entre ses deux parents, plus près de la plus grande ascendance. */
function milieuDesColonnes(p, colonnes) {
  if (!colonnes.length) return 0;
  const parents = colonnes.filter(({ parent }) => parent);
  if (!parents.length) return (colonnes[0].x + colonnes.at(-1).x) / 2;
  if (parents.length === 1) {
    const [{ parent, x }] = parents;
    return estMereDe(parent, p) ? x - DEMI_PLACE : x + DEMI_PLACE;
  }
  const [pere, mere] = parents.map(({ parent }) => Math.sqrt(parent.total));
  const part = borne(mere / (pere + mere), ...PART_DU_LEGER);
  return parents[0].x + (parents[1].x - parents[0].x) * part;
}

/** Écart qu'il faut entre deux ascendances pour que rien ne se touche, à aucune génération. */
function chevauchement(droite, gauche) {
  const commun = Math.min(droite.length, gauche.length);
  let ecart = -Infinity;
  for (let i = 0; i < commun; i++) ecart = Math.max(ecart, droite[i] - gauche[i]);
  return ecart;
}

/** Réunit deux bords, génération par génération ; au-delà du plus court, l'autre fait foi. */
function fusionner(a, b, choisir) {
  const long = a.length > b.length ? a : b;
  return long.map((x, i) => (i < a.length && i < b.length ? choisir(a[i], b[i]) : x));
}

/** Pose p à cette abscisse et à cette génération, puis son ascendance, d'après les écarts entre parents. */
function etendre(p, x, niveau) {
  p.abscisse = x;
  p.niveau = niveau;
  etendreAuDessus(p, x, niveau);
}

function etendreAuDessus(p, x, niveau) {
  parentsPortes(p).forEach((q, i) => etendre(q, x + p.ecarts[i], niveau + 1));
  p.belles.forEach(({ conjoint, ecart }) => etendreAuDessus(conjoint, x + ecart, niveau));
}

/** Met la ramure au milieu, et l'étale si elle est étroite. */
function centrer(racine, tetes) {
  const auDessus = p => [
    ...parentsPortes(p).flatMap(q => [q, ...auDessus(q)]),
    ...p.belles.flatMap(({ conjoint }) => auDessus(conjoint)),
  ];
  const toutes = tetes.flatMap(tete => [tete, ...auDessus(tete)]);
  const places = toutes.map(p => p.abscisse);
  const gauche = Math.min(...places);
  const droite = Math.max(...places);
  const { base, parGeneration } = DEMI_LARGEUR_D_UN_ARBRE_BAS;
  const generations = Math.max(...toutes.map(p => p.niveau));
  const voulue = 2 * Math.min(DEMI_LARGEUR_VOULUE, base + parGeneration * generations);
  const etalement = borne(voulue / Math.max(1, droite - gauche), 1, ETALEMENT_MAXIMAL);
  const milieu = milieuEntreLesCotes(racine, tetes, (gauche + droite) / 2);
  for (const p of toutes) p.abscisse = (p.abscisse - milieu) * etalement;
}

/** Le milieu voulu, tant que les branches du père restent à gauche du tronc et celles de la mère à droite. */
function milieuEntreLesCotes(racine, tetes, milieu) {
  const estDuPere = p => p.id === racine.pere || p.support === racine.pere || p.attente?.lien === 'pere';
  const duPere = tetes.filter(tete => (tete.gen === 1 ? estDuPere(tete) : tete.support === racine.pere));
  const deLaMere = tetes.filter(tete => !duPere.includes(tete));
  const mini = duPere.length ? duPere.at(-1).abscisse + 2 * DEMI_COUPLE : -Infinity;
  const maxi = deLaMere.length ? deLaMere[0].abscisse - DEMI_COUPLE : Infinity;
  return mini > maxi ? (mini + maxi) / 2 : borne(milieu, mini, maxi);
}
