// Les noms à écrire sur l'arbre entier, vu de face : la racine, ses parents, les titres des grandes branches,
// puis les ancêtres les plus proches. Le plus important d'abord (places : chene-places.js).
import { COEUR, vec } from './chene-commun.js';
import { estTeteSeule, nomDe, titres } from './chene-ecriture.js';
import { boisDe, mesurer } from './chene-regard.js';

export const GENERATIONS_DE_LOIN = 3; // toujours nommées ; les suivantes viennent quand on s'approche
export const GENERATIONS_A_PLAT = 5;

const ECART_DU_COUPLE = 16; // pixels entre le bourgeon d'un parent et son nom, posé à côté de lui…
const HAUSSE_DU_COUPLE = 10; // … et un peu plus haut
const SOUS_LA_RACINE = { place: 1.16, minimum: 20, maximum: 58 }; // sous son bourgeon : unités, puis pixels
// Comme SILENCE : un titre et son grand-parent qui ne seraient pas chacun d'un côté de leur branche
export const DE_PART_ET_D_AUTRE = 300;
export const TITRE_SUR_LA_CIME = 12; // pixels entre le feuillage d'une grande branche et son titre

// Ce que coûte un nom que l'on n'écrit pas, face aux autres prix de chene-places.js. Quand la place manque,
// les titres passent avant tous les grands-parents, eux-mêmes avant toute la génération suivante.
const SILENCE = { titre: 1e5, grandParent: 1e4, proche: 400, lointain: 120 };

/** Rend ce que choisirLesPlaces attend : noms, dans l'ordre où on les place, voisins, bois et cadre. */
export function nomsDeLEnsemble(chene, scene, niveau) {
  const { presents, bourgeons, cadre } = scene;
  const debout = presents.filter(p => !p.tombee);
  const limite = chene.aplatCible ? GENERATIONS_A_PLAT : GENERATIONS_DE_LOIN;
  const nommes = debout.filter(p => p.ancetre && p.gen <= limite).sort((a, b) => a.gen - b.gen);
  const voisins = debout.map(p => ({
    id: p.id,
    nomme: nommes.includes(p),
    ancetre: p.ancetre,
    ...bourgeons.get(p.id),
  }));
  // l'épaisseur du bois ne compte pas : de si loin, un nom peut mordre sur le bord d'une branche
  const bois = chene.cotes
    .flatMap(({ tete }) => boisDe(chene, scene, tete))
    .map(point => ({ ...point, rayon: 0 }));
  return { noms: nomsAPlacer(chene, scene, nommes, niveau), voisins, bois, cadre };
}

/** Un titre au départ de sa branche passe en premier, suivi du grand-parent dont il partage le bourgeon. */
function nomsAPlacer(chene, scene, nommes, niveau) {
  const ancetres = nommes
    .filter(p => !estTeteSeule(chene, p))
    .map(p => ({
      cle: p.id,
      id: p.id,
      p,
      ...scene.bourgeons.get(p.id),
      ...mesurer(chene, nomDe(chene, p, niveau)),
    }));
  const auxTetes = titres(chene, niveau).map(nom =>
    titreAPlacer(chene, scene, { ...nom, ...mesurer(chene, nom) }, niveau),
  );
  const lointains = ancetres
    .filter(({ p }) => p.gen > 1)
    .map(nom => ({ ...nom, ...cotePrefere(nom.p, niveau), ...silenceDe(nom.p) }));
  const partages = auxTetes
    .filter(({ ecarte }) => ecarte)
    .flatMap(nom => [nom, ...lointains.filter(({ id }) => id === nom.id)]);
  return [
    ...ancetres.filter(({ p }) => p.gen === 0).map(nom => ({ ...nom, place: sousLaRacine(scene, nom) })),
    ...ancetres.filter(({ p }) => p.gen === 1).map(nom => ({ ...nom, place: aCoteDuParent(nom) })),
    ...new Set([...partages, ...auxTetes, ...lointains]),
  ];
}

function cotePrefere({ gen }, { auDepart }) {
  return auDepart && gen === 2 ? { cote: 'cote', ecarte: DE_PART_ET_D_AUTRE } : { cote: 'dessous' };
}

/** Les ancêtres lointains sont facultatifs : on n'écrit pas tout plus petit pour leur faire une place. */
function silenceDe({ gen }) {
  if (gen === 2) return { silence: SILENCE.grandParent };
  if (gen <= GENERATIONS_DE_LOIN) return { silence: SILENCE.proche };
  return { silence: SILENCE.lointain, facultatif: true };
}

/** Sur le tertre, au pied du tronc ; plus près du bourgeon quand l'écran s'arrête là. */
export function sousLaRacine({ projeter, cadre }, { x, y, hauteur }) {
  const { place, minimum, maximum } = SOUS_LA_RACINE;
  const dessous = cadre.pris.filter(({ gauche, droite, haut }) => gauche < x && droite > x && haut > y);
  const plancher = Math.min(cadre.bas, ...dessous.map(({ haut }) => haut));
  const tertre = projeter(vec(0, COEUR - place, 0)).y - y;
  return { dx: 0, dy: Math.max(minimum, Math.min(maximum, tertre, plancher - y - hauteur - 4)) };
}

function aCoteDuParent({ p, largeur }) {
  const sens = Math.sign(p.pos.x) || 1;
  return { dx: sens * (largeur / 2 + ECART_DU_COUPLE), dy: -HAUSSE_DU_COUPLE };
}

function titreAPlacer(chene, { projeter, bourgeons, cadre }, nom, { auDepart }) {
  const { id, titre } = nom;
  const aPlacer = { ...nom, silence: SILENCE.titre };
  if (titre.seul || auDepart) {
    // seul sur un téléphone debout, au-dessus de sa tête ; sinon à côté
    const contreSaTete = { ...aPlacer, ...bourgeons.get(id) };
    if (!titre.seul) return { ...contreSaTete, cote: 'cote', ecarte: DE_PART_ET_D_AUTRE };
    return { ...contreSaTete, cote: cadre.droite < cadre.bas ? 'dessus' : 'cote' };
  }
  const attache = projeter(chene.aplatCible ? titre.plat : titre.pos);
  return { ...aPlacer, ...attache, cote: 'cime', ecart: TITRE_SUR_LA_CIME };
}
