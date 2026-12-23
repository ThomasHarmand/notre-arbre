// Le fin trait d'or qui relie un nom à son bourgeon, comme sur une planche de botanique.
import * as THREE from 'three';
import { vec } from './chene-commun.js';

const TRAITS_AU_PLUS = 48;
const EPAISSEUR = 1.2; // pixels
const RAYON_DU_BOURGEON = 6; // pixels laissés libres autour de lui
const LONGUEUR_MINIMALE = 3; // pixels : en dessous, le nom touche déjà son bourgeon
const RETRAIT = { cote: 9, hauteur: 4 }; // pixels entre le bord d'une étiquette et ses lettres
const TEINTE = 0xf0d9a4;
const OPACITE = 0.9;

/** Un ruban de quatre sommets par trait, replacé à chaque image par tracer(). */
export function creerTraits() {
  const geometrie = new THREE.BufferGeometry();
  const places = new THREE.BufferAttribute(new Float32Array(TRAITS_AU_PLUS * 4 * 3), 3);
  places.setUsage(THREE.DynamicDrawUsage);
  geometrie.setAttribute('position', places);
  const triangles = Array.from({ length: TRAITS_AU_PLUS }, (_, i) => [0, 1, 2, 2, 1, 3].map(k => i * 4 + k));
  geometrie.setIndex(triangles.flat());
  geometrie.setDrawRange(0, 0);
  const matiere = new THREE.MeshBasicMaterial({
    color: TEINTE,
    transparent: true,
    opacity: OPACITE,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const maillage = new THREE.Mesh(geometrie, matiere);
  maillage.frustumCulled = false;
  maillage.renderOrder = 20; // par-dessus le feuillage
  return maillage;
}

/** noms : { cle, bourgeon }, le bourgeon étant le point à relier ; socle : la Scene3D qui les écrit. */
export function tracer(maillage, noms, camera, socle) {
  const { position } = maillage.geometry.attributes;
  let nombre = 0;
  for (const { cle, bourgeon } of noms) {
    const vue = socle.etiquettes.vues.get(cle);
    if (!bourgeon || !vue || vue.effaceDepuis || nombre === TRAITS_AU_PLUS) continue;
    const sommets = rubanVers(vue.boite, bourgeon, camera, socle);
    if (!sommets) continue;
    sommets.forEach((sommet, i) => position.setXYZ(nombre * 4 + i, sommet.x, sommet.y, sommet.z));
    nombre++;
  }
  position.needsUpdate = true;
  maillage.geometry.setDrawRange(0, nombre * 6);
}

/** Les quatre coins du trait, du bourgeon au bord le plus proche du nom ; null s'ils se touchent. */
function rubanVers(boite, bourgeon, camera, { l, h }) {
  const ecran = bourgeon.clone().project(camera);
  const x = ((ecran.x + 1) / 2) * l;
  const y = ((1 - ecran.y) / 2) * h;
  const { clamp } = THREE.MathUtils;
  const dx = clamp(x, boite.gauche + RETRAIT.cote, boite.droite - RETRAIT.cote) - x;
  const dy = clamp(y, boite.haut + RETRAIT.hauteur, boite.bas - RETRAIT.hauteur) - y;
  const longueur = Math.hypot(dx, dy);
  if (longueur < RAYON_DU_BOURGEON + LONGUEUR_MINIMALE) return null;
  const sens = { x: dx / longueur, y: dy / longueur };
  const demi = EPAISSEUR / 2;
  const versLeMonde = passageAuMonde(bourgeon, camera, h);
  return [RAYON_DU_BOURGEON, longueur].flatMap(pas =>
    [-demi, demi].map(cote => versLeMonde(sens.x * pas - sens.y * cote, sens.y * pas + sens.x * cote)),
  );
}

/** Rend la fonction qui change un écart en pixels autour de ce point en un point de la scène. */
function passageAuMonde(point, camera, h) {
  const [droite, haut, arriere] = [0, 1, 2].map(axe => vec().setFromMatrixColumn(camera.matrixWorld, axe));
  const profondeur = camera.position.clone().sub(point).dot(arriere);
  const parPixel = (2 * profondeur * Math.tan((camera.fov * Math.PI) / 360)) / h;
  return (dx, dy) =>
    point
      .clone()
      .addScaledVector(droite, dx * parPixel)
      .addScaledVector(haut, -dy * parPixel);
}
