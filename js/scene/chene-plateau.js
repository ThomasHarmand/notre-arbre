// Le socle du chêne : plateau gravé, anneau de laiton, tertre de mousse et d'herbe. Le cœur de l'arbre
// l'éclaire à travers les brins du tronc, comme une lanterne posée sur une table.
import * as THREE from 'three';
import { alea } from './scene.js';
import { ROMAINS } from '../genealogie/famille.js';
import {
  COEUR,
  GLSL_BRUIT,
  GLSL_LUMIERE,
  GLSL_SAISON,
  RAYON_TERTRE,
  TAU,
  maillageLibre,
  or,
  poserAttribut,
  solTertre,
  vec,
} from './chene-commun.js';

const RAYON_PLATEAU = 3.8;
const DEFINITION_GRAVURE = 2048; // côté de l'image gravée, en pixels
const MILIEU = DEFINITION_GRAVURE / 2;

const BRINS_D_HERBE = 3600;
const BRINS_PAR_TOUFFE = 9;

/** GLSL : lumière du cœur au sol, découpée par les neuf brins torsadés du tronc (voir chene-bois.js). */
const GLSL_LANTERNE = `
  vec3 lanterne(vec2 p) {
    float r = max(length(p), .05);
    float passage = 1.5 - 1.2 * min(1., .74 / r); // hauteur ou le rayon franchit les brins
    float angle = atan(p.y, p.x) + .55 - 2.15 * (passage - .40) / 2.75;
    float jour = smoothstep(.10, .85, .5 - .5 * cos(angle * 9.));
    jour = mix(1., jour, smoothstep(.45, .95, r) * .88);
    float d2 = ${((COEUR - 0.15) ** 2).toFixed(2)} + r * r;
    return vec3(1., .50, .17) * uCoeur * 5.5 * jour / (d2 * sqrt(d2));
  }
`;

/** Lampes de Three.js, pour le seul anneau de laiton : tout le reste calcule sa lumière dans son shader. */
export function creerLampes() {
  const coeur = new THREE.PointLight(0xffa050, 9, 9, 1.7);
  coeur.position.set(0, COEUR, 0);
  return { coeur, soleil: new THREE.DirectionalLight(0xffffff, 1) };
}

/** Le disque gravé, sa bordure de laiton, le tertre et son herbe. */
export function creerPlateau(famille, nombreDePersonnes, uniformes) {
  const plateau = new THREE.Group();
  plateau.add(
    creerDisque(graver(famille, nombreDePersonnes), uniformes),
    creerBordure(),
    creerTertre(uniformes),
    creerHerbe(uniformes),
  );
  return plateau;
}

const DISQUE_SOMMET = `
  varying vec2 vImage;
  varying vec3 vPlace;

  void main() {
    vImage = uv;
    vec4 monde = modelMatrix * vec4(position, 1.);
    vPlace = monde.xyz;
    gl_Position = projectionMatrix * viewMatrix * monde;
  }
`;

const DISQUE_PIXEL = `
  ${GLSL_LUMIERE}
  ${GLSL_LANTERNE}
  uniform sampler2D uGravure;
  uniform vec3 uCielHaut, uCielBas, uHalo;
  varying vec2 vImage;
  varying vec3 vPlace;

  void main() {
    vec3 gravure = texture2D(uGravure, vImage).rgb;
    float or = smoothstep(.10, .45, gravure.r);
    vec3 haut = vec3(0., 1., 0.);
    vec3 recue = lumiereDuCiel(haut) * .8 + uLumiereFace * uFace.y + lanterne(vPlace.xz);
    vec3 couleur = gravure * recue + gravure * or * (.10 + .10 * uCoeur);

    // bois verni : il reflete le ciel, surtout quand on le regarde de biais
    vec3 regard = normalize(cameraPosition - vPlace);
    vec3 reflet = reflect(-regard, haut);
    float biais = 1. - max(0., regard.y);
    float vernis = .035 + .75 * biais * biais * biais * biais * biais;
    float soleil = max(0., dot(reflet, uSoleil));
    vec3 ciel = mix(uCielBas, uCielHaut, smoothstep(0., .5, reflet.y)) * .5;
    ciel += uHalo * (.25 * pow(soleil, 24.));
    gl_FragColor = vec4(couleur + ciel * vernis * (1. + 1.5 * or), 1.);
  }
`;

function creerDisque(toile, uniformes) {
  const gravure = new THREE.CanvasTexture(toile);
  gravure.colorSpace = THREE.SRGBColorSpace;
  gravure.anisotropy = 8;
  const disque = new THREE.Mesh(
    new THREE.RingGeometry(RAYON_TERTRE - 0.15, RAYON_PLATEAU, 128, 1),
    new THREE.ShaderMaterial({
      uniforms: { ...uniformes, uGravure: { value: gravure } },
      vertexShader: DISQUE_SOMMET,
      fragmentShader: DISQUE_PIXEL,
    }),
  );
  disque.rotation.x = -Math.PI / 2;
  disque.position.y = 0.12;
  return disque;
}

