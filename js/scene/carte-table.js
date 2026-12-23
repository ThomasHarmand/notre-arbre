// La table de la carte : un plateau de bois gravé, cerclé de laiton comme celui du chêne, posé dans la nuit.
import * as THREE from 'three';
import { alea, borne, doux } from './scene.js';
import { creerCiel } from './chene-ciel.js';
import { creerBruit, maillageLibre } from './chene-commun.js';
import { creerPoussiere } from './chene-decor.js';

const { lerp } = THREE.MathUtils;
const TAU = Math.PI * 2;

// --- Mesures de la table
export const CERCLE = 6.4; // rayon du disque où apparaît le monde
export const SOL = 0.1; // hauteur du niveau de la mer au-dessus du plateau
export const PAVES = 4; // cartes d'un même étage assemblées dans une vue, au plus : la mémoire est bornée

// --- Réglages
const MAILLES = { fin: 512, leger: 256 }; // cases du terrain par côté : plus = relief plus fin, plus lourd
const PLATEAU = 7.72; // rayon du bois gravé
const TAILLE_GRAVURE = 2048; // côté de l'image gravée, en pixels ; deux fois moins sur un petit écran
const MILIEU = TAILLE_GRAVURE / 2;
const PIXELS = MILIEU / PLATEAU; // pixels par unité de table
const POINTS_TRANCHE = 360; // points du bord vertical du relief

const HEURE_AUBE = 0.12; // la carte s'ouvre au lever du jour
const HEURE_REPOS = 2.56; // fin d'après-midi : longues ombres vers l'est
const BALANCEMENT = 0.14; // lente oscillation autour de cette heure
const PART_DU_JOUR = 0.8; // part du siècle où il fait jour ; le reste est la nuit

// Le ciel est celui du chêne, par un soir d'été : [teinte, force]. On le regarde de haut, d'où sa force.
const CIEL = {
  uCielHaut: [0x0c4350, 0.9],
  uCielMilieu: [0x3f8288, 0.5],
  uCielBas: [0xf2b070, 0.52],
  uHalo: [0xffa550, 4],
  uBrume: [0xa8a498, 0.62],
};
const CLARTE_DE_NUIT = 0.25; // part de cette force qui reste la nuit
const CHALEUR = 9; // lueur de la table sur la brume qui l'entoure

// D'où l'on regarde la table. Un téléphone tenu droit la voit de plus haut : elle remplit mieux son écran.
const DIRECTION = new THREE.Vector3(0.06, 0.7, 0.71).normalize();
const DIRECTION_ETROITE = new THREE.Vector3(0.05, 0.86, 0.51).normalize();
const MARGE_DES_NOMS = { cote: 85, haut: 20, bas: 50 }; // px, place d'un nom autour de son point
const RECUL_MAXI = 1.8; // au plus, pour faire tenir tous les lieux d'une personne dans la place libre
const COURBURE = Math.SQRT2; // recul pris pendant un long trajet : plus grand = on s'éloigne moins
const ETROIT = 0.8; // largeur / hauteur de l'écran en dessous de laquelle il est étroit

const OR = '232, 191, 114'; // la gravure ; même teinte que --or dans base.css
const or = opacite => `rgba(${OR}, ${opacite})`;

/** Distance au centre d'un carré aux coins ronds : la forme sous laquelle un niveau montre sa carte. */
export const distanceCarree = (x, y) => (x ** 6 + y ** 6) ** (1 / 6);

/** Distance d'un point de la table au bord d'une loupe (x, y, demi-largeur z) ; négative au-dehors. */
export const profondeur = (x, z, loupe) => loupe.z - distanceCarree(x - loupe.x, z - loupe.y);

/** Petit écran ou appareil modeste : données et terrain allégés. Une tablette récente reçoit tout. */
export const estLeger = () =>
  Math.min(screen.width, screen.height) < 600 || (navigator.deviceMemory ?? 8) < 4;

// --- Programmes de la carte graphique

export const CONSTANTES = `
  const float CERCLE = ${CERCLE.toFixed(3)};
  const float SOL = ${SOL.toFixed(3)};
  const int PAVES = ${PAVES};
`;

/** Du monde à la table : est et nord en mètres depuis le centre du niveau, altitude en mètres. */
export const SUR_TABLE = `
  ${CONSTANTES}
  uniform vec3 uPlace; // place du centre du niveau sur la table (x, z), puis unites de table par metre
  uniform float uHausse; // unites de table par metre d'altitude, accent compris
  vec3 surTable(vec2 metres, float altitude) {
    vec2 plan = uPlace.xy + vec2(metres.x, -metres.y) * uPlace.z;
    return vec3(plan.x, SOL + max(altitude, 0.) * uHausse, plan.y);
  }
`;

