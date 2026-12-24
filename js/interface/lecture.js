// Les deux animations : l'arbre qui pousse, et l'histoire de la famille racontée sur la carte.
import { app, filtre } from '../app.js';
import { changerAnnee } from './affichage.js';
import { $, changerIcone, collerPonctuation, element } from './page.js';
import { ecrireConclusion, ecrireRecit } from './recit.js';
import { famillesEnRoute, fermerRecit, ouvrirRecit } from '../scene/carte-recit.js';
import { PAS_MAX } from '../scene/scene.js';

const DUREE_HISTOIRE = 36; // s, du premier événement au dernier, à la vitesse normale
const DUREE_PHRASE = 2.8; // s, au moins, pour lire une phrase
const DUREE_CONCLUSION = 11_000; // ms
const COUPURE = 1; // s ; une image plus lente que cela (page cachée) ne fait pas sauter les années
const SAUT = 6; // années ; au-delà, on a tiré la frise : les lieux ne battent pas tous à la fois
const VITESSES = [
  { facteur: 1, nom: 'normale', signe: '× 1' },
  { facteur: 2, nom: 'rapide', signe: '× 2' },
  { facteur: 0.5, nom: 'lente', signe: '× ½' },
];

let lecture = null; // ce qui avance : { type: 'pousse' | 'histoire', dernier, … }
let histoire = null; // l'histoire ouverte, en marche ou en pause : { phrases }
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
export async function demarrerHistoire() {
  const [debut, fin] = app.carte.annees;
  const annee = filtre.annee === null || filtre.annee >= fin ? debut : filtre.annee;
  clearTimeout(finConclusion);
  histoire = { phrases: ecrireRecit(anneesParSeconde() * DUREE_PHRASE) };
  lecture = { type: 'histoire', dernier: performance.now(), annee, tenue: false };
  montrerFamilles();
  montrerAnnee(annee);
  refleter();
  await ouvrirRecit(app.carte, annee);
}

/** Met en pause, ou arrête tout. garderRecit : laisse l'histoire ouverte, avec sa légende et ses trajets. */
export function arreterLecture({ garderRecit = false } = {}) {
  if (!garderRecit) fermerHistoire();
  if (!lecture) return;
  const { type } = lecture;
  lecture = null;
  if (type === 'pousse') app.chene?.croitre(null);
  refleter();
}

function fermerHistoire() {
  $('#recit').hidden = true;
  $('#familles').hidden = true;
  if (!histoire) return;
  histoire = null;
  fermerRecit(app.carte);
}

export function changerVitesse() {
  vitesse = (vitesse + 1) % VITESSES.length;
  if (histoire) histoire.phrases = ecrireRecit(anneesParSeconde() * DUREE_PHRASE);
  refleterVitesse();
}

/** La même tout au long de l'histoire : la frise avance d'un pas régulier. */
function anneesParSeconde() {
  const [debut, fin] = app.carte.annees;
  return ((fin - debut) / DUREE_HISTOIRE) * VITESSES[vitesse].facteur;
}

/** Appelée à chaque image. */
export function animerLecture() {
  if (!lecture) return;
  const maintenant = performance.now();
  const pas = (maintenant - lecture.dernier) / 1000;
  lecture.dernier = maintenant;
  if (lecture.type === 'pousse') animerPousse(Math.min(PAS_MAX, pas));
  else animerHistoire(Math.min(COUPURE, pas));
}

function animerPousse(pas) {
  lecture.temps += pas;
  const avancement = lecture.temps / lecture.duree;
  if (avancement >= 1) arreterLecture();
  else app.chene.croitre(Math.max(0, avancement));
}

function animerHistoire(pas) {
  if (lecture.tenue) return; // la frise est sous le doigt
  lecture.annee += pas * anneesParSeconde();
  if (lecture.annee >= app.carte.annees[1]) conclure();
  else montrerAnnee(lecture.annee);
}

/** La frise est tirée à la main. Pendant la lecture, l'histoire repart de là. */
export function tirerFrise(annee) {
  if (lectureEnCours() === 'pousse') arreterLecture();
  if (lecture) lecture.annee = annee;
  montrerAnnee(annee);
}

/** tenue : vrai tant que le doigt est sur la frise ; l'histoire l'attend. */
export function tenirFrise(tenue) {
  if (lecture) lecture.tenue = tenue;
}

/** annee : à virgule, pour que les traits avancent sans saccade. */
function montrerAnnee(annee) {
  const precedente = filtre.annee ?? annee;
  changerAnnee(annee);
  if (!histoire) return;
  const phrase = histoire.phrases.findLast(({ debut }) => debut <= annee);
  if (phrase) raconter(phrase.texte);
  if (annee - precedente > SAUT) return;
  app.carte.battre(app.carte.evenements.filter(e => e.annee > precedente && e.annee <= annee));
}

function raconter(texte) {
  const recit = $('#recit');
  recit.hidden = false;
  const voulu = collerPonctuation(texte);
  if (recit.textContent !== voulu) recit.textContent = voulu;
}

/** La vue reste où elle est : on y voit alors tous les trajets de la famille. */
function conclure() {
  arreterLecture({ garderRecit: true });
  changerAnnee(app.carte.annees[1]);
  raconter(ecrireConclusion());
  finConclusion = setTimeout(() => {
    $('#recit').hidden = true;
  }, DUREE_CONCLUSION);
}

// --- La légende : une couleur par famille

function montrerFamilles() {
  const boutons = famillesEnRoute(app.carte).map(({ nom, couleur }) => {
    const b = element('button', { type: 'button', onclick: () => isoler(nom) }, nom || 'Autres');
    b.style.setProperty('--c', couleur);
    b.dataset.famille = nom;
    return b;
  });
  const finir = element('button', { type: 'button', className: 'finir' }, '×');
  finir.setAttribute('aria-label', 'Fermer l’histoire');
  finir.onclick = () => arreterLecture();
  $('#familles').replaceChildren(finir, ...boutons);
  $('#familles').hidden = false;
  refleterFamilles();
}

/** Toucher une famille l'isole ; la toucher encore les rend toutes. */
function isoler(nom) {
  app.carte.isoler(app.carte.isolee === nom ? null : nom);
  app.scene.reveiller();
  refleterFamilles();
}

function refleterFamilles() {
  for (const b of document.querySelectorAll('[data-famille]'))
    b.setAttribute('aria-pressed', b.dataset.famille === app.carte.isolee);
}

// --- Boutons

function refleter() {
  const type = lectureEnCours();
  document.body.dataset.lecture = type ?? '';
  $('#vitesse').hidden = type !== 'histoire';
  refleterVitesse();
  refleterBouton($('#lire'), type === 'pousse' ? 'Arrêter' : '', 'Faire pousser');
  refleterBouton($('#lire-temps'), type === 'histoire' ? 'Pause' : '', 'Lire l’histoire');
}

function refleterVitesse() {
  const { nom, signe } = VITESSES[vitesse];
  $('#vitesse').replaceChildren(element('small', {}, 'Vitesse'), signe);
  $('#vitesse').setAttribute('aria-label', `Vitesse ${nom}, toucher pour en changer`);
}

/** enMarche : texte du bouton quand l'animation tourne, ou vide si elle est arrêtée. */
function refleterBouton(b, enMarche, texte) {
  changerIcone(b, enMarche ? 'pause' : 'lire');
  b.querySelector('span').textContent = enMarche || texte;
  b.setAttribute('aria-label', enMarche || texte);
}
