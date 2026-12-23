// Le feuillage : des milliers de petits rameaux feuillus, une image répétée et courbée, groupés en bouquets
// autour des personnes. Le soleil passe au travers, et chaque bourgeon éclaire ses propres feuilles.
import * as THREE from 'three';
import { alea } from './scene.js';
import {
  FOURCHE,
  GLSL_LUMIERE,
  GLSL_PERSONNE,
  TAU,
  couleurDuBourgeon,
  estDUneBranche,
  maillageLibre,
  poserAttribut,
  poserAttributParExemplaire,
  solTertre,
  teinteDuBois,
  vec,
} from './chene-commun.js';
import { creerMotif } from './chene-motif.js';

// Quantités. Un rameau porte six à huit feuilles.
const RAMEAUX_PAR_PERSONNE = 36;
const RAMEAUX_MAXIMUM = 8000; // au-delà, chacun en reçoit moins
const PART_SOBRE = 0.62; // sur téléphone, part des rameaux construits ; ils sont plus grands
const COMPENSATION = 0.38; // moins nombreux, ils grandissent ; à 0.5, la surface à peindre resterait la même
const FEUILLES_EN_VOL = 60;
const FEUILLES_AU_SOL = 320;

// Bouquets : rayon, et part des rameaux d'une personne qu'ils reçoivent
const BOUQUET_DU_BOUT = { rayon: 0.6, part: 1.7 }; // au bout d'une lignée
const BOUQUET_DE_RAMEAU = { rayon: 0.44, part: 1 }; // autour d'un frère, d'un cousin…
const BOUQUET_DE_PASSAGE = { rayon: 0.4, part: 0.6 }; // le long d'une branche
const ECART_DES_BOUQUETS = 0.5; // le long d'une branche
const PART_D_UNE_POUSSE = 0.45; // une branche en attente porte moitié moins de feuilles
const EPAISSEUR_NUE = 0.17; // les grosses branches ne portent pas de feuilles
const FEUILLES_TEINTES = 0.15; // part des feuilles qui prennent la couleur de leur grande branche…
const REFLET = { teinte: 0.8, verte: 0.05 }; // … et force de cette couleur, sur elles et sur les autres
const APLATISSEMENT = 0.74; // un bouquet est plus large que haut

const TAILLE = [0.13, 0.225]; // demi-côté d'un rameau, au plus petit et au plus grand

// Sort d'une feuille, lu par le shader
const ACCROCHEE = 0;
const EN_VOL = 1;
const AU_SOL = 2;

