// Relie les boutons, la souris, le doigt, le clavier et les fichiers déposés aux actions de l'arbre.
import { app, filtre } from '../app.js';
import { construireFamille } from '../genealogie/famille.js';
import { decoderOctets } from '../genealogie/gedcom.js';
import { cle } from '../genealogie/lieux.js';
import { journal, peutEcrire, regarderAutreFichier } from '../partage/journal.js';
import { $, brancherDialogue, ecranTactile, message, pluriel } from './page.js';
import { surveillerRetour } from './retour.js';
import { brancherFeuilles, estOuverte, fermerFeuille, feuilleOuverte, ouvrirFeuille } from './feuille.js';
import {
  allerA,
  appliquer,
  basculerPlat,
  carteEntiere,
  choisirZone,
  decrireAllegement,
  entrerEnScene,
  interfaceMasquee,
  lancerCinema,
  montrerEnsemble,
  montrerInterface,
  oublierVisee,
  planter,
  quitterCinema,
  recadrer,
  refleterUnivers,
  selectionner,
  toutDeselectionner,
} from './affichage.js';
import {
  arreterLecture,
  changerVitesse,
  demarrerHistoire,
  demarrerPousse,
  lectureEnCours,
  tenirFrise,
  tirerFrise,
} from './lecture.js';
import { basculerAtelier, commencerBranche, fermerAtelier } from './atelier.js';
import { proposerLignees } from './legendes.js';
import { basculerTouteLaFamille, brancherTableau, zoomerAuClavier } from './tableau.js';
import { brancherRappels, leverLesFiltres, refleterRappels } from './rappels.js';
import { joindreDocuments } from './documents.js';
import {
  brancherRecherche,
  montrerAlertes,
  montrerLieu,
  montrerTousLieux,
  ouvrirRecherche,
} from './recherche.js';

const CLIC_MAX = { distance: 7, duree: 600 }; // px et ms : au-delà, c'est une rotation de la vue
const PORTEE = { doigt: 34, souris: 24 }; // px autour du pointeur pour attraper une personne
const PRINTEMPS = 0;
const FICHIER_ILLISIBLE =
  'Ce fichier n’a pas pu être lu. Choisissez un fichier .ged exporté d’un logiciel de généalogie.';

export function brancherCommandes() {
  surveillerRetour();
  brancherDialogue();
  brancherFeuilles(() => {
    refleterUnivers();
    recadrer();
  });
  brancherToile();
  brancherTableau();
  brancherRubriques();
  brancherFrise();
  brancherRappels();
  brancherReglages();
  brancherFichiers();
  brancherRecherche();
  addEventListener('keydown', auClavier);
  document.addEventListener('touchstart', () => {}, { passive: true }); // l'iPhone n'enfonce les boutons qu'à ce prix
  addEventListener('pointerdown', () => document.body.classList.remove('au-clavier'));
  mesurer('.bas', '--bas', n => n.offsetHeight);
  mesurer('.tete', '--sous-titre', n => n.getBoundingClientRect().bottom);
}

/** Tient à jour une variable CSS avec la taille d'un élément. */
function mesurer(selecteur, variable, lire) {
  const mesure = $(selecteur);
  new ResizeObserver(() => document.documentElement.style.setProperty(variable, lire(mesure) + 'px')).observe(
    mesure,
  );
}

// --- Souris et doigt sur la 3D

function brancherToile() {
  const toile = $('#toile');
  let appui = null;
  let doigts = 0;
  toile.addEventListener('pointerdown', e => {
    doigts++;
    appui = doigts === 1 ? { x: e.clientX, y: e.clientY, instant: performance.now() } : null; // deux doigts : on zoome
  });
  toile.addEventListener('pointercancel', () => {
    doigts = 0;
    appui = null;
  });
  toile.addEventListener('pointerup', e => {
    doigts = Math.max(0, doigts - 1);
    const glisse = !appui || Math.hypot(e.clientX - appui.x, e.clientY - appui.y) > CLIC_MAX.distance;
    if (glisse) oublierVisee();
    else if (performance.now() - appui.instant < CLIC_MAX.duree) cliquer(e);
  });
  toile.addEventListener('wheel', oublierVisee, { passive: true });
  brancherSurvol(toile);
}

function brancherSurvol(toile) {
  let dernierSurvol = 0;
  toile.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || e.buttons || performance.now() - dernierSurvol < 45) return;
    dernierSurvol = performance.now();
    const cible = app.scene.viser(e.clientX, e.clientY);
    toile.classList.toggle('main', !!cible);
    app.univers.survoler(cible?.id ?? null);
  });
  toile.addEventListener('pointerleave', () => app.univers.survoler(null));
}

