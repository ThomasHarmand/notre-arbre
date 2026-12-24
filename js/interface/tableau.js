// L'arbre classique dans la page : l'ouvrir, le quitter, et le toucher, le glisser ou le zoomer.
import { app, filtre } from '../app.js';
import { Tableau } from '../scene/tableau.js';
import { $, ecranTactile, message } from './page.js';
import { feuilleOuverte, fermerFeuille, placeSurLaCarte } from './feuille.js';
import {
  interfaceMasquee,
  montrerInterface,
  oublierVisee,
  refleterUnivers,
  selectionner,
  toutDeselectionner,
} from './affichage.js';
import { commencerBranche } from './atelier.js';

const FONDU = 320; // ms, le même que dans css/tableau.css
const CLIC_MAX = { distance: 8, duree: 600 }; // px et ms : au-delà, on fait glisser l'arbre
const DEUXIEME_TOUCHER = { delai: 320, distance: 34 }; // ms et px, pour zoomer d'un double toucher
const PORTEE = { doigt: 12, souris: 2 }; // px autour d'une case
const MOLETTE = 0.0016; // zoom par cran de molette
const PAVE = 0.011; // zoom au pavé tactile, deux doigts qui s'écartent
const ELAN_MINIMAL = 160; // px par seconde
const ZOOM_AU_CLAVIER = 1.3;
const CLE_CONSEIL = 'arbre-conseil-tableau';
const VUE_ENTIERE_MINIMALE = 0.16; // en dessous, on ne verrait que des points
const REGLE = 24; // px à gauche, pour les numéros des générations

const pause = ms => new Promise(suite => setTimeout(suite, ms));

// --- Ouvrir et quitter

/** Crée l'arbre classique à la première famille, puis lui donne chaque nouvelle famille. */
export function dresserTableau(famille) {
  app.tableau ??= new Tableau($('#tableau'), placeDuTableau);
  app.tableau.recevoir(famille);
}

/** Ce que l'interface laisse voir de l'arbre, sans les boutons ni la légende des noms. */
function placeDuTableau() {
  const place = placeSurLaCarte();
  const boutons = $('#raccourcis').getBoundingClientRect();
  const noms = $('#noms').getBoundingClientRect();
  const enRangee = getComputedStyle($('#raccourcis')).flexDirection.startsWith('row');
  if (enRangee && !feuilleOuverte()) place.bas = Math.min(place.bas, boutons.top);
  // à côté d'une fiche ouverte sur tablette, les boutons ne comptent pas : il ne resterait qu'une bande étroite
  if (!enRangee && boutons.left - place.gauche > innerWidth * 0.45)
    place.droite = Math.min(place.droite, boutons.left);
  if (noms.height) place.bas = Math.min(place.bas, noms.top);
  place.titre = Math.max(place.haut, $('.titre').getBoundingClientRect().bottom);
  place.gauche += REGLE;
  return place;
}

export async function montrerTableau({ immediat = false } = {}) {
  const toile = $('#tableau');
  toile.hidden = false;
  toile.getBoundingClientRect(); // la page note l'état de départ du fondu
  app.tableau.montrer();
  document.body.classList.add('en-tableau');
  if (!immediat) await pause(FONDU);
  if (app.univers !== app.tableau) return;
  app.scene.enPause = true; // la 3D ne dessine plus sous l'arbre
  conseiller();
}

/** La première fois sur cet appareil, dit quoi toucher. */
function conseiller() {
  try {
    if (localStorage.getItem(CLE_CONSEIL)) return;
    localStorage.setItem(CLE_CONSEIL, 'oui');
  } catch {
    return; // mémoire du navigateur interdite : mieux vaut se taire que se répéter
  }
  const geste = ecranTactile() ? 'Touchez' : 'Cliquez sur';
  message(`${geste} une personne, ou un + pour déplier sa famille.`, 5000);
}

/** Rend l'écran à la 3D, déjà prête dessous. */
export async function quitterTableau() {
  document.body.classList.remove('en-tableau');
  await pause(FONDU);
  if (app.univers === app.tableau) return; // on y est revenu entre-temps
  app.tableau.cacher();
  $('#tableau').hidden = true;
}

// --- Plier et déplier

function basculerPastille(foyer) {
  app.tableau.basculerFoyer(foyer);
  apresUnPli();
}

/** Ancêtres directs ou toute la famille. */
export function basculerTouteLaFamille() {
  const { tableau } = app;
  tableau.deplierTout(!tableau.tout);
  apresUnPli();
  const entiere = tableau.vueEnsemble();
  if (entiere.z > VUE_ENTIERE_MINIMALE) tableau.volerVers(tableau.tout ? entiere : tableau.vueOuverture());
}

/** Quelqu'un que l'on vient de cacher ne reste pas choisi. */
function apresUnPli() {
  if (filtre.selection && !app.tableau.cases.has(filtre.selection)) toutDeselectionner();
  refleterUnivers();
}

// --- La souris et le doigt

