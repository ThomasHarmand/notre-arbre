// La feuille glissante. Sur un téléphone tenu debout, les panneaux montent du bas de l'écran et suivent le doigt ;
// ailleurs, la même feuille est une colonne à droite, et tout ce qui concerne le geste reste au repos.
//
// La feuille garde toujours sa taille : seul un décalage vertical (transform) la cache plus ou moins. Le navigateur
// peut ainsi l'animer sans ralentir l'image 3D.
import { empiler, depiler } from './retour.js';
import { $, mouvementReduit } from './page.js';

const TELEPHONE_DEBOUT = matchMedia(
  '(max-width: 699px) and (min-height: 501px), (max-width: 699px) and (orientation: portrait)',
);
// au-dessous de cette taille, un panneau ouvert prend la place de la frise (voir ecran-large.css)
const GRAND_ECRAN = matchMedia('(min-width: 1240px) and (min-height: 501px)');

const PART_MOITIE = 0.56; // part de la feuille visible à mi-hauteur
const APERCU = { mini: 150, partMaxi: 0.62 }; // px, et part de la feuille
const ELAN = 190; // ms : la feuille va là où l'élan du doigt l'aurait portée après ce temps
const DECISION = 6; // px parcourus avant de savoir si le doigt déplace la feuille ou fait défiler le texte
const DUREE = { mini: 210, maxi: 420 }; // ms
const FROTTEMENT = 0.0042; // ralentissement du défilement lancé, par ms
const MARGE_BASSE = 24; // px sous le dernier bloc
const SORTIE = 260; // ms, durée de l'animation de fermeture

let ouverte = null; // { element, corps, hauteurs, hauteur, y, surFermeture }
let geste = null;
let quandChange = () => {}; // prévient l'affichage que la place libre a changé

export const enFeuille = () => TELEPHONE_DEBOUT.matches;
export const estOuverte = element => ouverte?.element === element;
export const feuilleOuverte = () => ouverte?.element ?? null;
export const hauteurFeuille = () => ouverte?.hauteur ?? null;

/** `rappel` est appelé quand la feuille s'ouvre, se ferme ou s'arrête à une autre hauteur. */
export function brancherFeuilles(rappel) {
  quandChange = rappel;
  for (const element of document.querySelectorAll('.feuille')) {
    element.addEventListener('touchstart', poserLeDoigt, { passive: true });
    element.addEventListener('touchmove', suivreLeDoigt, { passive: false });
    element.addEventListener('touchend', leverLeDoigt);
    element.addEventListener('touchcancel', leverLeDoigt);
    element.querySelector('.poignee').onclick = tournerLesHauteurs;
    element.addEventListener('focusin', evenement => {
      const auClavier =
        evenement.target.matches(':focus-visible') && !evenement.target.matches('[type=range], h2');
      if (auClavier && enFeuille() && estOuverte(element)) changerHauteur('plein');
    });
  }
  TELEPHONE_DEBOUT.addEventListener('change', replacer);
  addEventListener('resize', replacer);
}

/**
 * Ouvre un panneau ; celui qui était ouvert se referme.
 * @param options.hauteurs positions possibles parmi 'apercu', 'moitie' et 'plein', de la plus basse à la plus haute
 * @param options.hauteur position d'arrivée ; par défaut la plus basse, ou l'actuelle si le panneau est déjà ouvert
 */
export function ouvrirFeuille(element, { hauteurs, hauteur = null, surFermeture }) {
  if (estOuverte(element)) {
    if (hauteur) changerHauteur(hauteur);
    else replacer();
    return;
  }
  if (ouverte) fermerFeuille(ouverte.element);
  clearTimeout(element.sortie);
  element.classList.remove('sort');
  const corps = element.querySelector('.feuille-corps');
  ouverte = {
    element,
    corps,
    hauteurs,
    hauteur: hauteur ?? hauteurs[0],
    y: 0,
    surFermeture,
    venaitDe: document.activeElement,
  };
  element.hidden = false;
  element.inert = false;
  corps.scrollTop = 0;
  document.body.classList.add('avec-feuille');
  document.body.dataset.panneau = element.id;
  empiler('feuille', () => fermerFeuille(element));
  if (enFeuille()) {
    deplacer(element.offsetHeight + 20, 0);
    element.getBoundingClientRect(); // fixe le point de départ de l'animation
  }
  changerHauteur(ouverte.hauteur);
}

/** Referme le panneau s'il est ouvert, et prévient celui qui l'avait ouvert. */
export function fermerFeuille(element) {
  if (!estOuverte(element)) return;
  const { surFermeture, venaitDe } = ouverte;
  const avaitLeFocus = element.contains(document.activeElement);
  if (enFeuille()) deplacer(element.offsetHeight + 20, SORTIE);
  ouverte = null;
  geste = null;
  element.inert = true;
  element.classList.add('sort');
  element.sortie = setTimeout(
    () => {
      element.hidden = true;
      element.classList.remove('sort');
    },
    mouvementReduit() ? 0 : SORTIE,
  );
  document.body.classList.remove('avec-feuille');
  delete document.body.dataset.panneau;
  delete document.body.dataset.hauteur;
  depiler('feuille');
  if (avaitLeFocus) (venaitDe?.isConnected ? venaitDe : $('#toile')).focus({ preventScroll: true });
  surFermeture?.();
  quandChange();
}

