// Fabrique le site à mettre en ligne, à partir de l'arbre ouvert sur l'ordinateur.
//
// Deux endroits, deux rôles :
// - le dépôt PUBLIC reçoit le dossier « site-en-ligne » : le code du site et un coffre de fichiers chiffrés ;
// - le dépôt PRIVÉ (le rangement) reçoit l'arbre et les ajouts de la famille, chiffrés eux aussi.
// La clé d'accès au rangement est elle-même dans le coffre : seul le mot de passe de la famille permet de s'en servir.
import { app } from '../app.js';
import { journal } from './journal.js';
import { creerCoffre, ouvrirCoffre, chiffrer, chiffrerObjet, dechiffrerObjet, versBase64 } from './coffre.js';
import {
  ErreurRangement,
  GITHUB,
  RangementGitHub,
  RangementLocal,
  appelerProgramme,
  synchroniser,
} from './depots.js';

const VILLAGES = 5; // dans un mot de passe
const DONNEES = 'donnees/';
const FICHIERS_DU_SITE = /(\.(html|js|css|svg|txt|json|woff2)|\/LICENSE)$/; // rien d'autre ne part dans le dépôt public
const PRIVES = ['donnees/famille.ged', 'donnees/corrections.json']; // ils vont dans le rangement, pas sur le site
const MOT_DU_RANGEMENT = 'Rangement chiffré de l’arbre de famille. Ne rien modifier ni effacer ici.\n';
const MARQUE_LOCALE = '<meta name="arbre" content="ordinateur">';
const MARQUE_EN_LIGNE = '<meta name="arbre" content="coffre">';

const encoder = texte => new TextEncoder().encode(texte);
const decoder = octets => new TextDecoder().decode(octets);

// --- Le mot de passe

/**
 * Quelques villages de France tirés au sort : facile à dicter, impossible à deviner (plus de 50 bits de hasard).
 * On ne laisse pas choisir : une phrase que l'on invente ou que l'on connaît finit par se deviner.
 */
export function proposerMotDePasse() {
  const simples = app.atlas.toutes.filter(
    v => /^\d|^2[AB]/.test(v.dep) && v.pop > 1000 && /^[A-Z][a-z]{3,8}$/.test(v.nom),
  );
  const tirage = crypto.getRandomValues(new Uint32Array(VILLAGES));
  return [...tirage].map(n => simples[n % simples.length].nom.toLowerCase()).join(' ');
}

// --- Première mise en ligne

/** Vrai si un site a déjà été préparé sur cet ordinateur. */
export async function dejaPrepare() {
  return (await listerDossier('en-ligne')).includes('coffre/cle.json');
}

/**
 * Prépare le site pour la première fois, ou avec un nouveau mot de passe et un nouveau rangement.
 * @param demande { motDePasse, rangement: 'compte/depot-prive', site: 'compte/depot-public', jeton }
 * @param dire fonction (texte) appelée à chaque étape
 */
export async function publier({ motDePasse, rangement, site, jeton }, dire) {
  dire('Vérification du rangement…');
  const acces = {
    depot: nomDuDepot(rangement),
    site: nomDuDepot(site),
    jeton: jeton.trim(),
    sel: versBase64(crypto.getRandomValues(new Uint8Array(16))),
    fichiers: {},
  };
  await verifierRangement(acces);
  dire('Création du coffre…');
  const { enveloppe, cle } = await creerCoffre(motDePasse);
  // le coffre est posé en premier : si la suite est interrompue, une simple mise à jour la reprendra
  await deposer('coffre/acces.enc', await chiffrerObjet(cle, 'acces', acces));
  await deposer('coffre/cle.json', encoder(JSON.stringify(enveloppe)));
  return completer(cle, acces, dire);
}

/** « https://github.com/marie/coffre » ou « marie/coffre » → « marie/coffre » */
function nomDuDepot(texte) {
  const trouve = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(texte.trim());
  if (!trouve) throw new Error('Un dépôt s’écrit « compte/nom-du-depot ».');
  return trouve[1];
}

