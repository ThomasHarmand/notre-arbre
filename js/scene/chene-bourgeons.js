// Une gemme de lumière par personne, qui s'ouvre comme une fleur quand on la choisit ; et des glands.
import * as THREE from 'three';
import { alea } from './scene.js';
import {
  GLSL_PERSONNE,
  couleurDuBourgeon,
  estAuPied,
  maillageLibre,
  poserAttribut,
  poserAttributParExemplaire,
  vec,
} from './chene-commun.js';

const COULEUR_RACINE = 0xffb27a; // bourgeon de la personne au cœur de l'arbre
const TAILLE_RACINE = 0.52;
const TAILLE_RAMEAU = 0.092; // bourgeon des frères, cousins, conjoints…
const TAILLE_FERME = 0.2; // au bout d'une branche en attente

// Pour la seule profondeur, un bourgeon passe devant son bouquet, et devant le bois : plus que
// AVANCE_DU_CHEMIN (chene-ecorce.js) et l'épaisseur d'une grosse branche
const DEVANT_LE_BOIS = 1.25;

// Force de la lumière, 1 pour une personne dont on connaît la naissance
const LUEUR_ESTIMEE = 0.15;
const LUEUR_EN_ATTENTE = 0.55;

/** Volume de révolution à partir d'un profil [rayon, hauteur]. */
function tourner(profil, cotes) {
  return new THREE.LatheGeometry(
    profil.map(([rayon, hauteur]) => new THREE.Vector2(rayon, hauteur)),
    cotes,
  );
}

// --- Bourgeons

const PROFIL_BOURGEON = [
  [0, -1],
  [0.15, -0.66],
  [0.3, -0.16],
  [0.27, 0.16],
  [0.13, 0.62],
  [0, 1],
];

const BOURGEON_COMMUN = `
  ${GLSL_PERSONNE}
  attribute vec3 iPos, iPlat, iCouleur;
  attribute vec4 iInfo; // personne, taille, 1 pour la racine de l'arbre, force de sa lumiere
  varying vec3 vCouleur;
  varying vec4 vEtat;
  varying float vRacine, vForce;

  vec3 centre() {
    vec3 p = etirer(mix(iPos, iPlat, uAplat));
    return p + souffleDansLesBranches(p);
  }

  // Un bourgeon enfoui se voit quand meme : pour la seule profondeur, il est avance devant son bouquet.
  vec4 devantSesFeuilles(vec4 vue, float avance) {
    vec4 place = projectionMatrix * vue;
    vec4 avancee = projectionMatrix * vec4(vue.xyz * max(.2, 1. + avance / min(vue.z, -.1)), 1.);
    place.z = avancee.z / avancee.w * place.w;
    return place;
  }
`;

const BOURGEON_SOMMET = `
  ${BOURGEON_COMMUN}
  attribute vec4 iRotation, iRotationPlat;
  varying vec3 vNormale, vVue;

  vec3 orienter(vec3 v, vec4 q) {
    return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }

  void main() {
    vEtat = etatDe(iInfo.x);
    vCouleur = iCouleur;
    vRacine = iInfo.z;
    vForce = mix(iInfo.w, 1., clamp(vEtat.z, 0., 1.)); // choisi, il brille comme les autres
    float ouverture = smoothstep(.82, 1., vEtat.x);
    float choix = vEtat.z;
    float battement = 1. + .55 * choix + .10 * choix * sin(uTemps * 4.) + .05 * vRacine * sin(uTemps * 1.6);
    float taille = iInfo.y * ouverture * battement * mix(.62, 1.12, clamp(vEtat.y, 0., 1.));
    vec4 q = normalize(mix(iRotation, iRotationPlat, uAplat) + 1e-4);

    // choisi, il s'ouvre : chaque facette s'ecarte de l'axe et devient un petale
    float ouvert = choix * smoothstep(-.7, 1., position.y);
    vec2 versLeBord = normalize(normal.xz + 1e-4);
    vec3 petale = position + vec3(versLeBord.x, -.25, versLeBord.y) * ouvert * .62;
    vec4 vue = modelViewMatrix * vec4(centre() + orienter(petale * taille, q), 1.);
    vNormale = normalMatrix * orienter(normalize(normal + vec3(0., ouvert * 1.2, 0.)), q);
    vVue = -vue.xyz;
    gl_Position = devantSesFeuilles(vue, mix(${DEVANT_LE_BOIS.toFixed(2)} + .4 * choix, .10, vRacine));
  }
`;