function changerHauteur(hauteur, duree = 340) {
  ouverte.hauteur = hauteur;
  document.body.dataset.hauteur = hauteur;
  const pleine = hauteur === ouverte.hauteurs.at(-1);
  ouverte.element
    .querySelector('.poignee')
    .setAttribute('aria-label', pleine ? 'Réduire le panneau' : 'Agrandir le panneau');
  if (enFeuille()) {
    ouverte.y = positionDe(hauteur);
    deplacer(ouverte.y, duree);
    // le bas de la feuille dépasse de l'écran : cette marge permet d'atteindre la fin du texte à la molette
    ouverte.corps.style.setProperty('--cache', ouverte.y + 'px');
  } else {
    ouverte.element.style.transform = '';
  }
  quandChange();
}

/** Remet la feuille à sa place après un changement de contenu ou de taille d'écran. */
export function replacer() {
  if (ouverte && !geste) changerHauteur(ouverte.hauteur, 240);
}

function tournerLesHauteurs() {
  const { hauteurs, hauteur } = ouverte;
  changerHauteur(hauteurs[(hauteurs.indexOf(hauteur) + 1) % hauteurs.length]);
}

/** Décalage vers le bas, en px, qui donne cette hauteur. */
function positionDe(hauteur) {
  const { element, corps } = ouverte;
  const total = element.offsetHeight;
  const contenu = corps.firstElementChild ? corps.offsetTop + hauteurDuContenu(corps) : total;
  const plein = Math.max(0, total - contenu); // un contenu court ne monte pas plus haut que lui
  if (hauteur === 'plein') return plein;
  if (hauteur === 'moitie') return Math.max(plein, Math.round(total * (1 - PART_MOITIE)));
  const repere = corps.querySelector('[data-fin-apercu]');
  const visible = repere
    ? repere.getBoundingClientRect().bottom - element.getBoundingClientRect().top + corps.scrollTop + 16
    : 0;
  return Math.max(
    plein,
    Math.round(total - Math.min(total * APERCU.partMaxi, Math.max(APERCU.mini, visible))),
  );
}

/** Du haut du corps au bas de son dernier bloc, même si le texte a défilé. */
function hauteurDuContenu(corps) {
  const bas = corps.lastElementChild.getBoundingClientRect().bottom;
  return bas - corps.getBoundingClientRect().top + corps.scrollTop + MARGE_BASSE;
}

function deplacer(y, duree) {
  const { element } = ouverte;
  element.style.transition =
    duree && !mouvementReduit() ? `transform ${duree}ms cubic-bezier(.22, 1, .36, 1)` : 'none';
  element.style.transform = `translate3d(0, ${y}px, 0)`;
}

/** Position réelle, même au milieu d'une animation : on peut rattraper la feuille en vol. */
function positionActuelle(element) {
  return new DOMMatrixReadOnly(getComputedStyle(element).transform).m42;
}

// --- Le doigt

function poserLeDoigt(evenement) {
  if (!enFeuille() || !ouverte || evenement.touches.length > 1) {
    geste = null;
    return;
  }
  cancelAnimationFrame(ouverte.glisse);
  const { clientX: x, clientY: y } = evenement.touches[0];
  const surReglage = evenement.target.closest('input[type=range]');
  geste = surReglage
    ? null
    : {
        x,
        y,
        depart: positionActuelle(ouverte.element),
        plein: positionDe('plein'),
        defilement: ouverte.corps.scrollTop,
        surPoignee: !!evenement.target.closest('.poignee'),
        tire: null,
        traces: [],
      };
}

function suivreLeDoigt(evenement) {
  if (!geste) return;
  const { clientX, clientY } = evenement.touches[0];
  const dx = clientX - geste.x;
  const dy = clientY - geste.y;
  if (geste.tire === null) {
    if (Math.hypot(dx, dy) < DECISION && !(dy > 0 && geste.defilement <= 0)) return;
    geste.tire = deplaceLaFeuille(dx, dy);
    if (!geste.tire) {
      geste = null; // le navigateur s'occupe du défilement, ou du geste de retour
      return;
    }
  }
  if (evenement.cancelable) evenement.preventDefault();
  geste.traces.push({ instant: evenement.timeStamp, y: clientY });
  if (geste.traces.length > 6) geste.traces.shift();
  poserFeuille(geste.depart + dy);
}

/** Vrai si le doigt tire la feuille ; faux s'il fait défiler le texte ou glisse de côté. */
function deplaceLaFeuille(dx, dy) {
  if (Math.abs(dx) > Math.abs(dy)) return false;
  if (geste.surPoignee || geste.depart > geste.plein + 1) return true;
  return dy > 0 && geste.defilement <= 0;
}

/** La feuille suit le doigt ; arrivée en haut, le texte prend le relais dans le même geste. */
function poserFeuille(y) {
  const { plein, defilement } = geste;
  const depasse = Math.max(0, plein - y);
  deplacer(Math.max(plein, y), 0);
  if (!geste.surPoignee) ouverte.corps.scrollTop = defilement + depasse;
}