/** Profondeur d'un point rapproché de la caméra : ce qui est posé sur le terrain ne s'y enfonce pas. */
export const DEVANT = `
  float devant(vec4 p, float ecart) { // ecart en unites de table
    float recul = max(p.w - ecart, .05);
    return (projectionMatrix[3][2] / recul - projectionMatrix[2][2]) * p.w;
  }
`;

// --- Outils

/** Rend à la carte graphique la mémoire de tous les objets d'un groupe. */
export function liberer(groupe) {
  groupe.traverse(objet => {
    objet.geometry?.dispose();
    if (!objet.material) return;
    objet.material.map?.dispose();
    objet.material.dispose();
  });
}

export function creerGeometrie(attributs, index) {
  const geometrie = new THREE.BufferGeometry();
  for (const [nom, [valeurs, taille]] of Object.entries(attributs)) {
    geometrie.setAttribute(nom, new THREE.Float32BufferAttribute(valeurs, taille));
  }
  if (index) geometrie.setIndex(index);
  return geometrie;
}

/** Donne une nouvelle forme à un objet. Son programme reste : le préparer de nouveau figerait l'image. */
export function changerForme(objet, geometrie) {
  objet.geometry.dispose();
  objet.geometry = geometrie;
}

/** Grille carrée de points de -1 à 1, commune à tous les niveaux. */
export function creerGrille(leger) {
  const mailles = leger ? MAILLES.leger : MAILLES.fin;
  const cote = mailles + 1;
  const positions = new Float32Array(cote * cote * 3);
  for (let j = 0; j < cote; j++) {
    for (let i = 0; i < cote; i++) {
      positions[(j * cote + i) * 3] = (i / mailles) * 2 - 1;
      positions[(j * cote + i) * 3 + 1] = 1 - (j / mailles) * 2;
    }
  }
  const finesses = [1, 2, 4].map(saut => new THREE.BufferAttribute(relierGrille(mailles, saut), 1));
  return { mailles, cote, positions: new THREE.BufferAttribute(positions, 3), finesses };
}

/** Deux triangles par case ; saut : 2 ne garde qu'un point sur deux, pour les appareils à la peine. */
function relierGrille(mailles, saut) {
  const cote = mailles + 1;
  const cases = mailles / saut;
  const index = new Uint32Array(cases * cases * 6);
  let n = 0;
  for (let j = 0; j < mailles; j += saut) {
    for (let i = 0; i < mailles; i += saut) {
      const a = j * cote + i;
      const b = a + saut;
      const c = a + saut * cote;
      const d = c + saut;
      index.set([a, c, b, b, c, d], n);
      n += 6;
    }
  }
  return index;
}

// --- Dessin en 2D

function creerToile(taille) {
  const toile = document.createElement('canvas');
  toile.width = taille;
  toile.height = taille;
  return toile;
}

/** Point situé à la distance donnée du centre, dans la direction d'une boussole (0 = nord). */
const versLeCap = (angle, distance) => [Math.sin(angle) * distance, -Math.cos(angle) * distance];

/** Position sur la table → pixel de la gravure. */
const enPixels = ([x, z]) => [MILIEU + x * PIXELS, MILIEU + z * PIXELS];

function graverPlateau(toile) {
  const encre = toile.getContext('2d');
  encre.scale(toile.width / TAILLE_GRAVURE, toile.width / TAILLE_GRAVURE);
  graverBois(encre);
  graverCercles(encre);
  graverGraduations(encre);
}

/** Bois sombre, dont les veines tournent autour du centre. */
function graverBois(encre) {
  const degrade = encre.createRadialGradient(MILIEU, MILIEU, CERCLE * PIXELS, MILIEU, MILIEU, MILIEU);
  degrade.addColorStop(0, '#2a1a0e');
  degrade.addColorStop(0.5, '#20160d');
  degrade.addColorStop(1, '#120c08');
  encre.fillStyle = degrade;
  encre.fillRect(0, 0, TAILLE_GRAVURE, TAILLE_GRAVURE);
  const hasard = alea('bois');
  for (let i = 0; i < 260; i++) {
    const debut = hasard() * TAU;
    encre.beginPath();
    encre.arc(
      MILIEU,
      MILIEU,
      (CERCLE + (PLATEAU - CERCLE) * hasard()) * PIXELS,
      debut,
      debut + 0.4 + 2 * hasard(),
    );
    encre.strokeStyle =
      hasard() > 0.45 ? `rgba(8,4,2,${0.1 + 0.25 * hasard()})` : `rgba(150,92,46,${0.04 + 0.1 * hasard()})`;
    encre.lineWidth = 0.6 + 1.8 * hasard();
    encre.stroke();
  }
}

