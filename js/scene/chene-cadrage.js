// Les vues du chêne : d'où le regarder pour voir l'arbre entier, une personne, ou le chemin qui y mène.
import * as THREE from 'three';
import { borne } from './scene.js';
import { COEUR, FOURCHE, etirer, vec } from './chene-commun.js';

// Forme de la ramure selon l'écran : [largeur, hauteur], 1 = telle que dessinée
const RAMURE_LARGE = [1, 1];
const RAMURE_HAUTE = [0.5, 1.8]; // téléphone tenu debout : l'arbre se resserre et s'élance
const RAMURE_COUCHEE = [1.4, 1]; // téléphone couché : il y a plus de place sur les côtés qu'en hauteur
const PLACE_LARGE = 1.4; // largeur / hauteur de la place libre à partir de laquelle la ramure s'étale
const PLACE_HAUTE = 0.635; // et en dessous de laquelle elle est la plus haute

// Place prise par les barres de l'interface, en pixels : [en haut, en bas]
const BARRES_TELEPHONE = [78, 92];
const BARRES_ORDINATEUR = [84, 72];
const BARRES_ECRAN_BAS = [18, 6]; // téléphone couché : les boutons sont sur les côtés
const HAUTEUR_ECRAN_BAS = 500; // pixels

const ECRAN_TELEPHONE = 0.8; // largeur / hauteur : en dessous, c'est un téléphone tenu debout
// Le plateau se voit en entier, jusque dessous ; sur un écran bas il sort peu à peu, pour laisser grandir
// l'arbre, mais jamais le nom de la racine, écrit sous son bourgeon.
const DESSOUS_DU_PLATEAU = -0.35;
const ECRAN_BAS = [500, 760]; // pixels de haut : seul ce nom reste, le plateau est entier
const NOM_DE_LA_RACINE = 66; // pixels, de son bourgeon au bas de son nom
const { lerp, smoothstep } = THREE.MathUtils;

// La caméra ne s'éloigne pas plus : au-delà, l'arbre serait trop petit. Un panneau qui couvre une part de la
// hauteur l'éloigne d'autant, pour que l'arbre reste entier au-dessus de lui.
const RECUL_MAXIMAL = 56;
const PART_LIBRE_MINIMALE = 0.4; // de la hauteur : en dessous, on ne s'éloigne plus
export const RECUL_EXTREME = RECUL_MAXIMAL / PART_LIBRE_MINIMALE;
const ECRAN_NU = { margeHaut: 0.04, dessous: 0.05, largeur: 1, milieu: 0 }; // en parts de l'écran
const HAUTEUR_D_UN_TITRE = 60; // pixels : celui d'une grande branche, écrit au-dessus de son point d'attache
// pixels à garder quand il y en a trois ou quatre : sur deux rangées, ou une seule, mais sous les boutons
const HAUTEUR_DES_TITRES = { debout: 108, couche: 92 };

// Vue sur une personne
const SOUS_LE_BANDEAU = 58; // pixels entre le haut de la zone libre et son bourgeon : 40, et son nom
const RECUL_PROCHE = { min: 6.4, max: 8.6 }; // distances de la caméra, à multiplier par « recul »
const PLONGEE = 0.13; // la caméra est un peu plus haute que ce qu'elle regarde, en part de la distance
const AUTOUR_D_UN_NOM = 0.9; // place gardée autour des bourgeons du bord d'une lignée
const PART_DE_COTE = 0.2; // de la largeur de la vue : la personne ne s'écarte pas plus du milieu

/** Étirement de la ramure (voir « etirer » dans chene-commun.js) pour cet écran, haut de h pixels. */
export function portPour(aspect, h) {
  if (h < HAUTEUR_ECRAN_BAS) return new THREE.Vector2(...RAMURE_COUCHEE);
  const [barreHaut, barreBas] = barresPour(aspect < ECRAN_TELEPHONE, h);
  const place = (aspect * h) / (h - barreHaut - barreBas - HAUTEUR_D_UN_TITRE);
  const part = borne((place - PLACE_HAUTE) / (PLACE_LARGE - PLACE_HAUTE), 0, 1);
  return new THREE.Vector2(...RAMURE_HAUTE).lerp(new THREE.Vector2(...RAMURE_LARGE), part);
}

