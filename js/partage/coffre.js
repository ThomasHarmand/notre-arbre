// Chiffrement des données de famille, avec les fonctions du navigateur (WebCrypto) et rien d'autre.
//
// Une clé tirée au hasard chiffre toutes les données (AES-256-GCM). Elle est elle-même enfermée dans une « enveloppe »
// que seul le mot de passe ouvre. Le mot de passe est ralenti par PBKDF2 : chaque essai d'un pirate lui coûte cher.
// L'enveloppe est publique ; sans le mot de passe, elle ne sert à rien.

const TOURS = 1_300_000; // environ une seconde par essai sur un ordinateur récent
const VERSION = 1;
const JOURS_MEMOIRE = 60; // durée de « rester connecté »
const TAILLE_MIN_COMPRESSION = 200; // en octets
const TAILLE_MAX = 40_000_000; // en octets : un petit fichier qui gonfle au-delà est un piège

const encodeur = new TextEncoder();
const CONTEXTE_CLE = encodeur.encode('arbre-cle-1');

class MotDePasseFaux extends Error {
  constructor() {
    super('Ce n’est pas le bon mot de passe.');
  }
}

const hasard = longueur => crypto.getRandomValues(new Uint8Array(longueur));

export function versBase64(octets) {
  let texte = '';
  for (let i = 0; i < octets.length; i += 32768)
    texte += String.fromCharCode(...octets.subarray(i, i + 32768));
  return btoa(texte);
}

function deBase64(texte) {
  return Uint8Array.from(atob(texte), c => c.charCodeAt(0));
}

