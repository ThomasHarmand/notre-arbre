// Le journal de la famille : tous les ajouts connus, qui les a faits, et le fichier d'origine complété par eux.
import { appliquerApports, nouvelIdentifiant, valider } from '../genealogie/apports.js';
import { lireApports } from './depots.js';

const VIDE = { liste: [], retires: new Set(), refuses: [], profils: new Map(), suivi: new Map() };
const CLE_PROFIL = 'arbre-profil'; // profil choisi sur cet appareil

export const journal = {
  rangement: null, // dossier local ou dépôt en ligne ; null en simple lecture
  original: '', // fichier GEDCOM de départ, jamais modifié
  gedcom: '', // le même, complété par les ajouts
  autreFichier: false, // vrai quand on regarde un fichier qui n'est pas celui de la famille
  ...VIDE,
};

const apports = new Map(); // id → ajout brut
const branches = new Map(); // nom de fichier → texte GEDCOM d'une autre branche

/** Vrai si l'on peut écrire dans l'arbre affiché. */
export const peutEcrire = () => !!journal.rangement && !journal.autreFichier;

// --- Lecture

/** Lit les nouveaux ajouts. Rend { nouveaux, souci } ; `souci` est une phrase à montrer, ou une chaîne vide. */
export async function relever() {
  if (!journal.rangement) return { nouveaux: 0, souci: '' };
  try {
    const lus = await lireApports(journal.rangement, new Set(apports.keys()));
    const valables = lus.apports.map(valider).filter(Boolean);
    for (const apport of valables) apports.set(apport.id, apport);
    await lireBranches(valables);
    const illisibles = lus.illisibles.length + lus.apports.length - valables.length;
    return { nouveaux: valables.length, souci: raconterSouci(illisibles) };
  } catch (erreur) {
    console.error(erreur);
    return { nouveaux: 0, souci: `Les ajouts récents n’ont pas pu être lus. ${erreur.message}` };
  }
}

function raconterSouci(illisibles) {
  if (journal.rangement.horsConnexion)
    return 'Pas de connexion : voici l’arbre tel qu’à votre dernière visite.';
  if (!illisibles) return '';
  const quoi =
    illisibles > 1 ? `${illisibles} ajouts n’ont pas pu être lus.` : 'Un ajout n’a pas pu être lu.';
  return `${quoi} Le reste de l’arbre est complet.`;
}

async function lireBranches(nouveaux) {
  for (const { type, fichier } of nouveaux) {
    if (type !== 'branche' || branches.has(fichier)) continue;
    try {
      branches.set(fichier, new TextDecoder().decode(await journal.rangement.lire(fichier)));
    } catch (erreur) {
      console.error(fichier, erreur); // l'ajout restera « en attente »
    }
  }
}

/** Recalcule l'arbre à partir du fichier d'origine et des ajouts. */
export function recomposer() {
  const resultat = appliquerApports(journal.original, [...apports.values()], { fichiers: branches });
  const { texte, ...reste } = resultat;
  Object.assign(journal, reste, { gedcom: texte });
}

/** Montre un fichier étranger à la famille : ses ajouts ne s'y appliquent pas. */
export function regarderAutreFichier(texte) {
  Object.assign(journal, VIDE, { gedcom: texte, autreFichier: true });
}

export function revenirALaFamille() {
  journal.autreFichier = false;
  recomposer();
}

/** Le fichier d'origine avec tous les ajouts, pour un logiciel de généalogie. */
export function gedcomComplet() {
  return appliquerApports(journal.original, [...apports.values()], { fichiers: branches, pourExport: true })
    .texte;
}

/** Ce que contient déjà l'arbre, plus un ajout pas encore enregistré : pour vérifier avant d'écrire. */
export function essayer(apport, fichiers = new Map()) {
  return appliquerApports(journal.original, [...apports.values(), apport], {
    fichiers: new Map([...branches, ...fichiers]),
  });
}

// --- Écriture

/** Prépare un ajout signé par le profil de cet appareil. */
export function preparer(type, contenu, id = null) {
  const moi = monProfil();
  const ecrire = numero =>
    valider({ v: 1, id: numero, type, profil: moi?.id ?? null, auteur: moi?.nom, ...contenu });
  const apport = ecrire(id ?? nouvelIdentifiant());
  if (!apport) throw new Error('Cet ajout est incomplet.');
  const dejaTente = id ? null : tentatives.get(empreinte(apport));
  return dejaTente ? ecrire(dejaTente) : apport;
}

/** Ajouts dont l'envoi a échoué, contenu → numéro. Au deuxième essai, le même numéro évite tout doublon. */
const tentatives = new Map();

const empreinte = apport => JSON.stringify({ ...apport, id: null, date: null });

/** Range un ajout, avec son fichier s'il en a un. Le fichier part d'abord : un ajout ne pointe jamais dans le vide. */
export async function ranger(apport, octets = null) {
  if (!peutEcrire()) throw new Error('L’arbre est en lecture seule.');
  tentatives.set(empreinte(apport), apport.id);
  if (octets) await journal.rangement.ecrire(apport.fichier, octets);
  await journal.rangement.ecrire(`${apport.id}.json`, new TextEncoder().encode(JSON.stringify(apport)));
  tentatives.delete(empreinte(apport));
  apports.set(apport.id, apport);
  if (apport.type === 'branche') branches.set(apport.fichier, new TextDecoder().decode(octets));
}

/** Les ajouts qui font qu'un autre ajout est retiré en ce moment. */
export function retraitsDe(id) {
  return journal.liste.filter(a => a.type === 'retrait' && a.cible === id && !journal.retires.has(a.id));
}

// --- Profils

let profilDeLaVisite = null; // si le navigateur refuse de retenir le profil, il vaut au moins jusqu'à la fermeture

export function monProfil() {
  let id = profilDeLaVisite;
  try {
    id = localStorage.getItem(CLE_PROFIL) ?? id;
  } catch {
    // mémoire du navigateur interdite
  }
  return journal.profils.get(id) ?? null;
}

export function choisirProfil(id) {
  profilDeLaVisite = id;
  try {
    localStorage.setItem(CLE_PROFIL, id);
  } catch {
    // le profil sera redemandé à la prochaine visite
  }
}

/** Nom à jour de l'auteur d'un ajout : il suit les changements de profil. */
export function auteurDe(apport) {
  return journal.profils.get(apport.profil)?.nom ?? apport.auteur;
}
