// Ce qui est à l'écran : planter l'arbre, passer du chêne à la carte ou à l'arbre classique, choisir une
// personne, filtrer.
import * as THREE from 'three';
import { app, filtre, reinitialiserFiltre } from '../app.js';
import { construireFamille } from '../genealogie/famille.js';
import { Chene } from '../scene/chene.js';
import { Carte } from '../scene/carte.js';
import { $, element, message, cacherMessage, pluriel } from './page.js';
import { empiler, depiler } from './retour.js';
import { enFeuille, estOuverte, hauteurFeuille, placeLibre, placeSurLaCarte } from './feuille.js';
import { arreterLecture, demarrerPousse, lectureEnCours } from './lecture.js';
import { montrerFiche, cacherFiche } from './fiche.js';
import { refleterRappels } from './rappels.js';
import { remplirLegendes } from './legendes.js';
import { dresserTableau, montrerTableau, quitterTableau } from './tableau.js';
import { journal } from '../partage/journal.js';
import { completerAtlas } from '../partage/depots.js';

const ATTENTE_CARTE = 7500; // ms : la carte se prépare en coulisse pendant qu'on admire le chêne
const ENTREE = { pousse: 5.6, retard: 0.9, recul: 5.2 }; // s : l'arbre pousse, la caméra recule
const AVANT_RECUL = 950; // ms, et les noms s'allument

const tous = selecteur => document.querySelectorAll(selecteur);
/** Identifiant de la vue d'ensemble : toute l'Europe. */
export const carteEntiere = (carte = app.carte) => carte.zones[0].id;
const souffler = () => new Promise(fini => setTimeout(fini, 30)); // laisse la page se redessiner
export const enHexa = couleur => '#' + new THREE.Color(couleur).getHexString();

// --- Planter l'arbre

let enTravaux = false;

/**
 * Construit la famille, le chêne et la carte à partir d'un texte GEDCOM. Une seule construction à la fois.
 * @param racine nom ou identifiant de la personne au pied de l'arbre
 * @param progression fonction (part, texte) pour la jauge d'accueil
 * @param options.sousArbre ne dessine que la famille de la racine : les fiches et la recherche gardent tout le monde
 * @param options.garderFiche laisse la fiche ouverte : elle va être redessinée
 * @param options.zone partie de la carte à montrer, si c'est elle qui est à l'écran ; l'Europe sinon
 */
export async function planter(gedcom, racine, progression = null, options = {}) {
  if (enTravaux) throw new Error('un arbre est déjà en train de pousser');
  enTravaux = true;
  let ancien = null;
  try {
    const famille = await lireFamille(gedcom, racine); // en cas d'erreur, l'arbre en place ne bouge pas
    const { sousArbre = false } = options;
    const dessinee = sousArbre
      ? construireFamille(gedcom, app.atlas, { racine: famille.racine.id, sousArbre })
      : famille;
    const nom = app.univers?.nom ?? new URLSearchParams(location.search).get('univers');
    ancien = arracher();
    Object.assign(app, { famille, dessinee });
    if (!journal.autreFichier) app.depart ??= famille.racine.id;
    if (!sousArbre) depiler('base');
    reinitialiserFiltre();
    await construireUnivers(nom, progression, options);
    if (ancien) app.scene.image(0); // le nouveau chêne reprend les effets de l’ancien, encore en mémoire
  } finally {
    ancien?.libererEffets();
    enTravaux = false;
  }
}

/** En ligne, un lieu ajouté depuis peu manque au résumé : il faut alors toutes les communes pour le placer. */
async function lireFamille(gedcom, racine) {
  const famille = construireFamille(gedcom, app.atlas, { racine });
  if (!app.atlas.incomplet()) return famille;
  try {
    await completerAtlas(app.atlas);
  } catch (erreur) {
    console.error(erreur); // sans réseau, ces lieux manquent sur la carte, et rien d'autre
    return famille;
  }
  return construireFamille(gedcom, app.atlas, { racine });
}

/** Retire l’arbre en place et rend l’ancien chêne, qui n’a plus que ses effets. */
function arracher() {
  arreterLecture();
  if (app.scene.univers) {
    app.scene.univers = null;
    app.scene.etiquettes.vider();
  }
  app.chene?.libererFormes();
  app.carte?.detruire();
  return app.chene;
}

