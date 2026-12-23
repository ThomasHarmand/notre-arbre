// Ce qui flotte autour du chêne : poussière dorée, neige, et le pollen d'un bourgeon qui s'ouvre.
import * as THREE from 'three';
import { alea } from './scene.js';
import { GLSL_SAISON, TAU, poserAttribut } from './chene-commun.js';

const GRAINS_DE_POUSSIERE = 520;
const FLOCONS = 1500;
const GRAINS_DE_POLLEN = 90;
const DUREE_POLLEN = 3.2; // secondes

/** Points répartis dans un cylindre, chacun avec deux nombres au hasard qui varient son mouvement. */
function semerPoints(graine, nombre, { creux, largeur, bas, hauteur }) {
  const hasard = alea(graine);
  const places = [];
  const variations = [];
  for (let i = 0; i < nombre; i++) {
    const a = hasard() * TAU;
    const d = creux + largeur * Math.sqrt(hasard());
    places.push(Math.cos(a) * d, bas + hasard() * hauteur, Math.sin(a) * d);
    variations.push(hasard(), hasard());
  }
  const geometrie = new THREE.BufferGeometry();
  poserAttribut(geometrie, 'position', places, 3);
  poserAttribut(geometrie, 'aHasard', variations, 2);
  return geometrie;
}

const POUSSIERE_SOMMET = `
  attribute vec2 aHasard;
  uniform float uTemps, uEchelle;
  varying float vLueur;
  varying vec3 vCouleur;

  void main() {
    bool gros = aHasard.x > .93;
    float t = uTemps * (.1 + aHasard.x * .2) + aHasard.y * 40.;
    vec3 p = position + vec3(sin(t), .8 * sin(t * .7 + 2.), cos(t * .9)) * .5;
    float scintille = pow(max(0., .5 + .5 * sin(uTemps * (.5 + aHasard.x) + aHasard.y * 60.)), 3.);
    vLueur = scintille * (gros ? 2.6 : .55);
    vCouleur = aHasard.y > .35 ? vec3(1., .68, .30) : vec3(.45, .85, .75);
    vec4 vue = modelViewMatrix * vec4(p, 1.);
    gl_PointSize = uEchelle * (gros ? 52. : 26.) * (.5 + aHasard.y * .6) / max(.5, -vue.z) * 2.;
    gl_Position = projectionMatrix * vue;
  }
`;

const POUSSIERE_PIXEL = `
  varying float vLueur;
  varying vec3 vCouleur;

  void main() {
    float d = length(gl_PointCoord - .5) * 2.;
    gl_FragColor = vec4(vCouleur * pow(max(0., 1. - d), 2.4) * vLueur, 1.);
  }
`;

export function creerPoussiere(uniformes) {
  const volume = { creux: 2, largeur: 17, bas: -1, hauteur: 15 };
  const poussiere = new THREE.Points(
    semerPoints('poussiere', GRAINS_DE_POUSSIERE, volume),
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: POUSSIERE_SOMMET,
      fragmentShader: POUSSIERE_PIXEL,
    }),
  );
  poussiere.frustumCulled = false;
  return poussiere;
}

const NEIGE_SOMMET = `
  ${GLSL_SAISON}
  attribute vec2 aHasard;
  uniform float uTemps, uEchelle;
  varying float vOpacite;

  void main() {
    vec3 p = position;
    float hiver = hiverEn(saisonEn(p));
    p.y = mod(p.y - uTemps * (.45 + .4 * aHasard.x), 13.) - .1; // le flocon retombe en boucle
    p.x += .45 * sin(uTemps * .5 + aHasard.y * 40.);
    p.z += .45 * cos(uTemps * .4 + aHasard.x * 40.);
    float bords = smoothstep(-.1, .5, p.y) * (1. - smoothstep(11., 12.9, p.y));
    vOpacite = hiver * bords * (.35 + .6 * aHasard.y);
    vec4 vue = modelViewMatrix * vec4(p, 1.);
    gl_PointSize = hiver < .01 ? 0. : uEchelle * (34. + 46. * aHasard.x) / max(.5, -vue.z);
    gl_Position = projectionMatrix * vue;
  }
`;

