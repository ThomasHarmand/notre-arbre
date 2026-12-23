// La forme du bois : tracé des branches, tronc en lanterne, racines. Les tubes qui l'habillent sont dans
// chene-tubes.js, la matière dans chene-ecorce.js.
import * as THREE from 'three';
import { alea, borne, doux } from './scene.js';
import { COEUR, FOURCHE, TAU, maillageLibre, solTertre, teinteDuBois, vec } from './chene-commun.js';
import { creerEcorce } from './chene-ecorce.js';
import { ajouterTube, assembler, creerTampons, reperesLeLong } from './chene-tubes.js';

// Profils des tubes. cotes : finesse du contour, un multiple pair de sillons ; sillons : nombre de
// cannelures ; relief : leur profondeur ; torsion : leur vrille le long du bois.
const AME_DU_FAISCEAU = { cotes: 8, sillons: 4, relief: 0, torsion: 2.2 };
const BRIN_DU_FAISCEAU = { cotes: 12, sillons: 3, relief: 0.09, torsion: 1.2 };
const BRANCHE = { cotes: 16, sillons: 4, relief: 0.1, torsion: 2.2 };
const BRANCHE_FINE = { cotes: 8, sillons: 4, relief: 0.06, torsion: 2.2 };
const BRINDILLE = { cotes: 6, sillons: 3, relief: 0, torsion: 2.2 };
const BRIN_DU_TRONC = { cotes: 24, sillons: 3, relief: 0.13, torsion: 1.4 };
const RADICELLE = { cotes: 6, sillons: 3, relief: 0, torsion: 2.2 };

// Distance entre deux anneaux d'un tube : plus une branche est grosse, moins il en faut
const PAS_DES_ANNEAUX = { mini: 0.08, maxi: 0.1, parEpaisseur: 0.75 };

// Épaisseurs à partir desquelles une branche change d'allure
const EPAISSEUR_FAISCEAU = 0.105; // au-delà : plusieurs brins torsadés
const EPAISSEUR_BRANCHE = 0.08; // au-delà : cannelures marquées
const EPAISSEUR_TIGE = 0.2; // au-delà : elle prolonge le tronc au lieu d'en partir de côté

const BRINS_DU_TRONC = 9; // à reporter dans chene-plateau.js, où ils projettent leur ombre
const ANNEAUX_DU_TRONC = 120;
const PAS_DU_TRONC = 0.055; // distance entre deux points du tracé d'un brin au-dessus de la fourche
const FIN_DES_BRINS = [0.8, 1]; // où un brin du tronc s'éteint sur la branche qu'il prolonge, en part
const BAS_DU_TRONC = 0.4; // hauteur où les racines deviennent tronc
const EVASEMENT = 0.42; // de combien le pied du tronc s'élargit
const APLATI = 0.45; // dans la vue à plat, le tronc garde cette part de sa profondeur
const COL_DU_TRONC = 0.2; // distance des brins à l'axe, à la fourche
const SURFACE_D_UNE_TIGE = 1.05; // où ils courent ensuite sur la branche qu'ils prolongent, en rayons
const PAS_DE_L_AXE = 0.07; // distance entre deux points pris le long de l'axe du tronc…
const POINTS_DE_L_AXE = 19; // … et leur nombre : une branche ne plonge pas plus bas dans le tronc

// Élan d'une branche au départ et à l'arrivée, en part de sa longueur. Un parent de la racine en a moins : au
// creux d'un S trop serré, les brins du tronc qui l'enlacent feraient un pli.
const LANCEE = 0.95;
const LANCEE_D_UNE_TIGE = 0.55;

const lerp = THREE.MathUtils.lerp;

/**
 * Construit le bois en un seul maillage. `tronc` : numéro d'état réservé au tronc et aux racines.
 * `sobre` : seulement la version légère, quatre fois plus vite construite (téléphones).
 * Rend aussi le tracé des branches, où pousseront les feuilles.
 */