async function construireUnivers(nom, progression, { garderFiche = false, zone = null }) {
  const surCarte = nom === 'carte';
  progression?.(0.5, 'Le chêne prend racine…');
  await souffler();
  app.chene = new Chene(app.dessinee, app.scene);
  app.chene.libre = partLibre;
  app.chene.place = placeLibre;
  progression?.(0.8, 'Les bourgeons s’allument…');
  await souffler();
  app.carte = new Carte(app.dessinee, app.scene, app.atlas);
  app.carte.decaler = decaler;
  app.carte.placeLibre = placeSurLaCarte;
  dresserTableau(app.dessinee);
  if (surCarte) await app.carte.charger(zone ?? carteEntiere());
  habiller();
  if (!garderFiche) cacherFiche();
  const enTroisD = surCarte ? app.carte : app.chene; // sous l'arbre classique, le chêne reste prêt
  app.univers = nom === 'arbre' ? app.tableau : enTroisD;
  if (progression) await app.scene.preparer(enTroisD);
  await app.scene.montrer(enTroisD, true);
  preparerCarte(app.carte, surCarte ? 0 : ATTENTE_CARTE);
  refleterUnivers();
  appliquer();
  if (app.univers === app.tableau) await montrerTableau({ immediat: true });
}

/** Part de la hauteur que la feuille laisse à l'arbre ; 0 quand la fiche est à côté. */
function partLibre() {
  if (!enFeuille()) return 0;
  const { haut, bas } = placeLibre();
  return (bas - haut) / innerHeight;
}

async function preparerCarte(carte, attente) {
  await new Promise(fini => setTimeout(fini, attente));
  if (carte !== app.carte || carte.zone) return;
  try {
    await carte.charger(carteEntiere(carte));
    if (carte === app.carte) await app.scene.preparer(carte);
  } catch (erreur) {
    console.error(erreur); // on réessaiera quand la carte sera demandée
  }
}

/** Entrée en scène : l'arbre pousse pendant que la caméra recule. */
export function entrerEnScene() {
  if (app.univers !== app.chene || app.scene.calme) return;
  const chene = app.chene;
  const { scene } = app;
  scene.placer(chene.vueSur(app.famille.racine.id));
  demarrerPousse(ENTREE.pousse, ENTREE.retard);
  scene.etiquettes.actif = false;
  scene.etiquettes.vider();
  setTimeout(() => {
    scene.etiquettes.actif = true;
    if (app.univers === chene && lectureEnCours() === 'pousse')
      scene.volerVers(chene.vueInitiale(), ENTREE.recul);
  }, AVANT_RECUL);
}

/**
 * Met quelqu'un à la base de l'arbre, avec sa seule famille autour. La personne de départ retrouve tout le monde.
 * Le bouton retour du téléphone y ramène. « choisir » : la personne dont la fiche s'ouvre ensuite.
 */
export async function recentrerSur(id, { choisir = null } = {}) {
  const sousArbre = !journal.autreFichier && id !== app.depart;
  message(sousArbre ? 'L’arbre repousse autour de cette personne…' : 'Toute la famille revient…', 0);
  await souffler();
  try {
    await planter(journal.gedcom, id, null, { sousArbre });
    if (sousArbre) empiler('base', () => recentrerSur(app.depart));
    cacherMessage();
    if (choisir) selectionner(choisir);
    else entrerEnScene();
  } catch (erreur) {
    console.error(erreur);
    message(`Impossible de replanter l’arbre : ${erreur.message}`, 6000);
  }
}