const FEUILLE_SOMMET = `
  ${GLSL_PERSONNE}
  ${GLSL_LUMIERE}
  attribute vec4 iPlace;      // centre du bouquet, puis avancement sur la branche (0 = base, 1 = bout)
  attribute vec4 iPlacePlat;  // le meme a plat, puis tour de la feuille sur elle-meme
  attribute vec4 iEcart;      // de ce centre a la feuille, puis profondeur a plat
  attribute vec4 iRotation;
  attribute vec4 iInfo;       // personne, taille, hasard, sort (0 sur la branche, 1 en vol, 2 au sol)
  attribute vec4 iDehors;     // direction de l'air libre, puis ouverture (0 au coeur, 1 en lisiere)
  attribute vec4 iLueur;      // couleur du bourgeon voisin, puis proximite
  attribute vec4 iBranche;    // couleur de la grande branche, puis force de son reflet
  uniform float uTailleFeuilles;
  varying vec2 vImage;
  varying vec3 vTeinteA, vTeinteB, vRecue, vTraversante;
  varying float vProche;

  vec3 orienter(vec3 v, vec4 q) {
    return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v);
  }

  vec3 nuance(vec3 a, vec3 b, vec3 c, float t) {
    return t < .5 ? mix(a, b, t * 2.) : mix(b, c, t * 2. - 1.);
  }

  vec3 teinteDeSaison(float saison, float t) {
    float rose = t * t * t;
    vec3 printemps = nuance(vec3(.052, .190, .030), vec3(.120, .290, .044), vec3(.560, .260, .310), rose);
    vec3 ete = nuance(vec3(.016, .056, .026), vec3(.036, .105, .032), vec3(.105, .165, .036), t);
    vec3 automne = nuance(vec3(.30, .040, .012), vec3(.52, .150, .018), vec3(.62, .330, .035), t);
    vec3 hiver = vec3(.16, .080, .030) * (.6 + .8 * t);
    vec3 teinte = mix(printemps, ete, clamp(saison, 0., 1.));
    teinte = mix(teinte, automne, clamp(saison - 1., 0., 1.));
    teinte = mix(teinte, hiver, clamp(saison - 2., 0., 1.));
    return mix(teinte, printemps, clamp(saison - 3., 0., 1.));
  }

  void main() {
    vec4 etat = etatDe(iInfo.x);
    float hasard = iInfo.z, sort = iInfo.w;
    float autreHasard = fract(hasard * 7.31), eclat = clamp(etat.y, 0., 2.);
    vec3 p = etirer(mix(iPlace.xyz, iPlacePlat.xyz, uAplat)); // un bouquet garde sa forme, meme ramure etiree
    p += mix(iEcart.xyz, vec3(iEcart.xy * .72, iEcart.w), uAplat);
    float saison = saisonEn(p), hiver = hiverEn(saison);
    float taille = iInfo.y * uTailleFeuilles;
    float t = uTemps * (.5 + hasard * .5) + hasard * 40.;
    vec4 rotation = normalize(iRotation);
    float seule = 0.; // 1 pour une feuille detachee, dessinee seule et non en rameau

    if (sort > 1.5) { // au sol : un tapis en automne, presque rien le reste de l'annee
      float tapis = mix(.10, 1., smoothstep(1.3, 2., saison)) * (1. - .75 * hiver);
      taille *= step(autreHasard, tapis) * step(.01, etat.x);
      seule = 1.;
    } else if (sort > .5) { // en vol : elle tombe en boucle, sauf l'hiver, et contourne le tronc
      p.y = mod(p.y - uTemps * (.16 + .14 * hasard), 9.);
      p.xz += .5 * vec2(sin(uTemps * .5 + hasard * 30.), cos(uTemps * .42 + hasard * 20.));
      rotation = normalize(vec4(sin(t), sin(t * .7 + 1.), sin(t * .9 + 2.), cos(t * .6)) + 1e-3);
      taille *= smoothstep(.1, .8, p.y) * (1. - smoothstep(7.5, 9., p.y)) * smoothstep(.5, 1., etat.x);
      taille *= step(.9, length(p.xz)) * (1. - hiver);
      seule = 1.;
    } else { // sur la branche
      float chute = 1.88 + .85 * autreHasard, pousse = 3.15 + .6 * hasard; // moment de l'annee, pour elle
      float tenace = step(.96, fract(hasard * 13.7)); // quelques feuilles mortes passent l'hiver
      float presente = max(tenace, 1. - step(chute, saison)) + smoothstep(pousse, pousse + .25, saison);
      // celles que la vague emporte s'envolent avec elle au lieu de disparaitre
      float emportee = step(uSaison, chute) * step(chute, uSaisonSuivante) * (1. - tenace);
      float vol = emportee * max(0., -distanceALaVague(p)) * (.075 + .04 * hasard);
      float enVol = step(.001, vol);
      presente = mix(presente, 1. - smoothstep(.55, 1., vol), enVol);
      seule = enVol;
      p.xz += uVent * vol * 5.5;
      p.y += vol * (1.4 * sin(vol * 7. + hasard * 9.) - 3.2 * vol + 1.2 * autreHasard);
      vec4 culbute = vec4(sin(t * 3.), cos(t * 2.3), sin(t * 2.7), 0.);
      rotation = normalize(rotation + enVol * vol * 4. * culbute + 1e-4);

      float ouverture = smoothstep(.80 + .12 * iPlace.w, .90 + .10 * iPlace.w, etat.x);
      taille *= min(1., presente) * ouverture;
      // le feuillage s'efface devant ce qui est choisi
      taille *= mix(.58, 1., smoothstep(.12, .7, eclat)) * (1. - .3 * clamp(etat.z, 0., 1.));
      vec4 aPlat = vec4(0., 0., sin(iPlacePlat.w), cos(iPlacePlat.w));
      if (dot(aPlat, rotation) < 0.) aPlat = -aPlat; // par le plus court chemin
      rotation = normalize(mix(rotation, aPlat, uAplat * .85) + 1e-4);
      p += souffleDansLesBranches(p) * 1.3;
    }

    vec3 forme = position;
    float frisson = .16 * sin(t * 1.7 + position.x * 2.);
    forme.z += frisson * (position.y + 1.) * (1. - .6 * uAplat);
    vec3 monde = p + orienter(forme * mix(1., .55, seule), rotation) * taille;
    vec4 vue = viewMatrix * vec4(monde, 1.);
    vProche = smoothstep(.7, 1.9, -vue.z); // une feuille contre l'objectif s'efface
    gl_Position = taille < .001 ? vec4(0., 0., 2., 1.) : projectionMatrix * vue;

    // case de l'image : trois rameaux differents, puis la feuille seule
    float rang = seule > .5 ? 3. : floor(hasard * 2.999);
    vImage = (vec2(mod(rang, 2.), floor(rang / 2.)) + vec2(position.x, -position.y) * .5 + .5) * .5;

    // lumiere, calculee aux neuf sommets : bien assez pour une feuille
    vec3 regard = normalize(cameraPosition - monde);
    vec3 n = orienter(normalize(vec3(position.xy * .55, 1.)), rotation);
    n *= dot(n, regard) < 0. ? -1. : 1.;
    vec3 dehors = seule > .5 ? n : iDehors.xyz;
    float ouvert = seule > .5 ? 1. : iDehors.w;
    n = normalize(mix(n, dehors, .55) + 1e-4);
    float cote = smoothstep(-.45, .70, dot(dehors, uSoleil)) * mix(.05, 1., ouvert);
    float contre = max(0., -dot(regard, uSoleil));
    vRecue = lumiereDuCiel(n) * mix(.16, 1., ouvert)
      + uLumiereFace * max(0., dot(n, uFace)) * mix(.12, .8, ouvert)
      + uLumiereSoleil * max(0., dot(n, uSoleil)) * cote * .6;
    vTraversante = uLumiereSoleil * cote * (.04 + .95 * pow(contre, 6.))
      + lumiereDuCoeur(monde, n, .8) * .8
      + iLueur.rgb * iLueur.w * (.75 * min(eclat, 1.) + 1.4 * max(0., eclat - 1.));

    float presence = mix(.34, 1., min(eclat, 1.));
    float ton = .5 * fract(iInfo.x * .618) + .5 * hasard; // un bouquet a son ton, une feuille aussi
    vTeinteA = teinteDeSaison(saison, clamp(ton - .22, 0., 1.));
    vTeinteB = teinteDeSaison(saison, clamp(ton + .28, 0., 1.));
    vec3 reflet = iBranche.rgb * (.10 + .12 * ton);
    vTeinteA = mix(vTeinteA, reflet, iBranche.w) * presence;
    vTeinteB = mix(vTeinteB, reflet * 1.5, iBranche.w) * presence;
    float neige = hiver * smoothstep(.25, .8, n.y) * .7;
    vTeinteA = mix(vTeinteA, vec3(.5, .6, .72) * presence, neige);
    vTeinteB = mix(vTeinteB, vec3(.5, .6, .72) * presence, neige);
  }
`;