function graverCercles(encre) {
  for (const [rayon, epaisseur, opacite] of [
    [7.62, 5, 0.95],
    [7.5, 2, 0.7],
    [6.98, 2, 0.55],
    [6.62, 3, 0.8],
  ]) {
    encre.beginPath();
    encre.arc(MILIEU, MILIEU, rayon * PIXELS, 0, TAU);
    encre.lineWidth = epaisseur;
    encre.strokeStyle = or(opacite);
    encre.stroke();
  }
}

/** Boussole en degrés, avec les quatre points cardinaux. */
function graverGraduations(encre) {
  encre.textAlign = 'center';
  encre.textBaseline = 'middle';
  for (let degre = 0; degre < 360; degre++) {
    const angle = (degre * Math.PI) / 180;
    const chiffre = degre % 15 === 0;
    let longueur = 0.09;
    if (degre % 5 === 0) longueur = 0.15;
    if (chiffre) longueur = 0.21;
    encre.lineWidth = chiffre ? 3 : 1.6;
    encre.strokeStyle = or(chiffre ? 0.95 : 0.55);
    encre.beginPath();
    encre.moveTo(...enPixels(versLeCap(angle, 7.5 - longueur)));
    encre.lineTo(...enPixels(versLeCap(angle, 7.5)));
    encre.stroke();
    if (chiffre) ecrireDegre(encre, degre, angle);
  }
}

function ecrireDegre(encre, degre, angle) {
  const cardinal = { 0: 'N', 90: 'E', 180: 'S', 270: 'O' }[degre];
  encre.save();
  encre.translate(...enPixels(versLeCap(angle, cardinal ? 6.8 : 7.14)));
  encre.rotate(angle);
  encre.font = cardinal ? '600 52px "Cormorant Garamond"' : '500 19px "Source Serif 4"';
  encre.fillStyle = or(cardinal ? 1 : 0.75);
  encre.fillText(cardinal ?? `${degre}°`, 0, 0);
  encre.restore();
}

/** Trace des lignes [est, nord, est, nord…]. placer : (est, nord) → point de la toile. */
function tracerLignes(encre, lignes, placer) {
  encre.beginPath();
  for (const ligne of lignes) {
    encre.moveTo(...placer(ligne[0], ligne[1]));
    for (let i = 2; i < ligne.length; i += 2) encre.lineTo(...placer(ligne[i], ligne[i + 1]));
  }
}

/** Lacs d'un niveau vus de dessus, en blanc sur noir. Une île au milieu d'un lac redevient noire. */
export function dessinerLacs(lacs, demi, cote) {
  const toile = creerToile(cote);
  const encre = toile.getContext('2d', { alpha: false });
  const points = cote / (2 * demi);
  tracerLignes(encre, lacs, (est, nord) => [(est + demi) * points, (demi - nord) * points]);
  encre.fillStyle = '#fff';
  encre.fill('evenodd');
  return toile;
}

/** Petit croquis de situation : les côtes de l'Europe, et un point sur la zone regardée. */
export function dessinerSituation(toile, europe, cotes, zone) {
  const cote = toile.width;
  toile.height = cote;
  const echelle = (cote * 0.49) / europe.demi;
  const placer = (est, nord) => [cote / 2 + est * echelle, cote / 2 - nord * echelle];
  const encre = toile.getContext('2d');
  tracerLignes(encre, cotes ?? [], placer);
  encre.strokeStyle = or(0.7);
  encre.lineWidth = 1;
  encre.stroke();
  const [x, y] = placer(zone.cx - europe.cx, zone.cy - europe.cy);
  encre.strokeStyle = '#ffd08a';
  encre.fillStyle = '#ffd08a';
  encre.lineWidth = 2.4;
  encre.beginPath();
  encre.arc(x, y, 9, 0, TAU);
  encre.stroke();
  encre.beginPath();
  encre.arc(x, y, 3.6, 0, TAU);
  encre.fill();
}

// --- La table en 3D