/** Replante l'arbre après un ajout, sans que la vue, la saison, la fiche ou les filtres ne bougent. */
export async function replanterSurPlace(gedcom) {
  while (enTravaux) await souffler();
  const { scene, chene, carte } = app;
  const vue = { position: scene.camera.position.clone(), cible: scene.controles.target.clone() };
  const remettreFiltres = retenirFiltres();
  const sousArbre = app.dessinee !== app.famille;
  await planter(gedcom, app.famille.racine.id, null, { garderFiche: true, zone: carte.zone, sousArbre });
  if (chene.saisonCible != null) app.chene.saisonCible = chene.saisonCible;
  app.chene.feuiller(chene.feuillu);
  if (chene.aplatCible) {
    app.chene.aplatir(true);
    app.chene.uni.uAplat.value = 1; // tout de suite : il l'était déjà
  }
  if (carte.aplatCible) app.carte.aplatir(true);
  remettreFiltres();
  scene.univers.reglerControles(scene.controles);
  scene.placer(vue);
  refleterUnivers();
  appliquer();
}

/** Retient les filtres en cours ; rend de quoi les remettre sur le nouvel arbre, où tout a pu changer de rang. */
function retenirFiltres() {
  const avant = { ...filtre };
  const tete = app.famille.lignees[avant.lignee]?.tete;
  const toutesGenerations = avant.generations >= app.famille.generations;
  const derniereAnnee = avant.annee >= app.carte.annees[1];
  return () => {
    const { generations, lignees } = app.famille;
    filtre.siecle = avant.siecle;
    filtre.lignee = tete ? (lignees.find(l => l.tete === tete)?.index ?? null) : avant.lignee;
    filtre.generations = toutesGenerations ? generations : Math.min(avant.generations, generations);
    $('#generations').value = filtre.generations;
    if (!derniereAnnee) changerAnnee(avant.annee, { muet: true });
  };
}

// --- Titres, légendes et zones, selon la famille

function habiller() {
  const { P, ancetres, generations, alertes, allege } = app.famille;
  document.title = nommerLArbre(app.famille);
  const [montrees, total] = [app.dessinee.P.size, allege?.total ?? P.size];
  const personnes = pluriel(montrees, 'personne') + (montrees < total ? ` sur ${total}` : '');
  const nombreAncetres = ancetres.length > 1 ? pluriel(ancetres.length - 1, 'ancêtre') : '';
  $('#surtitre').textContent = [personnes, nombreAncetres].filter(Boolean).join(', ');
  $('#allege').textContent = decrireAllegement(app.famille);
  $('#allege').hidden = !allege;
  $('#nom-racine').textContent = document.title;
  remplirLegendes();
  Object.assign($('#generations'), { max: generations, min: 1, value: generations });
  $('#reglage-generations').hidden = generations < 2;
  $('#alertes').hidden = !alertes.length;
  $('#alertes small').textContent = `${pluriel(alertes.length, 'point')} à confirmer avec les actes`;
  const frise = $('#temps');
  [frise.min, frise.max] = app.carte.annees;
  changerAnnee(+frise.max, { muet: true });
  habillerCarte();
}

/** « Arbre généalogique de Marie » : le nom du site, partout le même. */
export function nommerLArbre({ racine, de }) {
  return `Arbre généalogique ${de({ nomComplet: racine.usuel || racine.nomComplet })}`;
}

/** Un très grand arbre n'est montré qu'en partie, pour rester fluide : on le dit. Chaîne vide s'il est entier. */
export function decrireAllegement({ allege, racine, de }) {
  if (!allege) return '';
  return `L’arbre montre les ${allege.gardees} personnes les plus proches ${de(racine)}, sur ${allege.total}.`;
}

function habillerCarte() {
  const { zones, tousLieux, nbSitues } = app.carte;
  const boutons = zones.map(zone => {
    const b = element(
      'button',
      { type: 'button', onclick: () => choisirZone(zone.id) },
      zone.nom,
      element('small', {}, zone.detail),
    );
    b.dataset.zone = zone.id;
    return b;
  });
  const situation = element('canvas', {
    id: 'situation',
    width: 176,
    height: 176,
    'aria-hidden': 'true',
    hidden: true,
  });
  const accent = element('p', { id: 'accent', className: 'accent' });
  $('#berceaux').replaceChildren(element('p', {}, 'Choisir une région'), ...boutons, situation, accent);
  $('#tous-lieux small').textContent =
    `${pluriel(tousLieux.length, 'lieu', 'lieux')}, ` +
    `${pluriel(nbSitues, 'personne située', 'personnes situées')} sur la carte`;
}

