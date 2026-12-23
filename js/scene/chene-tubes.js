// Les tubes dont tout le bois est fait : cannelés, vrillés, chacun dans ses deux formes, en volume et à plat.
// Leurs sommets s'ajoutent à la suite dans des listes de nombres, qui deviennent un seul maillage.
import * as THREE from 'three';
import { doux } from './scene.js';
import { TAU, vec } from './chene-commun.js';

// --- Listes de nombres

const PLACES_AU_DEPART = 16384;

/** Une liste de nombres qui grandit sans encombrer la mémoire. */
class Tampon {
  /** Type : Float32Array, Uint32Array… */
  constructor(Type) {
    this.valeurs = new Type(PLACES_AU_DEPART);
    this.nombre = 0;
  }

  /** Fait de la place pour `combien` nombres de plus ; rend le rang du premier, à écrire dans `valeurs`. */
  reserver(combien) {
    const premier = this.nombre;
    this.nombre += combien;
    if (this.nombre > this.valeurs.length) {
      const { constructor: Type, length } = this.valeurs;
      const agrandies = new Type(Math.max(this.nombre, 2 * length));
      agrandies.set(this.valeurs);
      this.valeurs = agrandies;
    }
    return premier;
  }

  /** Les nombres écrits, sans la place restée libre. */
  finir() {
    return this.valeurs.slice(0, this.nombre);
  }
}

/** Les listes où s'ajoutent les tubes. `sobre` : un anneau et un côté sur deux. */
export function creerTampons(sobre) {
  return {
    position: new Tampon(Float32Array),
    normale: new Tampon(Int8Array), // en volume
    plat: new Tampon(Float32Array),
    normalePlat: new Tampon(Int8Array), // à plat
    couleur: new Tampon(Uint8Array),
    info: new Tampon(Float32Array),
    angle: new Tampon(Float32Array),
    index: new Tampon(Uint32Array),
    indexLeger: new Tampon(Uint32Array),
    saut: sobre ? 2 : 1,
  };
}

/** Les deux finesses partagent les mêmes sommets : leurs listes de triangles se suivent dans l'index. */
export function assembler(tampons) {
  const geometrie = new THREE.BufferGeometry();
  const poser = (nom, tampon, taille, surUnOctet = false) => {
    geometrie.setAttribute(nom, new THREE.BufferAttribute(tampon.finir(), taille, surUnOctet));
  };
  poser('position', tampons.position, 3);
  poser('aPlat', tampons.plat, 3);
  poser('aInfo', tampons.info, 4);
  poser('aAngle', tampons.angle, 1);
  // un octet suffit à une direction ou à une teinte : quatre fois moins de mémoire
  poser('normal', tampons.normale, 4, true);
  poser('aNormalePlat', tampons.normalePlat, 4, true);
  poser('aCouleur', tampons.couleur, 4, true);
  const index = new Uint32Array(tampons.index.nombre + tampons.indexLeger.nombre);
  index.set(tampons.index.finir());
  index.set(tampons.indexLeger.finir(), tampons.index.nombre);
  geometrie.setIndex(new THREE.BufferAttribute(index, 1));
  return geometrie;
}

// --- Tubes

const ARRIVEE_DE_LA_TEINTE = 0.2; // part d'une grande branche où elle passe du bois du tronc à sa couleur

/**
 * Ajoute un tube autour d'un tracé, dans ses deux formes (en volume et à plat).
 * trace : points, pointsPlat, rayons, et avancements (0 à 1 le long de la branche, pour la pousse) ;
 * teinte : personne (numéro), couleur, couleurBase, distance (longueur de bois de la fourche au départ).
 */