async function verifierRangement({ depot, site, jeton }) {
  verifierForme(jeton);
  const rangement = new RangementGitHub({ depot, jeton });
  const { private: prive } = await decrireDepot(
    rangement,
    'Ce rangement n’existe pas, ou la clé d’accès ne l’ouvre pas.',
  );
  if (!prive) throw new Error('Le rangement doit être un dépôt privé.');
  await rangement.lister();
  if (rangement.possede('base'))
    throw new Error('Ce rangement contient déjà un arbre : créez-en un nouveau, vide.');
  await verifierSiteProtege(site, jeton);
  await verifierSeulDepot(depot, jeton);
  if (rangement.index.has('LISEZMOI.md')) return;
  await rangement.envoyer('LISEZMOI.md', versBase64(encoder(MOT_DU_RANGEMENT))); // vérifie aussi le droit d'écrire
}

function verifierForme(jeton) {
  if (!jeton.startsWith('github_pat_'))
    throw new Error('Cette clé d’accès n’est pas du bon type : elle doit commencer par « github_pat_ ».');
}

async function decrireDepot(depot, siAbsent) {
  try {
    const reponse = await depot.demander('');
    return await reponse.json();
  } catch (erreur) {
    if (erreur.genre === 404) throw new Error(siAbsent);
    throw erreur;
  }
}

/** Toute la famille aura cette clé : elle ne doit surtout pas permettre de modifier le site lui-même. */
async function verifierSiteProtege(site, jeton) {
  const depot = new RangementGitHub({ depot: site, jeton });
  // une faute de frappe dans le nom ferait croire que le site est protégé
  const { private: prive } = await decrireDepot(depot, `Le dépôt public « ${site} » est introuvable.`);
  if (prive) throw new Error(`Le dépôt « ${site} » est privé : le site doit être dans un dépôt public.`);
  const envoi = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'essai' }), // un texte rattaché à rien : le dépôt ne change pas
  };
  try {
    await depot.demander('/git/blobs', envoi);
  } catch (erreur) {
    if (erreur.genre === 'droits' || erreur.genre === 404) return;
    if (erreur.genre !== 409) throw erreur;
    throw new Error(
      `Le dépôt public « ${site} » est vide : ajoutez-lui un fichier README, puis recommencez.`,
    );
  }
  throw new Error('Cette clé peut aussi modifier le site : limitez-la au seul rangement privé.');
}

/** Elle ne doit pas non plus ouvrir un autre dépôt privé, par exemple professionnel. */
async function verifierSeulDepot(depot, jeton) {
  const liste = await fetch(`${GITHUB}/user/repos?visibility=private&per_page=100`, {
    headers: { Authorization: `Bearer ${jeton}` },
  })
    .then(reponse => (reponse.ok ? reponse.json() : []))
    .catch(() => []); // liste indisponible : la consigne de l'assistant reste la seule garde
  const autre = liste.find(d => d.full_name.toLowerCase() !== depot.toLowerCase());
  if (!autre) return;
  throw new Error(`Cette clé ouvre aussi « ${autre.full_name} » : limitez-la au seul rangement de l’arbre.`);
}

// --- Mises à jour

/** Met en commun les ajouts et refait le site. Un nouveau `jeton` remplace une clé d'accès expirée. */
export async function mettreAJour({ motDePasse, jeton = '' }, dire) {
  dire('Vérification du mot de passe…');
  const enveloppe = JSON.parse(decoder(await lireEnLigne('coffre/cle.json')));
  const cle = await ouvrirCoffre(motDePasse, enveloppe);
  const acces = await dechiffrerObjet(cle, 'acces', await lireEnLigne('coffre/acces.enc'));
  if (jeton.trim()) {
    acces.jeton = jeton.trim();
    verifierForme(acces.jeton);
    await verifierSiteProtege(acces.site, acces.jeton);
    await verifierSeulDepot(acces.depot, acces.jeton);
  }
  return completer(cle, acces, dire);
}