/** Met les boutons en accord avec l'univers affiché et le panneau ouvert. */
export function refleterUnivers() {
  const { carte, chene, tableau, univers } = app;
  const surCarte = univers === carte;
  const aPlat = !!univers.aplatCible;
  const enAtelier = estOuverte($('#atelier'));
  $('#u-chene').setAttribute('aria-pressed', univers === chene && !enAtelier);
  $('#u-arbre').setAttribute('aria-pressed', univers === tableau && !enAtelier);
  $('#u-carte').setAttribute('aria-pressed', surCarte && !enAtelier);
  $('#u-atelier').setAttribute('aria-pressed', enAtelier);
  $('#ouvrir-reglages').setAttribute('aria-expanded', estOuverte($('#reglages')));
  $('#ensemble span').textContent = surCarte ? 'Toute la carte' : 'Tout l’arbre';
  $('#chronologie').hidden = !surCarte;
  $('#berceaux').hidden = !surCarte || carte.zones.length < 2;
  for (const n of tous('[data-univers]')) n.hidden = !n.dataset.univers.split(' ').includes(univers.nom);
  if (univers === tableau) $('#deplier').hidden = !tableau.pliable;
  $('#deplier span').textContent = tableau.tout ? 'Ancêtres seuls' : 'Toute la famille';
  for (const b of tous('[data-saison]'))
    b.setAttribute('aria-pressed', +b.dataset.saison === (chene.saisonCible ?? 1));
  $('#feuillage').setAttribute('aria-checked', chene.feuillu);
  $('#aplat').setAttribute('aria-pressed', aPlat);
  $('#aplat span').textContent = aPlat ? 'Vue en relief' : 'Vue à plat';
  refleterZones(carte.zone);
  if (carte.zone) refleterSituation();
}

function refleterZones(choisie) {
  for (const b of tous('[data-zone]')) b.setAttribute('aria-pressed', b.dataset.zone === choisie);
}

function refleterSituation() {
  const situation = $('#situation');
  situation.hidden = !app.carte.situer(situation);
  $('#accent').textContent = `Relief accentué ${String(app.carte.accent).replace('.', ',')} fois`;
}

// --- Filtres

/** Transmet les filtres au chêne, à la carte et à l'arbre classique, et les montre dans les boutons. */
export function appliquer() {
  app.chene.appliquer(filtre);
  app.carte.appliquer(filtre);
  app.tableau.appliquer(filtre);
  $('#gen-texte').textContent = pluriel(filtre.generations, 'génération');
  remplirCurseur($('#generations'));
  for (const b of tous('[data-siecle]')) b.setAttribute('aria-pressed', +b.dataset.siecle === filtre.siecle);
  for (const b of tous('[data-lignee]')) b.setAttribute('aria-pressed', +b.dataset.lignee === filtre.lignee);
  for (const b of tous('[data-nom]')) b.setAttribute('aria-pressed', b.dataset.nom === filtre.lignee);
  $('#elargie').setAttribute('aria-checked', filtre.elargie);
  refleterRappels();
  app.scene.reveiller();
}

/** annee : à virgule pendant l'histoire ; la frise, elle, ne montre que des années entières. */
export function changerAnnee(annee, { muet = false } = {}) {
  filtre.annee = annee;
  const entiere = Math.floor(annee);
  if (muet || $('#annee').textContent !== String(entiere)) {
    $('#temps').value = entiere;
    $('#annee').textContent = entiere;
    remplirCurseur($('#temps'));
  }
  if (!muet) app.carte.appliquer(filtre);
  app.scene.reveiller();
}

/** Colorie la partie gauche d'un curseur (variable CSS --p). */
function remplirCurseur(curseur) {
  const part = (curseur.value - curseur.min) / Math.max(1, curseur.max - curseur.min);
  curseur.style.setProperty('--p', part * 100 + '%');
}

export function toutDeselectionner() {
  Object.assign(filtre, { selection: null, lignee: null, chemin: 'racine' });
  cacherFiche();
  appliquer();
}

// --- Passer du chêne à la carte ou à l'arbre classique

function pannePourCarte(erreur) {
  console.error(erreur);
  message(
    'Le relief ne se charge pas. Vérifiez la connexion, ou que le programme de l’arbre est ouvert.',
    7000,
  );
}

