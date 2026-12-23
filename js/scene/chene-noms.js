// Les noms posés sur le chêne : lesquels montrer pour cette caméra, et dans quel ordre d'importance.
// De loin : la racine, ses parents et le titre de chaque grande branche. Les autres viennent en s'approchant.
import { borne } from './scene.js';
import { estAuPied, etirer, vec } from './chene-commun.js';
import { estEnAvant, estTeteSeule, nomDe, titres } from './chene-ecriture.js';
import { GENERATIONS_A_PLAT, GENERATIONS_DE_LOIN } from './chene-plan-ensemble.js';
import { placesDesNoms } from './chene-plan.js';
import { MARGE_DE_L_ECRAN, PROXIMITE_DES_RAMEAUX, proximiteDe } from './chene-regard.js';

const NOMS_AU_PLUS = 64; // affichés à la fois
const DESSOUS = { ancetre: 14, rameau: 9 }; // pixels entre un bourgeon et son nom, sans place prévue
const A_COTE = 14; // pixels entre un bourgeon et son nom, quand il est à côté et non dessous
const PRIORITE_DU_CHOISI = 105;
const AU_MILIEU = { part: 0.3, priorite: 101 }; // du petit côté de l'image ; juste avant la racine
// Jusqu'où le moteur pousse un nom tenace : pixels, au-dessus de son bourgeon ou sous sa place
const POUSSEE = { haut: 12, bas: 30 };
const PLEINE_IMAGE = { largeur: 0.85, hauteur: 0.76 }; // sans les bords ni les barres, en part de l'image

/** Liste des noms pour cette caméra ; la scène écarte ceux qui se chevauchent. */
export function nommer(chene, camera) {
  const places = placesDesNoms(chene);
  revenirASaPlace(chene, places);
  chene.socle.etiquettes.max = NOMS_AU_PLUS;
  const proximite = proximiteDe(camera.position, chene.socle.controles.target);
  const deLoin = chene.uni.uAplat.value > 0.5 ? GENERATIONS_A_PLAT : GENERATIONS_DE_LOIN;
  const aLEcran = chene.gens.filter(
    p => p.ancetre && chene.visibles.has(p.id) && estALEcran(chene, p, camera),
  );
  // si le pied de l'arbre est hors de l'image, les ancêtres les plus proches que l'on voit ont leur nom
  const premiers = Math.min(Infinity, ...aLEcran.map(({ gen }) => gen)) + 1;
  const voulues = Math.max(deLoin + Math.round(chene.famille.generations * proximite), premiers);
  const generations = generationsANommer(chene, aLEcran, proximite, voulues);
  const auMilieu = quiEstAuMilieu(chene, camera, proximite);
  const aSaPlace = p =>
    chene.allumes
      ? Boolean(places.get(p.id)) || p.id === chene.survole
      : places.get(p.id) !== null || proximite >= PROXIMITE_DES_RAMEAUX;
  const gens = chene.gens.filter(
    p => p === auMilieu || (aSaPlace(p) && meriteUnNom(chene, p, proximite, generations)),
  );
  const noms = [
    ...titres(chene)
      .filter(({ cle, tete }) => places.get(cle) && chene.nomEstVenu(tete))
      .map(nom => poserLeTitre(chene, nom, camera, places.get(nom.cle))),
    ...gens.map(p => nommerPersonne(chene, p, { camera, proximite, auMilieu }, places.get(p.id))),
  ];
  return noms.map(nom => rentrer(nom, camera, chene.socle)).filter(Boolean);
}

/**
 * Un nom que le bas de l'écran couperait passe au-dessus de son bourgeon, et le contraire en haut ; null s'il
 * n'a de place nulle part. Près de ces deux bords il n'est plus tenace, car le moteur, qui ne surveille que
 * les côtés, le pousserait dehors ; sauf la racine et ses parents, toujours nommés.
 */
function rentrer(nom, camera, { h, etiquettes }) {
  const y = ((1 - nom.pos.clone().project(camera).y) / 2) * h;
  const hauteur = etiquettes.hauteurDe(nom);
  const tient = dy => y + dy >= 0 && y + dy + hauteur <= h;
  const enFace = y > h / 2 ? -hauteur - DESSOUS.ancetre : DESSOUS.ancetre;
  const dy = tient(nom.dy) ? nom.dy : enFace;
  if (!tient(dy)) return null;
  const loinDesBords = y - POUSSEE.haut - hauteur >= 0 && y + dy + POUSSEE.bas + hauteur <= h;
  return { ...nom, dy, tenace: nom.toujours || (nom.tenace && loinDesBords) };
}