async function completer(cle, acces, dire) {
  dire('Envoi de l’arbre, chiffré…');
  const rangement = new RangementGitHub(acces, cle);
  await envoyerBase(rangement);
  acces.branche = rangement.branche; // épargne une question à GitHub à chaque première visite
  const bilan = await synchroniser(new RangementLocal(), rangement, ({ recus, envoyes }) => {
    dire(`Mise en commun des ajouts (reçus : ${recus}, envoyés : ${envoyes})…`);
  });
  await fabriquerSite(cle, acces, dire);
  return bilan;
}

async function envoyerBase(rangement) {
  const base = encoder(JSON.stringify({ gedcom: journal.original, corrections: app.corrections }));
  await rangement.relever();
  const enLigne = rangement.possede('base') ? await rangement.lire('base').catch(() => null) : null;
  if (enLigne && decoder(enLigne) === decoder(base)) return; // abîmé ou différent : on le refait
  await rangement.ecrire('base', base, { remplacer: true });
}

// --- Le dossier « site-en-ligne »

async function fabriquerSite(cle, acces, dire) {
  const noms = (await listerDossier('site')).filter(nom => !PRIVES.includes(nom));
  const donnees = noms.filter(nom => nom.startsWith(DONNEES));
  const code = noms.filter(nom => !nom.startsWith(DONNEES) && nom !== 'index.html');
  const presents = new Set(await listerDossier('en-ligne'));
  acces.fichiers = {};
  for (const [rang, chemin] of donnees.entries()) {
    dire(`Chiffrement des cartes : ${rang + 1} sur ${donnees.length}…`);
    await ajouterAuCoffre(cle, acces, chemin.slice(DONNEES.length), await lireSite(chemin), presents);
  }
  await ajouterAuCoffre(cle, acces, 'lieux.txt', encoder(app.atlas.resumer()), presents);
  dire('Copie du site…');
  for (const nom of code) await deposer(nom, await copierCode(nom));
  await deposer('coffre/acces.enc', await chiffrerObjet(cle, 'acces', acces));
  // la page en dernier : tout le reste est déjà en place
  await deposer('index.html', await annoncerLeCode(await copierCode('index.html')));
  const coffre = Object.values(acces.fichiers).map(fichier => 'coffre/' + fichier);
  const aGarder = ['index.html', 'coffre/cle.json', 'coffre/acces.enc', ...code, ...coffre];
  await appelerProgramme('en-ligne-trier', { method: 'POST', body: aGarder.join('\n') });
}

/** Un fichier inchangé garde son nom et n'est pas chiffré à nouveau : une mise à jour n'envoie que les nouveautés. */
async function ajouterAuCoffre(cle, acces, nom, octets, presents) {
  const fichier = await nomOpaque(acces.sel + nom, octets);
  if (!presents.has('coffre/' + fichier))
    await deposer('coffre/' + fichier, await chiffrer(cle, nom, octets));
  acces.fichiers[nom] = fichier;
}

/** Le nom ne dit rien du contenu à qui ne connaît pas le secret. */
async function nomOpaque(secret, octets) {
  const matiere = new Blob([encoder(secret), octets]);
  const empreinte = new Uint8Array(await crypto.subtle.digest('SHA-256', await matiere.arrayBuffer()));
  return [...empreinte.subarray(0, 16)].map(o => o.toString(16).padStart(2, '0')).join('') + '.enc';
}