export class Table {
  constructor(scene, communs) {
    this.scene = scene;
    this.laiton = new THREE.MeshStandardMaterial({
      color: 0xb8762f,
      metalness: 0.95,
      roughness: 0.27,
      side: THREE.DoubleSide,
    });
    this.eclairer();
    this.poserFond(communs);
    this.poserPlateau();
    this.poserLaiton();
    this.poserTranche();
    this.poussiere = creerPoussiere({ uTemps: communs.uTemps, uEchelle: communs.uEchelle });
    scene.add(this.poussiere);
  }

  liberer() {
    this.ciel.uBruit.value.dispose();
    liberer(this.scene);
  }

  /** Lampes du bois et du laiton ; le relief calcule lui-même sa lumière. */
  eclairer() {
    const soleil = new THREE.DirectionalLight(0xffdcae, 2.2);
    soleil.position.set(-8, 6, -4);
    const fraicheur = new THREE.DirectionalLight(0x78b4bc, 0.6);
    fraicheur.position.set(8, 5, 7);
    this.scene.add(new THREE.HemisphereLight(0x8fb4c4, 0x2a160a, 0.6), soleil, fraicheur);
  }

  poserFond(communs) {
    this.ciel = {
      uTemps: communs.uTemps,
      uBruit: { value: creerBruit() },
      uSoleil: { value: new THREE.Vector3() },
      uCoeur: { value: CHALEUR },
      uDetail: { value: 1 },
    };
    for (const nom of Object.keys(CIEL)) this.ciel[nom] = { value: new THREE.Color() };
    this.scene.add(creerCiel(this.ciel));
  }

  poserPlateau() {
    const gravure = new THREE.CanvasTexture(creerToile(TAILLE_GRAVURE / (estLeger() ? 2 : 1)));
    gravure.colorSpace = THREE.SRGBColorSpace;
    gravure.anisotropy = 8;
    const bois = new THREE.MeshStandardMaterial({
      map: gravure,
      emissiveMap: gravure,
      color: 0xb9a68c, // la gravure luit un peu d'elle-même
      emissive: 0xffe0b0,
      emissiveIntensity: 0.42,
      metalness: 0.12,
      roughness: 0.72,
    });
    const disque = new THREE.Mesh(new THREE.RingGeometry(CERCLE - 0.2, PLATEAU, 160), bois);
    disque.rotation.x = -Math.PI / 2;
    this.scene.add(disque);
    this.gravure = gravure;
    this.gravee = false;
  }

  /** Graver prend du temps sur un téléphone : cela attend la première ouverture de la carte. */
  graver() {
    if (this.gravee) return;
    graverPlateau(this.gravure.image);
    this.gravure.needsUpdate = true;
    this.gravee = true;
  }

  /** Bordure moulurée du plateau, et jonc qui sertit la carte. */
  poserLaiton() {
    const bordure = [
      // [débord par rapport au bois, hauteur]
      [0, 0],
      [0.05, 0.1],
      [0.2, 0.1],
      [0.27, 0],
      [0.22, -0.13],
      [0.04, -0.2],
      [0.04, -0.34],
      [0.28, -0.38],
      [0.35, -0.5],
      [0.28, -0.6],
      [-0.4, -0.66],
    ].map(([debord, y]) => new THREE.Vector2(PLATEAU + debord, y));
    const jonc = [
      [0.004, SOL - 0.02],
      [0.02, SOL + 0.035],
      [0.07, SOL + 0.055],
      [0.12, SOL + 0.035],
      [0.15, 0.02],
      [0.19, 0],
    ].map(([debord, y]) => new THREE.Vector2(CERCLE + debord, y));
    for (const profil of [bordure, jonc]) {
      this.scene.add(new THREE.Mesh(new THREE.LatheGeometry(profil, 200), this.laiton));
    }
  }

  // --- Tranche : le bord coupé du relief, là où le terrain passe plus haut que le jonc

