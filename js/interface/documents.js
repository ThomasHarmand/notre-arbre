// Les documents d'une personne : photographier ou choisir, recadrer, envoyer, puis montrer.
import { app } from '../app.js';
import { NATURES, nouvelIdentifiant } from '../genealogie/apports.js';
import { avecDe } from '../genealogie/gedcom.js';
import { nettoyer } from '../genealogie/saisie.js';
import { journal, monProfil, preparer, ranger, auteurDe, peutEcrire } from '../partage/journal.js';
import {
  element,
  bouton,
  boutonIcone,
  icone,
  message,
  cacherMessage,
  ouvrirDialogue,
  fermerDialogue,
  dateLongue,
  pluriel,
} from './page.js';
import { champ, choix, caseACocher } from './champs.js';
import {
  MIME,
  PHOTO_ENTIERE,
  dessiner,
  ouvrirDocument,
  reconnaitreType,
  terminerDocument,
} from './images.js';
import { Recadrage } from './recadrage.js';
import { ouvrirPrise, noterAttente, oublierAttente, attenteInterrompue } from './prise.js';
import { ouvrirFormulaire, actualiser, confirmerRetrait } from './formulaires.js';
import { signer } from './profils.js';

const COTE_MINIATURE = 240; // px
const FICHIERS_ENSEMBLE = 20;
const RAPPEL = 12_000; // ms : le temps de lire, puis de toucher le message

/** Documents choisis mais pas encore envoyés, par personne : on les retrouve si la fenêtre se ferme trop tôt. */
const enAttente = new Map();

/** Vrai s'il reste des photos à envoyer : recharger la page les perdrait. */
export const documentsEnAttente = () => enAttente.size > 0;

// --- Sur la fiche

/** Ce que la fiche montre : { nombre, enAttente, contenu }, ou null si l'on ne peut que lire et qu'il n'y a rien. */
export function sectionDocuments(p) {
  const liste = journal.suivi.get(p.id)?.documents ?? [];
  if (!liste.length && !peutEcrire()) return null;
  const vignettes = liste.map(d =>
    element(
      'button',
      {
        type: 'button',
        className: 'doc',
        title: `${d.nature}, ajout ${avecDe(auteurDe(d))}`,
        onclick: () => voirDocument(d),
      },
      d.vignette
        ? element('img', { src: d.vignette, alt: '' })
        : element('span', { className: 'pdf' }, 'PDF'),
      element('small', {}, d.titre),
    ),
  );
  const contenu = [
    vignettes.length ? element('div', { className: 'docs' }, vignettes) : '',
    peutEcrire() ? rappelAttente(p.id) : '',
    peutEcrire() ? sources(p.id) : '',
  ];
  return { nombre: liste.length, enAttente: enAttente.has(p.id), contenu };
}

function rappelAttente(id) {
  const saisies = enAttente.get(id);
  if (!saisies) return '';
  const reste = saisies.filter(s => !s.range).length;
  return element(
    'div',
    { className: 'reprise' },
    element('span', {}, `${pluriel(reste, 'document')} pas encore ${reste > 1 ? 'envoyés' : 'envoyé'}`),
    bouton('Reprendre', () => proposerEnvoi(id), 'bouton'),
  );
}

/** Trois entrées au doigt ; une seule à la souris, où l'on peut aussi glisser le fichier sur la page. */
function sources(id) {
  const demander = source => () => demanderDocuments(id, { source });
  return element(
    'div',
    { className: 'sources' },
    boutonIcone('appareil', 'Photographier', demander('appareil'), 'au-doigt'),
    boutonIcone('image', 'Mes photos', demander('photos'), 'au-doigt'),
    boutonIcone('fichier', 'Un fichier', demander('fichier')),
  );
}

// --- Demander, puis préparer

/** Le bouton « Photo » : au doigt, on choisit d'abord entre l'appareil et ses photos ; à la souris, un fichier. */
export function choisirPhoto(id, reglages = {}) {
  const auDoigt = matchMedia('(pointer: coarse)').matches;
  return demanderDocuments(id, { source: auDoigt ? null : 'fichier', ...reglages });
}