/** Majuscules, accents, espaces et tirets ne comptent pas : plus simple à dicter au téléphone. */
function normaliser(motDePasse) {
  return motDePasse
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// --- La clé

async function cleDuMotDePasse(motDePasse, sel, tours) {
  const matiere = await crypto.subtle.importKey(
    'raw',
    encodeur.encode(normaliser(motDePasse)),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const recette = { name: 'PBKDF2', hash: 'SHA-256', salt: sel, iterations: tours };
  return crypto.subtle.deriveKey(recette, matiere, { name: 'AES-GCM', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);
}

/** Nouvelle clé et son enveloppe. */
export async function creerCoffre(motDePasse, tours = TOURS) {
  const sel = hasard(16);
  const iv = hasard(12);
  const cle = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const verrou = await cleDuMotDePasse(motDePasse, sel, tours);
  const scellee = await crypto.subtle.wrapKey('raw', cle, verrou, {
    name: 'AES-GCM',
    iv,
    additionalData: CONTEXTE_CLE,
  });
  const enveloppe = {
    v: VERSION,
    tours,
    sel: versBase64(sel),
    iv: versBase64(iv),
    cle: versBase64(new Uint8Array(scellee)),
  };
  return { enveloppe, cle: await ouvrirCoffre(motDePasse, enveloppe) };
}

/** Rend la clé, sous une forme que le navigateur refuse de laisser sortir. */
export async function ouvrirCoffre(motDePasse, enveloppe) {
  if (enveloppe?.v !== VERSION) throw new Error('Ce coffre vient d’une autre version : rechargez la page.');
  const verrou = await cleDuMotDePasse(motDePasse, deBase64(enveloppe.sel), enveloppe.tours);
  const serrure = { name: 'AES-GCM', iv: deBase64(enveloppe.iv), additionalData: CONTEXTE_CLE };
  try {
    return await crypto.subtle.unwrapKey(
      'raw',
      deBase64(enveloppe.cle),
      verrou,
      serrure,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  } catch {
    throw new MotDePasseFaux();
  }
}

// --- Les fichiers. Format : version (1 octet), compression (1), vecteur (12), données chiffrées et signature

/** Le nom du fichier est signé avec lui : un fichier chiffré ne peut pas être mis à la place d'un autre. */
const signature = (nom, compresse) => encodeur.encode(`arbre|${VERSION}|${compresse}|${nom}`);

export async function chiffrer(cle, nom, octets) {
  let [donnees, compresse] = [octets, 0];
  if (octets.length > TAILLE_MIN_COMPRESSION) {
    const reduit = await traverser(octets, new CompressionStream('gzip'));
    if (reduit.length < octets.length * 0.95) [donnees, compresse] = [reduit, 1];
  }
  const iv = hasard(12);
  const reglages = { name: 'AES-GCM', iv, additionalData: signature(nom, compresse) };
  const chiffre = new Uint8Array(await crypto.subtle.encrypt(reglages, cle, donnees));
  const fichier = new Uint8Array(14 + chiffre.length);
  fichier.set([VERSION, compresse]);
  fichier.set(iv, 2);
  fichier.set(chiffre, 14);
  return fichier;
}

export async function dechiffrer(cle, nom, fichier) {
  const [version, compresse] = fichier;
  if (version !== VERSION || compresse > 1 || fichier.length < 30)
    throw new Error('Un fichier est illisible. Prévenez la personne qui gère l’arbre.');
  const reglages = {
    name: 'AES-GCM',
    iv: fichier.subarray(2, 14),
    additionalData: signature(nom, compresse),
  };
  let donnees;
  try {
    donnees = new Uint8Array(await crypto.subtle.decrypt(reglages, cle, fichier.subarray(14)));
  } catch {
    throw new Error(
      'Un fichier est abîmé, ou chiffré avec un autre mot de passe. Prévenez la personne qui gère l’arbre.',
    );
  }
  return compresse ? traverser(donnees, new DecompressionStream('gzip')) : donnees;
}

async function traverser(octets, transformation) {
  const lecteur = new Blob([octets]).stream().pipeThrough(transformation).getReader();
  const morceaux = [];
  let taille = 0;
  for (let lu = await lecteur.read(); !lu.done; lu = await lecteur.read()) {
    taille += lu.value.length;
    if (taille > TAILLE_MAX) {
      await lecteur.cancel();
      throw new Error('Ce fichier est anormalement gros.');
    }
    morceaux.push(lu.value);
  }
  return new Uint8Array(await new Blob(morceaux).arrayBuffer());
}

export async function chiffrerObjet(cle, nom, objet) {
  return chiffrer(cle, nom, encodeur.encode(JSON.stringify(objet)));
}

export async function dechiffrerObjet(cle, nom, fichier) {
  return JSON.parse(new TextDecoder().decode(await dechiffrer(cle, nom, fichier)));
}

// --- La mémoire de l'appareil : la clé, si l'on reste connecté, et des copies toujours chiffrées des fichiers

const PATIENCE_MEMOIRE = 3000; // ms : Safari laisse parfois cette demande sans réponse

function ouvrirMemoire() {
  return new Promise((reussi, echoue) => {
    setTimeout(() => echoue(new Error('La mémoire de l’appareil ne répond pas.')), PATIENCE_MEMOIRE);
    const demande = indexedDB.open('arbre-coffre', 1);
    demande.onupgradeneeded = () => {
      for (const rayon of ['cles', 'copies']) demande.result.createObjectStore(rayon);
    };
    demande.onsuccess = () => reussi(demande.result);
    demande.onerror = () => echoue(demande.error);
  });
}

async function dansMemoire(rayon, mode, action) {
  const memoire = await ouvrirMemoire();
  try {
    return await new Promise((reussi, echoue) => {
      const demande = action(memoire.transaction(rayon, mode).objectStore(rayon));
      demande.onsuccess = () => reussi(demande.result);
      demande.onerror = () => echoue(demande.error);
    });
  } finally {
    memoire.close();
  }
}

export async function retenirCle(enveloppe, cle) {
  const fiche = { cle, enveloppe: enveloppe.cle, fin: Date.now() + JOURS_MEMOIRE * 86_400_000 };
  try {
    await dansMemoire('cles', 'readwrite', cles => cles.put(fiche, 'cle'));
  } catch (erreur) {
    console.warn('Clé non retenue', erreur); // navigation privée : on redemandera le mot de passe
  }
}

/** La clé gardée sur cet appareil ; passé son délai, elle est effacée. */
async function lireCleGardee() {
  const fiche = await dansMemoire('cles', 'readonly', cles => cles.get('cle'));
  if (!fiche || fiche.fin > Date.now()) return fiche;
  await dansMemoire('cles', 'readwrite', cles => cles.delete('cle'));
  return null;
}

/** Vrai si cet appareil retient une clé, sans savoir encore si elle ouvre ce coffre. */
export async function uneCleEstRetenue() {
  try {
    return Boolean(await lireCleGardee());
  } catch {
    return false;
  }
}

/** La clé retenue, si elle va encore avec cette enveloppe. */
export async function cleRetenue(enveloppe) {
  try {
    const fiche = await lireCleGardee();
    return fiche && fiche.enveloppe === enveloppe.cle ? fiche.cle : null;
  } catch {
    return null;
  }
}

/** Garde un fichier chiffré sur l'appareil : ouverture rapide, et consultation sans connexion. */
export async function garderCopie(nom, octets) {
  try {
    await dansMemoire('copies', 'readwrite', copies => copies.put(octets, nom));
  } catch {
    // navigation privée ou plus de place : on relira en ligne
  }
}

export async function retrouverCopie(nom) {
  try {
    return (await dansMemoire('copies', 'readonly', copies => copies.get(nom))) ?? null;
  } catch {
    return null;
  }
}

/** Efface les copies qui ne servent plus. `utiles` : les noms à garder. */
export async function trierCopies(utiles) {
  try {
    const noms = await dansMemoire('copies', 'readonly', copies => copies.getAllKeys());
    for (const nom of noms.filter(n => !utiles.has(n))) {
      await dansMemoire('copies', 'readwrite', copies => copies.delete(nom));
    }
  } catch {
    // rien n'est gardé sur cet appareil
  }
}

/** Efface la clé et les copies gardées sur l'appareil. */
export async function toutOublier() {
  for (const rayon of ['cles', 'copies']) {
    await dansMemoire(rayon, 'readwrite', contenu => contenu.clear()).catch(() => {});
  }
}
