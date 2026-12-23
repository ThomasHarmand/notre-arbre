// Les deux animations : l'arbre qui pousse, et l'histoire de la famille racontée sur la carte.
import { app, filtre } from '../app.js';
import { avecDe } from '../genealogie/gedcom.js';
import { majuscule } from '../genealogie/parente.js';
import { changerAnnee, survolerNid } from './affichage.js';
import { $, changerIcone, collerPonctuation, enumerer, pluriel } from './page.js';
import { PAS_MAX } from '../scene/scene.js';

const ANNEES_PAR_CHAPITRE = 25;
const DUREE_CONCLUSION = 11_000; // ms
const VITESSES = [
  { facteur: 1, nom: 'Vitesse normale' },
  { facteur: 2, nom: 'Vitesse double' },
  { facteur: 0.5, nom: 'Vitesse lente' },
];

let lecture = null; // { type: 'pousse' | 'histoire', temps, dernier, … }
let vitesse = 0; // rang dans VITESSES
let finConclusion = 0;

/** 'pousse', 'histoire' ou null. */
export const lectureEnCours = () => lecture?.type ?? null;

/** Durée en secondes ; le retard laisse la caméra s'installer. */
export function demarrerPousse(duree, retard = 0) {
  arreterLecture();
  lecture = { type: 'pousse', temps: -retard, duree, dernier: performance.now() };
  app.chene.croitre(0);
  refleter();
}

/** Raconte l'histoire depuis l'année affichée, ou depuis le début si la frise est à la fin. */
export function demarrerHistoire() {
  arreterLecture();
  const depuis = filtre.annee >= app.carte.annees[1] ? -Infinity : filtre.annee;
  lecture = {
    type: 'histoire',
    temps: 0,
    dernier: performance.now(),
    chapitres: ecrireChapitres(depuis),
    rang: 0,
    annee: null,
    annonce: false,
  };
  refleter();
}

export function arreterLecture({ garderRecit = false } = {}) {
  if (!garderRecit) $('#recit').hidden = true;
  if (!lecture) return;
  const { type } = lecture;
  lecture = null;
  if (type === 'pousse') app.chene?.croitre(null);
  refleter();
}

export function changerVitesse() {
  vitesse = (vitesse + 1) % VITESSES.length;
  $('#vitesse').textContent = VITESSES[vitesse].nom;
}

/** Appelée à chaque image. */
export function animerLecture() {
  if (!lecture) return;
  const maintenant = performance.now();
  lecture.temps += Math.min(PAS_MAX, (maintenant - lecture.dernier) / 1000);
  lecture.dernier = maintenant;
  if (lecture.type === 'pousse') animerPousse();
  else animerHistoire();
}

function animerPousse() {
  const avancement = lecture.temps / lecture.duree;
  if (avancement >= 1) arreterLecture();
  else app.chene.croitre(Math.max(0, avancement));
}

function animerHistoire() {
  const chapitre = lecture.chapitres[lecture.rang];
  if (!chapitre) {
    conclure();
    return;
  }
  if (!lecture.annonce) {
    lecture.annonce = true;
    lecture.temps = 0;
    raconter(chapitre.texte);
  }
  const duree = chapitre.duree / VITESSES[vitesse].facteur;
  const avancement = Math.min(1, lecture.temps / (duree * 0.72)); // le dernier quart laisse le temps de lire
  avancerJusqua(Math.round(chapitre.debut + (chapitre.fin - chapitre.debut) * avancement), chapitre);
  if (lecture.temps >= duree) {
    lecture.rang++;
    lecture.annonce = false;
  }
}

function avancerJusqua(annee, chapitre) {
  if (annee === lecture.annee) return;
  const precedente = lecture.annee ?? chapitre.debut - 1;
  lecture.annee = annee;
  changerAnnee(annee);
  app.carte.battre(chapitre.evenements.filter(e => e.annee > precedente && e.annee <= annee));
}

function raconter(texte) {
  $('#recit').hidden = false;
  $('#recit').textContent = collerPonctuation(texte);
}

function conclure() {
  arreterLecture({ garderRecit: true });
  changerAnnee(app.carte.annees[1]);
  raconter(ecrireConclusion());
  survolerNid();
  clearTimeout(finConclusion);
  finConclusion = setTimeout(() => {
    if (!lecture) $('#recit').hidden = true;
  }, DUREE_CONCLUSION);
}

// --- Le récit