export function brancherTableau() {
  const toile = $('#tableau');
  const doigts = new Map();
  let geste = null; // { x, y, instant, bouge, traces }
  let dernierToucher = null;

  toile.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    toile.setPointerCapture(e.pointerId);
    app.tableau.arreter();
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const seul = doigts.size === 1;
    geste = { x: e.clientX, y: e.clientY, instant: e.timeStamp, bouge: !seul, traces: [] };
  });

  toile.addEventListener('pointermove', e => {
    if (!doigts.has(e.pointerId)) return survoler(e);
    const avant = situer(doigts);
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const apres = situer(doigts);
    if (!geste.bouge && Math.hypot(apres.x - geste.x, apres.y - geste.y) < CLIC_MAX.distance) return;
    geste.bouge = true;
    app.tableau.deplacer(apres.x - avant.x, apres.y - avant.y);
    if (avant.ecart && apres.ecart) app.tableau.zoomer(apres.ecart / avant.ecart, apres.x, apres.y);
    geste.traces.push({ ...apres, instant: e.timeStamp, doigts: doigts.size });
    if (geste.traces.length > 8) geste.traces.shift();
  });

  const lever = e => {
    if (!doigts.delete(e.pointerId) || doigts.size) return;
    const { bouge, instant, traces } = geste;
    if (bouge) {
      oublierVisee();
      if (e.type === 'pointerup') laisserFiler(traces, e.timeStamp);
      return;
    }
    if (e.type !== 'pointerup' || e.timeStamp - instant > CLIC_MAX.duree) return;
    if (!toucher(e)) dernierToucher = zoomerAuSecond(e, dernierToucher);
  };
  toile.addEventListener('pointerup', lever);
  toile.addEventListener('pointercancel', lever);
  toile.addEventListener('pointerleave', () => app.tableau.survoler(null));
  toile.addEventListener('wheel', tournerLaMolette, { passive: false });
}

/** Le milieu des doigts posés, et leur écart s'ils sont deux. */
function situer(doigts) {
  const [a, b] = doigts.values();
  if (!b) return { ...a, ecart: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, ecart: Math.hypot(a.x - b.x, a.y - b.y) };
}

function laisserFiler(traces, instant) {
  const recentes = traces.filter(t => instant - t.instant < 90 && t.doigts === 1);
  if (recentes.length < 2) return;
  const [premiere, derniere] = [recentes[0], recentes.at(-1)];
  const duree = Math.max(8, derniere.instant - premiere.instant) / 1000;
  const [vx, vy] = [(derniere.x - premiere.x) / duree, (derniere.y - premiere.y) / duree];
  if (Math.hypot(vx, vy) > ELAN_MINIMAL) app.tableau.lancer(vx, vy);
}

/** Rend vrai si l'on a touché quelque chose. */
function toucher(e) {
  if (interfaceMasquee()) {
    montrerInterface(true);
    return true;
  }
  const cible = trouver(e);
  if (cible?.pastille) basculerPastille(cible.pastille);
  else if (cible?.attente) commencerBranche(cible.attente);
  else if (cible) selectionner(cible.id);
  else {
    if (feuilleOuverte()) fermerFeuille(feuilleOuverte());
    if (filtre.selection || filtre.lignee != null) toutDeselectionner();
  }
  return Boolean(cible);
}

const trouver = e =>
  app.tableau.trouver(e.clientX, e.clientY, e.pointerType === 'mouse' ? PORTEE.souris : PORTEE.doigt);

/** Deux touchers rapides au même endroit approchent. Rend le toucher à retenir pour la fois suivante. */
function zoomerAuSecond({ clientX: x, clientY: y, timeStamp }, dernier) {
  const { delai, distance } = DEUXIEME_TOUCHER;
  const deuxieme =
    dernier && timeStamp - dernier.instant < delai && Math.hypot(x - dernier.x, y - dernier.y) < distance;
  if (!deuxieme) return { x, y, instant: timeStamp };
  approcher(1.9, x, y);
  return null;
}

/** Approche en douceur, sans que le point visé ne bouge. */
function approcher(facteur, x, y) {
  const { tableau } = app;
  const depart = { ...tableau.vue };
  tableau.zoomer(facteur, x, y);
  const arrivee = { ...tableau.vue };
  Object.assign(tableau.vue, { x: depart.x, y: depart.y, z: depart.z });
  tableau.volerVers(arrivee, 0.4);
}

function survoler(e) {
  if (e.pointerType !== 'mouse') return;
  const cible = trouver(e);
  $('#tableau').classList.toggle('main', Boolean(cible));
  app.tableau.survoler(cible?.id ?? null, cible?.pastille ?? null);
}

/** La molette approche ; au pavé tactile, deux doigts font glisser et leur écart approche. */
function tournerLaMolette(e) {
  e.preventDefault();
  oublierVisee();
  app.tableau.arreter();
  const pixels = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  if (e.ctrlKey) app.tableau.zoomer(Math.exp(-pixels * PAVE), e.clientX, e.clientY);
  else if (e.deltaX) app.tableau.deplacer(-e.deltaX, -e.deltaY);
  else app.tableau.zoomer(Math.exp(-pixels * MOLETTE), e.clientX, e.clientY);
}

// --- Au clavier : + et - approchent et éloignent

export function zoomerAuClavier(touche) {
  const facteur = { '+': ZOOM_AU_CLAVIER, '=': ZOOM_AU_CLAVIER, '-': 1 / ZOOM_AU_CLAVIER }[touche];
  if (!facteur || app.univers !== app.tableau) return false;
  approcher(facteur, innerWidth / 2, innerHeight / 2);
  return true;
}
