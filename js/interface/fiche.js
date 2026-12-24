// La fiche d'une personne : ce que l'on sait d'elle, sa famille, ses documents et les notes.
import { app, filtre } from '../app.js';
import { avecDe } from '../genealogie/gedcom.js';
import { accorder, majuscule } from '../genealogie/parente.js';
import { ageLe, ecrireAge, resumerVie, unionsDansLOrdre } from '../genealogie/vie.js';
import { couleurSiecle } from '../scene/chene.js';
import { journal, peutEcrire, auteurDe } from '../partage/journal.js';
import {
  $,
  element,
  bouton,
  boutonFermer,
  boutonIcone,
  annoncer,
  dateLongue,
  mouvementReduit,
  pluriel,
} from './page.js';
import { estOuverte, fermerFeuille, hauteurFeuille, ouvrirFeuille } from './feuille.js';
import { allerA, appliquer, enHexa, montrerEnsemble, recentrerSur, selectionner } from './affichage.js';
import { sectionFrise } from './frise.js';
import { ouvrirFiche, ajouterProche, confirmerRetrait } from './formulaires.js';
import { choisirPhoto, sectionDocuments, voirDocument } from './documents.js';
import { ouvrirNotes, sectionNotes } from './notes.js';
import { depiler, empiler } from './retour.js';

const PROCHES_MONTRES = 6; // au-delà, un bouton « et N autres »
const PASSAGES_MAX = 10; // fiches d'avant que le bouton retour du téléphone sait rouvrir
const AGE_AFFICHE = 85; // ans : au-delà, sans décès connu, on ne donne pas d'âge
const MARGE_AJOUT = 56; // px laissés au-dessus de l'ajout que l'on vient de faire

const CHAMPS = {
  nom: 'Nom',
  sexe: 'Sexe',
  naissance: 'Naissance',
  bapteme: 'Baptême',
  mariage: 'Mariage',
  divorce: 'Divorce',
  deces: 'Décès',
  inhumation: 'Inhumation',
  metier: 'Métier',
};

const personne = id => app.famille.P.get(id);

export function cacherFiche() {
  fermerFeuille($('#fiche'));
}

/** Ouvre la fiche, ou la redessine sans changer sa hauteur si elle est déjà ouverte. */
export function montrerFiche(p) {
  const fiche = $('#fiche');
  const corps = fiche.querySelector('.feuille-corps');
  const memePersonne = fiche.dataset.id === p.id && estOuverte(fiche);
  if (estOuverte(fiche) && !memePersonne) retenirPassage(fiche.dataset.id);
  const defilement = memePersonne ? corps.scrollTop : 0;
  const avaitLeFocus = corps.contains(document.activeElement);
  corps.replaceChildren(
    identite(p),
    ...resume(p),
    changerDeBase(p),
    gestes(p),
    ...sectionFrise(p),
    ...famille(p),
    element(
      'div',
      { className: 'volets' },
      fratries(p),
      voletSouvenirs(p),
      voletDocuments(p),
      lienAvecRacine(p),
      explorer(p),
      aVerifier(p),
      origine(p),
    ),
  );
  const premiers = ['.changer-de-base', '.en-bref', '.gestes'].map(quoi => corps.querySelector(quoi));
  premiers.find(Boolean).dataset.finApercu = ''; // ce qui se voit d'abord sur téléphone s'arrête là
  fiche.dataset.id = p.id;
  ouvrirFeuille(fiche, { hauteurs: ['apercu', 'moitie', 'plein'], surFermeture: deselectionner });
  corps.scrollTop = defilement;
  if (avaitLeFocus) corps.querySelector('h2').focus({ preventScroll: true });
  if (!memePersonne) annoncer(`${p.nomLong}, ${p.vie}`);
}

/** La fiche se referme : plus personne n'est choisi dans l'arbre. */
function deselectionner() {
  for (const passage of passages.splice(0)) depiler(passage);
  Object.assign(filtre, { selection: null, chemin: 'racine' });
  appliquer();
}