/** Un chapitre par quart de siècle, résumé en une phrase. */
function ecrireChapitres(depuis) {
  const quarts = new Map();
  for (const evenement of app.carte.evenements) {
    if (evenement.estime || evenement.annee <= depuis) continue;
    const quart = Math.floor(evenement.annee / ANNEES_PAR_CHAPITRE) * ANNEES_PAR_CHAPITRE;
    if (!quarts.has(quart)) quarts.set(quart, []);
    quarts.get(quart).push(evenement);
  }
  return [...quarts]
    .sort((a, b) => a[0] - b[0])
    .map(([quart, evenements]) => ecrireChapitre(quart, evenements));
}

function ecrireChapitre(quart, evenements) {
  const debut = Math.max(quart, app.carte.annees[0]);
  const fin = Math.min(quart + ANNEES_PAR_CHAPITRE - 1, app.carte.annees[1]);
  const duree = 1.9 + Math.min(1.1, 0.055 * evenements.length); // secondes : plus long s'il se passe plus de choses
  return { debut, fin, duree, evenements, texte: resumer(evenements) };
}

/** Deux lignes au plus sur un téléphone, pour ne pas cacher la carte. La frise donne déjà l'année. */
function resumer(evenements) {
  if (evenements.length === 1) {
    const [seul] = evenements;
    return `${seul.annee} · ${seul.texte}, ${seul.ou.ville}`;
  }
  const noms = plusFrequents(
    evenements.flatMap(e => e.qui.map(id => app.famille.P.get(id).nom)),
    2,
  );
  const [ville] = plusFrequents(
    evenements.map(e => e.ou.ville),
    1,
  );
  const compter = type => evenements.filter(e => e.type === type).length;
  const faits = [
    ['naissance', 'naissance'],
    ['mariage', 'mariage'],
    ['deces', 'décès'],
  ]
    .filter(([type]) => compter(type))
    .map(([type, mot]) => pluriel(compter(type), mot));
  const quiEtOu = noms.length ? `Les ${enumerer(noms)} ${aLaVille(ville)}` : ville;
  return `${quiEtOu} : ${enumerer(faits) || pluriel(evenements.length, 'événement')}`;
}

function plusFrequents(liste, nombre) {
  const comptes = new Map();
  for (const mot of liste) if (mot) comptes.set(mot, (comptes.get(mot) ?? 0) + 1);
  return [...comptes]
    .sort((a, b) => b[1] - a[1])
    .slice(0, nombre)
    .map(([mot]) => mot);
}

// « le » et « les » se fondent avec « à » et « de » : au Creusot, des Mées ; « la » et « l’ » restent
const ARTICLE = /^(Les?) /;

/** « à Beaune », « au Creusot », « aux Mées » */
function aLaVille(ville) {
  const article = ARTICLE.exec(ville)?.[1];
  if (!article) return `à ${ville}`;
  return ville.replace(ARTICLE, article === 'Le' ? 'au ' : 'aux ');
}

/** « de Beaune », « d’Autun », « du Creusot », « des Mées » */
function deLaVille(ville) {
  const article = ARTICLE.exec(ville)?.[1];
  if (!article) return avecDe(ville);
  return ville.replace(ARTICLE, article === 'Le' ? 'du ' : 'des ');
}

function ecrireConclusion() {
  const connus = app.carte.evenements.filter(e => !e.estime);
  if (!connus.length) return 'Toute l’histoire est sur la carte.';
  const [premier, dernier] = [connus[0], connus.at(-1)];
  return (
    `${majuscule(deLaVille(premier.ou.ville))} en ${premier.annee} ` +
    `${aLaVille(dernier.ou.ville)} en ${dernier.annee} : ` +
    `${pluriel(app.famille.generations, 'génération')}, ` +
    `${pluriel(app.carte.tousLieux.length, 'lieu', 'lieux')}.`
  );
}

// --- Boutons

function refleter() {
  const type = lectureEnCours();
  document.body.dataset.lecture = type ?? '';
  $('#vitesse').hidden = type !== 'histoire';
  refleterBouton($('#lire'), type === 'pousse', 'Faire pousser');
  refleterBouton($('#lire-temps'), type === 'histoire', 'Lire l’histoire');
}

function refleterBouton(b, actif, texte) {
  changerIcone(b, actif ? 'pause' : 'lire');
  b.querySelector('span').textContent = actif ? 'Arrêter' : texte;
  b.setAttribute('aria-label', actif ? 'Arrêter' : texte);
}
