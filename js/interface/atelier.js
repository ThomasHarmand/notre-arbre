// La rubrique « Compléter » : ce qui manque, les derniers ajouts, qui participe, et les outils.
import { app } from '../app.js';
import {
  journal,
  peutEcrire,
  auteurDe,
  monProfil,
  gedcomComplet,
  revenirALaFamille,
} from '../partage/journal.js';
import { sortir } from '../partage/porte.js';
import { avecDe } from '../genealogie/gedcom.js';
import { cle } from '../genealogie/lieux.js';
import {
  $,
  element,
  bouton,
  boutonFermer,
  rang,
  dateProche,
  ecranTactile,
  message,
  telecharger,
  pluriel,
} from './page.js';
import { estOuverte, fermerFeuille, ouvrirFeuille, replacer } from './feuille.js';
import { planter, selectionner, entrerEnScene } from './affichage.js';
import { arreterLecture } from './lecture.js';
import { ajouterProche, ouvrirFiche, confirmerRetrait, decrireApport } from './formulaires.js';
import { ouvrirRecherche } from './recherche.js';
import { oublierTousLesBrouillons } from './brouillons.js';
import { pastille, compterAjouts, gererMonProfil } from './profils.js';

const MANQUES_MONTRES = 5;
const AJOUTS_MONTRES = 30;
const EN_LETTRES = ['Une', 'Deux', 'Trois', 'Quatre'];

let manquesMontres = MANQUES_MONTRES;
let profilMontre = null; // ne montrer que les ajouts de cette personne

function ouvrirAtelier() {
  arreterLecture();
  dessiner();
  ouvrirFeuille($('#atelier'), { hauteurs: ['moitie', 'plein'], hauteur: 'plein' });
  $('#atelier h2').focus({ preventScroll: true });
}

export function fermerAtelier() {
  fermerFeuille($('#atelier'));
}

export function basculerAtelier() {
  if (estOuverte($('#atelier'))) fermerAtelier();
  else ouvrirAtelier();
}

/** Redessine la rubrique si elle est ouverte. */
export function remplirAtelier() {
  if (!estOuverte($('#atelier'))) return;
  const corps = $('#atelier .feuille-corps');
  const defilement = corps.scrollTop;
  dessiner();
  corps.scrollTop = defilement;
  replacer();
}

function dessiner() {
  $('#atelier .feuille-corps').replaceChildren(
    element(
      'header',
      { className: 'feuille-tete' },
      element('h2', { tabIndex: -1 }, 'Compléter l’arbre'),
      boutonFermer('Fermer', fermerAtelier),
    ),
    ...(peutEcrire() ? contenuOuvert() : [element('p', { className: 'mot' }, raisonLectureSeule())]),
    element('h3', {}, 'Outils'),
    ...outils(),
    element('details', {}, element('summary', {}, 'Pour les habitués'), outilsDesHabitues()),
  );
}

function raisonLectureSeule() {
  if (journal.autreFichier)
    return 'Vous regardez un autre fichier. Les ajouts de la famille reviendront avec votre arbre.';
  return 'Pour ajouter des informations, ouvrez l’arbre avec son programme.';
}

function contenuOuvert() {
  return [
    element(
      'p',
      { className: 'mot' },
      'Une date, un lieu, une photo, un souvenir : chacun ajoute ce qu’il sait.',
    ),
    ...branchesEnAttente(),
    element('button', { type: 'button', className: 'or', onclick: ouvrirRecherche }, 'Choisir une personne'),
    signataire(),
    ...manques(),
    ...derniersAjouts(),
    ...ajoutsSansPlace(),
    ...participants(),
  ];
}

// --- Qui participe

function signataire() {
  const moi = monProfil();
  const gerer = () => gererMonProfil(remplirAtelier);
  if (!moi) {
    const invitation = element('span', {}, 'Dites qui vous êtes : vos ajouts porteront votre nom.');
    return element('div', { className: 'moi' }, invitation, bouton('Me présenter', gerer, 'discret'));
  }
  const signature = element('span', {}, 'Vous signez ', element('b', {}, moi.nom));
  return element(
    'div',
    { className: 'moi' },
    pastille({ profil: moi.id }),
    signature,
    bouton('Changer', gerer, 'discret'),
  );
}