const BOURGEON_PIXEL = `
  varying vec3 vCouleur, vNormale, vVue;
  varying vec4 vEtat;
  varying float vRacine, vForce;

  void main() {
    float face = abs(dot(normalize(vNormale), normalize(vVue)));
    float eclat = clamp(vEtat.y, 0., 2.2);
    vec3 couleur = vCouleur * vCouleur * (.14 + .80 * face * face)
      + mix(vCouleur, vec3(1.), .5) * pow(face, 6.) * .5 * vForce;
    couleur *= mix(.55, 1., vForce);
    couleur *= eclat < 1. ? mix(.07, 1.25, eclat * eclat) : 1.25 + (eclat - 1.) * .45;
    couleur += vec3(1., .82, .5) * vEtat.z * .5;
    couleur *= 1. + vRacine * .75;
    gl_FragColor = vec4(couleur, 1.);
  }
`;

// Le halo est un carré toujours face à la caméra.
const HALO_SOMMET = `
  ${BOURGEON_COMMUN}
  varying vec2 vPlace;

  void main() {
    vEtat = etatDe(iInfo.x);
    vCouleur = iCouleur;
    vRacine = iInfo.z;
    vForce = mix(iInfo.w, 1., clamp(vEtat.z, 0., 1.));
    vPlace = position.xy;
    vec4 vue = modelViewMatrix * vec4(centre(), 1.);
    float taille = iInfo.y * (2.3 + 1.6 * vEtat.z + vRacine * 1.3) * smoothstep(.8, 1., vEtat.x);
    vue.xy += position.xy * taille;
    // la lumiere du coeur deborde de la lanterne
    float avance = mix(${DEVANT_LE_BOIS.toFixed(2)} + .3 * vEtat.z, 1.3, vRacine);
    gl_Position = devantSesFeuilles(vue, avance);
  }
`;

const HALO_PIXEL = `
  varying vec2 vPlace;
  varying vec3 vCouleur;
  varying vec4 vEtat;
  varying float vRacine, vForce;

  void main() {
    float eclat = vEtat.y;
    float lueur = pow(max(0., 1. - length(vPlace)), 2.6);
    float force = eclat < 1. ? .02 + .22 * eclat * eclat : .24 + .24 * (eclat - 1.);
    gl_FragColor = vec4(vCouleur * lueur * force * vForce * (1. + vRacine), 1.);
  }
`;

/** Un bourgeon taillé comme une gemme par personne, entouré d'un halo. Rend [bourgeons, halos]. */
export function creerBourgeons(gens, racine, uniformes) {
  const gemme = tourner(PROFIL_BOURGEON, 6).toNonIndexed(); // sommets séparés : les facettes restent nettes
  gemme.computeVertexNormals();
  const geometrie = new THREE.InstancedBufferGeometry();
  geometrie.setAttribute('position', gemme.attributes.position);
  geometrie.setAttribute('normal', gemme.attributes.normal);
  poserPersonnes(geometrie, gens, racine);
  const bourgeons = maillageLibre(
    geometrie,
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      side: THREE.DoubleSide, // on voit l'intérieur des pétales
      vertexShader: BOURGEON_SOMMET,
      fragmentShader: BOURGEON_PIXEL,
    }),
  );

  const carre = new THREE.InstancedBufferGeometry();
  poserAttribut(carre, 'position', [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3);
  carre.setIndex([0, 1, 2, 0, 2, 3]);
  for (const nom of ['iPos', 'iPlat', 'iCouleur', 'iInfo']) {
    carre.setAttribute(nom, geometrie.attributes[nom]);
  }
  const halos = maillageLibre(
    carre,
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: HALO_SOMMET,
      fragmentShader: HALO_PIXEL,
    }),
  );
  halos.renderOrder = 3;
  return [bourgeons, halos];
}

function poserPersonnes(geometrie, gens, racine) {
  const haut = vec(0, 1, 0);
  const versHaut = sens => new THREE.Quaternion().setFromUnitVectors(haut, sens);
  const tour = p => new THREE.Quaternion().setFromAxisAngle(haut, p.index); // pas deux facettes alignées
  const couleur = p => (p === racine ? new THREE.Color(COULEUR_RACINE) : couleurDuBourgeon(p));
  const poser = (nom, taille, valeurs) => {
    poserAttributParExemplaire(geometrie, nom, gens.flatMap(valeurs), taille);
  };
  poser('iPos', 3, p => p.pos.toArray());
  poser('iPlat', 3, p => p.plat.toArray());
  poser('iRotation', 4, p => versHaut(p.direction).multiply(tour(p)).toArray());
  poser('iRotationPlat', 4, p => versHaut(p.directionPlat).toArray());
  poser('iCouleur', 3, p => couleur(p).toArray());
  poser('iInfo', 4, p => [p.index, tailleBourgeon(p, racine), p === racine ? 1 : 0, lueurDe(p)]);
}

function lueurDe(p) {
  if (p.attente) return LUEUR_EN_ATTENTE;
  return p.estimee && !estAuPied(p) ? LUEUR_ESTIMEE : 1;
}

