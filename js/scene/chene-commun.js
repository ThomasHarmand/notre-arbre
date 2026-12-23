// Ce que partagent les fichiers du chêne : couleurs, dimensions, relief du sol, petits outils et GLSL commun.
import * as THREE from 'three';
import { alea, borne, doux } from './scene.js';

/** Couleur du bourgeon selon le siècle de naissance. */
export const SIECLES = {
  15: 0xb59bff,
  16: 0xa98bff,
  17: 0x74b8ff,
  18: 0x7ff0c0,
  19: 0xfff4dc,
  20: 0xffab52,
  21: 0xff86a8,
};

/** L'or des gravures et des titres, plus ou moins opaque ; le même que --or dans css/base.css. */
export const or = opacite => `rgba(232, 191, 114, ${opacite})`;

// Couleur de chaque grande branche, de gauche à droite ; à reporter dans css/ecran.css (.cote-0…).
// Bronze vert, vieil or vert, terre cuite, bruyère : douces, mais loin des couleurs des siècles.
const ECORCES = [0x6cc0c0, 0xcfc868, 0xf09a7e, 0xd89bd0];
const ECORCE_NEUTRE = 0xb89a76; // le tronc, et ceux qui ne sont d'aucune grande branche
const BOIS_JEUNE = { teinte: 0xf0e2bc, part: 0.12 }; // une branche en attente est un peu plus claire

const BOURGEON_FERME = 0xc2e392; // au bout d'une branche en attente : la couleur d'aucun siècle
const NAISSANCE_ESTIMEE = { teinte: 0xa8a298, part: 0.6 }; // ce gris pâlit la couleur du siècle deviné

// Hauteurs dans la scène ; une unité vaut à peu près la largeur du tronc.
export const COEUR = 1.72; // la racine de l'arbre, au centre de la lanterne du tronc
export const FOURCHE = 3.15; // là où le tronc s'ouvre en branches
const RACCORD = 0.6; // l'étirement en hauteur commence peu à peu, de FOURCHE - RACCORD à FOURCHE + RACCORD

export const RAYON_TERTRE = 2.64; // butte de terre et de mousse où plongent les racines
export const TAU = Math.PI * 2;

// La ramure peut s'étirer en largeur, pas le tronc : il fait cette demi-largeur, jusqu'à ces hauteurs
const DEMI_TRONC = 0.5;
const FIN_DU_TRONC = [4.2, 5.4];

export function couleurSiecle(siecle) {
  return SIECLES[borne(siecle, 15, 21)] ?? 0xffffff;
}

/** Couleur du bourgeon : son siècle, pâli s'il est deviné ; vert pâle pour une branche en attente. */
export function couleurDuBourgeon(p) {
  const { attente, estimee, siecle } = p;
  if (attente) return new THREE.Color(BOURGEON_FERME);
  const couleur = new THREE.Color(couleurSiecle(siecle));
  if (!estimee || estAuPied(p)) return couleur;
  return couleur.lerp(new THREE.Color(NAISSANCE_ESTIMEE.teinte), NAISSANCE_ESTIMEE.part);
}

/** Vrai pour la racine et ses parents : c'est par eux que l'on se repère. */
export function estAuPied(p) {
  return p.ancetre && p.gen < 2;
}

/** Numéro de la grande branche qui porte cette personne, conjoints et belles-familles compris, ou null. */
export function brancheDe(p) {
  return p.lignee ?? p.cote?.lignee ?? null;
}

/** Vrai si cette personne est d'une grande branche ; le tronc et les parents de la racine sont à toutes. */
export function estDUneBranche(p) {
  return brancheDe(p) !== null && !estAuPied(p);
}

/** Couleur du bois d'une personne : celle de sa grande branche. */
export function teinteDuBois(p) {
  const teinte = new THREE.Color(couleurLignee(estDUneBranche(p) ? brancheDe(p) : null));
  return p.attente ? teinte.lerp(new THREE.Color(BOIS_JEUNE.teinte), BOIS_JEUNE.part) : teinte;
}

/** Couleur d'une grande branche ; `null` : bois neutre. */
export function couleurLignee(index) {
  return index == null ? ECORCE_NEUTRE : ECORCES[index % ECORCES.length];
}

/** Raccourci pour créer un vecteur. */
export function vec(x = 0, y = 0, z = 0) {
  return new THREE.Vector3(x, y, z);
}

/** Hauteur du sol au pied du chêne : une butte bosselée, plate au-delà de son bord. */
export function solTertre(x, z) {
  const d = Math.hypot(x, z) / RAYON_TERTRE;
  if (d >= 1) return 0.13;
  const a = Math.atan2(z, x);
  const bosses =
    0.2 +
    0.045 * Math.sin(a * 3 + 1) +
    0.035 * Math.sin(a * 5 + d * 4) +
    0.03 * Math.sin(x * 4.1) * Math.cos(z * 3.7);
  return 0.13 + (1 - d * d) * bosses;
}