/** Anneau mouluré de laiton, et le dessous du plateau. */
function creerBordure() {
  const moulure = [
    // [débord par rapport au disque, hauteur]
    [0, 0.12],
    [0.03, 0.17],
    [0.12, 0.17],
    [0.16, 0.1],
    [0.13, 0.02],
    [0.02, -0.03],
    [0.02, -0.1],
    [0.18, -0.13],
    [0.22, -0.2],
    [0.18, -0.27],
    [-0.05, -0.3],
  ];
  const profil = moulure.map(([debord, y]) => new THREE.Vector2(RAYON_PLATEAU + debord, y));
  profil.push(new THREE.Vector2(0, -0.3));
  const laiton = new THREE.MeshStandardMaterial({
    color: 0xb8762f,
    metalness: 0.95,
    roughness: 0.27,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(new THREE.LatheGeometry(profil, 160), laiton);
}

/** Image du disque : cercles, graduations, devise et siècles. Les rayons vont de 0 (centre) à 1 (bord). */
function graver(famille, nombreDePersonnes) {
  const toile = document.createElement('canvas');
  toile.width = DEFINITION_GRAVURE;
  toile.height = DEFINITION_GRAVURE;
  const encre = toile.getContext('2d');
  peindreLeBois(encre);
  tracerCercles(encre);
  tracerGraduations(encre);
  ecrireLaDevise(encre, famille, nombreDePersonnes);
  ecrireLesSiecles(encre, famille);
  return toile;
}

function peindreLeBois(encre) {
  const degrade = encre.createRadialGradient(MILIEU, MILIEU, 0, MILIEU, MILIEU, MILIEU);
  degrade.addColorStop(0, '#4a2c14');
  degrade.addColorStop(0.45, '#20160d');
  degrade.addColorStop(1, '#0f0b08');
  encre.fillStyle = degrade;
  encre.fillRect(0, 0, DEFINITION_GRAVURE, DEFINITION_GRAVURE);
}

function tracerCercles(encre) {
  const cercles = [
    // rayon, largeur du trait, opacité
    [0.988, 9, 1],
    [0.962, 3, 0.8],
    [0.875, 3, 0.8],
    [0.79, 2, 0.5],
    [0.702, 4, 0.9],
    [0.69, 2, 0.6],
  ];
  for (const [rayon, largeur, opacite] of cercles) {
    encre.beginPath();
    encre.arc(MILIEU, MILIEU, rayon * MILIEU, 0, TAU);
    encre.lineWidth = largeur;
    encre.strokeStyle = or(opacite);
    encre.stroke();
  }
}

/** Une graduation tous les 1,5 degré, plus longue tous les 7,5 et marquée tous les 15. */
function tracerGraduations(encre) {
  for (let degre = 0; degre < 360; degre += 1.5) {
    const a = (degre * Math.PI) / 180;
    const forte = degre % 15 === 0;
    let debut = 0.95;
    if (degre % 7.5 === 0) debut = 0.942;
    if (forte) debut = 0.93;
    encre.beginPath();
    encre.moveTo(MILIEU + Math.cos(a) * debut * MILIEU, MILIEU + Math.sin(a) * debut * MILIEU);
    encre.lineTo(MILIEU + Math.cos(a) * 0.962 * MILIEU, MILIEU + Math.sin(a) * 0.962 * MILIEU);
    encre.lineWidth = forte ? 4 : 2;
    encre.strokeStyle = or(forte ? 0.95 : 0.55);
    encre.stroke();
  }
}

function ecrireLaDevise(encre, { racine, generations, evenements }, nombreDePersonnes) {
  const separateur = '  ✦  ';
  const { nomLong, naissance } = racine;
  const devise = [nomLong, naissance?.date?.texte, naissance?.ou?.ville]
    .filter(Boolean)
    .join(separateur)
    .toUpperCase();
  ecrireEnRond(encre, devise, { rayon: 0.834, angle: Math.PI / 2, corps: 82, espace: 1.1, gras: 600 });
  if (!evenements.length) return;
  const bilan = [
    `${nombreDePersonnes} PERSONNES`,
    `${generations} GÉNÉRATIONS`,
    `DEPUIS ${evenements[0].annee}`,
  ].join(separateur);
  ecrireEnRond(encre, bilan, { rayon: 0.834, angle: -Math.PI / 2, corps: 66, espace: 1.12, gras: 500 });
}

/** Les siècles de la famille, en chiffres romains, devant et derrière. */
function ecrireLesSiecles(encre, { P }) {
  const siecles = [...new Set([...P.values()].map(p => p.siecle))].sort((a, b) => a - b);
  for (const centre of [Math.PI / 2, -Math.PI / 2]) {
    siecles.forEach((siecle, i) => {
      const angle = centre + (i - (siecles.length - 1) / 2) * -0.44;
      const texte = ROMAINS[siecle] ?? String(siecle);
      ecrireEnRond(encre, texte, { rayon: 0.745, angle, corps: 58, espace: 1.05, gras: 600 });
    });
  }
}

/** Écrit lettre à lettre le long d'un cercle, le texte centré sur l'angle donné. */
function ecrireEnRond(encre, texte, { rayon, angle, corps, espace, gras }) {
  encre.font = `${gras} ${corps}px "Cormorant Garamond"`;
  encre.fillStyle = or(1);
  encre.textAlign = 'center';
  encre.textBaseline = 'middle';
  const r = rayon * MILIEU;
  const lettres = [...texte].map(lettre => ({ lettre, largeur: encre.measureText(lettre).width * espace }));
  const total = lettres.reduce((somme, { largeur }) => somme + largeur, 0);
  let a = angle + total / (2 * r);
  for (const { lettre, largeur } of lettres) {
    a -= largeur / 2 / r;
    encre.save();
    encre.translate(MILIEU + Math.cos(a) * r, MILIEU + Math.sin(a) * r);
    encre.rotate(a - Math.PI / 2);
    encre.fillText(lettre, 0, 0);
    encre.restore();
    a -= largeur / 2 / r;
  }
}

// --- Tertre : mousse, terre et herbe au pied du chêne

const TERTRE_SOMMET = `
  varying vec3 vPlace, vNormale;

  void main() {
    vPlace = position;
    vNormale = normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }
`;

const TERTRE_PIXEL = `
  ${GLSL_BRUIT}
  ${GLSL_SAISON}
  ${GLSL_LUMIERE}
  ${GLSL_LANTERNE}
  varying vec3 vPlace, vNormale;

  void main() {
    float larges = bruit(vPlace.xz * 3.1), moyens = bruit(vPlace.xz * 11.), fins = bruit(vPlace.xz * 46.);
    float saison = saisonEn(vPlace), hiver = hiverEn(saison);
    float automne = clamp(saison - 1., 0., 1.) * clamp(4. - saison, 0., 1.);

    vec3 terre = vec3(.060, .036, .020) * (.6 + .8 * fins);
    vec3 mousse = mix(vec3(.014, .034, .010), vec3(.055, .095, .022), moyens * .6 + fins * .5);
    mousse = mix(mousse, vec3(.11, .080, .026) * (.6 + .7 * fins), automne * .55);
    vec3 sol = mix(terre, mousse, smoothstep(.34, .66, larges * .65 + moyens * .35 + .06));
    float neige = smoothstep(.25, .6, hiver * 1.2 - (1. - larges) * .35);
    sol = mix(sol, vec3(.42, .50, .62) * (.8 + .3 * moyens), neige);

    vec3 n = normalize(vNormale + vec3(fins - .5, 0., bruit(vPlace.zx * 46.) - .5) * .8);
    float grain = (.55 + .9 * fins) * (1. - .72 * neige); // sous la lanterne, la neige eblouirait
    vec3 recue = lumiereDuCiel(n) * .75 + uLumiereFace * max(0., dot(n, uFace));
    recue += lanterne(vPlace.xz) * grain;
    gl_FragColor = vec4(sol * recue, 1.);
  }
`;

function creerTertre(uniformes) {
  return maillageLibre(
    formeDuTertre(),
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      side: THREE.DoubleSide,
      vertexShader: TERTRE_SOMMET,
      fragmentShader: TERTRE_PIXEL,
    }),
  );
}