export function ajouterTube(tampons, trace, teinte, profil) {
  const { points, pointsPlat, rayons, avancements } = trace;
  const { sillons, torsion } = profil;
  const { saut } = tampons;
  const premier = tampons.position.nombre / 3;
  const contour = contourDe(profil, saut);
  const reperes = reperesLeLong(points);
  const reperesPlat = reperesLeLong(pointsPlat);
  const grosseur = Math.max(0.12, ...rayons); // plus un tube est gros, plus sa vrille est lente
  const base = new THREE.Color(teinte.couleurBase);
  const bout = new THREE.Color(teinte.couleur);
  const couleur = new THREE.Color();
  let parcours = 0;
  let anneaux = 0;

  for (let i = 0; i < points.length; i++) {
    if (i) parcours += points[i].distanceTo(points[i - 1]);
    if (i % saut && i < points.length - 1) continue;
    anneaux++;
    const avancement = avancements[i];
    couleur.lerpColors(base, bout, doux(avancement / ARRIVEE_DE_LA_TEINTE));
    const vrille = (((-torsion * parcours) / grosseur) * 0.4) / sillons;
    for (const { angle, phase, bosse, pente } of contour) {
      const cos = Math.cos(angle + vrille);
      const sin = Math.sin(angle + vrille);
      const rayon = rayons[i] * bosse;
      poserPoint(tampons.position, points[i], reperes[i], cos * rayon, sin * rayon);
      poserPoint(tampons.plat, pointsPlat[i], reperesPlat[i], cos * rayon, sin * rayon);
      poserNormale(tampons.normale, reperes[i], cos, sin, pente);
      poserNormale(tampons.normalePlat, reperesPlat[i], cos, sin, pente);
      poserQuatre(tampons.couleur, couleur.r * 255, couleur.g * 255, couleur.b * 255, 255);
      poserQuatre(tampons.info, teinte.personne, avancement, teinte.distance + parcours, rayons[i]);
      const rang = tampons.angle.reserver(1);
      tampons.angle.valeurs[rang] = phase;
    }
  }
  relierAnneaux(tampons.index, premier, anneaux, contour.length - 1, 1);
  if (saut === 1) relierAnneaux(tampons.indexLeger, premier, anneaux, contour.length - 1, 2);
}

const NUL = vec();

/** Ajoute la normale : le rayon, redressé par la pente du sillon. 127 est le plus grand octet. */
function poserNormale(tampon, repere, cos, sin, pente) {
  const force = 127 / Math.sqrt(1 + pente * pente);
  poserPoint(tampon, NUL, repere, (cos - pente * sin) * force, (sin + pente * cos) * force);
  tampon.reserver(1); // une direction a trois nombres, mais la carte graphique les lit par quatre
}

/** Ajoute le point o + a·u + b·w. Appelée plusieurs centaines de milliers de fois : aucun objet créé. */
function poserPoint(tampon, o, { u, w }, a, b) {
  const i = tampon.reserver(3);
  const { valeurs } = tampon;
  valeurs[i] = o.x + u.x * a + w.x * b;
  valeurs[i + 1] = o.y + u.y * a + w.y * b;
  valeurs[i + 2] = o.z + u.z * a + w.z * b;
}

function poserQuatre(tampon, a, b, c, d) {
  const i = tampon.reserver(4);
  const { valeurs } = tampon;
  valeurs[i] = a;
  valeurs[i + 1] = b;
  valeurs[i + 2] = c;
  valeurs[i + 3] = d;
}

/** Les points du tour d'un tube : leur angle, leur place dans un sillon, leur bosse et sa pente. */
function contourDe({ cotes, sillons, relief }, saut) {
  const contour = [];
  for (let j = 0; j <= cotes; j += saut) {
    const phase = ((sillons * j) / cotes) * TAU; // 0 au fond d'un sillon : la couture du tube s'y cache
    const bosse = 1 - relief * Math.cos(phase);
    const pente = (-relief * sillons * Math.sin(phase)) / bosse;
    contour.push({ angle: (j / cotes) * TAU, phase, bosse, pente });
  }
  return contour;
}

/** Deux triangles entre deux anneaux et deux côtés voisins. saut 2 : un anneau et un côté sur deux. */
function relierAnneaux(index, premier, anneaux, cotes, saut) {
  for (let i = 0; i < anneaux - 1; i += saut) {
    const ici = premier + i * (cotes + 1);
    const suivant = premier + Math.min(anneaux - 1, i + saut) * (cotes + 1);
    for (let j = 0; j < cotes; j += saut) {
      const k = j + saut;
      const rang = index.reserver(6);
      const { valeurs } = index;
      valeurs[rang] = ici + j;
      valeurs[rang + 1] = ici + k;
      valeurs[rang + 2] = suivant + j;
      valeurs[rang + 3] = ici + k;
      valeurs[rang + 4] = suivant + k;
      valeurs[rang + 5] = suivant + j;
    }
  }
}

/** En chaque point, deux directions perpendiculaires au tracé, sans à-coup d'un point au suivant. */
export function reperesLeLong(points) {
  const reperes = [];
  const dernier = points.length - 1;
  let u = null;
  for (let i = 0; i <= dernier; i++) {
    const t = points[Math.min(dernier, i + 1)]
      .clone()
      .sub(points[Math.max(0, i - 1)])
      .normalize();
    if (!u) u = Math.abs(t.z) < 0.9 ? vec(0, 0, 1) : vec(1, 0, 0);
    u = u.clone().addScaledVector(t, -u.dot(t)).normalize();
    reperes.push({ u, w: t.clone().cross(u) });
  }
  return reperes;
}