/** `acte` : c'est l'image d'un acte, qui n'ira donc pas en tête de la fiche. */
async function demanderDocuments(id, { source = null, annonce = '', acte = false } = {}) {
  const connu = Boolean(monProfil());
  if (!connu && !(await signer('Ajouter une photo'))) return; // sans quoi la photo prise n'aurait pas d'auteur
  ouvrirPrise({
    titre: `Une photo ${app.famille.de(app.famille.P.get(id))}`,
    annonce,
    source: connu ? source : null, // un nom vient d'être tapé : le navigateur exige un nouveau toucher
    demarrer: () => noterAttente(id),
    recevoir: fichiers => joindreDocuments(id, fichiers, { acte }),
    renoncer: () => enAttente.size || oublierAttente(),
  });
}

/** Prépare un ou plusieurs fichiers, puis propose de les ranger sur la fiche d'une personne. */
export async function joindreDocuments(id, fichiers, { acte = false } = {}) {
  const nombre = Math.min(fichiers.length, FICHIERS_ENSEMBLE);
  if (!nombre) return;
  noterAttente(id);
  const etat = element('p', { className: 'prise-etat', role: 'status' }, 'Un instant…');
  let fermee = false;
  ouvrirDialogue(
    nombre > 1 ? `Préparation de ${nombre} documents` : 'Préparation du document',
    [etat, element('div', { className: 'envoi-en-cours' })],
    { petite: true, garder: () => true, surFermeture: () => (fermee = true) },
  );
  const prets = [];
  const refuses = [];
  for (const [rang, fichier] of [...fichiers].slice(0, nombre).entries()) {
    if (nombre > 1) etat.textContent = `${rang + 1} sur ${nombre}…`;
    try {
      prets.push(await ouvrirDocument(fichier));
    } catch (erreur) {
      console.error(erreur);
      refuses.push(`${fichier.name} : ${erreur.message}.`);
    }
  }
  if (fichiers.length > nombre)
    refuses.push(`Seuls les ${FICHIERS_ENSEMBLE} premiers sont là : ajoutez les autres ensuite.`);
  if (!prets.length) return montrerRefus(id, refuses.join(' '));
  const dejaLa = (enAttente.get(id) ?? []).filter(s => !s.range);
  const seul = prets.length + dejaLa.length === 1;
  const enTete = !acte && !aUnPortrait(id) && !dejaLa.length;
  const saisies = prets.map((document, rang) =>
    saisieDocument(document, {
      ouvert: seul,
      portrait: enTete && rang === 0 && document.extension !== 'pdf',
    }),
  );
  enAttente.set(id, [...dejaLa, ...saisies]);
  if (fermee) rappelerAttente(id);
  else proposerEnvoi(id, refuses.join(' '));
}

const aUnPortrait = id => (journal.suivi.get(id)?.documents ?? []).some(d => d.portrait && d.vignette);

function montrerRefus(id, raisons) {
  if (!enAttente.size) oublierAttente();
  ouvrirDialogue(
    'Rien n’a été ajouté',
    [
      element('p', { className: 'prise-etat mal', role: 'alert' }, raisons),
      boutonIcone('image', 'Recommencer', () => choisirPhoto(id), 'or'),
    ],
    { petite: true },
  );
}

/** La page s'est refermée pendant une prise de vue : on le dit, et l'on propose de recommencer. */
export function reprendreApresCoupure(ouvrirLaFiche) {
  const id = attenteInterrompue();
  oublierAttente();
  if (!id || !peutEcrire() || !app.famille.P.has(id)) return;
  ouvrirLaFiche(id);
  demanderDocuments(id, {
    annonce:
      'Votre photo n’a pas été ajoutée : le site s’est rechargé entre-temps. Vous pouvez recommencer. ' +
      'Si cela se reproduit, prenez d’abord la photo avec l’appareil, puis choisissez-la dans vos photos.',
  });
}

// --- Vérifier, recadrer, envoyer