function cliquer(e) {
  if (app.scene.cinema) return quitterCinema();
  if (interfaceMasquee()) return montrerInterface(true);
  const cible = app.scene.viser(
    e.clientX,
    e.clientY,
    e.pointerType === 'touch' ? PORTEE.doigt : PORTEE.souris,
  );
  if (cible?.type === 'lieu') return montrerLieu(cible.lieu);
  if (cible?.attente) return commencerBranche(cible.attente);
  if (cible) return selectionner(cible.id);
  if (feuilleOuverte()) fermerFeuille(feuilleOuverte());
  if (filtre.selection || filtre.lignee != null) toutDeselectionner();
}

// --- Rubriques, recherche et vue d'ensemble

function brancherRubriques() {
  $('#u-chene').onclick = () => montrerUnivers(app.chene);
  $('#u-carte').onclick = () => montrerUnivers(app.carte);
  $('#u-arbre').onclick = () => montrerUnivers(app.tableau);
  $('#u-atelier').onclick = basculerAtelier;
  $('#ensemble').onclick = revenirVueEnsemble;
  $('#choisir-lignee').onclick = proposerLignees;
  $('#deplier').onclick = basculerTouteLaFamille;
  $('#ouvrir-recherche').onclick = ouvrirRecherche;
}

/** Toucher la rubrique déjà affichée ramène à la vue d'ensemble. */
function montrerUnivers(univers) {
  const dejaLa = app.univers === univers && !feuilleOuverte();
  if (feuilleOuverte() && !filtre.selection) fermerFeuille(feuilleOuverte());
  if (dejaLa) revenirVueEnsemble();
  else allerA(univers);
}

function revenirVueEnsemble() {
  filtre.siecle = 0;
  toutDeselectionner();
  if (app.univers === app.carte) choisirZone(carteEntiere());
  else montrerEnsemble();
}

// --- La frise des années, sur la carte

function brancherFrise() {
  const frise = $('#temps');
  frise.oninput = () => tirerFrise(+frise.value);
  frise.onpointerdown = () => tenirFrise(true);
  for (const fin of ['pointerup', 'pointercancel', 'change', 'blur'])
    frise.addEventListener(fin, () => tenirFrise(false));
  $('#lire-temps').onclick = basculerHistoire;
  $('#vitesse').onclick = changerVitesse;
}

function basculerHistoire() {
  if (lectureEnCours() === 'histoire') return arreterLecture({ garderRecit: true });
  toutDeselectionner();
  demarrerHistoire()
    .then(refleterUnivers)
    .catch(erreur => {
      console.warn(erreur.message);
      message(`L’histoire ne peut pas démarrer. ${erreur.message}`, 7000);
    });
}

// --- Le panneau « Affichage »

function brancherReglages() {
  const panneau = $('#reglages');
  const fermer = () => fermerFeuille(panneau);
  /** Referme le panneau, puis agit : on veut voir l'image. */
  const puis = action => () => {
    fermer();
    action();
  };
  $('#ouvrir-reglages').onclick = () => {
    if (estOuverte(panneau)) return fermer();
    ouvrirFeuille(panneau, { hauteurs: ['moitie', 'plein'] });
    chargerExports().catch(erreur => console.error(erreur)); // prêt avant que l'on touche « Photo » ou « Planche »
    panneau.querySelector('h2').focus({ preventScroll: true });
  };
  panneau.querySelector('.fermer').onclick = fermer;
  $('#lire').onclick = puis(basculerPousse);
  $('#cinema').onclick = puis(lancerCinema);
  $('#aplat').onclick = puis(() => basculerPlat(!app.univers.aplatCible));
  $('#masquer').onclick = puis(masquerInterface);
  $('#tous-lieux').onclick = montrerTousLieux;
  $('#alertes').onclick = montrerAlertes;
  $('#elargie').onclick = basculerFamilleElargie;
  $('#feuillage').onclick = basculerFeuillage;
  for (const b of document.querySelectorAll('[data-saison]'))
    b.onclick = () => changerSaison(+b.dataset.saison);
  for (const b of document.querySelectorAll('[data-export]'))
    b.onclick = puis(() => garderSouvenir(b.dataset.export));
  brancherGenerations();
}

const GESTE_VERTICAL = 12; // pixels ; au-delà, le doigt ne règle plus le curseur