  poserTranche() {
    const index = [];
    for (let i = 0; i < POINTS_TRANCHE; i++) {
      const [a, b] = [i * 2, i * 2 + 2];
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
    const nombre = (POINTS_TRANCHE + 1) * 2;
    this.bord = creerGeometrie(
      {
        position: [new Float32Array(nombre * 3), 3],
        color: [new Float32Array(nombre * 3), 3],
      },
      index,
    );
    const terre = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.scene.add(maillageLibre(this.bord, terre));
  }

  /** Suit le relief au bord du disque. hauteurDe(x, z) : hauteur du terrain au-dessus de la mer. */
  tailler(hauteurDe) {
    const { position, color } = this.bord.attributes;
    for (let i = 0; i <= POINTS_TRANCHE; i++) {
      const angle = (i / POINTS_TRANCHE) * TAU;
      const [x, z] = [Math.cos(angle) * CERCLE, Math.sin(angle) * CERCLE];
      const hauteur = hauteurDe(x, z);
      position.setXYZ(i * 2, x, 0, z);
      position.setXYZ(i * 2 + 1, x, SOL + hauteur, z);
      const clarte = 0.5 + 0.5 * Math.cos(angle - 3.6); // le soleil vient de l'ouest
      color.setXYZ(i * 2, 0.02, 0.011, 0.006);
      color.setXYZ(i * 2 + 1, 0.05 + 0.16 * clarte, 0.03 + 0.085 * clarte, 0.018 + 0.035 * clarte);
    }
    position.needsUpdate = true;
    color.needsUpdate = true;
  }
}

// --- Le soleil

/** Donne l'heure à la carte : fin d'après-midi au repos ; quand la frise défile, un siècle vaut un jour. */
export class Soleil {
  /** communs : valeurs partagées par le relief ; ciel : celles du fond. */
  constructor(communs, ciel) {
    this.communs = communs;
    this.ciel = ciel;
    this.heure = HEURE_AUBE; // en radians : 0 = lever à l'est, π = coucher à l'ouest
  }

  /** Avance vers l'heure voulue. siecle : part du siècle écoulée, ou null. Rend vrai s'il en est loin. */
  maj(dt, siecle) {
    const { uTemps, uSoleil, uCiel } = this.communs;
    const repos = HEURE_REPOS + BALANCEMENT * Math.sin(uTemps.value * 0.06);
    const ecart = (siecle === null ? repos : heureDuSiecle(siecle)) - this.heure;
    const reste = ecart - TAU * Math.round(ecart / TAU); // par le chemin le plus court
    this.heure += reste * (1 - Math.exp(-dt * 1.1));
    const est = Math.cos(this.heure);
    const haut = Math.sin(this.heure) * 0.95;
    const jour = doux((haut + 0.02) / 0.21);
    uSoleil.value.set(est, haut, -0.35).normalize();
    uCiel.value.set(Math.atan2(haut, Math.abs(est)), jour, 7 - 4.6 * jour, 0);
    this.colorerCiel(est, jour);
    return Math.abs(reste) > 0.02;
  }