export async function allerA(univers, { viser = true } = {}) {
  if (app.univers === univers) return;
  const avant = app.univers;
  arreterLecture();
  app.univers = univers;
  if (app.scene.cinema) quitterCinema();
  refleterUnivers();
  try {
    if (univers === app.carte && !app.carte.zone) await chargerCarte();
    refleterUnivers();
    if (app.univers !== univers) return; // l'utilisateur a déjà changé d'avis
    await changerDImage(avant, univers);
    if (app.univers !== univers || !filtre.selection) return;
    montrerFiche(app.famille.P.get(filtre.selection));
    if (viser) await viserSelection();
  } catch (erreur) {
    if (app.univers === univers && univers !== app.tableau && app.scene.univers !== univers) {
      app.univers = avant;
      refleterUnivers();
    }
    app.scene.fondre(1, 300);
    pannePourCarte(erreur);
  }
}

async function changerDImage(avant, univers) {
  const { scene, tableau } = app;
  if (univers === tableau) return montrerTableau();
  scene.enPause = false;
  await scene.montrer(univers, avant === tableau); // sous l'arbre classique, la 3D change sans se voir
  if (avant === tableau) await quitterTableau();
}

async function chargerCarte() {
  message('La carte prend du relief…', 0);
  try {
    await app.carte.charger(carteEntiere());
    await app.scene.preparer(app.carte);
  } finally {
    cacherMessage();
  }
}

/** Emmène la vue sur une partie de la carte, ou sur l'Europe entière. */
export async function choisirZone(zone) {
  const { carte } = app;
  arreterLecture();
  if (app.univers !== carte) await allerA(carte, { viser: false });
  if (app.univers !== carte) return;
  refleterZones(zone); // le bouton touché s'allume dès le départ
  try {
    await carte.plonger(zone);
    carte.appliquer(filtre);
  } catch (erreur) {
    pannePourCarte(erreur);
  }
  refleterUnivers();
}

/** Montre tout l'arbre, la lignée choisie, ou toute la partie de la carte que l'on regarde. */
export function montrerEnsemble(duree) {
  if (app.univers === app.tableau) app.tableau.voirEnsemble(duree);
  else if (app.univers === app.chene) app.scene.volerVers(app.chene.vueDuChoix(), duree);
  else app.carte.plonger(app.carte.zone).catch(pannePourCarte);
}

// --- Choisir une personne

let visee = null; // { hauteur } de la feuille quand la caméra s'est posée ; null dès que l'on tourne la vue soi-même

/** Rend une promesse si la personne n'est pas dans le sous-arbre affiché : toute la famille revient d'abord. */
export function selectionner(id, { voler = true, chemin = 'racine' } = {}) {
  const personne = app.famille.P.get(id);
  if (!personne) return;
  if (!app.dessinee.P.has(id)) return recentrerSur(app.depart, { choisir: id });
  if (lectureEnCours() === 'pousse') arreterLecture();
  Object.assign(filtre, { selection: id, chemin, lignee: null });
  apresUneFiche = true;
  rendreVisible(personne);
  if (!lectureEnCours()) $('#recit').hidden = true;
  appliquer();
  visee = null;
  montrerFiche(personne);
  if (voler) viserSelection().catch(pannePourCarte);
}

/** Lève les filtres qui cacheraient la personne choisie. */
function rendreVisible(personne) {
  if (!personne.ancetre) filtre.elargie = true;
  if (personne.ancetre && personne.gen > filtre.generations) {
    filtre.generations = personne.gen;
    $('#generations').value = personne.gen;
  }
  if (filtre.siecle && personne.siecle !== filtre.siecle) filtre.siecle = 0;
}

async function viserSelection() {
  visee = { hauteur: hauteurFeuille() };
  if (app.univers === app.tableau) app.tableau.viser(filtre.selection);
  else if (app.univers === app.chene) app.scene.volerVers(decaler(app.chene.vueSur(filtre.selection)));
  else await app.carte.viserPersonne(filtre.selection);
  refleterUnivers();
}

/** La main de l'utilisateur sur la vue : on ne la recadre plus à sa place. */
export function oublierVisee() {
  visee = null;
}

