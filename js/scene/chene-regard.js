// Ce que l'on voit du chêne depuis une vue, en pixels : de quoi décider où écrire les noms.
import * as THREE from 'three';
import { borne } from './scene.js';
import { etirer } from './chene-commun.js';

export const MARGE_DE_L_ECRAN = 4; // pixels

// De 0, loin, à 1, tout près : à partir de là, frères, sœurs et cousins ont aussi leur nom
export const PROXIMITE_DES_RAMEAUX = 0.45;
const DE_PRES = 8; // unités entre la caméra et ce qu'elle regarde
const DE_LOIN = 17;

/** oeil : la place de la caméra ; cible : ce qu'elle regarde. */
export function proximiteDe(oeil, cible) {
  return borne((DE_LOIN - oeil.distanceTo(cible)) / (DE_LOIN - DE_PRES), 0, 1);
}

/** Une copie de la caméra, placée pour cette vue. */
function cameraVers({ socle }, { position, cible }) {
  const camera = socle.camera.clone();
  camera.clearViewOffset();
  camera.position.copy(position);
  camera.lookAt(cible);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

/**
 * L'arbre depuis cette vue, une fois ses mouvements finis. pris : rectangles couverts par l'interface.
 * projeter : place dans l'arbre, avant étirement → { x, y, echelle }, echelle en pixels par unité, négative
 * derrière la caméra ; bourgeons : la même chose pour chaque personne visible ; cadre : la zone libre.
 */
export function regarder(chene, vue, pris) {
  const {
    gens,
    visibles,
    socle: { l, h },
    aplatCible,
    portCible,
  } = chene;
  const camera = cameraVers(chene, vue);
  const axe = camera.getWorldDirection(new THREE.Vector3());
  const ouverture = Math.tan((camera.fov * Math.PI) / 360);
  const projeter = place => {
    const etiree = etirer(place.clone(), portCible);
    const echelle = h / (2 * ouverture * etiree.clone().sub(camera.position).dot(axe));
    const { x, y } = etiree.project(camera);
    return { x: ((x + 1) / 2) * l, y: ((1 - y) / 2) * h, echelle };
  };
  const presents = gens.filter(p => visibles.has(p.id));
  const bourgeons = new Map(presents.map(p => [p.id, projeter(aplatCible ? p.plat : p.pos)]));
  const cadre = { gauche: MARGE_DE_L_ECRAN, droite: l - MARGE_DE_L_ECRAN, haut: 2, bas: h - 2, pris };
  return { ...vue, projeter, presents, bourgeons, cadre };
}

/** Points du bois d'une personne : { id, x, y, rayon }, où rayon est sa demi-épaisseur à l'écran. */
export function boisDe({ bois, aplatCible }, { projeter }, p) {
  const { points, pointsPlat, rayons } = bois.branches.get(p);
  return (aplatCible ? pointsPlat : points).map((point, i) => {
    const { x, y, echelle } = projeter(point);
    return { id: p.id, x, y, rayon: rayons[i] * Math.max(0, echelle) };
  });
}

/** Place que prend un nom, en pixels : largeur du texte, hauteur, et marge de chaque côté. */
export function mesurer({ socle: { etiquettes } }, nom) {
  const { marges } = etiquettes.styleDe(nom.classe);
  const largeur = etiquettes.largeurDe(nom) - marges;
  return { largeur, hauteur: etiquettes.hauteurDe(nom), marge: marges / 2 };
}