  /** À l'horizon, l'astre reste bas et glisse d'est en ouest ; la nuit, tout s'assombrit. */
  colorerCiel(est, jour) {
    this.ciel.uSoleil.value.set(est * 0.45, 0.02, -0.75).normalize();
    const clarte = lerp(CLARTE_DE_NUIT, 1, jour);
    for (const [nom, [teinte, force]] of Object.entries(CIEL)) {
      this.ciel[nom].value.set(teinte).multiplyScalar(force * clarte);
    }
  }
}

function heureDuSiecle(siecle) {
  if (siecle < PART_DU_JOUR) return (Math.PI * siecle) / PART_DU_JOUR;
  return Math.PI * (1 + (siecle - PART_DU_JOUR) / (1 - PART_DU_JOUR));
}

// --- Vues

/** Vue de tout le disque ; recul : 1, ou plus sur un écran étroit. */
export function vueEntiere(aspect, recul) {
  const versLeBas = aspect < ETROIT ? 1.7 : 0.9; // les boutons du bas prennent plus de place que le titre
  return vueEnFace(new THREE.Vector3(0, 0, versLeBas), 18 * recul, aspect);
}

function vueEnFace(cible, distance, aspect) {
  const direction = aspect < ETROIT ? DIRECTION_ETROITE : DIRECTION;
  return { position: direction.clone().multiplyScalar(distance).add(cible), cible };
}

/** Vue qui rassemble des points de la table [x, z]. */
export function vueDesPoints(points, aspect, recul) {
  const vecteurs = points.map(([x, z]) => new THREE.Vector2(x, z));
  const boite = new THREE.Box2().setFromPoints(vecteurs.length ? vecteurs : [new THREE.Vector2()]);
  const centre = boite.getCenter(new THREE.Vector2());
  const rayon = centre.distanceTo(boite.max);
  const distance = borne(2.5 + rayon * 3.6, 8.5, 18) * recul;
  return vueEnFace(new THREE.Vector3(centre.x, SOL, centre.y), distance, aspect);
}

/**
 * Recule et déplace une vue pour que des points de la table [x, z], et les noms écrits dessous, tombent dans
 * une partie de l'écran { gauche, droite, haut, bas }, en px. Quelques essais successifs suffisent.
 */
export function cadrerDans(place, points, { position, cible }, { camera, l, h }) {
  const oeil = camera.clone();
  const milieu = new THREE.Vector2((place.gauche + place.droite) / 2, (place.haut + place.bas) / 2);
  const largeur = Math.max(60, place.droite - place.gauche - 2 * MARGE_DES_NOMS.cote);
  const hauteur = Math.max(60, place.bas - place.haut - MARGE_DES_NOMS.haut - MARGE_DES_NOMS.bas);
  milieu.y += (MARGE_DES_NOMS.haut - MARGE_DES_NOMS.bas) / 2;
  const viser = () => {
    oeil.position.copy(position);
    oeil.lookAt(cible);
    oeil.updateMatrixWorld();
  };
  const enPx = ([x, z]) => {
    const vu = new THREE.Vector3(x, SOL, z).project(oeil);
    return new THREE.Vector2((vu.x * 0.5 + 0.5) * l, (0.5 - vu.y * 0.5) * h);
  };
  const sousLePixel = ({ x, y }) => {
    const rayon = new THREE.Vector3((x / l) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(oeil).sub(position);
    return rayon.multiplyScalar((SOL - position.y) / rayon.y).add(position);
  };
  let recul = 1;
  for (let essai = 0; essai < 5; essai++) {
    viser();
    const boite = new THREE.Box2().setFromPoints(points.map(enPx));
    const taille = boite.getSize(new THREE.Vector2());
    const deTrop = borne(Math.max(taille.x / largeur, taille.y / hauteur), 1, RECUL_MAXI / recul);
    recul *= deTrop;
    const ecart = sousLePixel(boite.getCenter(new THREE.Vector2())).sub(sousLePixel(milieu));
    position.add(ecart);
    cible.add(ecart);
    position.sub(cible).multiplyScalar(deTrop).add(cible);
  }
  return { position, cible };
}

/**
 * Chemin régulier d'une vue à l'autre, d'après van Wijk et Nuij (2003) : on s'élève juste assez pour que
 * le trajet paraisse court. Une vue est { x, y, largeur }. Rend { longueur, en(t) }, t allant de 0 à 1.
 */
export function tracerChemin(a, b) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance < 1e-3 * Math.min(a.largeur, b.largeur)) {
    const zoom = Math.log(b.largeur / a.largeur);
    return {
      longueur: Math.abs(zoom) / COURBURE,
      en: t => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), largeur: a.largeur * Math.exp(zoom * t) }),
    };
  }
  const r2 = COURBURE ** 2;
  const pente = (largeur, signe) =>
    (b.largeur ** 2 - a.largeur ** 2 + signe * (r2 * distance) ** 2) / (2 * largeur * r2 * distance);
  const depart = -Math.asinh(pente(a.largeur, 1));
  const arrivee = -Math.asinh(pente(b.largeur, -1));
  return {
    longueur: (arrivee - depart) / COURBURE,
    en: t => {
      const s = lerp(depart, arrivee, t);
      const part = (a.largeur / (r2 * distance)) * (Math.cosh(depart) * Math.tanh(s) - Math.sinh(depart));
      return {
        x: lerp(a.x, b.x, part),
        y: lerp(a.y, b.y, part),
        largeur: (a.largeur * Math.cosh(depart)) / Math.cosh(s),
      };
    },
  };
}

/** Vue de dessus : la carte remplit l'espace laissé libre par les barres du haut et du bas. */
export function vueDeDessus({ hauteur, champ, aspect, nue }) {
  const demiChamp = Math.tan((champ * Math.PI) / 360);
  const etroit = aspect < ETROIT;
  const haut = nue ? 0.03 : borne((etroit ? 190 : 88) / hauteur, 0.05, 0.3); // part de la hauteur de l'écran
  const bas = nue ? 0.03 : borne(150 / hauteur, 0.05, 0.35);
  const pourLaHauteur = CERCLE / (1 - haut - bas) / demiChamp;
  const pourLaLargeur = (CERCLE + 0.15) / (demiChamp * aspect);
  const distance = Math.max(pourLaHauteur, pourLaLargeur);
  const z = (bas - haut) * distance * demiChamp;
  // le petit décalage évite une caméra exactement à la verticale, dont l'orientation serait indéfinie
  return { position: new THREE.Vector3(0, distance, z + 0.02), cible: new THREE.Vector3(0, 0, z) };
}