const FEUILLE_PIXEL = `
  uniform sampler2D uMotif; // rouge : relief et nervures ; vert : ton de la feuille ; bleu : transparence
  uniform float uOpaque; // opacite en dessous de laquelle un point n'est pas dessine
  varying vec2 vImage;
  varying vec3 vTeinteA, vTeinteB, vRecue, vTraversante;
  varying float vProche;

  void main() {
    vec4 motif = texture2D(uMotif, vImage);
    // contour net a toute distance : l'image reduite par l'eloignement perdrait ses pointes
    vec2 etendue = vec2(length(dFdx(vImage)), length(dFdy(vImage)));
    etendue *= float(textureSize(uMotif, 0).x); // en points de l'image
    float opacite = motif.a * (1. + .22 * max(0., log2(max(1., max(etendue.x, etendue.y)))));
    opacite = clamp((opacite - .5) / max(fwidth(opacite), 1e-3) + .5, 0., 1.) * vProche;
    if (opacite < uOpaque) discard;

    vec3 teinte = mix(vTeinteA, vTeinteB, motif.g);
    float verte = clamp((teinte.g - teinte.r) * 9., 0., 1.);
    vec3 doree = teinte * 1.25 + vec3(.72, .40, 0.) * teinte.g * verte; // la lumiere qui traverse jaunit
    vec3 couleur = teinte * vRecue * (.35 + 1.1 * motif.r)
      + doree * vTraversante * (.30 + .95 * motif.r) * motif.b;
    gl_FragColor = vec4(couleur, opacite);
  }
`;