async function copierCode(nom) {
  const octets = await lireSite(nom);
  if (!FICHIERS_DU_SITE.test(nom))
    throw new Error(`Le fichier ${nom} n’a rien à faire dans « site-web » : retirez-le.`);
  if (/^(lib|polices)\//.test(nom)) return octets; // ils viennent de tiers et ne parlent pas de la famille
  let texte = decoder(octets);
  verifierAucunNom(nom, texte);
  verifierAucuneDate(nom, texte);
  if (nom === 'index.html') {
    if (!texte.includes(MARQUE_LOCALE))
      throw new Error(`index.html ne contient plus la ligne ${MARQUE_LOCALE}`);
    texte = texte.replace(MARQUE_LOCALE, MARQUE_EN_LIGNE);
  }
  return encoder(texte);
}

/** Annonce les modules dès la première ligne : le téléphone les demande ensemble, au lieu d'un par un. */
async function annoncerLeCode(page) {
  const modules = await modulesImportes('js/main.js');
  const texte = decoder(page);
  const liens = [...modules]
    .filter(nom => !texte.includes(`rel="modulepreload" href="${nom}"`))
    .map(nom => `<link rel="modulepreload" href="${nom}">\n`);
  return encoder(texte.replace('</head>', () => liens.join('') + '</head>'));
}

/** Un module et tous ceux qu'il importe, de proche en proche. Ceux chargés à la demande, par import(), n'y sont pas. */
async function modulesImportes(nom, trouves = new Set()) {
  trouves.add(nom);
  for (const [, cible] of decoder(await lireSite(nom)).matchAll(/ from '(\.[^']+)'/g)) {
    const suivant = new URL(cible, new URL(nom, 'https://arbre/')).pathname.slice(1);
    if (!trouves.has(suivant)) await modulesImportes(suivant, trouves);
  }
  return trouves;
}

/** Dernier filet : le code du site est public, il ne doit nommer personne de la famille. */
function verifierAucunNom(fichier, texte) {
  const mots = new Set(texte.match(/\p{L}+/gu));
  const minuscules = texte.toLowerCase();
  for (const { nom, prenoms, nomComplet } of app.famille.P.values()) {
    if (!nom) continue;
    // « Petit » peut être un mot ordinaire ; « PETIT », ou « Jeanne Petit », désigne quelqu'un
    const nomSeul =
      nom.length > 3 &&
      nom
        .toUpperCase()
        .split(/\P{L}+/u)
        .every(mot => mots.has(mot));
    const entiers = [nomComplet, `${prenoms[0] ?? nomComplet} ${nom}`];
    if (nomSeul || entiers.some(entier => minuscules.includes(entier.toLowerCase())))
      throw new Error(
        `Le fichier ${fichier} contient « ${nomComplet} » : retirez ce nom, ce fichier sera public.`,
      );
  }
}

/** Ni aucune date complète, même citée en exemple dans un commentaire. */
function verifierAucuneDate(fichier, texte) {
  const minuscules = texte.toLowerCase();
  const { P, F } = app.famille;
  const evenements = [
    ...[...P.values()].flatMap(p => [p.naissance, p.deces, ...p.evenements]),
    ...[...F.values()].flatMap(famille => famille.evenements),
  ];
  for (const evenement of evenements) {
    const date = evenement?.date;
    if (!date?.jour || date.approx) continue;
    if ([date.texte, date.brut].some(forme => minuscules.includes(forme.toLowerCase())))
      throw new Error(
        `Le fichier ${fichier} contient le ${date.texte}, une date de la famille : changez-la.`,
      );
  }
}

// --- Échanges avec le programme de l'arbre

async function listerDossier(dossier) {
  const reponse = await appelerProgramme(dossier);
  return (await reponse.text()).split('\n').filter(Boolean);
}

async function lireSite(nom) {
  const reponse = await fetch(nom, { cache: 'no-store' });
  if (!reponse.ok) throw new ErreurRangement(reponse.status, `${nom} est illisible.`);
  return new Uint8Array(await reponse.arrayBuffer());
}

async function lireEnLigne(nom) {
  const reponse = await appelerProgramme('en-ligne/' + nom);
  return new Uint8Array(await reponse.arrayBuffer());
}

function deposer(nom, octets) {
  return appelerProgramme('en-ligne/' + nom, { method: 'POST', body: octets });
}

export function montrerDossier() {
  return appelerProgramme('en-ligne-ouvrir', { method: 'POST' });
}