/** Disque maillé en anneaux, soulevé par le relief du sol. */
function formeDuTertre() {
  const secteurs = 120;
  const anneaux = 26;
  const places = [];
  const normales = [];
  const index = [];
  for (let k = 0; k <= anneaux; k++) {
    for (let j = 0; j <= secteurs; j++) {
      const a = (j / secteurs) * TAU;
      const d = (RAYON_TERTRE * k) / anneaux;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      places.push(x, k === anneaux ? 0.1 : solTertre(x, z), z); // le bord s'enfonce sous le disque
      normales.push(...normaleDuSol(x, z).toArray());
      if (k && j) {
        const q = k * (secteurs + 1) + j;
        const dessous = q - secteurs - 1;
        index.push(dessous - 1, q, q - 1, dessous - 1, dessous, q);
      }
    }
  }
  const geometrie = new THREE.BufferGeometry();
  poserAttribut(geometrie, 'position', places, 3);
  poserAttribut(geometrie, 'normal', normales, 3);
  geometrie.setIndex(index);
  return geometrie;
}

/** Direction perpendiculaire au sol, déduite des hauteurs voisines. */
function normaleDuSol(x, z) {
  const e = 0.02;
  const enX = (solTertre(x - e, z) - solTertre(x + e, z)) / (2 * e);
  const enZ = (solTertre(x, z - e) - solTertre(x, z + e)) / (2 * e);
  return vec(enX, 1, enZ).normalize();
}