/** Vue d'ensemble de ce qui est affiché. `nue` (film, photo) : sans la place des barres de l'interface. */
export function vueEnsemble(chene, nue) {
  const aPlat = Boolean(chene.aplatCible);
  const telephone = chene.aspect < ECRAN_TELEPHONE;
  const { haut, hautDesTitres, large } = etendue(chene, aPlat);
  const { h } = chene.socle;
  const {
    margeHaut,
    dessous,
    largeur,
    milieu,
    libre = 1,
  } = nue ? ECRAN_NU : margesDesBarres(chene, telephone);
  const entier = nue ? 1 : smoothstep(h, ...ECRAN_BAS);
  const bas = lerp(COEUR, DESSOUS_DU_PLATEAU, entier);
  const margeBas = dessous + ((1 - entier) * NOM_DE_LA_RACINE) / h;
  const titres = hauteurDesTitres(chene, telephone);

  const ouverture = demiOuverture(chene);
  const relief = aPlat ? 0 : 1.2; // ce qui vient vers la caméra, plateau et branches, paraît plus grand
  const reculPour = (sommet, marge) => (sommet - bas) / (1 - marge - margeBas) / (2 * ouverture) + relief;
  const pourLaHauteur = reculPour(haut, margeHaut);
  const pourLesTitres = reculPour(hautDesTitres, margeHaut + titres / h);
  const part = telephone && !aPlat ? 0.9 : 1; // sur téléphone, le bout des branches peut sortir un peu
  const pourLaLargeur = (large * part) / (ouverture * chene.aspect * largeur) + (aPlat ? 0 : 1.5);
  const d = Math.min(RECUL_MAXIMAL / libre, Math.max(pourLaHauteur, pourLesTitres, pourLaLargeur));
  const demiVue = d * ouverture;
  const sommet = Math.max(haut, hautDesTitres + (titres / h) * 2 * demiVue);
  const centre = (sommet + bas) / 2 + (margeHaut - margeBas) * demiVue;
  const cimeEnHaut = sommet - (1 - 2 * margeHaut) * demiVue;
  const y = Math.max(centre, cimeEnHaut); // si l'arbre ne tient pas, c'est le pied qui sort
  const x = -milieu * demiVue * chene.aspect;
  const position = aPlat ? vec(x, y, d) : vec(x, y + 0.055 * d, d * 0.998);
  return { position, cible: vec(x, y, 0) };
}

function hauteurDesTitres({ cotes, socle: { h } }, telephone) {
  if (cotes.filter(({ titre }) => !titre.seul).length < 3) return HAUTEUR_D_UN_TITRE;
  if (telephone) return HAUTEUR_DES_TITRES.debout;
  return h < HAUTEUR_ECRAN_BAS ? HAUTEUR_DES_TITRES.couche : HAUTEUR_D_UN_TITRE;
}

/**
 * Ce que les barres et le panneau ouvert laissent à l'arbre, en parts de l'écran : marges en haut et en bas,
 * largeur ; milieu : où est le centre de cette place, de -1 (bord gauche) à 1 (bord droit) ;
 * libre : la part de la hauteur que le panneau ne couvre pas.
 */
function margesDesBarres(chene, telephone) {
  const { l, h } = chene.socle;
  const [barreHaut, barreBas] = barresPour(telephone, h);
  const { haut, bas, gauche, droite } = chene.place() ?? { haut: 0, bas: h, gauche: 0, droite: l };
  // sur un téléphone étroit, le titre du site prend deux lignes
  const enTete = telephone ? Math.max(barreHaut, haut + 12) : barreHaut;
  return {
    margeHaut: borne(enTete / h, 0.04, 0.3),
    dessous: borne(Math.max(barreBas, h - bas) / h, 0.01, 0.75),
    largeur: Math.max(0.3, (droite - gauche) / l),
    milieu: (gauche + droite) / l - 1,
    libre: borne(bas / h, PART_LIBRE_MINIMALE, 1),
  };
}

function barresPour(telephone, hauteur) {
  if (telephone) return BARRES_TELEPHONE;
  return hauteur < HAUTEUR_ECRAN_BAS ? BARRES_ECRAN_BAS : BARRES_ORDINATEUR;
}

/** Hauteur et demi-largeur de ce qui est affiché, et hauteur des points où s'attachent les titres. */
function etendue(chene, aPlat) {
  let haut = FOURCHE + 0.9;
  let hautDesTitres = 0;
  let large = 3.9;
  for (const p of chene.gens) {
    if (p.tombee || !chene.visibles.has(p.id)) continue;
    const place = chene.placeFinale(p);
    haut = Math.max(haut, place.y + (aPlat ? 0.6 : 0.95));
    const rayon = aPlat ? Math.abs(place.x) + 0.9 : Math.hypot(place.x, place.z) * 0.93 + 0.5;
    large = Math.max(large, rayon);
  }
  for (const { titre } of chene.cotes) {
    const place = etirer((aPlat ? titre.plat : titre.pos).clone(), chene.portCible);
    hautDesTitres = Math.max(hautDesTitres, place.y);
  }
  return { haut, hautDesTitres, large };
}

/** Tangente du demi-angle de vue vertical de la caméra. */
function demiOuverture(chene) {
  return Math.tan((chene.socle.camera.fov * Math.PI) / 360);
}

/**
 * Vue rapprochée sur une personne : elle est en haut de la zone que la fiche laisse libre, et le chemin qui
 * descend vers la racine se lit sous elle. L'interface amène ensuite « cible » au milieu de cette zone.
 */
