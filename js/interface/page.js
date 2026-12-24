// Petits outils pour construire la page, le message bref et la fenêtre de dialogue.
//
// Les textes de la famille passent toujours par `element` : ils restent du texte, et ne deviennent jamais du code.
import { empiler, depiler } from './retour.js';

const SVG = 'http://www.w3.org/2000/svg';
const DUREE_FERMETURE = 170; // ms
const HAUTEUR_CLAVIER = 120; // px : une vue réduite de plus que cela signale un clavier à l'écran
const VUE_BASSE = 340; // px : en dessous, les formulaires se resserrent
const CHAMPS_A_REMPLIR =
  '#dialogue-contenu :is(input:not([type=radio], [type=file], [type=checkbox]), textarea)';

export const $ = selecteur => document.querySelector(selecteur);
export const ecranTactile = () => matchMedia('(pointer: coarse)').matches;
export const mouvementReduit = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** element('button', { className: 'or', onclick: agir }, 'Texte', autreElement) */
export function element(balise, proprietes = {}, ...contenu) {
  const n = document.createElement(balise);
  for (const [nom, valeur] of Object.entries(proprietes)) {
    if (valeur == null) continue;
    if (nom.includes('-') || nom === 'role' || nom === 'list') n.setAttribute(nom, valeur);
    else n[nom] = valeur;
  }
  const utiles = contenu.flat().filter(c => c != null && c !== '' && c !== false);
  n.append(...utiles.map(c => (typeof c === 'string' ? collerPonctuation(c) : c)));
  return n;
}

/** Une ligne ne commence jamais par « : », « ? » ou un guillemet fermant : l'espace qui précède est insécable. */
export function collerPonctuation(texte) {
  return texte.replace(/ (?=[:;?!»])/g, '\u00a0').replace(/« /g, '«\u00a0');
}

export function bouton(texte, action, className = '') {
  return element('button', { type: 'button', className, onclick: action }, texte);
}

/** Icône dessinée en tête de index.html : <symbol id="i-…">. */
export function icone(nom) {
  const svg = document.createElementNS(SVG, 'svg');
  const usage = document.createElementNS(SVG, 'use');
  usage.setAttribute('href', '#i-' + nom);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(usage);
  return svg;
}

export function changerIcone(conteneur, nom) {
  conteneur.querySelector('use').setAttribute('href', '#i-' + nom);
}

/** Bouton avec une icône et un texte court. */
export function boutonIcone(nom, texte, action, className = '') {
  return element(
    'button',
    { type: 'button', className, onclick: action },
    icone(nom),
    element('span', {}, texte),
  );
}

export function boutonFermer(etiquette, action) {
  return element(
    'button',
    { type: 'button', className: 'fermer', 'aria-label': etiquette, onclick: action },
    icone('fermer'),
  );
}

/** Ligne à deux niveaux, cliquable si une action est donnée. */
export function rang(titre, sousTitre, action = null) {
  const textes = element(
    'span',
    {},
    element('b', {}, titre),
    sousTitre ? element('small', {}, sousTitre) : null,
  );
  if (!action) return element('div', { className: 'rang' }, textes);
  return element('button', { type: 'button', className: 'rang', onclick: action }, textes, icone('suite'));
}

// --- Message bref en haut de l'écran

let minuterie = 0;

/** Durée en millisecondes ; 0 pour laisser le message jusqu'à `cacherMessage`. */
export function message(texte, duree = 4200, action = null) {
  const zone = $('#message');
  const devant = $('dialog[open]') ?? document.body; // une fenêtre ouverte passe devant tout le reste de la page
  if (zone.parentNode !== devant) devant.append(zone);
  zone.onclick = () => {
    cacherMessage();
    action?.();
  };
  zone.textContent = texte;
  zone.hidden = false;
  clearTimeout(minuterie);
  if (duree) minuterie = setTimeout(cacherMessage, duree);
}

/** À appeler avant de fermer une fenêtre : un message affiché dedans continue de se voir. */
export function libererMessage() {
  document.body.append($('#message'));
}

export function cacherMessage() {
  $('#message').hidden = true;
}

/** Phrase dite par les lecteurs d'écran, invisible autrement. */
export function annoncer(texte) {
  $('#annonce').textContent = texte;
}

// --- Fenêtre de dialogue

let quandParti = null; // à appeler quand le contenu actuel quitte l'écran
let sortie = null; // animation de fermeture en cours
let aGarder = () => false; // vrai si toucher à côté de la fenêtre ferait perdre quelque chose

/**
 * Ouvre la fenêtre, ou remplace son contenu si elle est déjà ouverte.
 * @param options.large pour un document ; `petite` pour une simple question
 * @param options.surFermeture appelée une fois, quand ce contenu est fermé ou remplacé
 * @param options.garder rend vrai quand seule la croix doit fermer, pas un doigt posé à côté
 */