/** Fait défiler la fiche jusqu'à ce qui vient d'être ajouté, et l'éclaire un instant. */
export function montrerDansFiche(selecteur) {
  const fiche = $('#fiche');
  const ajout = fiche.querySelector(selecteur);
  if (!ajout || !estOuverte(fiche)) return;
  if (hauteurFeuille() === 'apercu') ouvrirFeuille(fiche, { hauteur: 'moitie' });
  for (let d = ajout.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  const corps = fiche.querySelector('.feuille-corps');
  const haut = ajout.getBoundingClientRect().top - corps.getBoundingClientRect().top + corps.scrollTop;
  corps.scrollTo({ top: haut - MARGE_AJOUT, behavior: mouvementReduit() ? 'auto' : 'smooth' });
  ajout.classList.add('nouveau');
}

// --- Le bouton retour du téléphone rouvre la fiche d'avant

const passages = []; // un cran de retour.js par fiche quittée pour une autre
let numero = 0;
let revient = false; // la fiche que l'on quitte en revenant n'est pas un nouveau passage

function retenirPassage(id) {
  if (revient) return;
  const passage = `passage-${++numero}`;
  passages.push(passage);
  empiler(passage, () => revenirA(id));
  if (passages.length > PASSAGES_MAX) depiler(passages.shift());
}

function revenirA(id) {
  passages.pop();
  if (!personne(id)) return cacherFiche(); // retirée de l'arbre entre-temps
  revient = true;
  selectionner(id);
  revient = false;
}

// --- Menus déroulants

const choixDesVolets = new Map(); // un volet ouvert ou fermé à la main le reste d'une fiche à l'autre

/** Un titre que l'on touche pour voir la suite. « nombre » : ce qu'il contient, s'il se compte. */
function volet(titre, contenu, { cle = titre, nombre = 0, ouvert = false, className = '' } = {}) {
  const compte = nombre ? element('span', { className: 'compte' }, String(nombre)) : null;
  const details = element(
    'details',
    { className: `volet ${className}`, open: choixDesVolets.get(cle) ?? ouvert },
    element(
      'summary',
      { onclick: () => choixDesVolets.set(cle, !details.open) },
      element('span', {}, titre),
      compte,
    ),
    element('div', {}, contenu),
  );
  return details;
}

// --- Ce qui se voit en premier

function identite(p) {
  const prenoms = p.prenoms.length > 1 ? p.prenoms.join(' ') : '';
  const surnom = p.surnom ? `${accorder(p, 'dit', 'dite')} « ${p.surnom} »` : '';
  return element(
    'header',
    { className: 'identite' },
    portrait(p),
    element(
      'div',
      {},
      element('h2', { tabIndex: -1 }, p.nomComplet),
      prenoms || surnom
        ? element('p', { className: 'surnom' }, [prenoms, surnom].filter(Boolean).join(', '))
        : null,
      element('p', { className: 'dates' }, [p.vie, ageDe(p)].filter(Boolean).join(' · ')),
      element('p', { className: 'parente' }, raccourcir(p.parente.titre)),
      element('p', { className: 'lien' }, preciserLien(p)),
      element('p', { className: 'mot' }, p.sang ? decrireCote(p) : ''),
    ),
    boutonFermer('Fermer la fiche', cacherFiche),
  );
}

/** Âge au décès, ou âge d'aujourd'hui. */
function ageDe(p) {
  const naissance = p.naissance?.date;
  if (p.deces) return ecrireAge(ageLe(naissance, p.deces.date));
  if (!p.vivant) return '';
  const jour = new Date();
  const age = ageLe(naissance, {
    annee: jour.getFullYear(),
    mois: jour.getMonth() + 1,
    jour: jour.getDate(),
  });
  return age && age.ans <= AGE_AFFICHE ? ecrireAge(age) : '';
}

/** « Grand-père d’Anne » : le prénom suffit, le nom entier est en titre de l'arbre. */
function raccourcir(texte) {
  const { nomComplet, usuel } = app.famille.racine;
  return usuel ? texte.replace(nomComplet, usuel) : texte;
}

/** Ce que le titre ne dit pas du lien avec la racine : « Par Rose, épouse de Jean DURAND, grand-père d’Anne ». */
function preciserLien(p) {
  if (p.sang || !p.support) return raccourcir(p.parente.detail);
  const chemin = cheminDepuisRacine(p);
  const parent = chemin.findLast(q => q.sang);
  const allie = chemin[chemin.indexOf(parent) + 1];
  const enSuite = ({ titre }) => titre[0].toLowerCase() + raccourcir(titre.slice(1));
  const lien = enSuite(
    parent.parente.titre.includes(app.famille.racine.nomComplet)
      ? parent.parente
      : { titre: parent.parente.detail || parent.parente.titre },
  );
  if (allie === p) return `Par ${parent.usuel || parent.nomComplet}, ${lien}`;
  return `Par ${allie.usuel || allie.nomComplet}, ${enSuite(allie.parente)}, ${lien}`;
}

/** « Côté du père d’Anne ». Rien pour la racine, ses parents, ses frères et sœurs : ils tiennent des deux côtés. */
function decrireCote(p) {
  if (p.lignee == null) return '';
  const { lignees, racine } = app.famille;
  const chemin = cheminDepuisRacine(p);
  const communs = ancetresCommuns(chemin.findLast(q => q.sang));
  // Une sœur d'Anne descend de ses deux parents : elle est du côté d'Anne, pas de celui de son père.
  const parent = [racine.pere, racine.mere]
    .map(personne)
    .find(q => q && communs.some(c => c.support === q.id));
  if (parent && communs.length > 1) return `Côté ${avecDe(parent.usuel || parent.nomComplet)}`;
  const branche = lignees.find(l => chemin.some(q => q.id === l.tete));
  return majuscule(branche?.precision ?? '');
}

const photoDe = id => (journal.suivi.get(id)?.documents ?? []).filter(d => d.portrait && d.vignette).at(-1);

/** Sa photo, ou ses initiales cerclées de la couleur de son siècle, comme dans l'arbre. */
function medaillon(p) {
  const photo = photoDe(p.id);
  const initiales = [p.usuel, p.nom].map(mot => mot?.[0] ?? '').join('');
  const rond = element(
    'span',
    { className: 'medaillon', 'aria-hidden': 'true' },
    photo ? element('img', { src: photo.vignette, alt: '' }) : initiales,
  );
  if (!p.estimee) rond.style.setProperty('--c', enHexa(couleurSiecle(p.siecle)));
  return rond;
}

function portrait(p) {
  const photo = photoDe(p.id);
  if (!photo && !peutEcrire()) return medaillon(p);
  const etiquette = `${photo ? 'Voir' : 'Ajouter'} la photo ${app.famille.de(p)}`;
  const action = () => (photo ? voirDocument(photo) : choisirPhoto(p.id));
  return element(
    'button',
    { type: 'button', className: 'portrait', 'aria-label': etiquette, onclick: action },
    medaillon(p),
  );
}

function gestes(p) {
  const { univers, chene, carte } = app;
  const boutons = [];
  if (peutEcrire()) {
    boutons.push(boutonIcone('plume', 'Modifier', () => ouvrirFiche(p.id)));
    boutons.push(boutonIcone('appareil', 'Photo', () => choisirPhoto(p.id)));
    boutons.push(boutonIcone('bulle', 'Souvenir', () => ouvrirNotes(p.id, { ecrire: true })));
  }
  if (univers !== chene) boutons.push(boutonIcone('chene', 'Dans le chêne', () => allerA(chene)));
  if (univers !== carte && carte.lieuxDe(p.id).length)
    boutons.push(boutonIcone('carte', 'Sur la carte', () => allerA(carte)));
  if (univers !== app.tableau) boutons.push(boutonIcone('arbre', 'Dans l’arbre', () => allerA(app.tableau)));
  return element('div', { className: 'gestes' }, boutons);
}

/** Mettre cette personne à la base de l'arbre, ou revenir à celle de départ. */
function changerDeBase(p) {
  const { famille: entiere, depart } = app;
  const premiere = journal.autreFichier ? null : entiere.P.get(depart);
  const ailleurs = premiere && premiere !== entiere.racine;
  if (p === entiere.racine && !ailleurs) return '';
  const retour = ailleurs && (p === entiere.racine || p === premiere);
  const prenom = retour && entiere.de({ nomComplet: premiere.usuel || premiere.nomComplet });
  const texte = retour ? `Revenir à l’arbre ${prenom}` : 'Mettre à la base de l’arbre';
  return boutonIcone('base', texte, () => recentrerSur(retour ? depart : p.id), 'changer-de-base');
}

/** Sa vie en une phrase, et ce qu'il faut savoir pour bien la lire. */
function resume(p) {
  const texte = resumerVie(p, app.famille);
  const remarques = [
    p.nomEpouse && `${p.nom} est son nom de mariage ; son nom de naissance n’est pas dans le fichier.`,
    app.univers === app.carte &&
      !app.carte.lieuxDe(p.id).length &&
      'Aucun lieu connu : cette personne n’apparaît pas sur la carte.',
  ].filter(Boolean);
  return [
    texte ? element('p', { className: 'en-bref', 'data-fait': 'metiers' }, texte) : '',
    ...remarques.map(remarque => element('p', { className: 'note-discrete' }, remarque)),
  ];
}

// --- Sa famille

/** Un petit arbre : ses parents en haut, la personne au milieu, ses conjoints et leurs enfants dessous. */
function famille(p) {
  const parents = [p.pere, p.mere].filter(Boolean);
  const invites = parentsAAjouter(p);
  return [
    element('h3', {}, 'Sa famille'),
    element(
      'div',
      { className: 'foyer' },
      groupe('Parents', parents, invites),
      element('div', { className: 'lui' }, medaillon(p), element('b', {}, p.usuel || p.nomComplet)),
      unionsDansLOrdre(p, app.famille)
        .filter(union => union.conjoint || union.enfants.length)
        .map(union => foyerDe(p, union)),
    ),
    peutEcrire()
      ? element(
          'div',
          { className: 'actions' },
          invite('Ajouter un proche', () => ajouterProche(p.id)),
        )
      : '',
  ];
}

const invite = (texte, action) => boutonIcone('plus', texte, action, 'invite');

function foyerDe(p, { famille: id, conjoint, enfants }) {
  const couple = conjoint ? groupe(decrireCouple(p, personne(conjoint), id), [conjoint]) : [];
  const nombre = enfants.length > 1 ? `${enfants.length} enfants` : 'enfant';
  const pronom = conjoint ? ['Leur', 'Leurs'] : ['Son', 'Ses'];
  const suite = conjoint ? '' : ' · autre parent non indiqué';
  const titre = `${pronom[enfants.length > 1 ? 1 : 0]} ${nombre}${suite}`;
  return element('div', { className: 'union' }, couple, groupe(titre, parAge(enfants)));
}

/** « Conjointe · mariés en 1925 », « Ex-conjoint · mariés en 1950, divorcés en 1960 ». */
function decrireCouple(p, conjoint, id) {
  const { evenements } = app.famille.F.get(id);
  const pluriels = [p, conjoint].every(q => accorder(q, '', 'F')) ? 'es' : 's';
  const dire = (type, mot) => {
    const evenement = evenements.find(e => e.type === type);
    const quand = evenement?.date?.annee ? ` en ${evenement.date.annee}` : '';
    return evenement && mot + pluriels + quand;
  };
  const divorce = dire('divorce', 'divorcé');
  const role = `${divorce ? 'ex-' : ''}${accorder(conjoint, 'conjoint', 'conjointe')}`;
  const dates = [dire('mariage', 'marié'), divorce].filter(Boolean).join(', ');
  return [majuscule(role), dates].filter(Boolean).join(' · ');
}

function fratries(p) {
  const freres = parAge(p.fratrie ? app.famille.F.get(p.fratrie).enfants.filter(id => id !== p.id) : []);
  const parents = [p.pere, p.mere].filter(Boolean);
  const demis = new Set(
    parents.flatMap(id => personne(id).enfants).filter(id => id !== p.id && !freres.includes(id)),
  );
  return [
    ['Frères et sœurs', freres],
    ['Demi-frères et demi-sœurs', parAge(demis)],
  ].map(([titre, ids]) =>
    ids.length
      ? volet(titre, element('div', { className: 'gens' }, ids.map(vignettePersonne)), { nombre: ids.length })
      : null,
  );
}

/** Une case en pointillé pour chaque parent inconnu. */
function parentsAAjouter(p) {
  if (!peutEcrire()) return [];
  const manquants = [p.pere ? null : ['pere', 'Son père'], p.mere ? null : ['mere', 'Sa mère']].filter(
    Boolean,
  );
  return manquants.map(([lien, texte]) => invite(texte, () => ajouterProche(p.id, lien)));
}

function parAge(ids) {
  const date = id => personne(id).naissance?.date?.tri ?? personne(id).annee;
  return [...ids].sort((a, b) => date(a) - date(b));
}

function groupe(titre, ids, invites = []) {
  if (!ids.length && !invites.length) return [];
  const montres = ids.length > PROCHES_MONTRES ? ids.slice(0, PROCHES_MONTRES - 2) : ids;
  const zone = element('div', { className: 'gens' }, montres.map(vignettePersonne), invites);
  if (montres.length < ids.length) {
    zone.append(
      bouton(
        `et ${ids.length - montres.length} autres`,
        () => zone.replaceChildren(...ids.map(vignettePersonne)),
        'suite',
      ),
    );
  }
  return [element('h4', {}, titre), zone];
}

function vignettePersonne(id) {
  const q = personne(id);
  const vie = q.vie === 'dates inconnues' ? '' : element('small', {}, q.vie);
  return element(
    'button',
    { type: 'button', onclick: () => selectionner(id) },
    medaillon(q),
    element('span', {}, element('b', {}, q.nomComplet), vie),
  );
}

// --- Souvenirs et documents : ouverts dès qu'il y a quelque chose à voir

function voletSouvenirs(p) {
  const section = sectionNotes(p);
  if (!section) return null;
  const { nombre, contenu } = section;
  return volet('Souvenirs', contenu, { nombre, cle: `souvenirs-${nombre > 0}`, ouvert: nombre > 0 });
}

function voletDocuments(p) {
  const section = sectionDocuments(p);
  if (!section) return null;
  const { nombre, enAttente, contenu } = section;
  const ouvert = nombre > 0 || enAttente;
  return volet('Photos et documents', contenu, { nombre, cle: `documents-${ouvert}`, ouvert });
}

// --- Parenté avec la racine

/** L'ancêtre partagé avec la racine et le chemin, personne par personne. */
function lienAvecRacine(p) {
  const { racine } = app.famille;
  const chemin = cheminDepuisRacine(p);
  if (p === racine || chemin[0] !== racine) return null;
  const communs = ancetresCommuns(p);
  const place = situer(p);
  const contenu = [
    place ? element('p', {}, place) : '',
    ...groupe(
      communs.length > 1 ? 'Ancêtres communs' : 'Ancêtre commun',
      communs.map(q => q.id),
    ),
    chemin.length > 2 ? lignage(chemin, communs) : '',
  ];
  return volet(`Son lien avec ${racine.usuel || racine.nomComplet}`, contenu, { cle: 'lien' });
}

function situer(p) {
  const { racine, de } = app.famille;
  const phrases = [p.proximite === 'allie' ? '' : p.parente.detail]; // déjà en tête de fiche
  if (p.sosa) phrases.push(`Génération ${p.gen}, ancêtre numéro ${p.sosa.toLocaleString('fr-FR')} (Sosa)`);
  if (p.sang?.a > 0 && p.sang?.b > 0)
    phrases.push(
      `Leur ancêtre commun est à ${pluriel(p.sang.a, 'génération')} ${de(racine)} et à ${p.sang.b} ${de(p)}`,
    );
  return phrases
    .filter(Boolean)
    .map(phrase => phrase.replace(/\.?$/, '.'))
    .join(' ');
}

function cheminDepuisRacine(p) {
  const chemin = [];
  for (let q = p; q && chemin.length < 60; q = q.support && personne(q.support)) chemin.unshift(q);
  return chemin;
}

function ancetresCommuns({ sang }) {
  if (!sang || sang.a < 1 || sang.b < 1 || sang.a + sang.b <= 2) return [];
  const commun = personne(sang.commun);
  const enfant = personne(commun.support);
  const autre = enfant && !sang.demi ? personne(enfant.pere === commun.id ? enfant.mere : enfant.pere) : null;
  return [commun, autre].filter(Boolean).sort((a, b) => (a.sexe === 'F') - (b.sexe === 'F'));
}

function lignage(chemin, communs) {
  const { nomPrecis } = app.famille;
  return element(
    'ol',
    { className: 'lignage' },
    chemin.map(q =>
      element(
        'li',
        {},
        bouton(nomPrecis(q), () => selectionner(q.id), communs.includes(q) ? 'commun' : ''),
      ),
    ),
  );
}

// --- Explorer autour de cette personne

function explorer(p) {
  const { P } = app.dessinee; // on n'éclaire que ceux qui sont dessinés
  const { pere, mere, enfants } = P.get(p.id) ?? p;
  const homonymes = [...P.values()].filter(q => q.nom && q.nom === p.nom).length;
  const boutons = [];
  if (pere || mere) boutons.push(boutonChemin(p, 'ascendance', 'Ses ancêtres'));
  if (enfants.length) boutons.push(boutonChemin(p, 'descendance', 'Ses descendants'));
  if (homonymes > 2) boutons.push(bouton(`Les ${homonymes} ${p.nom}`, () => montrerNom(p.nom), 'bouton'));
  return boutons.length ? volet('Explorer l’arbre', element('div', { className: 'actions' }, boutons)) : null;
}

function boutonChemin(p, chemin, texte) {
  const b = bouton(
    texte,
    () => {
      filtre.chemin = filtre.chemin === chemin ? 'racine' : chemin;
      filtre.lignee = null;
      appliquer();
      montrerFiche(p);
    },
    'bouton',
  );
  b.setAttribute('aria-pressed', filtre.chemin === chemin);
  return b;
}

function montrerNom(nom) {
  cacherFiche();
  filtre.lignee = nom;
  appliquer();
  if (app.univers !== app.carte) montrerEnsemble();
}

// --- Bas de fiche

function aVerifier({ alertes = [] }) {
  if (!alertes.length) return null;
  const contenu = alertes.map(alerte => element('p', {}, alerte));
  return volet('À vérifier', contenu, { nombre: alertes.length, className: 'verifier' });
}

/** « Naissance : Marie Durand, le 3 mai 2026 », ce qu'il y avait avant, et de quoi retirer cet ajout. */
function ligneOrigine(debut, apport, avant = '') {
  const texte = `${debut} ${auteurDe(apport)}, le ${dateLongue(apport.date)}`;
  return element(
    'li',
    {},
    element('span', {}, texte, avant ? element('small', {}, `Avant : ${avant}`) : null),
    peutEcrire() ? bouton('Retirer', () => confirmerRetrait(apport), 'discret') : null,
  );
}

/** Qui a complété cette fiche, et ce qu'il y avait avant. */
function origine(p) {
  const suivi = journal.suivi.get(p.id);
  if (!suivi) return null;
  const lignes = Object.entries(suivi.champs).map(([champ, { apport, avant }]) =>
    ligneOrigine(`${CHAMPS[champ] ?? champ} :`, apport, avant),
  );
  if (suivi.creation) lignes.unshift(ligneOrigine('Personne ajoutée par', suivi.creation));
  if (!lignes.length) return null;
  return volet('Qui a complété cette fiche', element('ul', {}, lignes), { className: 'origine' });
}