export function creerBois(famille, tronc, uniformes, sobre) {
  const reseau = tracerBranches(famille.racine);
  const tampons = creerTampons(sobre);
  for (const branche of reseau.branches.values()) habillerBranche(tampons, branche, reseau);
  const tiges = famille.racine.portes.filter(p => p.ancetre).map(p => reseau.branches.get(p));
  dresserTronc(tampons, famille.racine, tronc, tiges);

  const maillage = maillageLibre(assembler(tampons), creerEcorce(uniformes));
  const fin = tampons.index.nombre;
  const alleger = leger => {
    if (sobre) return; // il l'est déjà
    if (leger) maillage.geometry.setDrawRange(fin, tampons.indexLeger.nombre);
    else maillage.geometry.setDrawRange(0, fin);
  };
  alleger(false);
  return { maillage, branches: reseau.branches, alleger };
}

/** Avancement régulier de 0 à 1 pour un tracé de n points. */
function regulier(n) {
  return Array.from({ length: n }, (_, i) => i / (n - 1));
}

function longueurDe(points) {
  return points.reduce((somme, point, i) => somme + (i ? point.distanceTo(points[i - 1]) : 0), 0);
}

// --- Branches

/**
 * Trace la branche de chaque personne, de son support jusqu'à elle, et mesure sa distance de bois (longueur).
 * branches : par personne ; suites : pour chaque support, la plus grosse branche qui en part.
 */
function tracerBranches(racine) {
  const branches = new Map();
  const suites = new Map();
  const suivre = support => {
    for (const p of support.portes) {
      const branche = tracerBranche(p, support, branches.get(support)); // sans mère : elle part du tronc
      p.longueur = support.longueur + longueurDe(branche.points);
      branches.set(p, branche);
      if (!suites.has(support) || p.epaisseur > suites.get(support).p.epaisseur) suites.set(support, branche);
      suivre(p);
    }
  };
  suivre(racine);
  return { branches, suites, racine };
}

function tracerBranche(p, support, mere) {
  const duTronc = !mere;
  const { depart, departPlat, direction, directionPlat } = naissanceDe(p, support, mere);
  const hasard = alea(p.id + 'b');
  const { mini, maxi, parEpaisseur } = PAS_DES_ANNEAUX;
  const pas = borne(p.epaisseur * parEpaisseur, mini, maxi);
  const nombre = Math.max(p.ancetre ? 12 : 7, Math.round(depart.distanceTo(p.pos) / pas));
  const vers = p.pos.clone().sub(depart).normalize();
  const versPlat = p.plat.clone().sub(departPlat).normalize();
  const tige = duTronc && p.epaisseur > EPAISSEUR_TIGE;
  const sens = p.elan ?? sensAuDepart(p, direction, vers, tige);
  const sensPlat = p.elan ?? (p.ancetre ? inflechir(directionPlat, versPlat, p.epaisseur) : versPlat);

  // plus une branche est grosse, moins elle ondule
  const souplesse = tige ? 0 : borne(1 - (p.epaisseur - 0.05) * 3.4, 0.1, 1);
  const allure = { nombre, hasard, lancee: tige ? LANCEE_D_UNE_TIGE : LANCEE };
  const onde = p.ancetre ? 0.12 * souplesse : 0.05;
  const points = courber(depart, p.pos, sens, p.direction, { ...allure, onde });
  const ondePlat = 0.03 * souplesse;
  const pointsPlat = courber(departPlat, p.plat, sensPlat, p.directionPlat, { ...allure, onde: ondePlat });
  return { p, support, points, pointsPlat, rayons: rayonsDe(p, support, duTronc, nombre) };
}

/**
 * D'où part une branche : de la fourche du tronc, du bout de celle qui la porte, ou, pour le frère ou la sœur
 * d'un ancêtre, du bas de la branche de leur parent, tout près de l'ancêtre.
 */
function naissanceDe(p, support, mere) {
  if (!mere) {
    const fourche = vec(0, FOURCHE, 0);
    return { ...support, depart: fourche, departPlat: fourche };
  }
  if (p.depart === 1) return { ...support, depart: support.pos, departPlat: support.plat };
  const i = Math.max(1, Math.round(p.depart * (mere.points.length - 1)));
  const { points, pointsPlat } = mere;
  return {
    depart: points[i],
    departPlat: pointsPlat[i],
    direction: points[i]
      .clone()
      .sub(points[i - 1])
      .normalize(),
    directionPlat: pointsPlat[i]
      .clone()
      .sub(pointsPlat[i - 1])
      .normalize(),
  };
}