const HERBE_SOMMET = `
  ${GLSL_SAISON}
  attribute float aHauteur, aTeinte; // hauteur : 0 au pied du brin, 1 au bout
  uniform float uTemps;
  varying float vHauteur, vTeinte, vSaison;
  varying vec3 vPlace;

  void main() {
    vHauteur = aHauteur;
    vTeinte = aTeinte;
    vec3 p = position;
    vSaison = saisonEn(p);
    float rafale = distanceALaVague(p) * .5;
    p.xz += vec2(sin(uTemps * 1.3 + p.x * 3.), cos(uTemps * 1.1 + p.z * 3.)) * .016 * aHauteur;
    p.xz += uVent * aHauteur * .12 * exp(-rafale * rafale);
    vPlace = p;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
  }
`;

const HERBE_PIXEL = `
  ${GLSL_SAISON}
  ${GLSL_LUMIERE}
  ${GLSL_LANTERNE}
  varying float vHauteur, vTeinte, vSaison;
  varying vec3 vPlace;

  void main() {
    float hiver = hiverEn(vSaison), automne = clamp(vSaison - 1., 0., 1.) * clamp(4. - vSaison, 0., 1.);
    vec3 bout = mix(vec3(.045, .105, .025), vec3(.120, .165, .040), vTeinte);
    vec3 herbe = mix(vec3(.010, .026, .007), bout, vHauteur);
    herbe = mix(herbe, vec3(.22, .15, .045) * (.3 + .8 * vHauteur), automne * (.35 + .5 * vTeinte));
    herbe = mix(herbe, vec3(.34, .41, .52), hiver * vHauteur * .75);
    vec3 regard = normalize(cameraPosition - vPlace);
    float contre = max(0., -dot(regard, uSoleil));
    vec3 recue = lumiereDuCiel(vec3(0., 1., 0.)) + uLumiereFace * .5 + lanterne(vPlace.xz)
      + uLumiereSoleil * contre * contre * vHauteur * .35;
    gl_FragColor = vec4(herbe * recue, 1.);
  }
`;

/** Des brins d'herbe en touffes, un triangle chacun. */
function creerHerbe(uniformes) {
  const hasard = alea('herbe');
  const places = [];
  const hauteurs = [];
  const teintes = [];
  let touffe = null;
  for (let i = 0; i < BRINS_D_HERBE; i++) {
    if (i % BRINS_PAR_TOUFFE === 0) touffe = planterTouffe(i / BRINS_PAR_TOUFFE);
    const x = touffe.x + (hasard() - 0.5) * 0.16;
    const z = touffe.z + (hasard() - 0.5) * 0.16;
    const y = solTertre(x, z) - 0.01;
    const hauteur = 0.06 + 0.13 * hasard() * touffe.vigueur;
    const a = hasard() * TAU;
    const largeur = 0.007 + 0.006 * hasard();
    const dx = Math.cos(a) * largeur;
    const dz = Math.sin(a) * largeur;
    const boutX = x + (hasard() - 0.5) * 0.1;
    const boutZ = z + (hasard() - 0.5) * 0.1;
    places.push(x - dx, y, z - dz, x + dx, y, z + dz, boutX, y + hauteur, boutZ);
    hauteurs.push(0, 0, 1);
    const teinte = hasard();
    teintes.push(teinte, teinte, teinte);
  }

  const geometrie = new THREE.BufferGeometry();
  poserAttribut(geometrie, 'position', places, 3);
  poserAttribut(geometrie, 'aHauteur', hauteurs, 1);
  poserAttribut(geometrie, 'aTeinte', teintes, 1);
  return maillageLibre(
    geometrie,
    new THREE.ShaderMaterial({
      uniforms: uniformes,
      side: THREE.DoubleSide,
      vertexShader: HERBE_SOMMET,
      fragmentShader: HERBE_PIXEL,
    }),
  );
}

function planterTouffe(numero) {
  const hasard = alea('t' + numero);
  const a = hasard() * TAU;
  const d = 0.85 + (RAYON_TERTRE - 0.98) * Math.sqrt(hasard());
  return { x: Math.cos(a) * d, z: Math.sin(a) * d, vigueur: 0.6 + hasard() };
}