/**
 * `branches` vient de creerBois. `sobre` : moins de rameaux et une image plus petite (téléphones).
 * Rend le maillage et de quoi réduire le nombre de feuilles à la volée.
 */
export function creerFeuilles(famille, gens, branches, uniformes, sobre) {
  const hasard = alea('feuilles');
  const feuilles = [];
  const partConstruite = sobre ? PART_SOBRE : 1;
  const densite = partConstruite * Math.min(RAMEAUX_PAR_PERSONNE, RAMEAUX_MAXIMUM / Math.max(1, gens.length));
  for (const p of gens) {
    if (!p.support) continue;
    for (const bouquet of bouquetsDe(p, branches.get(p), famille.racine)) {
      garnir(feuilles, bouquet, densite, hasard);
    }
  }
  ouvrirAuJour(feuilles);
  laisserVoler(feuilles, famille.racine, hasard);
  joncherLeSol(feuilles, famille.racine, hasard);
  melanger(feuilles, hasard); // en n'en dessinant que le début, on éclaircit partout à la fois

  const geometrie = formeDuRameau();
  poserLesFeuilles(geometrie, feuilles);

  const taille = { value: 1 };
  const maillage = maillageLibre(geometrie, creerMatiere(uniformes, taille, sobre));
  maillage.onBeforeRender = adapterLesBords;
  const alleger = partVoulue => {
    const part = Math.min(partVoulue, partConstruite);
    geometrie.instanceCount = Math.round((feuilles.length * part) / partConstruite);
    taille.value = Math.pow(part, -COMPENSATION);
  };
  alleger(1);
  return { maillage, alleger };
}

/** Range les feuilles dans la géométrie, quatre valeurs à la fois. */
function poserLesFeuilles(geometrie, feuilles) {
  const poser = (nom, quatreValeurs) => {
    const tableau = new Float32Array(feuilles.length * 4);
    feuilles.forEach((feuille, i) => tableau.set(quatreValeurs(feuille), i * 4));
    poserAttributParExemplaire(geometrie, nom, tableau, 4);
  };
  poser('iPlace', f => [f.place.x, f.place.y, f.place.z, f.avancement]);
  poser('iPlacePlat', f => [f.placePlat.x, f.placePlat.y, f.placePlat.z, f.tour]);
  poser('iEcart', f => [f.ecart.x, f.ecart.y, f.ecart.z, f.fond]);
  poser('iRotation', f => f.rotation.toArray());
  poser('iInfo', f => [f.personne, f.taille, f.hasard, f.sort]);
  poser('iDehors', f => [f.dehors.x, f.dehors.y, f.dehors.z, f.ouverture]);
  poser('iLueur', f => [f.lueur.r, f.lueur.g, f.lueur.b, f.proximite]);
  poser('iBranche', f => [f.branche.r, f.branche.g, f.branche.b, f.reflet]);
}

function creerMatiere(uniformes, taille, sobre) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...uniformes,
      uMotif: { value: creerMotif(sobre) },
      uTailleFeuilles: taille,
      uOpaque: { value: 0.5 },
    },
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    vertexShader: FEUILLE_SOMMET,
    fragmentShader: FEUILLE_PIXEL,
  });
}

/** Avec l'anticrénelage, la carte graphique adoucit le bord des feuilles ; sans lui, on tranche net. */
function adapterLesBords(rendu, scene, camera, geometrie, matiere) {
  const lisse = (rendu.getRenderTarget()?.samples ?? 0) > 0;
  matiere.uniforms.uOpaque.value = lisse ? 0.02 : 0.5;
}