function participants() {
  const moi = monProfil();
  const profils = [...journal.profils.values()]
    .map(p => ({ ...p, nombre: compterAjouts(p.id) }))
    .sort((a, b) => b.nombre - a.nombre);
  if (!profils.length) return [];
  const boutons = profils.map(p => {
    const b = element(
      'button',
      { type: 'button', className: 'profil', onclick: () => filtrerParProfil(p.id) },
      pastille({ profil: p.id }),
      element(
        'span',
        {},
        element('b', {}, p.id === moi?.id ? `${p.nom} (vous)` : p.nom),
        element('small', {}, pluriel(p.nombre, 'ajout')),
      ),
    );
    b.setAttribute('aria-pressed', p.id === profilMontre);
    return b;
  });
  return [element('h3', {}, 'Qui participe'), element('div', { className: 'profils' }, boutons)];
}

/** Ne montre que les ajouts de cette personne ; un second toucher les remontre tous. */
function filtrerParProfil(id) {
  profilMontre = profilMontre === id ? null : id;
  remplirAtelier();
  $('#derniers-ajouts').scrollIntoView({ block: 'start' });
}

// --- Les grandes branches qui n'ont encore personne

function branchesEnAttente() {
  const branches = app.famille.lignees.filter(l => l.attente);
  if (!branches.length) return [];
  const attendent = branches.length > 1 ? 'branches vous attendent' : 'branche vous attend';
  return [
    element('h3', {}, `${EN_LETTRES[branches.length - 1]} ${attendent}`),
    element('p', { className: 'mot' }, 'Un prénom ou un nom suffit pour commencer.'),
    ...branches.map(({ titre, attente }) => rang(titre, '', () => commencerBranche(attente))),
  ];
}

/** Demande le grand-parent qui ouvre une branche. `attente` : { enfant, lien }, voir genealogie/famille.js. */
export function commencerBranche({ enfant, lien }) {
  if (peutEcrire()) ajouterProche(enfant, lien);
  else message(raisonLectureSeule());
}

// --- Ce qui manque

function manques() {
  const liste = trouverManques();
  if (!liste.length) return [];
  const lignes = liste.slice(0, manquesMontres).map(({ personne, manque }) =>
    rang(app.famille.nomPrecis(personne), manque.join(', '), () => {
      allerVoir(personne.id);
      ouvrirFiche(personne.id);
    }),
  );
  const reste = liste.length - lignes.length;
  const suite = bouton(
    `Voir la suite (${reste})`,
    () => {
      manquesMontres += 2 * MANQUES_MONTRES;
      remplirAtelier();
    },
    'discret',
  );
  return [element('h3', {}, 'Il manque encore'), ...lignes, reste ? suite : ''];
}

/** Les informations absentes, en commençant par les plus proches de la racine. */
function trouverManques() {
  const liste = [];
  for (const personne of app.famille.P.values()) {
    const manque = manquesDe(personne);
    if (!manque.length) continue;
    const eloignement = personne.ancetre ? personne.gen : personne.distance + 1.5;
    liste.push({ personne, manque, eloignement });
  }
  return liste.sort((a, b) => a.eloignement - b.eloignement);
}

function manquesDe(p) {
  const manque = [];
  if (!p.naissance?.date) manque.push('date de naissance');
  else if (!p.naissance.ou) manque.push('lieu de naissance');
  const dejaDemande = app.famille.lignees.some(l => l.attente?.enfant === p.id); // voir branchesEnAttente
  if (p.ancetre && !dejaDemande) {
    if (!p.pere && !p.mere) manque.push('parents');
    else if (!p.pere) manque.push('père');
    else if (!p.mere) manque.push('mère');
  }
  if (!p.vivant && !p.deces?.date) manque.push('décès');
  return manque;
}

// --- Derniers ajouts