/**
 * De loin, une génération n'est nommée que si toutes les plus proches, à l'écran, le sont : l'image
 * précédente dit qui a trouvé sa place. De près, chacun a son nom dès qu'il y a la place.
 */
function generationsANommer(chene, aLEcran, proximite, voulues) {
  if (proximite >= PROXIMITE_DES_RAMEAUX || chene.allumes) return voulues;
  const { vues } = chene.socle.etiquettes;
  const estNomme = ({ id }) => vues.has(id) && !vues.get(id).effaceDepuis;
  const oublies = aLEcran.filter(p => meriteUnNom(chene, p, proximite, voulues) && !estNomme(p));
  return Math.min(voulues, ...oublies.map(p => p.gen));
}

/**
 * De près, la personne dont le bourgeon est le plus au milieu de l'image, ou null. Son nom passe avant ceux
 * de ses voisins : au téléphone ils ne tiennent pas tous, et chacun doit pouvoir être nommé sans être choisi.
 */
function quiEstAuMilieu(chene, camera, proximite) {
  if (chene.allumes || proximite < PROXIMITE_DES_RAMEAUX) return null;
  const { l, h, controles } = chene.socle;
  const milieu = controles.target.clone().project(camera);
  let auMilieu = null;
  let ecartMinimal = AU_MILIEU.part * Math.min(l, h);
  for (const p of chene.gens) {
    if (!chene.visibles.has(p.id) || !meriteUnNom(chene, p, proximite, Infinity)) continue;
    const { x, y, z } = chene.position(p).project(camera);
    const ecart = Math.hypot((x - milieu.x) * l, (y - milieu.y) * h) / 2;
    if (z > 1 || ecart >= ecartMinimal) continue;
    auMilieu = p;
    ecartMinimal = ecart;
  }
  return auMilieu;
}

/** Vrai si son bourgeon est assez loin des bords et des barres pour que son nom ait une place. */
function estALEcran(chene, p, camera) {
  const { x, y, z } = chene.position(p).project(camera);
  return Math.abs(x) < PLEINE_IMAGE.largeur && Math.abs(y) < PLEINE_IMAGE.hauteur && z < 1;
}

/** Un nom écarté par un autre, pendant que l'arbre tournait, retrouve sa place dès qu'elle se libère. */
function revenirASaPlace({ socle: { etiquettes } }, places) {
  for (const [cle, place] of places) {
    const vue = etiquettes.vues.get(cle);
    if (vue && place) vue.decalage = 0;
  }
}

// --- Titres des grandes branches

function poserLeTitre(chene, nom, camera, { dx, dy }) {
  const { pos, plat, seul } = nom.titre;
  const choisie = seul && nom.tete.id === chene.reglages.selection;
  const contreSaTete = seul || chene.niveau.auDepart;
  const attache = contreSaTete
    ? chene.position(nom.tete)
    : etirer(pos.clone().lerp(plat, chene.uni.uAplat.value), chene.uni.uPort.value);
  return {
    ...nom,
    pos: decaler(attache, dx, nom, chene, camera),
    dy,
    bourgeon: attache, // à relier par un trait
    priorite: choisie ? PRIORITE_DU_CHOISI : prioriteDesTitres(chene),
    tenace: true,
  };
}

/** Après le chemin de la personne choisie, s'il y en a une. */
function prioriteDesTitres({ allumes }) {
  return allumes ? 84 : 89;
}

// --- Noms des personnes

function nommerPersonne(chene, p, vue, place) {
  const { camera, auMilieu } = vue;
  const nom = nomDe(chene, p);
  const pos = chene.position(p);
  const eloignement = p.ancetre ? 0 : camera.position.distanceTo(pos) * 0.35;
  const { etiquettes } = chene.socle;
  const cote = place || chene.allumes ? 0 : coteLibre(chene, p, nom, camera);
  const aCote = cote * (etiquettes.largeurDe(nom) / 2 + A_COTE);
  return {
    ...nom,
    cle: p.id,
    id: p.id,
    pos: cote ? decaler(pos, aCote, nom, chene, camera) : placerLeNom(chene, p, nom, pos, camera, place),
    bourgeon: aUnTrait(chene, p, place) ? pos : null,
    priorite: prioriteDe(chene, p, vue) - eloignement,
    dy: cote ? -etiquettes.hauteurDe(nom) / 2 : (place?.dy ?? dessous(p)),
    toujours: estAuPied(p),
    tenace: p.ancetre || p === auMilieu || estEnAvant(chene, p) || estMisEnLumiere(chene, p),
  };
}