// --- Bouquets

/** Où poussent les feuilles d'une personne : autour d'elle, et le long de sa branche si elle est longue. */
function bouquetsDe(p, { points, pointsPlat }, racine) {
  if (p.ancetre && p.epaisseur > EPAISSEUR_NUE) return [];
  const teinte = couleurDuBourgeon(p);
  const branche = teinteDuBois(p);
  const reflet = estDUneBranche(p) ? 1 : 0;
  const creer = (i, modele) => ({
    p,
    teinte,
    branche,
    reflet,
    centre: points[i].clone().add(vec(0, 0.1, 0)),
    centrePlat: pointsPlat[i],
    avancement: i / (points.length - 1),
    rayon: modele.rayon,
    part: modele.part * (p.attente ? PART_D_UNE_POUSSE : 1),
  });
  const dernier = points.length - 1;
  const auBout = p.portes.length ? BOUQUET_DE_PASSAGE : BOUQUET_DU_BOUT;
  const bouquets = [creer(dernier, p.ancetre ? auBout : BOUQUET_DE_RAMEAU)];
  if (!p.ancetre) return bouquets;

  let distance = 0;
  const depart = p.support === racine.id ? 1.6 : 0.35; // rien contre le tronc
  let parcouru = 0;
  for (let i = 1; i < dernier; i++) {
    const pas = points[i].distanceTo(points[i - 1]);
    distance += pas;
    parcouru += pas;
    if (distance < ECART_DES_BOUQUETS || parcouru < depart) continue;
    if (points[i].distanceTo(points[dernier]) < 0.3) break;
    distance = 0;
    bouquets.push(creer(i, BOUQUET_DE_PASSAGE));
  }
  return bouquets;
}

/** Dispose des rameaux feuillus à la surface d'un bouquet, plus nombreux dessus que dessous. */
function garnir(feuilles, bouquet, densite, hasard) {
  const { p, teinte, branche, reflet, centre, centrePlat, rayon, part, avancement } = bouquet;
  const nombre = Math.round(densite * part);
  for (let i = 0; i < nombre; i++) {
    const sens = directionAuHasard(hasard);
    sens.y = sens.y * 0.9 + 0.12;
    // des creux et des bosses, pour ne pas faire une boule
    const bosse = 0.5 + 0.5 * Math.sin(sens.x * 5 + p.index) * Math.cos(sens.z * 5 - p.index);
    const distance = rayon * (0.25 + 0.55 * bosse + 0.45 * hasard());
    const ecart = sens.clone().multiplyScalar(distance);
    ecart.y *= APLATISSEMENT;
    const face = sens.clone().addScaledVector(directionAuHasard(hasard), 0.55);
    face.y += 0.3;
    face.normalize();
    const tour = hasard() * TAU;
    feuilles.push({
      place: centre,
      placePlat: centrePlat,
      ecart,
      fond: -0.1 - 0.16 * hasard(),
      personne: p.index,
      taille: THREE.MathUtils.lerp(...TAILLE, hasard()),
      hasard: hasard(),
      sort: ACCROCHEE,
      avancement,
      tour: tour / 2,
      rotation: tourner(face, tour),
      bouquet: sens,
      dehors: vec(),
      ouverture: 1,
      lueur: teinte,
      branche,
      reflet: reflet * (hasard() < FEUILLES_TEINTES ? REFLET.teinte : REFLET.verte),
      proximite: 1 / (1 + Math.pow(centre.clone().add(ecart).distanceTo(p.pos) / 0.3, 2)),
    });
  }
}

function directionAuHasard(hasard) {
  const y = hasard() * 2 - 1;
  const a = hasard() * TAU;
  const large = Math.sqrt(1 - y * y);
  return vec(Math.cos(a) * large, y, Math.sin(a) * large);
}

/** Tourne une feuille, dessinée face à z, vers une direction, puis sur elle-même. */
function tourner(face, tour) {
  const versFace = new THREE.Quaternion().setFromUnitVectors(vec(0, 0, 1), face);
  return versFace.multiply(new THREE.Quaternion().setFromAxisAngle(vec(0, 0, 1), tour));
}