function derniersAjouts() {
  const liste = journal.liste
    .filter(a => !['retrait', 'profil'].includes(a.type) && (!profilMontre || a.profil === profilMontre))
    .reverse();
  const nom = journal.profils.get(profilMontre)?.nom;
  const titre = element(
    'h3',
    { id: 'derniers-ajouts' },
    nom ? `Les ajouts ${avecDe(nom)}` : 'Derniers ajouts',
  );
  if (!liste.length)
    return [
      titre,
      element('p', { className: 'mot' }, 'Rien pour l’instant : le premier sera peut-être le vôtre.'),
    ];
  return [titre, ...liste.slice(0, AJOUTS_MONTRES).map(a => ligneAjout(a))];
}

/** `souci` : pourquoi cet ajout n'a pas trouvé sa place, s'il y a lieu. */
function ligneAjout(apport, souci = '') {
  const retire = journal.retires.has(apport.id);
  const cible = apport.type === 'personne' && !retire ? `@N${apport.id}@` : apport.personne;
  const detail = `${auteurDe(apport)}, ${dateProche(apport.date)}${retire ? ', retiré' : ''}${souci}`;
  const action = bouton(retire ? 'Rétablir' : 'Retirer', () => confirmerRetrait(apport), 'discret');
  return element(
    'div',
    { className: retire ? 'ajout ote' : 'ajout' },
    pastille(apport),
    rang(decrireApport(apport), detail, () => allerVoir(cible)),
    action,
  );
}

function allerVoir(id) {
  if (app.famille.P.has(id)) selectionner(id);
}

function ajoutsSansPlace() {
  if (!journal.refuses.length) return [];
  return [
    element('h3', {}, 'Ajouts qui n’ont pas pu être placés'),
    element('p', { className: 'mot' }, 'Vérifiez la personne concernée, ou retirez l’ajout.'),
    ...journal.refuses.map(({ apport, motif }) => ligneAjout(apport, ` : ${motif}`)),
  ];
}

// --- Outils

function outils() {
  const enLigne = journal.rangement?.enLigne;
  const publier = peutEcrire() && !enLigne && !ecranTactile();
  const oubli = 'Cet appareil oublie le mot de passe, sauf si votre navigateur l’a enregistré';
  const protection = 'Protégé par mot de passe, pour toute la famille';
  return [
    publier ? rang('Mettre le site en ligne ou à jour', protection, ouvrirPublication) : '',
    journal.autreFichier ? rang('Revenir à notre arbre', 'Avec les ajouts de la famille', revenir) : '',
    enLigne ? rang('Se déconnecter', oubli, seDeconnecter) : '',
  ];
}

/** Ce qui demande un logiciel de généalogie : replié, pour ne pas inquiéter les autres. */
function outilsDesHabitues() {
  const greffer = () => $('#choix-branche').click();
  const regarder = () => $('#choix-fichier').click();
  const complet = 'GEDCOM avec tous les ajouts, pour un logiciel de généalogie';
  return [
    ...(peutEcrire()
      ? [
          rang('Greffer une autre branche', 'Un fichier GEDCOM d’un autre côté de la famille', greffer),
          rang('Télécharger le fichier complété', complet, telechargerGedcom),
        ]
      : []),
    rang('Regarder un autre fichier GEDCOM', 'Il reste sur votre appareil', regarder),
  ];
}

function seDeconnecter() {
  oublierTousLesBrouillons();
  return sortir();
}

async function ouvrirPublication() {
  try {
    const { ouvrirAssistant } = await import('./mise-en-ligne.js');
    await ouvrirAssistant();
  } catch (erreur) {
    console.error(erreur);
    message(`Assistant indisponible : ${erreur.message}`, 6000);
  }
}

function telechargerGedcom() {
  const nom = cle(app.famille.racine.nomComplet).replaceAll(' ', '-');
  telecharger(
    new Blob([gedcomComplet().replaceAll('\n', '\r\n')], { type: 'application/octet-stream' }),
    `${nom}-complet.ged`,
  );
}

async function revenir() {
  revenirALaFamille();
  fermerAtelier();
  try {
    await planter(journal.gedcom, app.corrections.racine);
    entrerEnScene();
  } catch (erreur) {
    console.error(erreur);
    message(erreur.message, 6000);
  }
}