function proposerEnvoi(id, intro = '') {
  const p = app.famille.P.get(id);
  const reste = enAttente.get(id).filter(s => !s.range);
  const photo = reste.every(s => s.document.extension !== 'pdf');
  const quoi = photo ? 'photo' : 'document';
  const un = photo ? 'Une photo' : 'Un document';
  ouvrirFormulaire({
    titre: `${reste.length > 1 ? pluriel(reste.length, quoi) : un} ${app.famille.de(p)}`,
    intro,
    blocs: reste.map(s => s.bloc),
    action: 'Ranger sur sa fiche',
    garder: () => true,
    async enregistrer() {
      const gardees = reste.filter(s => !s.retiree);
      const enTete = gardees.some(s => s.portrait.valeur);
      for (const saisie of gardees) await envoyer(id, saisie); // ce qui est parti avant une coupure ne repart pas
      enAttente.delete(id);
      oublierAttente();
      await actualiser({ arbre: false, choisir: id, montrer: enTete ? '.portrait' : '.doc:last-child' });
      const accord = photo ? 'e' : '';
      return gardees.length > 1
        ? `Merci, les ${quoi}s sont rangé${accord}s.`
        : `Merci, ${photo ? 'la' : 'le'} ${quoi} est rangé${accord}.`;
    },
    surFermeture() {
      if (enAttente.has(id)) rappelerAttente(id);
    },
  });
  for (const saisie of reste) saisie.quandRetiree = () => retirerSaisie(id, saisie);
}

/** La fenêtre s'est fermée avant l'envoi : la fiche le rappelle, et le message aussi. */
function rappelerAttente(id) {
  const enCours = enAttente.get(id).some(s => s.envoi);
  if (enCours) return; // l'envoi continue, et dira lui-même comment il finit
  actualiser({ arbre: false, choisir: id }).catch(erreur => console.error(erreur));
  message(
    'Pas encore envoyé. Touchez ici pour reprendre.',
    RAPPEL,
    () => enAttente.has(id) && proposerEnvoi(id),
  );
}

function retirerSaisie(id, saisie) {
  saisie.retiree = true;
  saisie.bloc.remove();
  const reste = enAttente.get(id).filter(s => s !== saisie);
  enAttente.set(id, reste);
  if (reste.some(s => !s.range)) return;
  enAttente.delete(id);
  if (!enAttente.size) oublierAttente();
  fermerDialogue();
  actualiser({ arbre: false, choisir: id }).catch(erreur => console.error(erreur));
}

/** Un seul envoi à la fois pour un même document, même si l'on ferme la fenêtre et que l'on recommence. */
function envoyer(id, saisie) {
  if (saisie.range) return null;
  saisie.envoi ??= tenterEnvoi(id, saisie).finally(() => (saisie.envoi = null));
  return saisie.envoi;
}

async function tenterEnvoi(id, saisie) {
  const { avancement } = saisie;
  const dire = (texte, etat = '', nomIcone = null) => {
    avancement.className = `avancement ${etat}`;
    avancement.replaceChildren(nomIcone ? icone(nomIcone) : '', texte);
  };
  const trait = element('div', { className: 'envoi-en-cours' });
  avancement.before(trait);
  try {
    dire('Préparation…');
    const { apport, octets } = await composerApport(id, saisie);
    dire('Envoi…');
    await ranger(apport, octets);
    saisie.range = true;
    dire('Rangé', 'range', 'coche');
  } catch (erreur) {
    dire('Pas encore envoyé', 'mal', 'alerte');
    throw new Error(`${erreur.message} Rien n’est perdu : touchez le bouton pour réessayer.`);
  } finally {
    trait.remove();
  }
}

/** L'ajout et son fichier. Au deuxième essai, on renvoie le même : arrivé sans réponse, il ne sera pas doublé. */
async function composerApport(personne, saisie) {
  const { document, titre, nature, portrait } = saisie;
  const demande = {
    personne,
    titre: titre.valeur || nature.valeur,
    nature: nature.valeur,
    portrait: portrait.valeur,
  };
  const empreinte = JSON.stringify([demande, saisie.coupe]);
  if (saisie.pret?.empreinte === empreinte) return saisie.pret;
  const { octets, extension, vignette } = await terminerDocument(document, saisie.coupe);
  const id = nouvelIdentifiant();
  const apport = preparer('document', { ...demande, fichier: `${id}.${extension}`, vignette }, id);
  saisie.pret = { empreinte, apport, octets };
  return saisie.pret;
}

