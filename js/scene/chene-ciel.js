// Le lieu où se dresse le chêne : ciel, soleil bas, crêtes dans la brume, mer de nuages et étoiles.
// Tout est calculé pour chaque point de l'écran, sans image à télécharger. Couleurs : chene-saisons.js.
import * as THREE from 'three';
import { alea } from './scene.js';
import { GLSL_BRUIT, TAU, maillageLibre, poserAttribut } from './chene-commun.js';

const HORIZON = -0.11; // l'arbre domine la vallée : l'horizon passe sous le regard, derrière le tronc
const NIVEAU_BRUME = -1.1; // hauteur de la mer de nuages, sous le plateau
const ETOILES = 700;
const CLARTE = 0.5; // le décor reste sombre : les branches, les lumières et les noms s'en détachent

const CIEL_SOMMET = `
  varying vec3 vRegard;

  void main() {
    vRegard = position;
    vec4 place = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); // le ciel suit la camera
    gl_Position = place.xyww; // au plus loin : seul ce que l'arbre laisse voir est calcule
  }
`;

const CIEL_PIXEL = `
  ${GLSL_BRUIT}
  varying vec3 vRegard;
  uniform vec3 uSoleil, uCielHaut, uCielMilieu, uCielBas, uHalo, uBrume;
  uniform float uTemps, uCoeur, uDetail;

  // Profil d'une ligne de cretes, entre 0 et 1, selon le cap du regard.
  float crete(vec2 cap, float graine) {
    vec2 q = cap * 2.6 + graine;
    float masses = .58 * bruit(q) + .25 * bruit(q * 2.9) + .11 * bruit(q * 7.3);
    return masses + .045 * bruit(q * 21.) + .015 * bruit(q * 60.);
  }

  vec3 ciel(vec3 regard, float hauteur, float cote) {
    float h = max(hauteur, 0.);
    vec3 bas = mix(uCielMilieu, uCielBas, .06 + .94 * pow(cote, 6.));
    vec3 couleur = mix(bas, uCielMilieu, 1. - exp(-h * 13.));
    couleur = mix(couleur, uCielHaut, 1. - exp(-h * h * 26.));
    // voiles de nuages etires, dores du cote du soleil
    vec2 p = regard.xz / (h + .16);
    float voile = .62 * bruit(p * 1.3 + uTemps * .006) + .38 * bruit(p * 4.1 - uTemps * .004);
    voile = smoothstep(.50, .86, voile) * smoothstep(.02, .12, h);
    return couleur + voile * (uHalo * .11 * pow(cote, 14.) * exp(-h * 11.) + uCielMilieu * .30);
  }

  vec3 halo(float s) {
    return uHalo * (.007 * pow(s, 12.) + .15 * pow(s, 110.) + .50 * pow(s, 420.) + 4. * pow(s, 9000.));
  }

  float nappes(vec2 p) {
    return .50 * bruit(p * .19 + uTemps * .012) + .27 * bruit(p * .55 - uTemps * .015)
      + .15 * bruit(p * 1.6 + uTemps * .02) + .08 * bruit(p * 4.3);
  }

  // Mer de nuages vue d'en haut, eclairee en biais par le soleil et rechauffee par le coeur de l'arbre.
  vec3 merDeNuages(vec3 regard, float cote) {
    float distance = (cameraPosition.y + ${(-NIVEAU_BRUME).toFixed(1)}) / max(-regard.y, .02);
    vec2 p = cameraPosition.xz + regard.xz * distance;
    float ici = nappes(p), versLeSoleil = nappes(p + normalize(uSoleil.xz) * 1.1);
    float clair = clamp(.45 + (ici - versLeSoleil) * 2.4, 0., 1.); // versant eclaire ou a l'ombre
    float relief = clair * smoothstep(.25, .65, ici);
    vec3 couleur = mix(uCielHaut * 1.1, uBrume * 1.15, .22 + .78 * relief);
    couleur += uHalo * relief * .13 * pow(cote, 8.);
    couleur *= exp(-max(0., -regard.y - .06) * 3.4); // plus sombre a nos pieds
    float pied = max(0., length(p) - 3.6);
    return couleur + vec3(1., .46, .15) * uCoeur * (.010 + .030 * relief) * exp(-pied * .55);
  }

  void main() {
    vec3 regard = normalize(vRegard);
    float hauteur = regard.y - (${HORIZON.toFixed(2)});
    vec2 cap = regard.xz / max(length(regard.xz), 1e-4);
    float cote = max(0., dot(cap, normalize(uSoleil.xz))); // 1 du cote du soleil
    float s = max(dot(regard, uSoleil), 0.);

    float trait = max(fwidth(hauteur), 1e-4); // epaisseur d'un point, a mesurer hors du if
    vec3 couleur = ciel(regard, hauteur, cote) + halo(s);
    if (hauteur > -.08 && hauteur < .16) { // plus bas, la mer de nuages cacherait les cretes
      vec3 brumeDoree = mix(uBrume, uHalo * vec3(.27, .24, .21), .10 + .62 * pow(cote, 18.));
      int plans = uDetail > .5 ? 3 : 1;
      for (int i = 0; i < plans; i++) { // du plus loin au plus pres
        float rang = float(i);
        float ligne = .030 - .026 * rang + (.105 - .012 * rang) * crete(cap, 3.7 + rang * 9.1);
        vec3 versant = mix(uCielHaut * .9, brumeDoree, .62 - .20 * rang);
        versant = mix(versant, brumeDoree, smoothstep(.0, .075, ligne - hauteur) * .8); // le pied se perd
        couleur = mix(couleur, versant, smoothstep(-trait, trait, ligne - hauteur));
      }
    }
    if (hauteur < .02) {
      couleur = mix(couleur, merDeNuages(regard, cote), 1. - smoothstep(-.075, .012, hauteur));
    }
    // tramage : sans lui, un degrade aussi sombre ferait des bandes
    float trame = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    gl_FragColor = vec4(couleur * ${CLARTE.toFixed(2)} * (.98 + .04 * trame), 1.);
  }
`;

