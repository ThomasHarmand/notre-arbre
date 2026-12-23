// Les noms à écrire quand une personne ou une grande branche est choisie : elle, les siens, et le chemin qui
// la relie au tronc. Le plus important d'abord, chacun contre son bourgeon (places : chene-places.js).
import { estAuPied } from './chene-commun.js';
import { estTeteSeule, nomDe, titres } from './chene-ecriture.js';
import { TITRE_SUR_LA_CIME, sousLaRacine } from './chene-plan-ensemble.js';
import { PROXIMITE_DES_RAMEAUX, boisDe, mesurer, proximiteDe } from './chene-regard.js';
import { nombreDeMariages } from './chene-unions.js';

const NOMS_AU_PLUS = 64;

// Ce que coûte un nom que l'on n'écrit pas (voir chene-plan-ensemble.js) ; dit aussi qui passe d'abord
const SILENCE = {
  choisie: 4e5,
  pied: 2e5, // la racine et ses parents
  conjoint: 1e5,
  titre: 8e3,
  grandParent: 5e3,
  chemin: 2e3,
  proche: 1500, // parents et enfants de la personne choisie
  belleFamille: 401,
  lointain: 250,
};
const FACULTATIF = 400; // jusqu'à ce prix, on n'écrit pas tout plus petit pour lui faire une place

// Pixels entre un bourgeon et son nom, quand ce ne sont pas ceux de chene-places.js
const ECARTS_DU_CHOISI = { cote: 26, dessous: 34, dessus: 62 }; // il s'ouvre, et ses anneaux sont au-dessus
const ECART_DE_LA_RACINE = 30; // à côté ou au-dessus : sa lumière déborde
const RECUL_D_UN_PARENT = 8; // prix par pixel : les parents de la racine gardent leur nom contre eux
// Place que prend un bourgeon ouvert, en pixels autour de son centre. Marge négative : le trait qui relie un
// voisin à son nom peut le traverser, un nom non
const FLEUR = { demiLargeur: 8, haut: 30, hautAvecAnneaux: 58, bas: 14, marge: -6 };

/** Tout ce dont dépend ce plan, en plus de l'écran et de la vue. */
export function cleDuChoix({ reglages: { selection, lignee, chemin, generations, siecle, elargie } }) {
  return [selection, lignee, chemin, generations, siecle, elargie].join(' ');
}

/** Rend ce que choisirLesPlaces attend : noms, dans l'ordre où on les place, voisins, bois et cadre. */
export function nomsDuChoix(chene, scene, niveau) {
  const { presents, bourgeons, cadre } = scene;
  const enVue = presents.filter(p => estEnVue(bourgeons.get(p.id), cadre));
  const nommes = enVue.filter(p => estANommer(chene, scene, p)).sort((a, b) => a.gen - b.gen);
  const noms = [
    ...titresAPlacer(chene, scene, niveau),
    ...nommes.filter(p => !estTeteSeule(chene, p)).map(p => nomAPlacer(chene, scene, p, niveau)),
  ].sort((a, b) => (b.tour ?? 0) - (a.tour ?? 0) || b.silence - a.silence);
  const voisins = enVue.map(p => ({
    id: p.id,
    nomme: nommes.includes(p),
    ancetre: p.ancetre,
    ...bourgeons.get(p.id),
  }));
  const tetes = chene.cotes.map(({ tete }) => tete);
  const bois = presents
    .filter(p => p.support && (tetes.includes(p) || (p.ancetre && chene.allumes.has(p.id))))
    .flatMap(p => boisDe(chene, scene, p));
  const pris = [...cadre.pris, ...fleurOuverte(chene, scene)];
  return { noms: noms.slice(0, NOMS_AU_PLUS), voisins, bois, cadre: { ...cadre, pris } };
}

/** Un ancêtre se tait tant qu'un plus proche, à l'écran, n'est pas nommé ; la racine ne compte pas. */
export function taireLesLointains({ famille: { P }, proches, reglages: { selection } }, places) {
  const ancetres = [...places.keys()].map(cle => P.get(cle)).filter(p => p?.ancetre);
  const oublies = ancetres.filter(({ id, gen }) => gen > 0 && !places.get(id));
  const limite = Math.min(...oublies.map(({ gen }) => gen));
  ancetres
    .filter(({ id, gen }) => gen > limite && id !== selection && !proches.has(id))
    .forEach(({ id }) => places.set(id, null));
}

/** Vrai si ce point est devant la caméra, à l'écran, et pas sous un panneau. */
function estEnVue({ x, y, echelle }, { droite, bas, pris }) {
  if (echelle < 0 || x < 0 || y < 0 || x > droite || y > bas) return false;
  return !pris.some(boite => x > boite.gauche && x < boite.droite && y > boite.haut && y < boite.bas);
}

function estANommer(chene, { position, cible }, p) {
  const {
    allumes,
    liens,
    proches,
    reglages: { selection, siecle },
  } = chene;
  if (p.id === selection || estAuPied(p)) return true;
  if (siecle && !chene.estDuSiecle(p)) return false;
  if (proches.has(p.id) || liens.has(p.id)) return true;
  if (!allumes.has(p.id)) return false;
  return Boolean(selection) || p.ancetre || proximiteDe(position, cible) >= PROXIMITE_DES_RAMEAUX;
}