/**
 * Le bloc d'un document : la photo à recadrer, son titre, sa nature. `ouvert` montre tout de suite le cadre.
 * `depart` reprend les réponses d'un document déjà rangé.
 */
function saisieDocument(document, { ouvert = false, portrait: enTete = false, depart = null } = {}) {
  const estPdf = document.extension === 'pdf';
  const titre = champ('Titre', depart?.titre ?? devinerTitre(document.nom), {
    longueur: 140,
    exemple: 'Devant la maison, 1932',
  });
  const nature = choix(
    'Quel document ?',
    NATURES.map(n => [n, n]),
    depart?.nature ?? devinerNature(document),
  );
  const portrait = caseACocher('Montrer cette photo en tête de sa fiche', enTete);
  portrait.bloc.hidden = estPdf;
  const avancement = element('p', { className: 'avancement', role: 'status' });
  const saisie = { document, titre, nature, portrait, avancement, coupe: PHOTO_ENTIERE, range: false };
  saisie.image = estPdf ? element('span', { className: 'pdf' }, 'PDF') : imageARecadrer(saisie, ouvert);
  saisie.bloc = element(
    'div',
    { className: 'doc-saisie' },
    saisie.image,
    portrait.bloc,
    titre.bloc,
    nature.bloc,
    depart
      ? ''
      : bouton(
          `Ne pas garder ${estPdf ? 'ce document' : 'cette photo'}`,
          () => saisie.quandRetiree(),
          'discret',
        ),
    avancement,
  );
  return saisie;
}

/** Une miniature avec « Recadrer », ou le cadre lui-même. */
function imageARecadrer(saisie, ouvert) {
  const { document, portrait } = saisie;
  const place = element('div', { className: 'image-saisie' });
  const montrerCadre = () => {
    const outil = new Recadrage(document.apercu, saisie.coupe, coupe => (saisie.coupe = coupe));
    outil.montrerRond(portrait.valeur);
    portrait.entree.onchange = () => outil.montrerRond(portrait.valeur);
    place.replaceChildren(outil.bloc);
    place.classList.add('ouverte');
  };
  if (ouvert) montrerCadre();
  else
    place.append(
      dessiner(document.apercu, saisie.coupe, COTE_MINIATURE),
      boutonIcone('recadrer', 'Recadrer', montrerCadre, 'bouton'),
    );
  return place;
}

/** Le nom du fichier sert de titre s'il a été choisi par quelqu'un, pas par l'appareil. */
function devinerTitre(nomFichier) {
  const nom = nettoyer(nomFichier.replace(/\.[^.]+$/, '').replaceAll('_', ' '), 120);
  const parlant =
    /[a-zà-ÿ]{3,}/i.test(nom) && !/^(img|image|dsc|dcim|pxl|photo|scan|screenshot|whatsapp)\b/i.test(nom);
  return parlant ? nom : '';
}

function devinerNature({ nom, extension }) {
  if (/mari/i.test(nom)) return 'Acte de mariage';
  if (/d[ée]c[èe]s/i.test(nom)) return 'Acte de décès';
  if (/nais/i.test(nom)) return 'Acte de naissance';
  if (/bapt/i.test(nom)) return 'Acte de baptême';
  if (/livret/i.test(nom)) return 'Livret de famille';
  return extension === 'pdf' ? 'Autre document' : 'Photo';
}

// --- Recadrer une photo déjà rangée

