// Ce qui est à l'écran : planter l'arbre, passer du chêne à la carte, choisir une personne, filtrer.
import * as THREE from 'three';
import { app, filtre, reinitialiserFiltre } from '../app.js';
import { construireFamille, nomSiecle, ROMAINS } from '../genealogie/famille.js';
import { Chene, couleurSiecle, couleurLignee } from '../scene/chene.js';
import { Carte } from '../scene/carte.js';
import { $, element, fermerDialogue, message, cacherMessage, ouvrirDialogue, pluriel } from './page.js';
import { empiler, depiler } from './retour.js';
import { enFeuille, estOuverte, hauteurFeuille, placeLibre, placeSurLaCarte } from './feuille.js';
import { arreterLecture, demarrerPousse, lectureEnCours } from './lecture.js';
import { montrerFiche, cacherFiche } from './fiche.js';
import { refleterRappels } from './rappels.js';
import { commencerBranche } from './atelier.js';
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
 * @param options.garderFiche laisse la fiche ouverte : elle va être redessinée
 * @param options.zone partie de la carte à montrer, si c'est elle qui est à l'écran ; l'Europe sinon
 */
export async function planter(gedcom, racine, progression = null, options = {}) {
  if (enTravaux) throw new Error('un arbre est déjà en train de pousser');
  enTravaux = true;
  let ancien = null;
  try {
    const famille = await lireFamille(gedcom, racine); // en cas d'erreur, l'arbre en place ne bouge pas
    const surCarte = app.univers
      ? app.univers === app.carte
      : new URLSearchParams(location.search).get('univers') === 'carte';
    ancien = arracher();
    app.famille = famille;
    reinitialiserFiltre();
    await construireUnivers(surCarte, progression, options);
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

async function construireUnivers(surCarte, progression, { garderFiche = false, zone = null }) {
  progression?.(0.5, 'Le chêne prend racine…');
  await souffler();
  app.chene = new Chene(app.famille, app.scene);
  app.chene.libre = partLibre;
  app.chene.place = placeLibre;
  progression?.(0.8, 'Les bourgeons s’allument…');
  await souffler();
  app.carte = new Carte(app.famille, app.scene, app.atlas);
  app.carte.decaler = decaler;
  app.carte.placeLibre = placeSurLaCarte;
  if (surCarte) await app.carte.charger(zone ?? carteEntiere());
  habiller();
  if (!garderFiche) cacherFiche();
  app.univers = surCarte ? app.carte : app.chene;
  if (progression) await app.scene.preparer(app.univers);
  await app.scene.montrer(app.univers, true);
  preparerCarte(app.carte, surCarte ? 0 : ATTENTE_CARTE);
  refleterUnivers();
  appliquer();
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

export async function recentrerSur(id) {
  message('L’arbre repousse autour de cette personne…', 0);
  await souffler();
  try {
    await planter(journal.gedcom, id);
    cacherMessage();
    entrerEnScene();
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
  await planter(gedcom, app.famille.racine.id, null, { garderFiche: true, zone: carte.zone });
  if (chene.saisonCible != null) app.chene.saisonCible = chene.saisonCible;
  app.chene.feuiller(chene.feuillu);
  if (chene.aplatCible) {
    app.chene.aplatir(true);
    app.chene.uni.uAplat.value = 1; // tout de suite : il l'était déjà
  }
  if (carte.aplatCible) app.carte.aplatir(true);
  remettreFiltres();
  app.univers.reglerControles(scene.controles);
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
  const { racine, P, ancetres, generations, alertes, lignees, allege } = app.famille;
  document.title = `L’arbre ${app.famille.de({ nomComplet: racine.usuel || racine.nomComplet })}`;
  const personnes = pluriel(P.size, 'personne') + (allege ? ` sur ${allege.total}` : '');
  $('#surtitre').textContent = `${personnes}, ${pluriel(ancetres.length - 1, 'ancêtre')}`;
  $('#allege').textContent = decrireAllegement(app.famille);
  $('#allege').hidden = !allege;
  $('#nom-racine').textContent = racine.nomComplet;
  const branches = () => [
    ...lignees.filter(l => !l.attente).map(boutonLignee),
    ...lignees.filter(l => l.attente).map(boutonAttente),
  ];
  for (const zone of tous('[data-legende=siecles]')) zone.replaceChildren(...boutonsSiecles());
  for (const zone of tous('[data-legende=lignees]')) zone.replaceChildren(...branches());
  const horsBranches = compterHorsBranches();
  $('#hors-branches').textContent = `Hors des branches : ${horsBranches}.`;
  $('#hors-branches').hidden = !horsBranches;
  Object.assign($('#generations'), { max: generations, min: 1, value: generations });
  $('#reglage-generations').hidden = generations < 2;
  $('#alertes').hidden = !alertes.length;
  $('#alertes small').textContent = `${pluriel(alertes.length, 'point')} à confirmer avec les actes`;
  const frise = $('#temps');
  [frise.min, frise.max] = app.carte.annees;
  changerAnnee(+frise.max, { muet: true });
  habillerCarte();
}

/** Un très grand arbre n'est montré qu'en partie, pour rester fluide : on le dit. Chaîne vide s'il est entier. */
export function decrireAllegement({ allege, racine, de }) {
  if (!allege) return '';
  return `L’arbre montre les ${allege.gardees} personnes les plus proches ${de(racine)}, sur ${allege.total}.`;
}

function boutonsSiecles() {
  const dates = [...app.famille.P.values()].filter(p => !p.estimee);
  const siecles = [...new Set(dates.map(p => p.siecle))].sort((a, b) => b - a);
  return siecles.map(siecle => {
    const b = boutonLegende(`${ROMAINS[siecle] ?? siecle}ᵉ`, nomSiecle(siecle), couleurSiecle(siecle), () => {
      filtre.siecle = filtre.siecle === siecle ? 0 : siecle;
      appliquer();
    });
    b.dataset.siecle = siecle;
    return b;
  });
}

function boutonLignee({ index, titre, precision, effectif }) {
  const detail = [precision, pluriel(effectif, 'personne')].filter(Boolean).join(', ');
  const texte = element('span', {}, titre, element('small', {}, detail));
  const b = boutonLegende(texte, '', couleurLignee(index), () => choisirLignee(index));
  b.dataset.lignee = index;
  return b;
}

/** Éclaire une lignée et s'en approche. Choisie une seconde fois, elle rend l'arbre entier. */
function choisirLignee(index) {
  const lignee = filtre.lignee === index ? null : index;
  toutDeselectionner();
  Object.assign(filtre, { lignee, siecle: 0 });
  appliquer();
  if (app.univers === app.chene) montrerEnsemble();
}

/** Les lignées portent le nom du grand-père ou de la grand-mère dont elles partent. */
export function proposerLignees() {
  const { lignees, P } = app.famille;
  const boutons = lignees.map(lignee => {
    if (lignee.attente) return boutonAttente(lignee);
    const { nomComplet } = P.get(lignee.tete);
    const b = boutonLignee({ ...lignee, titre: nomComplet });
    b.addEventListener('click', fermerDialogue);
    b.setAttribute('aria-pressed', filtre.lignee === lignee.index);
    return b;
  });
  ouvrirDialogue(
    'Voir une lignée',
    [
      element('p', {}, 'Choisissez un grand-parent : sa famille s’éclaire et l’arbre s’en approche.'),
      element('div', { className: 'legende lignees' }, boutons),
    ],
    { petite: true },
  );
}

/** Une branche qui n'a encore personne : la toucher ouvre le même formulaire que dans « Compléter ». */
function boutonAttente({ titre, precision, attente }) {
  return element(
    'button',
    { type: 'button', className: 'attente', onclick: () => commencerBranche(attente) },
    element('i'),
    element('span', {}, titre, element('small', {}, precision)),
  );
}

/** Les personnes qu'aucune branche ne porte : la famille des conjoints, et ceux que le fichier ne relie à personne. */
function compterHorsBranches() {
  const compter = proximite => [...app.famille.P.values()].filter(p => p.proximite === proximite).length;
  const [allies, isoles] = [compter('allie'), compter('aucune')];
  return [allies && `${allies} par alliance`, isoles && `${isoles} sans lien connu`]
    .filter(Boolean)
    .join(', ');
}

function boutonLegende(texte, title, couleur, onclick) {
  const b = element(
    'button',
    { type: 'button', title, onclick, 'aria-pressed': 'false' },
    element('i'),
    texte,
  );
  b.style.setProperty('--c', enHexa(couleur));
  return b;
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
  const { carte, chene, univers } = app;
  const surCarte = univers === carte;
  const aPlat = !!univers.aplatCible;
  const enAtelier = estOuverte($('#atelier'));
  $('#u-chene').setAttribute('aria-pressed', !surCarte && !enAtelier);
  $('#u-carte').setAttribute('aria-pressed', surCarte && !enAtelier);
  $('#u-atelier').setAttribute('aria-pressed', enAtelier);
  $('#ouvrir-reglages').setAttribute('aria-expanded', estOuverte($('#reglages')));
  $('#ensemble span').textContent = surCarte ? 'Toute la carte' : 'Tout l’arbre';
  $('#chronologie').hidden = !surCarte;
  $('#berceaux').hidden = !surCarte || carte.zones.length < 2;
  for (const n of tous('[data-univers]')) n.hidden = n.dataset.univers !== univers.nom;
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

/** Transmet les filtres au chêne et à la carte, et les montre dans les boutons. */
export function appliquer() {
  app.chene.appliquer(filtre);
  app.carte.appliquer(filtre);
  $('#gen-texte').textContent = pluriel(filtre.generations, 'génération');
  remplirCurseur($('#generations'));
  for (const b of tous('[data-siecle]')) b.setAttribute('aria-pressed', +b.dataset.siecle === filtre.siecle);
  for (const b of tous('[data-lignee]')) b.setAttribute('aria-pressed', +b.dataset.lignee === filtre.lignee);
  $('#elargie').setAttribute('aria-checked', filtre.elargie);
  refleterRappels();
  app.scene.reveiller();
}

export function changerAnnee(annee, { muet = false } = {}) {
  filtre.annee = annee;
  $('#temps').value = annee;
  $('#annee').textContent = annee;
  remplirCurseur($('#temps'));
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

// --- Passer du chêne à la carte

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
    await app.scene.montrer(univers);
    if (app.univers !== univers || !filtre.selection) return;
    montrerFiche(app.famille.P.get(filtre.selection));
    if (viser) await viserSelection();
  } catch (erreur) {
    if (app.univers === univers && app.scene.univers !== univers) {
      app.univers = avant;
      refleterUnivers();
    }
    app.scene.fondre(1, 300);
    pannePourCarte(erreur);
  }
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

/** Vue plongeante sur la ville du nid, à la fin de l'histoire. */
export function survolerNid() {
  const { carte } = app;
  const nid = carte.lieux.find(lieu => lieu.nid);
  if (nid) carte.plonger(nid).then(refleterUnivers).catch(pannePourCarte);
}

/** Montre tout l'arbre, la lignée choisie, ou toute la partie de la carte que l'on regarde. */
export function montrerEnsemble(duree) {
  if (app.univers === app.chene) app.scene.volerVers(app.chene.vueDuChoix(), duree);
  else app.carte.plonger(app.carte.zone).catch(pannePourCarte);
}

// --- Choisir une personne

let visee = null; // { hauteur } de la feuille quand la caméra s'est posée ; null dès que l'on tourne la vue soi-même

export function selectionner(id, { voler = true, chemin = 'racine' } = {}) {
  const personne = app.famille.P.get(id);
  if (!personne) return;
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
  if (app.univers === app.chene) app.scene.volerVers(decaler(app.chene.vueSur(filtre.selection)));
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