function brancherGenerations() {
  const curseur = $('#generations');
  let auDepart = 0;
  let doigt = { x: 0, y: 0 };
  const regler = generations => {
    arreterLecture();
    filtre.generations = generations;
    curseur.value = generations;
    appliquer();
  };
  curseur.oninput = () => regler(+curseur.value);
  curseur.onpointerdown = ({ clientX: x, clientY: y }) => {
    auDepart = +curseur.value;
    doigt = { x, y };
  };
  // le doigt voulait faire défiler le panneau : l'arbre redevient comme avant
  const annuler = () => {
    if (+curseur.value !== auDepart) regler(auDepart);
  };
  curseur.onpointercancel = annuler;
  curseur.onpointerup = ({ pointerType, clientX, clientY }) => {
    const enHauteur = Math.abs(clientY - doigt.y);
    const deCote = Math.abs(clientX - doigt.x);
    if (pointerType === 'touch' && enHauteur > Math.max(GESTE_VERTICAL, deCote)) annuler();
  };
  curseur.onchange = () => {
    if (!filtre.selection && !app.scene.cinema && app.univers !== app.carte) montrerEnsemble(1.4);
  };
}

function basculerPousse() {
  if (lectureEnCours() === 'pousse') return arreterLecture();
  app.scene.volerVers(app.chene.vueInitiale(), 2);
  demarrerPousse(11);
}

function basculerFamilleElargie() {
  filtre.elargie = !filtre.elargie;
  const choisie = app.famille.P.get(filtre.selection);
  if (!filtre.elargie && choisie && !choisie.ancetre) toutDeselectionner();
  else appliquer();
}

function basculerFeuillage() {
  app.chene.feuiller(!app.chene.feuillu);
  app.scene.reveiller();
  refleterUnivers();
}

function changerSaison(saison) {
  const { chene } = app;
  chene.saisonCible = saison;
  if (saison === PRINTEMPS) chene.uni.uSaison.value = 0; // de l'hiver au printemps sans repasser par l'automne
  app.scene.reveiller();
  refleterUnivers();
}

function masquerInterface() {
  montrerInterface(false);
  message(
    ecranTactile()
      ? 'Touchez l’image pour retrouver les boutons.'
      : 'Cliquez, ou touche F, pour retrouver les boutons.',
    2600,
  );
}

// --- Garder un souvenir

/** Le code des photos, du film et de la planche ne se charge que si l'on ouvre le panneau « Affichage ». */
const chargerExports = () => import('./exports.js');

async function garderSouvenir(quoi) {
  try {
    await EXPORTS[quoi](await chargerExports(), cle(app.famille.racine.nomComplet).replaceAll(' ', '-'));
  } catch (erreur) {
    console.error(erreur);
    message(`Impossible pour l’instant : ${erreur.message}`, 6000);
  }
}

const EXPORTS = {
  async photo({ exporterPhoto, exporterTableau }, nom) {
    if (app.univers === app.tableau)
      await exporterTableau(app.tableau, nom, document.title, $('#surtitre').textContent);
    else await exporterPhoto(app.scene, `${nom}-${app.univers.nom}`);
    message('Photo enregistrée dans vos téléchargements.');
  },
  async film({ exporterFilm }, nom) {
    arreterLecture(); // sinon le film montrerait l'arbre à moitié poussé
    if (app.univers.aplatCible) basculerPlat(false);
    montrerInterface(false);
    message('Tournage en cours…', 0);
    try {
      const suivre = part => message(`Tournage en cours, ${Math.round(part * 100)} %`, 0);
      await exporterFilm(app.scene, `${nom}-${app.univers.nom}`, suivre, document.title);
      message('Film enregistré dans vos téléchargements.');
    } finally {
      montrerInterface(true);
    }
  },
  planche({ exporterPlanche }) {
    exporterPlanche(app.famille);
  },
};

// --- Fichiers choisis ou déposés

const estGedcom = fichier => /\.ged(com)?$/i.test(fichier.name);
const estDocument = fichier => /\.(jpe?g|png|webp|gif|heic|pdf)$/i.test(fichier.name);

function brancherFichiers() {
  brancherChoix($('#choix-fichier'), regarderFichier);
  brancherChoix($('#choix-branche'), grefferFichier);
  let profondeur = 0; // le navigateur annonce l'entrée et la sortie de chaque élément survolé
  const finir = () => {
    profondeur = 0;
    document.body.classList.remove('depose');
  };
  addEventListener('dragenter', e => {
    e.preventDefault();
    profondeur++;
    if ($('dialog[open]')) return;
    const personne = personneOuverte();
    document.body.dataset.depose = personne
      ? `Déposez le document sur la fiche ${app.famille.de(personne)}`
      : 'Déposez votre fichier ici';
    document.body.classList.add('depose');
  });
  addEventListener('dragleave', () => {
    if (--profondeur <= 0) finir();
  });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {
    e.preventDefault();
    finir();
    if ($('dialog[open]'))
      message('Fermez d’abord cette fenêtre, puis déposez le fichier sur la page.', 6000);
    else recevoir([...e.dataTransfer.files]);
  });
}