/**
 * Calcule pour chaque feuille la direction de l'air libre, et si elle est en lisière ou enfouie : on compte
 * les feuilles rencontrées en avançant vers l'extérieur. C'est ce qui donne ses masses au feuillage.
 */
function ouvrirAuJour(feuilles) {
  const pas = 0.42;
  const cases = new Map();
  const rang = x => Math.floor(x / pas) + 500; // toujours positif : l'arbre tient dans mille cases
  const cleDe = ({ x, y, z }) => (rang(x) * 1000 + rang(y)) * 1000 + rang(z);
  const lieux = feuilles.map(({ place, ecart }) => place.clone().add(ecart));
  for (const lieu of lieux) cases.set(cleDe(lieu), (cases.get(cleDe(lieu)) ?? 0) + 1);
  for (const [i, feuille] of feuilles.entries()) {
    const { bouquet, dehors } = feuille;
    const sonde = lieux[i];
    dehors.set(sonde.x * 0.75, (sonde.y - FOURCHE - 1.6) * 1.1, sonde.z).normalize();
    dehors.multiplyScalar(0.5).addScaledVector(bouquet, 0.5).normalize();
    let rencontrees = 0;
    for (let k = 0; k < 5; k++) {
      sonde.addScaledVector(dehors, pas);
      sonde.y += pas * 0.25;
      rencontrees += cases.get(cleDe(sonde)) ?? 0;
    }
    feuille.ouverture = Math.exp(-rencontrees * 0.055);
  }
}

// --- Feuilles détachées

function detachee(racine, hasard, reste) {
  return {
    personne: racine.index,
    taille: 0.15 + 0.08 * hasard(),
    hasard: hasard(),
    ecart: vec(),
    fond: 0,
    avancement: 0,
    tour: 0,
    dehors: vec(0, 1, 0),
    ouverture: 1,
    lueur: new THREE.Color(0),
    proximite: 0,
    branche: new THREE.Color(0),
    reflet: 0,
    ...reste,
  };
}

function laisserVoler(feuilles, racine, hasard) {
  for (let i = 0; i < FEUILLES_EN_VOL; i++) {
    const a = hasard() * TAU;
    const d = 1.5 + 6 * Math.sqrt(hasard());
    const place = vec(Math.cos(a) * d, 9 * hasard(), Math.sin(a) * d);
    const placePlat = vec(place.x, place.y, place.z * 0.3);
    const rotation = new THREE.Quaternion();
    feuilles.push(detachee(racine, hasard, { place, placePlat, rotation, sort: EN_VOL }));
  }
}

function joncherLeSol(feuilles, racine, hasard) {
  for (let i = 0; i < FEUILLES_AU_SOL; i++) {
    const a = hasard() * TAU;
    const d = 0.9 + 2.75 * Math.pow(hasard(), 0.7);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const place = vec(x, solTertre(x, z) + 0.025, z);
    const face = vec(hasard() - 0.5, 1.6, hasard() - 0.5).normalize();
    const rotation = tourner(face, hasard() * TAU);
    feuilles.push(detachee(racine, hasard, { place, placePlat: place, rotation, sort: AU_SOL }));
  }
}

function melanger(liste, hasard) {
  for (let i = liste.length - 1; i > 0; i--) {
    const j = Math.floor(hasard() * (i + 1));
    [liste[i], liste[j]] = [liste[j], liste[i]];
  }
}

/** Carré de neuf sommets, bombé et retombant sur les bords. */
function formeDuRameau() {
  const sommets = [];
  const index = [];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const x = i - 1;
      const y = j - 1;
      sommets.push(x, y, -0.3 * x * x - 0.22 * (y + 0.3) * (y + 0.3));
      if (i < 2 && j < 2) {
        const q = j * 3 + i;
        index.push(q, q + 1, q + 3, q + 1, q + 4, q + 3);
      }
    }
  }
  const geometrie = new THREE.InstancedBufferGeometry();
  poserAttribut(geometrie, 'position', sommets, 3);
  geometrie.setIndex(index);
  return geometrie;
}