function sensAuDepart(p, direction, vers, tige) {
  if (tige) return direction; // dans l'axe du tronc
  if (p.ancetre) return inflechir(direction, vers, p.epaisseur);
  return direction.clone().multiplyScalar(0.35).add(vers.clone().multiplyScalar(0.65)).normalize();
}

/** Une branche fine qui part de travers s'infléchit d'emblée vers son but : pas de coude. */
function inflechir(direction, vers, epaisseur) {
  const part = borne(0.62 - 0.62 * direction.dot(vers), 0, 0.72) * (epaisseur > 0.2 ? 0.5 : 1);
  return direction.clone().lerp(vers, part).normalize();
}

/** Rayon du bois en chaque point : renflé à la naissance d'une branche, resserré au sortir du tronc. */
function rayonsDe(p, support, duTronc, nombre) {
  const depart = Math.min(p.epaisseur * 1.16, duTronc ? 0.42 : support.epaisseur);
  const arrivee = p.epaisseur * (p.portes.length ? 0.92 : 0.45);
  return regulier(nombre).map(t => {
    const rayon = lerp(depart, arrivee, Math.pow(t, 0.8));
    if (duTronc) return rayon * lerp(p.epaisseur > EPAISSEUR_TIGE ? 0.5 : 1, 1, doux(t / 0.95));
    return p.ancetre ? rayon * (1 + 0.16 * Math.exp(-t * 7)) : rayon;
  });
}

/** Courbe souple de a à b, de directions données aux deux bouts, avec une légère ondulation (onde). */
function courber(a, b, sensA, sensB, { nombre, onde, lancee, hasard }) {
  const longueur = a.distanceTo(b);
  const u = vec(0, 1, 0).cross(b.clone().sub(a)).normalize();
  if (!u.lengthSq()) u.set(1, 0, 0);
  const w = b.clone().sub(a).normalize().cross(u);
  const frequence1 = 0.7 + hasard() * 0.8;
  const frequence2 = 0.6 + hasard() * 1.0;
  const phase1 = hasard() * TAU;
  const phase2 = hasard() * TAU;
  return regulier(nombre).map(t => {
    const t2 = t * t;
    const t3 = t2 * t;
    const ecart = Math.sin(Math.PI * t) * onde * Math.pow(longueur, 0.75);
    return vec() // courbe d'Hermite, puis l'ondulation
      .addScaledVector(a, 2 * t3 - 3 * t2 + 1)
      .addScaledVector(sensA, (t3 - 2 * t2 + t) * longueur * lancee)
      .addScaledVector(b, -2 * t3 + 3 * t2)
      .addScaledVector(sensB, (t3 - t2) * longueur * lancee)
      .addScaledVector(u, ecart * Math.sin(frequence1 * t * TAU + phase1))
      .addScaledVector(w, ecart * Math.sin(frequence2 * t * TAU + phase2));
  });
}

/**
 * Habille une branche de bois. Elle commence à l'intérieur de sa mère et se prolonge, en s'affinant,
 * dans la plus grosse des suivantes : aucune fibre n'a l'air coupée.
 */
function habillerBranche(tampons, branche, reseau) {
  const { p, support, points, pointsPlat, rayons } = branche;
  const avant = racinesDansLaMere(branche, reseau);
  const apres = pointesDansLaSuivante(branche, reseau);
  const longueurAvant = avant.length ? avant[0].distance : 0;
  const longueurApres = apres.length ? apres.at(-1).distance : 1;
  const affiner = (rayon, fin, part) => rayon * lerp(1, fin, Math.pow(part, 1.25));
  const boutLibre = !p.portes.length;
  const trace = {
    points: [...avant.map(x => x.point), ...points, ...apres.map(x => x.point)],
    pointsPlat: [...avant.map(x => x.pointPlat), ...pointsPlat, ...apres.map(x => x.pointPlat)],
    rayons: [
      ...avant.map(x => affiner(rayons[0], 0.56, x.distance / longueurAvant)),
      ...rayons,
      ...apres.map(x => affiner(rayons.at(-1), 0.4, x.distance / longueurApres)),
    ],
    avancements: [...avant.map(() => 0), ...regulier(points.length), ...apres.map(() => 1)],
  };
  const teinte = {
    personne: p.index,
    couleur: teinteDuBois(p),
    couleurBase: teinteDuBois(support),
    distance: support.longueur - longueurAvant,
  };
  if (boutLibre) trace.rayons[trace.rayons.length - 1] *= 0.1; // le bout se ferme en pointe
  if (p.ancetre && p.epaisseur > EPAISSEUR_FAISCEAU) ajouterFaisceau(tampons, trace, teinte, p);
  else ajouterTube(tampons, trace, teinte, profilDe(p));
}