/**
 * Donne à la ramure la forme de l'écran : port.x étire sa largeur, port.y sa hauteur au-dessus de la fourche.
 * Même calcul que « etirer » dans GLSL_PERSONNE : les noms doivent tomber sur les bourgeons.
 */
export function etirer(p, port) {
  const large = Math.abs(p.x);
  const demiTronc = DEMI_TRONC * (1 - THREE.MathUtils.smoothstep(p.y, ...FIN_DU_TRONC));
  const etire = Math.min(large, demiTronc) + Math.max(0, large - demiTronc) * port.x;
  const ramure = THREE.MathUtils.smoothstep(p.y, 1.8, 2.8);
  p.x = Math.sign(p.x) * THREE.MathUtils.lerp(large, etire, ramure);
  p.y += auDessusDeLaFourche(p.y) * (port.y - 1);
  return p;
}

/** Hauteur au-dessus de la fourche, avec un départ progressif : sinon, le bois ferait un angle. */
function auDessusDeLaFourche(y) {
  const e = Math.max(0, y - FOURCHE + RACCORD);
  return e < 2 * RACCORD ? (e * e) / (4 * RACCORD) : e - RACCORD;
}

/** Pose des valeurs par sommet sur une géométrie ; `taille` = nombres par sommet. */
export function poserAttribut(geometrie, nom, valeurs, taille) {
  geometrie.setAttribute(nom, new THREE.Float32BufferAttribute(valeurs, taille));
}

/** Pose des valeurs par exemplaire (une feuille, un bourgeon…) sur une géométrie répétée. */
export function poserAttributParExemplaire(geometrie, nom, valeurs, taille) {
  geometrie.setAttribute(nom, new THREE.InstancedBufferAttribute(new Float32Array(valeurs), taille));
}

/** Crée un maillage toujours dessiné : déplacé par son shader, Three.js jugerait mal s'il est à l'écran. */
export function maillageLibre(geometrie, matiere) {
  const maillage = new THREE.Mesh(geometrie, matiere);
  maillage.frustumCulled = false;
  return maillage;
}

const COTE_BRUIT = 256; // points
const CASES_BRUIT = 64; // valeurs au hasard sur ce côté ; entre deux, on passe de l'une à l'autre en douceur

const PENTE_MAXIMALE = 1.5; // du bruit, par case : sert à la ranger dans l'image

/**
 * Image de bruit lissé qui se répète sans couture. Plus rapide et plus sûre qu'un hasard calculé en GLSL.
 * Rouge : la hauteur ; vert et bleu : sa pente en x et en y, pour les reliefs.
 */
export function creerBruit() {
  const hasard = alea('bruit');
  const cases = Array.from({ length: CASES_BRUIT * CASES_BRUIT }, () => hasard());
  const lire = (x, y) => cases[(y % CASES_BRUIT) * CASES_BRUIT + (x % CASES_BRUIT)];
  const hauteur = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const bas = THREE.MathUtils.lerp(lire(i, j), lire(i + 1, j), doux(x - i));
    const haut = THREE.MathUtils.lerp(lire(i, j + 1), lire(i + 1, j + 1), doux(x - i));
    return THREE.MathUtils.lerp(bas, haut, doux(y - j));
  };
  const points = new Uint8Array(COTE_BRUIT * COTE_BRUIT * 4);
  const pas = CASES_BRUIT / COTE_BRUIT;
  const ranger = pente => 255 * (0.5 + (0.5 * pente) / PENTE_MAXIMALE);
  for (let j = 0; j < COTE_BRUIT; j++) {
    for (let i = 0; i < COTE_BRUIT; i++) {
      const h = hauteur(i * pas, j * pas);
      const penteX = (hauteur((i + 0.5) * pas, j * pas) - h) / (0.5 * pas);
      const penteY = (hauteur(i * pas, (j + 0.5) * pas) - h) / (0.5 * pas);
      points.set([h * 255, ranger(penteX), ranger(penteY), 255], (j * COTE_BRUIT + i) * 4);
    }
  }
  const image = new THREE.DataTexture(points, COTE_BRUIT, COTE_BRUIT);
  image.wrapS = THREE.RepeatWrapping;
  image.wrapT = THREE.RepeatWrapping;
  image.magFilter = THREE.LinearFilter;
  image.minFilter = THREE.LinearMipmapLinearFilter;
  image.generateMipmaps = true;
  image.needsUpdate = true;
  return image;
}

// Noms dans les shaders : a… = par sommet, i… = par exemplaire, u… = commun à toute la scène,
// v… = transmis du sommet au pixel. Les commentaires du GLSL se passent d'accents : certains navigateurs
// refusent un shader qui en contient.

