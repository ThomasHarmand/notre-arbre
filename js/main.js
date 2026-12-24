// Démarrage : ouvrir les données (en clair sur l'ordinateur, chiffrées en ligne), planter l'arbre, lancer l'affichage.
import { app, filtre } from './app.js';
import { decoderOctets } from './genealogie/gedcom.js';
import { creerAtlas } from './genealogie/lieux.js';
import { construireFamille } from './genealogie/famille.js';
import { Scene3D } from './scene/scene.js';
import { Chene } from './scene/chene.js';
import { attente, source, lireTexte, RangementLocal } from './partage/depots.js';
import { siteChiffre, entrer, lireBase, porteAffichee } from './partage/porte.js';
import { uneCleEstRetenue } from './partage/coffre.js';
import { journal, relever, recomposer } from './partage/journal.js';
import { guetterLaVersion } from './partage/version.js';
import { $, message, pluriel } from './interface/page.js';
import {
  planter,
  entrerEnScene,
  selectionner,
  allerA,
  choisirZone,
  recentrerSur,
  basculerPlat,
  changerAnnee,
} from './interface/affichage.js';
import { animerLecture, arreterLecture, lectureEnCours } from './interface/lecture.js';
import { actualiser } from './interface/formulaires.js';
import { brancherCommandes } from './interface/commandes.js';
import { documentsEnAttente, reprendreApresCoupure } from './interface/documents.js';

const POLICES = [
  '500 18px "Source Serif 4"',
  '600 40px "Cormorant Garamond"',
  '500 40px "Cormorant Garamond"',
];
const DELAI_SUITE = 6000; // ms : l'arbre ouvert, on relit ce que les autres ont ajouté depuis la dernière visite
const DELAI_RELEVE = 90_000; // ms : au retour sur la page, on relit les ajouts des autres s'ils datent un peu

// une famille inventée, la plus petite qui emploie tous les effets du chêne : voir amorcer
const PETITE_FAMILLE = `0 @A@ INDI
1 NAME Un /Essai/
1 BIRT
2 DATE 2000
1 FAMC @F@
0 @B@ INDI
1 NAME Deux /Essai/
1 FAMS @F@
0 @C@ INDI
1 NAME Trois /Essai/
1 FAMS @F@
0 @F@ FAM
1 HUSB @B@
1 WIFE @C@
1 CHIL @A@`;

async function demarrer() {
  try {
    avancer(0.08, 'Ouverture du registre…');
    // tout se prépare ensemble : la 3D est prête quand les données arrivent, ou quand le mot de passe est tapé
    const donnees = ouvrirLesDonnees();
    const polices = Promise.all(POLICES.map(police => document.fonts.load(police, 'Éàœ12')));
    const petitChene = await preparerLa3D(donnees);
    const souci = await donnees;
    avancer(0.3, 'Lecture de la famille…');
    await polices;
    await premierePlantation();
    petitChene?.detruire(); // le vrai chêne a repris ses effets
    brancherCommandes();
    avancer(1, '');
    app.scene.demarrer(avantChaqueImage);
    document.body.classList.remove('charge');
    entrerEnScene();
    if (souci) message(souci, 9000);
    guetterLesAutres();
    reprendreApresCoupure(selectionner);
  } catch (erreur) {
    console.error(erreur);
    const sans3D = erreur.message.includes('WebGL');
    avancer(
      0,
      sans3D
        ? 'La 3D n’est pas disponible dans ce navigateur. Essayez Chrome, Edge, Firefox ou Safari à jour.'
        : `L’arbre n’a pas pu s’ouvrir. ${erreur.message}`,
    );
  }
}

function avancer(part, texte) {
  $('#jauge').style.width = part * 100 + '%';
  $('#accueil-etat').textContent = texte;
}

/** À la première visite, la porte s'affiche avant les gros calculs, puis la 3D se prépare pendant la frappe. */
async function preparerLa3D(donnees) {
  const porteFermee = siteChiffre() && !(await uneCleEstRetenue());
  if (porteFermee) await Promise.race([porteAffichee, donnees]);
  app.scene = new Scene3D($('#toile'), $('#etiquettes'));
  if (!porteFermee) return null;
  try {
    return await amorcer();
  } catch (erreur) {
    console.error(erreur); // on s'en passe : l'arbre s'ouvrira un peu moins vite
    return null;
  }
}

/** Dessine une fois un tout petit chêne, caché par la porte : la carte graphique prépare ainsi tous ses effets. */
async function amorcer() {
  const { scene } = app;
  await new Promise(fini => setTimeout(fini, 30)); // le champ du mot de passe répond entre deux calculs
  const chene = new Chene(construireFamille(PETITE_FAMILLE), scene);
  await scene.preparer(chene);
  scene.etiquettes.actif = false;
  await scene.montrer(chene, true);
  scene.image(0);
  scene.etiquettes.actif = true;
  return chene;
}