function profilDe(p) {
  if (p.epaisseur > EPAISSEUR_BRANCHE) return BRANCHE;
  return p.ancetre ? BRANCHE_FINE : BRINDILLE;
}

/** Points à ajouter avant une branche, pris dans sa mère ou dans l'axe du tronc. */
function racinesDansLaMere({ p, support, rayons }, { branches, racine }) {
  if (!p.ancetre) return [];
  if (support === racine) return axeDuTronc(0, Infinity).reverse();

  const longueur = Math.max(0.12, rayons[0] * 4.2);
  const ajouts = [];
  let distance = 0;
  let mere = branches.get(support);
  let precedent = mere.points.at(-1);
  while (distance < longueur) {
    for (let i = mere.points.length - 2; i >= 0 && distance < longueur; i--) {
      const point = mere.points[i];
      distance += point.distanceTo(precedent);
      precedent = point;
      if (i > 0) ajouts.push({ point, pointPlat: mere.pointsPlat[i], distance });
    }
    if (mere.support === racine) {
      ajouts.push(...axeDuTronc(distance, longueur));
      break;
    }
    mere = branches.get(mere.support);
  }
  return ajouts.reverse();
}

/** Points à ajouter après une branche, pris dans la plus grosse de celles qui la prolongent. */
function pointesDansLaSuivante({ p, rayons }, { suites }) {
  if (!p.ancetre) return [];
  const longueur = Math.max(0.1, rayons.at(-1) * 3.8);
  const ajouts = [];
  let distance = 0;
  let suite = suites.get(p);
  while (suite && distance < longueur) {
    for (let i = 1; i < suite.points.length && distance < longueur; i++) {
      const point = suite.points[i];
      distance += point.distanceTo(suite.points[i - 1]);
      if (i < suite.points.length - 1) ajouts.push({ point, pointPlat: suite.pointsPlat[i], distance });
    }
    suite = suites.get(suite.p);
  }
  return ajouts;
}

/** Points de l'axe du tronc, en descendant depuis la fourche jusqu'à la longueur voulue. */
function axeDuTronc(distanceDepart, longueur) {
  const ajouts = [];
  let distance = distanceDepart;
  let profondeur = 0;
  while (distance < longueur && ajouts.length < POINTS_DE_L_AXE) {
    distance += PAS_DE_L_AXE;
    profondeur += PAS_DE_L_AXE;
    const point = vec(0, FOURCHE - profondeur, 0);
    ajouts.push({ point, pointPlat: point, distance });
  }
  return ajouts;
}

/** Branche maîtresse : un faisceau de brins torsadés, dans la continuité du tronc. */
function ajouterFaisceau(tampons, trace, teinte, p) {
  const { points, pointsPlat, rayons, avancements } = trace;
  ajouterTube(tampons, { ...trace, rayons: rayons.map(r => r * 0.8) }, teinte, AME_DU_FAISCEAU);

  const nombre = nombreDeBrins(p.epaisseur);
  const pas = borne(0.42 / p.epaisseur, 1.1, 2.9);
  const parcours = [0];
  for (let i = 1; i < points.length; i++) {
    parcours.push(parcours[i - 1] + points[i].distanceTo(points[i - 1]));
  }
  const reperes = reperesLeLong(points);
  const reperesPlat = reperesLeLong(pointsPlat);
  const hasard = alea(p.id + 'f');
  for (let b = 0; b < nombre; b++) {
    const angle = (b / nombre) * TAU + (hasard() - 0.5) * 0.35;
    const grosseur = 0.46 + 0.12 * hasard();
    const onde = hasard() * TAU;
    const enrouler = (axe, autour) =>
      axe.map((o, i) => {
        const a = angle + pas * parcours[i];
        const d = rayons[i] * (0.64 + 0.06 * Math.sin(parcours[i] * 1.9 + onde));
        const { u, w } = autour[i];
        return o
          .clone()
          .addScaledVector(u, Math.cos(a) * d)
          .addScaledVector(w, Math.sin(a) * d);
      });
    const brin = {
      points: enrouler(points, reperes),
      pointsPlat: enrouler(pointsPlat, reperesPlat),
      rayons: rayons.map(r => r * grosseur),
      avancements,
    };
    ajouterTube(tampons, brin, teinte, BRIN_DU_FAISCEAU);
  }
}