export function vueSurPersonne(chene, p) {
  if (p === chene.famille.racine) {
    return { position: vec(1.1, 2.9, 8.2 * chene.recul), cible: vec(0, 2.5, 0) };
  }
  const place = chene.placeFinale(p);
  const chemin = chene.cheminVersLeTronc(p).map(q => chene.placeFinale(q));
  const face = chene.aplatCible ? vec(0, 0, 1) : vec(place.x * 0.5, 0, place.z + 3.3).normalize(); // du côté où pousse sa branche
  const { part, marge } = zoneLibre(chene);
  const ouverture = demiOuverture(chene);

  const longueur = place.y - Math.min(...chemin.map(q => q.y));
  const famille = etendueDeLaFamille(chene, place, face);
  const pourLeChemin = (longueur + 1.4) / (2 * ouverture * part);
  const pourLaFamille = Math.max(
    (famille.haut + famille.bas + 1) / (2 * ouverture * part),
    (famille.large + 1.6) / (2 * ouverture * chene.aspect),
  );
  const voulu = Math.max(pourLeChemin, pourLaFamille);
  const d = borne(voulu, RECUL_PROCHE.min * chene.recul, RECUL_PROCHE.max * chene.recul);
  const hauteurVue = 2 * ouverture * d; // à la distance de la personne

  const auPlusHaut = hauteurVue * Math.max(0, part / 2 - marge / chene.socle.h);
  const cible = place.clone();
  cible.y += famille.haut - Math.min(auPlusHaut, (longueur + famille.haut) / 2);
  const glissement = versLeChemin(place, chemin, face, hauteurVue * chene.aspect);
  cible.addScaledVector(vec(0, 1, 0).cross(face), famille.large ? famille.milieu : glissement);
  const position = cible.clone().addScaledVector(face, d);
  if (!chene.aplatCible) position.y += PLONGEE * d;
  return { position, cible };
}

/** Vue au plus près des personnes données, du côté où poussent leurs branches. Null si aucune n'est visible. */
export function vueSurLignee(chene, personnes) {
  const places = personnes.filter(p => !p.tombee && chene.visibles.has(p.id)).map(p => chene.placeFinale(p));
  if (!places.length) return null;
  const centre = new THREE.Box3().setFromPoints(places).getCenter(vec());
  const face = chene.aplatCible ? vec(0, 0, 1) : vec(centre.x * 0.6, 0, Math.abs(centre.z) + 4).normalize();
  const cote = vec(0, 1, 0).cross(face);
  const { margeHaut, dessous, largeur, milieu } = margesDesBarres(chene, chene.aspect < ECRAN_TELEPHONE);
  const ouverture = demiOuverture(chene);
  const enLargeur = ouverture * chene.aspect * largeur;
  const enHauteur = ouverture * (1 - margeHaut - dessous);
  // chacun demande un recul selon son écart au centre, plus grand s'il est proche de la caméra
  const reculs = places.map(place => {
    const ecart = place.clone().sub(centre);
    const deCote = (Math.abs(ecart.dot(cote)) + AUTOUR_D_UN_NOM) / enLargeur;
    return Math.max(deCote, (Math.abs(ecart.y) + AUTOUR_D_UN_NOM) / enHauteur) + ecart.dot(face);
  });
  const d = borne(Math.max(...reculs), RECUL_PROCHE.min * chene.recul, RECUL_MAXIMAL);
  const cible = centre
    .addScaledVector(cote, -milieu * d * ouverture * chene.aspect)
    .add(vec(0, (margeHaut - dessous) * d * ouverture, 0));
  const position = cible.clone().addScaledVector(face, d);
  if (!chene.aplatCible) position.y += 0.055 * d;
  return { position, cible };
}

/**
 * La famille d'un conjoint choisi, vue de face et par rapport à lui : de combien elle monte (haut), descend
 * (bas), s'étend (large), et où est son milieu. Tout à zéro pour les autres, dont la famille est l'arbre.
 */
function etendueDeLaFamille(chene, place, face) {
  const gens = chene.belleFamille();
  const cote = vec(0, 1, 0).cross(face);
  const ecarts = [vec(), ...gens.map(p => chene.placeFinale(p).sub(place))];
  const enTravers = ecarts.map(ecart => ecart.dot(cote));
  const [gauche, droite] = [Math.min(...enTravers), Math.max(...enTravers)];
  return {
    haut: Math.max(...ecarts.map(({ y }) => y)),
    bas: -Math.min(...ecarts.map(({ y }) => y)),
    large: droite - gauche,
    milieu: (gauche + droite) / 2,
  };
}

/** Part de la hauteur laissée libre, et pixels à garder entre le haut de cette zone et la personne. */
function zoneLibre(chene) {
  const libre = chene.libre();
  if (libre) return { part: libre, marge: SOUS_LE_BANDEAU };
  const telephone = chene.aspect < ECRAN_TELEPHONE;
  return { part: 1, marge: barresPour(telephone, chene.socle.h)[0] + SOUS_LE_BANDEAU };
}

/** Glissement de côté qui met au milieu la personne et le début du chemin, sans l'amener au bord. */
function versLeChemin(place, chemin, face, largeurVue) {
  const cote = vec(0, 1, 0).cross(face);
  const ecarts = chemin.filter(q => place.y - q.y < largeurVue).map(q => q.clone().sub(place).dot(cote));
  const milieu = (Math.min(...ecarts) + Math.max(...ecarts)) / 2;
  return borne(milieu, -largeurVue * PART_DE_COTE, largeurVue * PART_DE_COTE);
}