function nomAPlacer(chene, scene, p, niveau) {
  const mesure = mesurer(chene, nomDe(chene, p, niveau));
  const nom = { cle: p.id, id: p.id, ...scene.bourgeons.get(p.id), ...mesure };
  return { ...nom, ...preferences(chene, scene, p, nom) };
}

function titresAPlacer(chene, scene, niveau) {
  const { bourgeons, projeter, cadre } = scene;
  const placer = nom => {
    const { tete, titre } = nom;
    const mesure = { ...nom, ...mesurer(chene, nom) };
    if (titre.seul) return { ...mesure, ...bourgeons.get(tete.id), ...preferences(chene, scene, tete) };
    mesure.silence = SILENCE.titre;
    if (niveau.auDepart) return { ...mesure, ...bourgeons.get(tete.id), cote: 'cote' };
    const attache = projeter(chene.aplatCible ? titre.plat : titre.pos);
    return { ...mesure, ...attache, cote: 'cime', ecart: TITRE_SUR_LA_CIME };
  };
  return titres(chene, niveau)
    .filter(({ tete }) => chene.allumes.has(tete.id))
    .map(placer)
    .filter(nom => estEnVue(nom, cadre));
}

/**
 * De quel côté de son bourgeon, à quelle distance, et ce qu'il en coûterait de se taire. tour : la personne
 * choisie d'abord, puis son conjoint, qui la touche : placé plus tard, il ne trouverait plus de place.
 */
function preferences(chene, scene, p, nom) {
  const silence = silenceDe(chene, p);
  const commun = { silence, facultatif: silence <= FACULTATIF, sens: sensDe(chene, scene, p) };
  if (chene.couple.includes(p)) commun.rival = moitieDe(chene, p);
  if (p.id === chene.reglages.selection) {
    return { ...commun, tour: 2, cote: p.portes.length ? 'cote' : 'dessous', ecarts: ECARTS_DU_CHOISI };
  }
  if (p === chene.famille.racine) {
    const dessous = sousLaRacine(scene, nom).dy;
    const ecarts = { cote: ECART_DE_LA_RACINE, dessus: ECART_DE_LA_RACINE, dessous };
    return { ...commun, cote: 'dessous', ecarts, plafond: hauteurDesParents(chene, scene) };
  }
  const conjoint = chene.proches.get(p.id) === 0;
  const leLongDuBois = estAuPied(p) || chene.cheminMontre || conjoint;
  const placement = { ...commun, tour: conjoint ? 1 : 0, cote: leLongDuBois ? 'cote' : 'dessous' };
  return estAuPied(p) ? { ...placement, recul: RECUL_D_UN_PARENT } : placement;
}

/** Pixels, depuis le haut de l'écran : la racine est au pied, son nom ne monte jamais au-dessus d'eux. */
function hauteurDesParents({ couple }, { bourgeons }) {
  const visibles = couple.filter(({ id }) => bourgeons.has(id));
  return Math.max(...visibles.map(({ id }) => bourgeons.get(id).y));
}

function silenceDe({ reglages: { selection }, proches, cheminMontre, allumes, cotes }, p) {
  if (p.id === selection) return SILENCE.choisie;
  if (estAuPied(p)) return SILENCE.pied;
  const rang = proches.get(p.id);
  if (rang === 0) return SILENCE.conjoint;
  if (cotes.some(({ tete }) => tete === p)) return SILENCE.grandParent;
  if (rang < 3) return SILENCE.proche;
  if (rang === 3) return SILENCE.belleFamille;
  return cheminMontre && allumes.has(p.id) ? SILENCE.chemin : SILENCE.lointain;
}

/** Dans un couple, chacun a son nom de son côté : −1 à gauche, 1 à droite, 0 sans préférence. */
function sensDe(chene, { bourgeons }, p) {
  const autre = moitieDe(chene, p);
  if (!bourgeons.has(autre)) return 0;
  return Math.sign(bourgeons.get(p.id).x - bourgeons.get(autre).x);
}

/** L'autre parent de la racine, le conjoint de la personne choisie, ou elle pour lui. */
function moitieDe({ couple, proches, reglages: { selection } }, p) {
  if (couple.includes(p)) return couple.find(q => q !== p)?.id;
  if (proches.get(p.id) === 0) return selection;
  if (p.id !== selection) return undefined;
  return [...proches].find(([, rang]) => rang === 0)?.[0];
}

/** Le bourgeon de la personne choisie, ouvert, et les anneaux au-dessus de lui : aucun nom ne les cache. */
function fleurOuverte({ famille, reglages: { selection } }, { bourgeons }) {
  const p = famille.P.get(selection);
  if (!p || !bourgeons.has(selection)) return [];
  const { x, y } = bourgeons.get(selection);
  const { demiLargeur, bas, marge } = FLEUR;
  const haut = nombreDeMariages(famille, p) ? FLEUR.hautAvecAnneaux : FLEUR.haut;
  return [{ gauche: x - demiLargeur, droite: x + demiLargeur, haut: y - haut, bas: y + bas, marge }];
}