/** GLSL : bruit lissé entre 0 et 1, une bosse par unité environ. */
export const GLSL_BRUIT = `
  uniform sampler2D uBruit;

  float bruit(vec2 p) {
    return texture2D(uBruit, p / ${CASES_BRUIT.toFixed(1)}).r;
  }

  // Le bruit, puis sa pente en x et en y.
  vec3 bruitEtPente(vec2 p) {
    vec3 lu = texture2D(uBruit, p / ${CASES_BRUIT.toFixed(1)}).rgb;
    return vec3(lu.r, (lu.gb * 2. - 1.) * ${PENTE_MAXIMALE.toFixed(1)});
  }
`;

/**
 * GLSL : saison en un point : 0 printemps, 1 été, 2 automne, 3 hiver, 4 de nouveau printemps.
 * Une nouvelle saison arrive comme un coup de vent : uSaison avant la vague, uSaisonSuivante après.
 */
export const GLSL_SAISON = `
  uniform float uSaison, uSaisonSuivante, uVague;
  uniform vec2 uVent; // direction de la vague, au sol

  // Negative la ou la vague est deja passee.
  float distanceALaVague(vec3 p) {
    return dot(p.xz, uVent) + .7 * sin(p.y * 1.3 + p.z) - uVague;
  }

  float saisonEn(vec3 p) {
    return mix(uSaisonSuivante, uSaison, smoothstep(-1.5, 1.5, distanceALaVague(p)));
  }

  float hiverEn(float saison) {
    return clamp(saison - 2., 0., 1.) * clamp(4. - saison, 0., 1.);
  }
`;

/** GLSL : état d'une personne (présence, éclat, sélection, sève), forme de la ramure et vent. */
export const GLSL_PERSONNE = `
  ${GLSL_SAISON}
  uniform sampler2D uEtat;
  uniform float uTemps, uAplat;
  uniform vec2 uPort;

  vec4 etatDe(float personne) {
    return texelFetch(uEtat, ivec2(int(personne + .5), 0), 0);
  }

  // Meme calcul que la fonction JavaScript du meme nom.
  float auDessusDeLaFourche(float y) {
    float e = max(0., y - ${(FOURCHE - RACCORD).toFixed(2)});
    float raccord = ${(2 * RACCORD).toFixed(2)};
    return e < raccord ? e * e / (2. * raccord) : e - ${RACCORD.toFixed(2)};
  }
  vec3 etirer(vec3 p) {
    float large = abs(p.x);
    float demiTronc = ${DEMI_TRONC.toFixed(2)}
      * (1. - smoothstep(${FIN_DU_TRONC[0].toFixed(2)}, ${FIN_DU_TRONC[1].toFixed(2)}, p.y));
    float etire = min(large, demiTronc) + max(0., large - demiTronc) * uPort.x;
    p.x = sign(p.x) * mix(large, etire, smoothstep(1.8, 2.8, p.y));
    p.y += auDessusDeLaFourche(p.y) * (uPort.y - 1.);
    return p;
  }

  // Aller-retour adouci entre -1 et 1 : plus naturel qu'un sinus pour une branche.
  float balancer(float x) {
    float t = abs(fract(x) * 2. - 1.);
    return t * t * (3. - 2. * t) * 2. - 1.;
  }

  vec3 souffle(vec3 p) {
    float vif = balancer(uTemps * .27 + p.y * .13 + p.z * .11);
    vec3 brise = vec3(balancer(uTemps * .11 + p.x * .05) + .4 * vif, 0., balancer(uTemps * .083 + p.x * .07));
    float rafale = distanceALaVague(p) * .45;
    return brise + vec3(uVent.x, .3, uVent.y) * 6. * exp(-rafale * rafale);
  }

  // Seules les hauteurs bougent, et jamais quand l'arbre est aplati.
  vec3 souffleDansLesBranches(vec3 p) {
    return souffle(p) * .035 * smoothstep(4., 11., p.y) * (1. - uAplat);
  }
`;

/** GLSL : les lumières de la scène. Le soleil est toujours derrière l'arbre, une lampe douce devant. */
export const GLSL_LUMIERE = `
  uniform vec3 uSoleil, uFace; // directions
  uniform vec3 uLumiereSoleil, uLumiereCiel, uLumiereSol, uLumiereFace; // couleurs
  uniform float uCoeur; // force de la lumiere au coeur de l'arbre

  vec3 lumiereDuCiel(vec3 n) {
    return mix(uLumiereSol, uLumiereCiel, n.y * .5 + .5);
  }

  // enveloppe : 0 pour une matiere dure, plus grand quand la lumiere contourne la forme.
  vec3 lumiereDuCoeur(vec3 p, vec3 n, float enveloppe) {
    vec3 versLeCoeur = vec3(0., ${COEUR.toFixed(2)}, 0.) - p;
    float d2 = dot(versLeCoeur, versLeCoeur) + .01;
    float face = max(0., dot(n, versLeCoeur) / sqrt(d2) + enveloppe) / (1. + enveloppe);
    return vec3(1., .50, .17) * uCoeur * face / (.22 + d2);
  }
`;