/** Rien n'est jamais effacé : la photo recadrée s'ajoute, puis l'ancienne est retirée et pourra être rétablie. */
async function recadrerDocument(ancien, contenu, extension) {
  message('Ouverture de la photo…', 0);
  let document;
  try {
    document = await ouvrirDocument(new File([contenu], ancien.titre));
  } catch (erreur) {
    console.error(erreur);
    return message(`Cette photo ne peut pas être recadrée : ${erreur.message}.`, 7000);
  }
  cacherMessage();
  const { personne, titre, nature, portrait } = ancien;
  const deja = { extension, propre: true }; // allégée à son premier envoi : intacte, elle ne sera pas réécrite
  const saisie = saisieDocument(
    { ...document, ...deja },
    { ouvert: true, portrait, depart: { titre, nature } },
  );
  return ouvrirFormulaire({
    titre: 'Recadrer la photo',
    blocs: [saisie.bloc],
    garder: () => true,
    async enregistrer() {
      await envoyer(personne, saisie);
      await ranger(preparer('retrait', { cible: ancien.id }));
      await actualiser({
        arbre: false,
        choisir: personne,
        montrer: saisie.portrait.valeur ? '.portrait' : '.doc:last-child',
      });
      return 'Merci, la photo est à jour.';
    },
  });
}

// --- Montrer

export async function voirDocument(document) {
  message('Ouverture du document…', 0);
  try {
    const extension = document.fichier.split('.').pop();
    const octets = await journal.rangement.lire(document.fichier);
    if (reconnaitreType(octets) !== extension) throw new Error('le contenu ne correspond pas à son type');
    cacherMessage();
    montrer(document, new Blob([octets], { type: MIME[extension] }), extension);
  } catch (erreur) {
    console.error(erreur);
    message(`Document illisible : ${erreur.message}`, 6000);
  }
}

function montrer(document, contenu, extension) {
  const adresse = URL.createObjectURL(contenu);
  const personne = app.famille.P.get(document.personne);
  const qui = personne ? app.famille.nomPrecis(personne) : '';
  const nomFichier = `${document.titre.replace(/[\\/:*?"<>|]/g, ' ')}.${extension}`;
  const pdf = extension === 'pdf';
  const suites = element(
    'div',
    { className: 'suites' },
    element(
      'a',
      { href: adresse, target: '_blank', rel: 'noopener', className: 'bouton' },
      pdf ? 'Ouvrir le PDF' : 'Ouvrir en grand',
    ),
    element('a', { href: adresse, download: nomFichier, className: 'bouton' }, 'Enregistrer'),
    peutEcrire() && !pdf
      ? boutonIcone('recadrer', 'Recadrer', () => recadrerDocument(document, contenu, extension), 'bouton')
      : null,
    peutEcrire() ? bouton('Retirer de la fiche', () => confirmerRetrait(document), 'discret') : null,
  );
  ouvrirDialogue(
    document.titre,
    [
      element(
        'p',
        {},
        `${document.nature}, pour ${qui}. Ajout ${avecDe(auteurDe(document))} le ${dateLongue(document.date)}.`,
      ),
      // jamais dans la page : un lien caché dans un PDF pourrait la remplacer par une fausse
      pdf
        ? element('p', {}, 'Ce document est un PDF : il s’ouvre dans un autre onglet.')
        : grandePhoto(adresse, document.titre),
      suites,
    ],
    { large: !pdf, surFermeture: () => setTimeout(() => URL.revokeObjectURL(adresse), 60_000) },
  );
}

/** Un toucher agrandit la photo pour lire l'écriture ; un autre la remet entière. */
function grandePhoto(adresse, titre) {
  const cadre = element('div', { className: 'cadre-image' });
  const photo = element('img', { src: adresse, alt: titre, className: 'vue-image' });
  const agrandir = element(
    'button',
    { type: 'button', className: 'agrandir', 'aria-label': 'Agrandir ou réduire la photo' },
    photo,
  );
  agrandir.onclick = evenement => {
    const { left, top, width, height } = photo.getBoundingClientRect();
    // le point touché reste au milieu
    const x = (evenement.clientX - left) / width;
    const y = (evenement.clientY - top) / height;
    if (!cadre.classList.toggle('grand')) return;
    cadre.scrollLeft = x * cadre.scrollWidth - cadre.clientWidth / 2;
    cadre.scrollTop = y * cadre.scrollHeight - cadre.clientHeight / 2;
  };
  cadre.append(agrandir);
  return cadre;
}