/** Garde la personne choisie au milieu de la place libre quand la feuille monte ou descend. */
export function recadrer() {
  if (app.univers === app.chene && !filtre.selection) recadrerEnsemble();
  const hauteur = hauteurFeuille();
  if (!visee || !enFeuille() || !estOuverte($('#fiche')) || hauteur === visee.hauteur || hauteur === 'plein')
    return;
  viserSelection().catch(pannePourCarte);
}

let zoneVue = ''; // la place libre au dernier panneau ouvert ou fermé, quand personne n'est choisi
let apresUneFiche = false; // on vient de regarder quelqu'un : la caméra n'est plus devant l'arbre entier

/**
 * Personne n'est choisi : quand un panneau s'ouvre ou se ferme, l'arbre entier se loge dans la place qui reste.
 * Quand une fiche se ferme, on revient à l'arbre entier, sauf si l'on a tourné la vue soi-même.
 */
function recadrerEnsemble() {
  if (app.scene.cinema || lectureEnCours()) return;
  const { bas, gauche, droite } = placeLibre();
  const zone = [bas, gauche, droite].map(Math.round).join(' ');
  const enPlace = apresUneFiche ? !visee : zone === zoneVue;
  zoneVue = zone;
  apresUneFiche = false;
  visee = null;
  if (!enPlace) montrerEnsemble(1.2);
}

/** Décale la visée pour que la personne soit au milieu de ce que la fiche laisse voir. */
function decaler(vue) {
  const place = placeLibre();
  const bras = vue.position.clone().sub(vue.cible);
  const demiHauteur = bras.length() * Math.tan((app.scene.camera.fov * Math.PI) / 360);
  const versLaGauche = 1 - (place.gauche + place.droite) / innerWidth; // parts d'un demi-écran
  const versLeHaut = enFeuille() ? 1 - (place.haut + place.bas) / innerHeight : 0;
  const glissement = glisserDeCote(bras, demiHauteur, versLaGauche).add(
    glisserVersLeHaut(bras, demiHauteur, versLeHaut),
  );
  vue.cible.add(glissement);
  vue.position.add(glissement);
  return vue;
}

function glisserDeCote(bras, demiHauteur, part) {
  return new THREE.Vector3(0, 1, 0)
    .cross(bras)
    .normalize()
    .multiplyScalar(part * demiHauteur * app.scene.camera.aspect);
}

function glisserVersLeHaut(bras, demiHauteur, part) {
  if (app.univers !== app.carte) return new THREE.Vector3(0, -part * demiHauteur, 0);
  // sur la carte, on glisse le long de la table : l'angle de vue change la distance à parcourir
  const distance = bras.length();
  const elevation = Math.asin(Math.min(1, bras.y / distance));
  const ouverture = Math.atan((part * demiHauteur) / distance);
  const pas = distance * (Math.sin(elevation) / Math.tan(elevation - ouverture) - Math.cos(elevation));
  return new THREE.Vector3(bras.x, 0, bras.z).normalize().multiplyScalar(pas);
}

// --- Cinéma, image seule et vue à plat

export function basculerPlat(aPlat) {
  app.univers.aplatir(aPlat);
  app.univers.reglerControles(app.scene.controles);
  montrerEnsemble(1.9);
  refleterUnivers();
}

export const interfaceMasquee = () => document.body.classList.contains('nu');

/** Cache ou montre tout ce qui entoure l'image. Le bouton retour du téléphone la fait revenir. */
export function montrerInterface(visible) {
  document.body.classList.toggle('nu', !visible);
  if (visible) depiler('image');
  else empiler('image', () => (app.scene.cinema ? quitterCinema() : montrerInterface(true)));
}

export function lancerCinema() {
  toutDeselectionner();
  basculerCinema(true);
  if (app.univers.aplatCible) basculerPlat(false);
  else montrerEnsemble(2.6);
  message('Mode cinéma. Touchez l’écran pour revenir.', 2600);
}

export function quitterCinema() {
  basculerCinema(false);
}

function basculerCinema(actif) {
  app.scene.cinema = actif;
  $('#cinema').setAttribute('aria-pressed', actif);
  montrerInterface(!actif);
}