const NEIGE_PIXEL = `
  varying float vOpacite;

  void main() {
    float d = length(gl_PointCoord - .5) * 2.;
    gl_FragColor = vec4(vec3(.80, .88, 1.) * .85, (1. - smoothstep(.25, 1., d)) * vOpacite);
  }
`;

export function creerNeige(uniformes) {
  const neige = new THREE.Points(
    semerPoints('neige', FLOCONS, { creux: 0, largeur: 11, bas: 0, hauteur: 13 }),
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      transparent: true,
      depthWrite: false,
      vertexShader: NEIGE_SOMMET,
      fragmentShader: NEIGE_PIXEL,
    }),
  );
  neige.frustumCulled = false;
  neige.renderOrder = 4;
  return neige;
}

// --- Pollen

const POLLEN_SOMMET = `
  attribute vec2 aHasard;
  uniform float uTemps, uEchelle, uDepart; // instant ou le bourgeon s'ouvre
  uniform vec3 uCentre;
  varying float vLueur;

  void main() {
    float age = (uTemps - uDepart) / (${DUREE_POLLEN.toFixed(1)} * (.55 + .45 * aHasard.x));
    float elan = 1. - exp(-age * 4.); // jaillit, puis flotte
    vec3 p = uCentre + position * elan * (.35 + .75 * aHasard.y);
    p += vec3(sin(age * 5. + aHasard.y * 40.), 0., cos(age * 4. + aHasard.x * 40.)) * .10 * age;
    p.y += .38 * age;
    vLueur = age < 0. || age > 1. ? 0. : (1. - age) * (1. - age) * smoothstep(0., .06, age);
    vec4 vue = viewMatrix * vec4(p, 1.);
    gl_PointSize = uEchelle * (24. + 54. * aHasard.x * aHasard.x) / max(.5, -vue.z) * 2.;
    gl_Position = vLueur > 0. ? projectionMatrix * vue : vec4(0., 0., 2., 1.);
  }
`;

const POLLEN_PIXEL = `
  uniform vec3 uTeinte;
  varying float vLueur;

  void main() {
    float d = length(gl_PointCoord - .5) * 2.;
    gl_FragColor = vec4(uTeinte * pow(max(0., 1. - d), 2.) * vLueur * 2.2, 1.);
  }
`;

/** Rend { points, lacher(centre, teinte), enVol() }. */
export function creerPollen(uniformes) {
  const hasard = alea('pollen');
  const sens = [];
  const variations = [];
  for (let i = 0; i < GRAINS_DE_POLLEN; i++) {
    const y = hasard() * 1.6 - 0.6;
    const a = hasard() * TAU;
    const large = Math.sqrt(Math.max(0, 1 - y * y));
    sens.push(Math.cos(a) * large, y, Math.sin(a) * large);
    variations.push(hasard(), hasard());
  }
  const geometrie = new THREE.BufferGeometry();
  poserAttribut(geometrie, 'position', sens, 3);
  poserAttribut(geometrie, 'aHasard', variations, 2);
  const uniforms = {
    ...uniformes,
    uDepart: { value: -99 },
    uCentre: { value: new THREE.Vector3() },
    uTeinte: { value: new THREE.Color() },
  };
  const points = new THREE.Points(
    geometrie,
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: POLLEN_SOMMET,
      fragmentShader: POLLEN_PIXEL,
    }),
  );
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 5;
  const lacher = (centre, teinte) => {
    uniforms.uDepart.value = uniformes.uTemps.value;
    uniforms.uCentre.value.copy(centre);
    uniforms.uTeinte.value.set(teinte);
    points.visible = true;
  };
  const enVol = () => uniformes.uTemps.value - uniforms.uDepart.value < DUREE_POLLEN;
  return { points, lacher, enVol };
}