function tailleBourgeon(p, racine) {
  if (p === racine) return TAILLE_RACINE;
  if (p.attente) return TAILLE_FERME;
  return p.ancetre ? Math.max(0.145, 0.24 - p.gen * 0.009) : TAILLE_RAMEAU;
}

// --- Glands : verts l'été, bruns l'automne, absents l'hiver

const PROFIL_GLAND = [
  [0, -1],
  [0.1, -0.93],
  [0.34, -0.7],
  [0.46, -0.3],
  [0.47, 0.1],
  [0.45, 0.22], // la noix
  [0.62, 0.2],
  [0.62, 0.42],
  [0.46, 0.66],
  [0.1, 0.78], // la cupule
  [0.06, 1.7],
  [0, 1.7], // la queue
];

const GLAND_SOMMET = `
  ${GLSL_PERSONNE}
  attribute vec3 iPos, iPlat;
  attribute vec3 iInfo; // personne, taille, hasard
  varying vec3 vNormale, vVue;
  varying float vHauteur, vEclat, vAutomne;

  void main() {
    vec4 etat = etatDe(iInfo.x);
    vEclat = etat.y;
    vHauteur = position.y;
    vec3 p = etirer(mix(iPos, iPlat, uAplat));
    float saison = saisonEn(p);
    p += souffleDansLesBranches(p);
    float taille = iInfo.y * smoothstep(.2, 1., saison) * (1. - smoothstep(2., 2.6, saison))
      * smoothstep(.95, 1., etat.x) * mix(1., .75, uAplat);
    vAutomne = clamp(saison - 1., 0., 1.);
    float b = .22 * sin(uTemps * 1.1 + iInfo.z * 30.); // il se balance au bout de sa queue
    vec3 q = position;
    q.xy = mat2(cos(b), sin(b), -sin(b), cos(b)) * q.xy;
    vec4 vue = modelViewMatrix * vec4(p + q * taille, 1.);
    vNormale = normalMatrix * normal;
    vVue = -vue.xyz;
    gl_Position = projectionMatrix * vue;
  }
`;

const GLAND_PIXEL = `
  varying vec3 vNormale, vVue;
  varying float vHauteur, vEclat, vAutomne;

  void main() {
    vec3 n = normalize(vNormale), v = normalize(vVue);
    vec3 soleil = normalize(vec3(.45, .65, .6));
    float cupule = smoothstep(.16, .20, vHauteur);
    float jour = .30 + .75 * max(0., dot(n, soleil));
    float reflet = pow(max(0., dot(reflect(-soleil, n), v)), 26.);
    vec3 noix = mix(vec3(.14, .17, .05), vec3(.28, .13, .04), vAutomne);
    vec3 couleur = mix(noix, vec3(.11, .066, .032), cupule) * jour
      + vec3(1., .85, .55) * reflet * .22 * (1. - cupule);
    gl_FragColor = vec4(couleur * mix(.16, 1., clamp(vEclat, 0., 1.)), 1.);
  }
`;

/** Un ou deux glands suspendus près de chaque personne, moins souvent sur les grosses branches. */
export function creerGlands(gens, uniformes) {
  const lot = { places: [], placesPlat: [], infos: [] };
  const hasard = alea('glands');
  for (const p of gens) {
    if (!p.support) continue;
    if (p.portes.length > 2 && hasard() > 0.3) continue;
    const nombre = hasard() < 0.6 ? 2 : 1;
    for (let i = 0; i < nombre; i++) {
      const ecart = vec(hasard() - 0.5, -0.34 - 0.2 * hasard(), hasard() - 0.5).multiplyScalar(0.55);
      lot.places.push(p.pos.x + ecart.x, p.pos.y + ecart.y, p.pos.z + ecart.z);
      lot.placesPlat.push(p.plat.x + ecart.x, p.plat.y + ecart.y, ecart.z);
      lot.infos.push(p.index, 0.042 + 0.016 * hasard(), hasard());
    }
  }

  const forme = tourner(PROFIL_GLAND, 9);
  const geometrie = new THREE.InstancedBufferGeometry();
  geometrie.setIndex(forme.index);
  geometrie.setAttribute('position', forme.attributes.position);
  geometrie.setAttribute('normal', forme.attributes.normal);
  poserAttributParExemplaire(geometrie, 'iPos', lot.places, 3);
  poserAttributParExemplaire(geometrie, 'iPlat', lot.placesPlat, 3);
  poserAttributParExemplaire(geometrie, 'iInfo', lot.infos, 3);
  return maillageLibre(
    geometrie,
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      vertexShader: GLAND_SOMMET,
      fragmentShader: GLAND_PIXEL,
    }),
  );
}