function nombreDeBrins(epaisseur) {
  if (epaisseur > 0.28) return 8;
  return epaisseur > 0.17 ? 6 : 5;
}

// --- Tronc et racines

/** Des brins torsadés s'ouvrent en lanterne autour de la racine de l'arbre, puis plongent dans le sol. */
function dresserTronc(tampons, racine, tronc, tiges) {
  const hasard = alea('tronc');
  const couleur = teinteDuBois(racine);
  const teinte = { personne: tronc, couleur, couleurBase: couleur };
  const axes = new Map(tiges.map(tige => [tige, axeDeLaTige(tige)]));
  for (let b = 0; b < BRINS_DU_TRONC; b++) {
    const brin = {
      angle: (b / BRINS_DU_TRONC) * TAU + (hasard() - 0.5) * 0.16,
      etalement: 2.0 + hasard() * 1.25,
      onde: hasard() * TAU,
      fourche: 0.5 + hasard() * 0.6,
      fin: lerp(...FIN_DES_BRINS, hasard()),
      points: [],
      rayons: [],
    };
    ramperAuSol(brin);
    monterEnLanterne(brin);
    if (tiges.length) enlacerLaTige(brin, axes.get(tigePour(brin, tiges)));
    else fermerAuSommet(brin);
    const trace = lisser(brin);
    const fourche = trace.points.findIndex(({ y }) => y >= FOURCHE);
    const distance = -longueurDe(trace.points.slice(0, fourche + 1)); // zéro à la fourche
    ajouterTube(tampons, trace, { ...teinte, distance }, BRIN_DU_TRONC);
    for (const cote of [-1, 1]) {
      ajouterTube(tampons, ramifier(brin, cote, hasard), { ...teinte, distance }, RADICELLE);
    }
  }
}

/** Du bout de la racine jusqu'au pied du tronc, au ras du tertre. */
function ramperAuSol({ angle, etalement, onde, points, rayons }) {
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const d = lerp(etalement, 0.66 + EVASEMENT, Math.pow(t, 0.8));
    const a = angle - 0.55 + Math.sin(t * 5 + onde) * 0.13 * (1 - t);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const y = solTertre(x, z) + 0.018 + 0.07 * t + 0.012 * Math.sin(t * 9 + onde) - 0.05 * Math.pow(1 - t, 4);
    points.push(vec(x, y, z));
    rayons.push(0.026 + 0.15 * Math.pow(t, 0.85));
  }
}

/** Du pied à la fourche, en s'écartant à la hauteur du cœur. */
function monterEnLanterne({ angle, points, rayons }) {
  for (let i = 1; i <= 52; i++) {
    const t = i / 52;
    const y = lerp(BAS_DU_TRONC, FOURCHE, t);
    const a = angle - 0.55 + 2.15 * t;
    const ventre = 0.4 * Math.exp(-Math.pow((y - COEUR) / 0.56, 2));
    const pied = EVASEMENT * Math.exp(-(y - BAS_DU_TRONC) / 0.2); // pas de coude avec la racine
    const d = lerp(0.66, COL_DU_TRONC, doux(t * 1.05)) + ventre + pied;
    points.push(vec(Math.cos(a) * d, y, Math.sin(a) * d));
    rayons.push(0.178 - 0.045 * Math.exp(-Math.pow((y - COEUR) / 0.5, 2)) + 0.025 * t);
  }
}

/** Le tronc s'ouvre en deux : chaque brin suit celui des parents dont il est le plus proche à la fourche. */
function tigePour({ angle }, tiges) {
  const x = Math.cos(angle + 1.6);
  const versElle = tige => tige.points.at(-1).x * x;
  return tiges.reduce((choisie, tige) => (versElle(tige) > versElle(choisie) ? tige : choisie));
}