export function creerCiel(uniformes) {
  const matiere = new THREE.ShaderMaterial({
    uniforms: uniformes,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: CIEL_SOMMET,
    fragmentShader: CIEL_PIXEL,
  });
  const ciel = maillageLibre(new THREE.SphereGeometry(100, 24, 16), matiere);
  ciel.renderOrder = 1; // après le bois et les feuilles, qui en cachent une bonne part
  return ciel;
}

const ETOILE_SOMMET = `
  attribute vec2 aHasard;
  uniform float uTemps, uEtoiles, uEchelle;
  varying float vLueur;

  void main() {
    float scintille = .75 + .25 * sin(uTemps * (.8 + 2. * aHasard.x) + aHasard.y * 60.);
    vLueur = uEtoiles * scintille * (.15 + .85 * aHasard.x * aHasard.x * aHasard.x);
    gl_PointSize = uEchelle * (2. + 2.5 * aHasard.x * aHasard.x);
    vec4 place = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
    gl_Position = uEtoiles < .01 ? vec4(0., 0., 2., 1.) : place.xyww;
  }
`;

const ETOILE_PIXEL = `
  varying float vLueur;

  void main() {
    float d = length(gl_PointCoord - .5) * 2.;
    gl_FragColor = vec4(vec3(.75, .88, 1.) * max(0., 1. - d) * vLueur, 1.);
  }
`;

/** Étoiles : visibles l'hiver, et avant l'aube. */
export function creerEtoiles(uniformes) {
  const hasard = alea('étoiles');
  const places = [];
  const variations = [];
  for (let i = 0; i < ETOILES; i++) {
    const a = hasard() * TAU;
    const hauteur = 0.02 + 0.95 * hasard() * hasard();
    const large = Math.sqrt(1 - hauteur * hauteur);
    places.push(Math.cos(a) * large * 90, hauteur * 90, Math.sin(a) * large * 90);
    variations.push(hasard(), hasard());
  }
  const geometrie = new THREE.BufferGeometry();
  poserAttribut(geometrie, 'position', places, 3);
  poserAttribut(geometrie, 'aHasard', variations, 2);
  const etoiles = new THREE.Points(
    geometrie,
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: ETOILE_SOMMET,
      fragmentShader: ETOILE_PIXEL,
    }),
  );
  etoiles.frustumCulled = false;
  return etoiles;
}