function leverLeDoigt() {
  const fini = geste;
  geste = null;
  if (!fini?.tire || !ouverte) return;
  const vitesse = vitesseDe(fini.traces); // px par ms, positive vers le bas
  const y = positionActuelle(ouverte.element);
  if (y <= fini.plein + 1 && vitesse < 0) {
    changerHauteur('plein', 0);
    lancerLeTexte(-vitesse);
    return;
  }
  const arrivee = choisirArrivee(y + vitesse * ELAN, vitesse, fini.depart);
  if (!arrivee) {
    fermerFeuille(ouverte.element);
    return;
  }
  const distance = Math.abs(positionDe(arrivee) - y);
  const duree = Math.abs(vitesse) > 0.2 ? (2.2 * distance) / Math.abs(vitesse) : DUREE.maxi;
  changerHauteur(arrivee, Math.min(DUREE.maxi, Math.max(DUREE.mini, duree)));
}

function vitesseDe(traces) {
  const recentes = traces.filter(t => t.instant > (traces.at(-1)?.instant ?? 0) - 100);
  if (recentes.length < 2) return 0;
  const [premiere, derniere] = [recentes[0], recentes.at(-1)];
  return (derniere.y - premiere.y) / Math.max(1, derniere.instant - premiere.instant);
}

/** Hauteur la plus proche du point visé, ou null pour fermer. */
function choisirArrivee(visee, vitesse, depart) {
  const { hauteurs, element } = ouverte;
  const places = hauteurs.map(hauteur => ({ hauteur, y: positionDe(hauteur) }));
  const basse = places[0];
  const visible = element.offsetHeight - basse.y;
  if (visee > basse.y + visible * 0.42 && depart >= basse.y - 40) return null;
  if (visee > basse.y + visible * 0.8) return null;
  places.sort((a, b) => Math.abs(a.y - visee) - Math.abs(b.y - visee));
  const partiVersLeBas = vitesse > 0.35;
  const plusBas = places.filter(p => p.y > depart + 1);
  if (partiVersLeBas && places[0].y <= depart + 1 && plusBas.length) return plusBas[0].hauteur; // un petit coup suffit
  return places[0].hauteur;
}

/** Le défilement continue sur son élan quand le doigt quitte l'écran. */
function lancerLeTexte(vitesse) {
  const { corps } = ouverte;
  let position = corps.scrollTop;
  let precedent = performance.now();
  const avancer = maintenant => {
    const dt = Math.min(40, maintenant - precedent);
    precedent = maintenant;
    position += vitesse * dt;
    vitesse *= Math.exp(-FROTTEMENT * dt);
    corps.scrollTop = position;
    if (vitesse > 0.02 && ouverte?.corps === corps) ouverte.glisse = requestAnimationFrame(avancer);
  };
  ouverte.glisse = requestAnimationFrame(avancer);
}

// --- La place qui reste à l'arbre

/** Partie de l'écran que rien ne couvre, en px : c'est là que la caméra doit placer la personne choisie. */
export function placeLibre() {
  const rubriques = $('.onglets').getBoundingClientRect();
  const aGauche = rubriques.height === innerHeight; // téléphone couché
  const place = {
    haut: basDe('.tete'),
    bas: innerHeight,
    gauche: aGauche ? rubriques.right : 0,
    droite: innerWidth,
  };
  if (!ouverte) return place;
  if (!enFeuille()) return { ...place, droite: innerWidth - ouverte.element.offsetWidth };
  const base = rubriques.top;
  const visible =
    ouverte.element.offsetHeight - (ouverte.hauteur === 'plein' ? positionDe('moitie') : ouverte.y);
  return { ...place, bas: base - visible };
}

/** La même chose sur la carte, qui a en plus la frise des années et la liste des régions. */
export function placeSurLaCarte() {
  const place = placeLibre();
  const rubriques = $('.onglets').getBoundingClientRect();
  if (rubriques.bottom < innerHeight / 2) place.haut = rubriques.bottom; // la légende des siècles ne gêne pas
  if (rubriques.top > innerHeight / 2) place.bas = Math.min(place.bas, rubriques.top);
  if (ouverte && !GRAND_ECRAN.matches) return place;
  const frise = $('#chronologie').getBoundingClientRect();
  const regions = $('#berceaux').getBoundingClientRect();
  if (frise.height) place.bas = Math.min(place.bas, frise.top);
  // l'histoire pose sa légende et ses phrases au-dessus de la frise
  for (const n of [$('#familles'), $('#recit')])
    if (!n.hidden) place.bas = Math.min(place.bas, n.getBoundingClientRect().top);
  if (!regions.height) return place;
  if (regions.right <= frise.left)
    place.gauche = regions.right; // ordinateur : en colonne, à côté de la frise
  else place.bas = Math.min(place.bas, regions.top); // ailleurs : en ligne, au-dessus d'elle
  return place;
}

function basDe(selecteur) {
  return $(selecteur).getBoundingClientRect().bottom;
}