/**
 * Deux conjoints se touchent : si leurs noms ne tiennent pas l'un près de l'autre sous leurs bourgeons, celui
 * de p passe à côté du sien, loin de l'autre. Rend ce côté, −1 ou 1, ou 0 s'il reste dessous.
 */
function coteLibre(chene, p, nom, camera) {
  const { role, a } = p.attache;
  if (role !== 'conjoint') return 0;
  const { etiquettes, l } = chene.socle;
  const ecart = ((chene.position(p).project(camera).x - chene.position(a).project(camera).x) / 2) * l;
  const largeurs = etiquettes.largeurDe(nom) + etiquettes.largeurDe(nomDe(chene, a));
  if (Math.abs(ecart) > largeurs / 2 + A_COTE) return 0;
  return ecart < 0 ? -1 : 1;
}

/** Vrai s'il faut relier ce nom à son bourgeon. Sur l'arbre entier, ceux du pied sont tout contre le leur. */
function aUnTrait({ allumes, couple }, p, place) {
  if (!place) return false;
  if (!estAuPied(p) || place.relie) return true;
  return Boolean(allumes) && couple.includes(p);
}

function estMisEnLumiere({ allumes, proches }, { id }) {
  return Boolean(allumes?.has(id)) || proches.has(id);
}

/** À la place prévue ; quand on tourne autour de l'arbre entier, chaque parent garde son nom de son côté. */
function placerLeNom(chene, p, nom, pos, camera, place) {
  if (!place) return pos;
  const { couple, allumes } = chene;
  const autre = couple.includes(p) && !allumes ? couple.find(q => q !== p) : null;
  if (!autre) return decaler(pos, place.dx, nom, chene, camera);
  const droite = vec().setFromMatrixColumn(camera.matrixWorld, 0);
  const sens = pos.clone().sub(chene.position(autre)).dot(droite) < 0 ? -1 : 1;
  return decaler(pos, sens * Math.abs(place.dx), nom, chene, camera);
}

/** Le point situé tant de pixels plus à droite sur l'écran, sans que le nom en sorte. */
function decaler(pos, pixels, nom, { socle }, camera) {
  const largeur = socle.etiquettes.largeurDe(nom);
  const x = ((pos.clone().project(camera).x + 1) / 2) * socle.l;
  const bord = Math.min(largeur / 2 + MARGE_DE_L_ECRAN, socle.l / 2);
  const decalage = borne(x + pixels, bord, socle.l - bord) - x;
  const droite = vec().setFromMatrixColumn(camera.matrixWorld, 0);
  const profondeur = camera.position.clone().sub(pos).dot(vec().setFromMatrixColumn(camera.matrixWorld, 2));
  const hauteurVue = 2 * profondeur * Math.tan((camera.fov * Math.PI) / 360);
  return pos.clone().addScaledVector(droite, (decalage * hauteurVue) / socle.h);
}

function dessous(p) {
  return p.ancetre ? DESSOUS.ancetre : DESSOUS.rameau;
}

function meriteUnNom(chene, p, proximite, generations) {
  if (!chene.nomEstVenu(p)) return false;
  if (estTeteSeule(chene, p)) return false;
  if (estAuPied(p) || p.id === chene.survole) return true; // le nom des premiers ne se tait jamais
  if (chene.seve.attend(p)) return false; // son nom vient avec la lumière
  if (chene.allumes) return true; // le plan n'a gardé que ceux qu'il faut
  if (chene.reglages.siecle && !chene.estDuSiecle(p)) return false;
  return p.ancetre ? p.gen <= generations : proximite >= PROXIMITE_DES_RAMEAUX;
}

function prioriteDe(chene, p, { proximite, auMilieu }) {
  const { allumes, famille, proches, reglages, survole } = chene;
  if (p.id === survole) return 110;
  if (p.id === reglages.selection) return PRIORITE_DU_CHOISI;
  if (p === auMilieu) return AU_MILIEU.priorite;
  if (p === famille.racine) return 100;
  if (p.ancetre && p.gen === 1) return 98;
  if (proches.get(p.id) === 0) return 90; // son conjoint
  if (surLeCheminMontre(chene, p)) return p.ancetre ? 85 : 84.5;
  if (proches.has(p.id)) return 80 - proches.get(p.id); // du plus proche au plus lointain
  let priorite = 6 + Math.min(4, p.total * 0.3) + proximite * 6;
  if (p.ancetre) priorite = 60 - p.gen * 3; // du plus proche au plus lointain
  return allumes?.has(p.id) ? priorite + 25 : priorite;
}

function surLeCheminMontre({ cheminMontre, allumes }, p) {
  return cheminMontre && Boolean(allumes?.has(p.id));
}