export function ouvrirDialogue(titre, contenu, options = {}) {
  const { large = false, petite = false, surFermeture = null, garder = () => false } = options;
  const fenetre = $('#dialogue');
  prevenirDepart();
  quandParti = surFermeture;
  aGarder = garder;
  sortie?.cancel();
  sortie = null;
  $('#dialogue-titre').textContent = titre;
  $('#dialogue-contenu').replaceChildren(...contenu.filter(Boolean));
  fenetre.classList.toggle('large', large);
  fenetre.classList.toggle('petite', petite);
  if (!fenetre.open) fenetre.showModal();
  empiler('dialogue', fermerDialogue);
  ajusterAuClavier();
  $('#dialogue-contenu').scrollTop = 0;
  premierFocus(fenetre).focus({ preventScroll: true });
}

/** Avec un vrai clavier, on écrit tout de suite. Au doigt, on laisse d'abord voir la fenêtre entière. */
function premierFocus(fenetre) {
  const champ = ecranTactile() ? null : fenetre.querySelector(CHAMPS_A_REMPLIR);
  return champ ?? $('#dialogue-titre');
}

function prevenirDepart() {
  const prevenir = quandParti;
  quandParti = null;
  prevenir?.();
}

export function fermerDialogue() {
  const fenetre = $('#dialogue');
  if (!fenetre.open || sortie) return;
  depiler('dialogue');
  const animation = fenetre.animate(
    { opacity: [1, 0], transform: ['none', 'translateY(18px)'] },
    {
      duration: mouvementReduit() ? 0 : DUREE_FERMETURE,
      easing: 'ease-in',
      fill: 'forwards',
    },
  );
  sortie = animation;
  animation.onfinish = () => {
    if (sortie === animation) terminerFermeture(fenetre);
  };
  prevenirDepart();
}

function terminerFermeture(fenetre) {
  libererMessage();
  fenetre.close();
  sortie.cancel();
  sortie = null;
  $('#dialogue-contenu').replaceChildren();
  if (document.activeElement === document.body) $('#toile').focus({ preventScroll: true });
}

/** La fenêtre reste ouverte, mais montre qu'elle a senti le toucher. */
function tressaillir(fenetre) {
  if (!mouvementReduit()) fenetre.animate({ transform: ['none', 'scale(1.015)', 'none'] }, 240);
}

export function brancherDialogue() {
  const fenetre = $('#dialogue');
  fenetre.querySelector('.fermer').onclick = fermerDialogue;
  fenetre.addEventListener('cancel', evenement => {
    if (evenement.target !== fenetre) return; // un choix de fichier abandonné envoie le même signal
    evenement.preventDefault();
    fermerDialogue();
  });
  fenetre.addEventListener('pointerdown', evenement => {
    if (evenement.target !== fenetre) return;
    if (aGarder()) tressaillir(fenetre);
    else fermerDialogue(); // à côté de la fenêtre
  });
  window.visualViewport?.addEventListener('resize', ajusterAuClavier);
  window.visualViewport?.addEventListener('scroll', ajusterAuClavier);
}

/**
 * Le clavier du téléphone recouvre la page sans la redimensionner : la fenêtre se cale donc elle-même sur la partie
 * visible, pour que le bouton d'envoi reste au-dessus des touches.
 */
export function ajusterAuClavier() {
  const vue = window.visualViewport;
  const fenetre = $('dialog[open]');
  if (!vue || !fenetre) return;
  const clavier = vue.scale < 1.05 && innerHeight - vue.height > HAUTEUR_CLAVIER;
  const vientDeSOuvrir = clavier && !fenetre.classList.contains('clavier');
  fenetre.classList.toggle('clavier', clavier);
  fenetre.classList.toggle('serree', vue.height < VUE_BASSE);
  if (clavier) {
    fenetre.style.setProperty('--vue-haut', vue.offsetTop + 'px');
    fenetre.style.setProperty('--vue-hauteur', vue.height + 'px');
  } else {
    fenetre.style.removeProperty('--vue-haut');
    fenetre.style.removeProperty('--vue-hauteur');
  }
  const champ = document.activeElement;
  if (vientDeSOuvrir && champ.matches('input, textarea') && fenetre.contains(champ))
    champ.scrollIntoView({ block: 'center' });
}

// --- Textes

export function dateLongue(iso) {
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** « aujourd’hui à 14:05 », « hier », puis la date. */
export function dateProche(iso) {
  const date = new Date(iso);
  const minuit = new Date().setHours(0, 0, 0, 0);
  if (date >= minuit)
    return `aujourd’hui à ${date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  if (date >= minuit - 86_400_000) return 'hier';
  return dateLongue(iso);
}

/** pluriel(3, 'document') → « 3 documents » ; pluriel(3, 'lieu', 'lieux') quand un « s » ne suffit pas. */
export function pluriel(nombre, mot, auPluriel = /[sx]$/.test(mot) ? mot : `${mot}s`) {
  return `${nombre} ${nombre > 1 ? auPluriel : mot}`;
}

/** ['a', 'b', 'c'] → « a, b et c » */
export function enumerer(mots) {
  if (mots.length < 2) return mots[0] ?? '';
  return `${mots.slice(0, -1).join(', ')} et ${mots.at(-1)}`;
}

/** Enregistre un fichier sur l'appareil. */
export function telecharger(contenu, nom) {
  const adresse = URL.createObjectURL(contenu);
  element('a', { href: adresse, download: nom }).click();
  setTimeout(() => URL.revokeObjectURL(adresse), 60_000);
}