/** Lit l'arbre, les lieux et les ajouts. Rend une phrase à montrer si tout n'a pas pu être lu, sinon ''. */
async function ouvrirLesDonnees() {
  const enLigne = siteChiffre();
  const rangement = enLigne ? await entrer(texte => avancer(0.12, texte)) : await RangementLocal.ouvrir();
  journal.rangement = rangement;
  if (enLigne) await rangement.lister(); // une seule liste ; l'arbre et les ajouts se lisent ensuite ensemble
  const repertoires = enLigne ? ['lieux.txt'] : ['communes.txt', 'villes.txt']; // voir completerAtlas
  const [{ original, corrections }, { souci }, communes, villes] = await Promise.all([
    enLigne ? lireBase(rangement) : lireBaseLocale(),
    relever(),
    ...repertoires.map(lireTexte),
  ]);
  journal.original = original;
  app.corrections = corrections;
  app.atlas = creerAtlas(communes, villes, corrections);
  Object.assign(app.atlas, { partiel: enLigne, zones: corrections.zones });
  return souci;
}

async function lireBaseLocale() {
  const [corrections, famille] = await Promise.all([
    source.lire('corrections.json'),
    source.lire('famille.ged'),
  ]);
  return { original: decoderOctets(await famille.arrayBuffer()), corrections: await corrections.json() };
}

/** Un ajout fautif ne doit jamais empêcher l'arbre de s'ouvrir : au pire, on montre le fichier d'origine. */
async function premierePlantation() {
  try {
    recomposer();
    await planter(journal.gedcom, app.corrections.racine, avancer);
  } catch (erreur) {
    console.error(erreur);
    journal.gedcom = journal.original;
    await planter(journal.original, app.corrections.racine, avancer);
  }
}

/** Le moteur 3D se repose quand plus rien ne bouge : pendant un récit, on le garde éveillé. */
function avantChaqueImage() {
  animerLecture();
  if (lectureEnCours()) app.scene.reveiller();
}

/** En ligne, les ajouts des autres arrivent tout seuls : peu après l'ouverture, puis au retour sur la page. */
function guetterLesAutres() {
  if (!journal.rangement?.enLigne) return;
  let derniere = Date.now();
  let minuterie = 0;
  let recus = 0; // ajouts lus mais pas encore montrés
  const regarderBientot = () => {
    clearTimeout(minuterie);
    minuterie = setTimeout(regarder, DELAI_SUITE);
  };
  const regarder = () =>
    relire().catch(erreur => {
      console.error(erreur);
      message('Les derniers ajouts de la famille n’ont pas pu être affichés. Rechargez la page.', 7000);
    });
  async function relire() {
    if (occupe()) return regarderBientot();
    derniere = Date.now();
    const { nouveaux, souci } = await relever();
    const { original } = await lireBase(journal.rangement).catch(() => journal);
    recus += nouveaux;
    if (souci) message(souci, 6000);
    if (!recus && original === journal.original) return;
    if (occupe()) return regarderBientot(); // on ne replante pas l'arbre sous les doigts de quelqu'un
    journal.original = original;
    await actualiser();
    if (recus)
      message(`${pluriel(recus, 'ajout')} de la famille ${recus > 1 ? 'viennent' : 'vient'} d’arriver.`);
    recus = 0;
  }
  regarderBientot();
  addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - derniere > DELAI_RELEVE) regarder();
  });
}

function occupe() {
  const enPause = document.hidden || journal.autreFichier;
  const enTrainDeChoisir = $('#dialogue').open || $('#chercher').open;
  return enPause || enTrainDeChoisir || lectureEnCours() || enTrainDEcrire();
}

function enTrainDEcrire() {
  return [...document.querySelectorAll('.ecrire textarea')].some(champ => champ.value.trim());
}

/** Peut-on recharger la page sans faire perdre un mot de passe tapé, ni une saisie en cours ? */
async function rienAPerdre() {
  const enOuverture = document.body.classList.contains('charge');
  if (enOuverture) return $('#mot').value ? 'plus tard' : 'oui';
  if (lectureEnCours()) return 'plus tard'; // l'arbre pousse, ou un récit se joue
  if ($('#dialogue').open || documentsEnAttente()) return 'plus tard'; // une photo se prend, ou attend son envoi
  return !occupe() && (await uneCleEstRetenue()) ? 'oui' : 'non';
}

function proposerLaNouvelle(ouvrir) {
  message('Une nouvelle version est prête. Touchez ici pour l’ouvrir.', 0, ouvrir);
}

/** Poignée pour la console du navigateur : essayer arbre.app.famille. */
window.arbre = {
  app,
  filtre,
  journal,
  selectionner,
  allerA,
  choisirZone,
  recentrerSur,
  basculerPlat,
  changerAnnee,
  arreterLecture,
};

/** Le dernier filet : une panne que rien n'a prévue se dit toujours, au lieu de laisser croire que tout va bien. */
function direLaPanne(erreur) {
  if (document.body.classList.contains('charge') || erreur?.name === 'AbortError') return;
  message('Quelque chose n’a pas marché. Réessayez ; si cela continue, rechargez la page.', 8000);
}

addEventListener('unhandledrejection', ({ reason }) => direLaPanne(reason));
addEventListener('error', ({ error, filename }) => {
  if (error && filename?.startsWith(location.origin)) direLaPanne(error);
});
attente.dire = texte => message(texte, 6000);

guetterLaVersion(rienAPerdre, proposerLaNouvelle);
demarrer();