/**
 * Au-dessus de la fourche, l'axe d'une tige de pas en pas : le point, deux directions perpendiculaires, la
 * distance où courent les brins, et de combien leur anneau penche avec elle. La distance suit la grosseur de
 * la tige, qui sinon les recouvrirait d'un coup ; l'anneau part à plat, sinon ceux de devant feraient un pli.
 */
function axeDeLaTige({ points, rayons }) {
  const courbe = new THREE.CatmullRomCurve3(points);
  const total = courbe.getLength();
  const nombre = Math.floor(total / PAS_DU_TRONC);
  const parts = Array.from({ length: nombre }, (_, i) => ((i + 1) * PAS_DU_TRONC) / total);
  const axe = parts.map(part => courbe.getPointAt(part));
  return reperesLeLong(axe).map(({ u, w }, i) => {
    const surface = rayons[Math.round(parts[i] * (rayons.length - 1))] * SURFACE_D_UNE_TIGE;
    const ecart = Math.max(COL_DU_TRONC, lerp(COL_DU_TRONC, surface, doux(parts[i] / 0.8)));
    return { point: axe[i], u, w, ecart, penche: doux(parts[i] / 0.8) };
  });
}

/** Un brin du tronc s'enroule autour de sa tige en s'affinant, et s'éteint à la hauteur qui est la sienne. */
function enlacerLaTige({ angle, fin, points, rayons }, axe) {
  const trajet = axe.slice(0, Math.floor(fin * axe.length));
  trajet.forEach(({ point, u, w, ecart, penche }, i) => {
    const a = angle + 1.6 + 0.75 * (i + 1) * PAS_DU_TRONC;
    const autour = w
      .clone()
      .multiplyScalar(Math.cos(a) * ecart)
      .addScaledVector(u, Math.sin(a) * ecart);
    autour.y *= penche;
    points.push(autour.add(point));
    rayons.push(lerp(0.203, 0.02, Math.pow((i + 1) / trajet.length, 1.3)));
  });
}

/** Personne au-dessus de la racine : les brins se rejoignent en pointe. */
function fermerAuSommet({ angle, points, rayons }) {
  for (let i = 1; i <= 5; i++) {
    const reste = 1 - i / 6;
    const a = angle + 1.6;
    const d = COL_DU_TRONC * reste;
    points.push(vec(Math.cos(a) * d, FOURCHE + 0.07 * i, Math.sin(a) * d));
    rayons.push(0.203 * reste);
  }
}

/** Arrondit le tracé d'un brin et répartit ses rayons sur les nouveaux points. */
function lisser({ points, rayons }) {
  const lisses = new THREE.CatmullRomCurve3(points).getPoints(ANNEAUX_DU_TRONC);
  const rayonsLisses = lisses.map((_, i) => {
    const x = (i / ANNEAUX_DU_TRONC) * (rayons.length - 1);
    const k = Math.min(rayons.length - 2, Math.floor(x));
    return lerp(rayons[k], rayons[k + 1], x - k);
  });
  return traceAplatie(lisses, rayonsLisses);
}

/** Petite racine qui se sépare d'une grande et s'enfonce dans la terre. */
function ramifier({ points, rayons, onde, fourche }, cote, hasard) {
  const depart = 10 + Math.floor(hasard() * 9);
  const o = points[depart];
  const angleDepart = Math.atan2(o.z, o.x);
  const angleFin = angleDepart + cote * (0.35 + 0.35 * hasard());
  const longueur = fourche + 0.35 * hasard();
  const trace = [];
  const epaisseurs = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const d = Math.hypot(o.x, o.z) + longueur * t;
    const a = angleDepart + (angleFin - angleDepart) * t + 0.07 * Math.sin(t * 8 + onde);
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    trace.push(vec(x, lerp(o.y, solTertre(x, z) - 0.01, doux(t * 1.4)), z));
    epaisseurs.push(rayons[depart] * 0.62 * (1 - t) + 0.012);
  }
  // pendant la pousse, elle naît quand la grande racine est passée
  return { ...traceAplatie(trace, epaisseurs), avancements: trace.map((_, i) => 0.22 + (0.3 * i) / 14) };
}

function traceAplatie(points, rayons) {
  return {
    points,
    pointsPlat: points.map(q => vec(q.x, q.y, q.z * APLATI)),
    rayons,
    avancements: regulier(points.length),
  };
}