function brancherChoix(champ, action) {
  champ.onchange = () => {
    if (champ.files[0]) action(champ.files[0]);
    champ.value = '';
  };
}

function personneOuverte() {
  return peutEcrire() && estOuverte($('#fiche')) ? app.famille.P.get(filtre.selection) : null;
}

function recevoir(fichiers) {
  if (!fichiers.length) return;
  const personne = personneOuverte();
  if (estGedcom(fichiers[0])) regarderFichier(fichiers[0]);
  else if (personne) joindreDocuments(personne.id, fichiers);
  else if (estDocument(fichiers[0]))
    message('Ouvrez d’abord la fiche de la personne, puis déposez le document dessus.', 6000);
  else regarderFichier(fichiers[0]);
}

/** Affiche un autre fichier, sans rien enregistrer. */
async function regarderFichier(fichier) {
  try {
    message('Lecture du fichier…', 0);
    const texte = decoderOctets(await fichier.arrayBuffer());
    await planter(texte, nomDeLaRacine());
    regarderAutreFichier(texte);
    refleterRappels();
    fermerAtelier();
    message(presenterFichier(app.famille), 7000);
    entrerEnScene();
  } catch (erreur) {
    console.error(erreur);
    message(FICHIER_ILLISIBLE, 7000);
  }
}

/** Dans un autre fichier, l'identifiant de notre racine désigne quelqu'un d'autre : on la cherche par son nom. */
function nomDeLaRacine() {
  return construireFamille(journal.original, null, { racine: app.corrections.racine }).racine.nomComplet;
}

function presenterFichier(famille) {
  const contenu = decrireAllegement(famille) || `${pluriel(famille.P.size, 'personne')} dans cet arbre.`;
  return `${contenu} Le fichier reste sur votre appareil.`;
}

async function grefferFichier(fichier) {
  try {
    const { ajouterBranche } = await import('./greffe.js');
    await ajouterBranche(decoderOctets(await fichier.arrayBuffer()), fichier.name);
  } catch (erreur) {
    console.error(erreur);
    message(FICHIER_ILLISIBLE, 7000);
  }
}

// --- Clavier

function auClavier(e) {
  if (e.key === 'Tab') document.body.classList.add('au-clavier'); // montre le cadre de l'image choisie au clavier
  if (e.target.matches?.('input, textarea, select') || $('dialog[open]')) return;
  if (e.key === 'Escape') reculer();
  if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) basculerInterface();
  if (e.key === '/') {
    e.preventDefault();
    ouvrirRecherche();
  }
  if (!e.ctrlKey && !e.metaKey && zoomerAuClavier(e.key)) return;
  const surArbre = [$('#toile'), $('#tableau'), document.body].includes(e.target);
  if (surArbre && e.key.startsWith('Arrow')) {
    e.preventDefault();
    marcherDansLArbre(e.key, e.shiftKey);
  }
}

function basculerInterface() {
  if (app.scene.cinema) quitterCinema();
  else montrerInterface(interfaceMasquee());
}

/** Échap referme ce qui est ouvert, une chose à la fois. */
function reculer() {
  if (app.scene.cinema) quitterCinema();
  else if (interfaceMasquee()) montrerInterface(true);
  else if (feuilleOuverte()) fermerFeuille(feuilleOuverte());
  else leverLesFiltres();
}

/** Haut : père (Maj : mère). Bas : enfant, en restant sur le chemin de la racine. Côtés : frères et sœurs. */
function marcherDansLArbre(touche, majuscule) {
  const { P, F, racine } = app.dessinee;
  const p = P.get(filtre.selection);
  if (!p) return selectionner(racine.id);
  const fratrie = p.fratrie ? F.get(p.fratrie).enfants : [];
  const voisin = pas => fratrie[(fratrie.indexOf(p.id) + pas + fratrie.length) % fratrie.length];
  const enfantDuCouple = p.lien === 'conjoint' ? P.get(p.support)?.enfants[0] : null;
  const vers = {
    ArrowUp: majuscule ? (p.mere ?? p.pere) : (p.pere ?? p.mere),
    ArrowDown: p.ancetre && p.support ? p.support : (p.enfants[0] ?? enfantDuCouple),
    ArrowLeft: voisin(-1),
    ArrowRight: voisin(1),
  }[touche];
  if (vers) selectionner(vers);
}
