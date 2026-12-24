// Où sont rangés les ajouts : un dossier sur l'ordinateur, ou un dépôt GitHub privé où tout arrive déjà chiffré.
//
// Les deux rangements se parlent de la même façon : lister(), lire(nom), ecrire(nom, octets).
// Un fichier rangé n'est jamais modifié ni effacé. Plusieurs personnes peuvent donc écrire en même temps.
import { chiffrer, dechiffrer, garderCopie, retrouverCopie, trierCopies, versBase64 } from './coffre.js';

export const GITHUB = 'https://api.github.com';
const MEMOIRE_MAX = 3_000_000; // au-delà (gros PDF), pas de copie sur l'appareil
const LECTURES_ENSEMBLE = 6;
const FRAICHEUR = 5000; // ms : une liste aussi récente n'est pas redemandée
const NOM_DOCUMENT = /^[0-9]{8}-[0-9]{6}-[a-z0-9]{8}\.[a-z]{3,4}$/;
const BLOQUANTES = ['reseau', 'jeton', 'debordement', 'droits']; // erreurs qui concernent tout le rangement, pas un seul fichier

const DELAI_REPONSE = 30_000; // ms avant de croire une demande perdue
const DELAI_LECTURE = 180_000; // ms pour recevoir un gros fichier, une fois la réponse commencée
const DELAI_COPIE = 1500; // ms laissées à l'appareil pour garder sa copie d'un envoi
const DEBIT_MINIMAL = 15; // octets par ms : un gros envoi a droit à plus de temps

/** Ce que l'on dit pendant une longue attente ; main.js le branche sur la page. */
export const attente = { dire: () => {} };

const attendre = ms => new Promise(fini => setTimeout(fini, ms));

export class ErreurRangement extends Error {
  constructor(genre, texte) {
    super(texte);
    this.genre = genre;
  }
}

const QUE_FAIRE = 'Rechargez la page ; si cela continue, prévenez la personne qui gère l’arbre.';

/** Une demande et sa réponse entière. Sans réponse à temps, elle échoue comme une coupure de réseau. */
export async function interroger(adresse, options = {}) {
  const arret = new AbortController();
  const envoi = (options.body?.length ?? 0) / DEBIT_MINIMAL;
  let minuterie = setTimeout(() => arret.abort(), DELAI_REPONSE + envoi);
  try {
    const { ok, status, headers, body } = await fetch(adresse, { ...options, signal: arret.signal });
    clearTimeout(minuterie);
    minuterie = setTimeout(() => arret.abort(), DELAI_LECTURE);
    const contenu = body ? await new Response(body).arrayBuffer() : null;
    return { ok, status, reponse: new Response(contenu, { status, headers }) };
  } finally {
    clearTimeout(minuterie);
  }
}

/** Fichiers du site (carte, communes…). La porte d'entrée remplace `lire` quand le site est chiffré. */
export const source = {
  async lire(nom) {
    const reponse = await fetch('donnees/' + nom);
    if (!reponse.ok) throw new Error(`Un fichier du site manque (${nom}). ${QUE_FAIRE}`);
    return reponse;
  },
};

export const lireTexte = async nom => (await source.lire(nom)).text();

/** En ligne, l'arbre s'ouvre avec un résumé des lieux. Toutes les communes ne se chargent que pour en saisir un. */
export async function completerAtlas(atlas) {
  if (!atlas.partiel) return;
  atlas.completer(...(await Promise.all([lireTexte('communes.txt'), lireTexte('villes.txt')])));
}

// --- Sur l'ordinateur : le dossier « apports », tenu par le programme de l'arbre

export async function appelerProgramme(chemin, options = {}) {
  const reponse = await fetch('/__arbre/' + chemin, {
    ...options,
    headers: { 'X-Arbre': '1' },
    cache: 'no-store',
  }).catch(() => {
    throw new ErreurRangement(
      'programme',
      'Le programme de l’arbre ne répond plus. Rouvrez-le, puis réessayez.',
    );
  });
  if (!reponse.ok && reponse.status !== 409) throw new ErreurRangement(reponse.status, await reponse.text());
  return reponse;
}

export class RangementLocal {
  enLigne = false;

  /** Rend null si la page n'est pas servie par le programme de l'arbre. */
  static async ouvrir() {
    try {
      const reponse = await appelerProgramme('apports');
      return reponse.headers.get('X-Arbre') ? new RangementLocal() : null;
    } catch {
      return null;
    }
  }

  async lister() {
    const reponse = await appelerProgramme('apports');
    return (await reponse.text()).split('\n').filter(Boolean);
  }

  async lire(nom) {
    const reponse = await appelerProgramme('apports/' + nom);
    return new Uint8Array(await reponse.arrayBuffer());
  }

  async ecrire(nom, octets) {
    await appelerProgramme('apports/' + nom, { method: 'POST', body: octets }); // 409 : déjà rangé, rien à faire
  }
}

// --- En ligne : un dépôt GitHub privé

/** Emplacement dans le dépôt. L'extension disparaît : elle dirait ce que contient un fichier chiffré. */
function emplacement(nom) {
  if (nom === 'base') return 'base/famille.enc';
  const dossier = nom.endsWith('.json') ? 'apports' : 'documents';
  return `${dossier}/${nom.replace(/\.[a-z]+$/, '')}.enc`;
}

export class RangementGitHub {
  enLigne = true;
  horsConnexion = false;
  index = null; // chemin → empreinte du fichier dans le dépôt
  releveLe = 0; // heure de la dernière liste
  derniereEcriture = Promise.resolve();

  constructor({ depot, jeton, branche }, cle, adresse = GITHUB) {
    this.adresse = `${adresse}/repos/${depot}`;
    this.depot = depot;
    this.jeton = jeton;
    this.branche = branche; // rangée dans le coffre par la publication ; absente d'un ancien coffre
    this.cle = cle;
  }

  /** Une demande à GitHub, retentée quand le réseau ou le service toussent. */
  async demander(chemin, options = {}, essai = 0) {
    const entetes = {
      Authorization: `Bearer ${this.jeton}`,
      Accept: 'application/vnd.github+json',
      ...options.headers,
    };
    let reponse;
    try {
      const reglages = { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' };
      ({ reponse } = await interroger(this.adresse + chemin, { ...options, ...reglages, headers: entetes }));
    } catch {
      if (essai >= 2) throw new ErreurRangement('reseau', 'Pas de connexion au rangement de la famille.');
      if (options.body) attente.dire('La connexion est lente, on réessaie…');
      await attendre(700 * (essai + 1));
      return this.demander(chemin, options, essai + 1);
    }
    if (reponse.ok) return reponse;
    const pause = await this.pauseDemandee(reponse, essai);
    if (pause && essai < 4) {
      if (options.body) attente.dire('Le rangement en ligne est occupé, on réessaie…');
      await attendre(pause);
      return this.demander(chemin, options, essai + 1);
    }
    throw this.traduireErreur(reponse.status, pause);
  }

  /** Durée d'attente si GitHub demande de ralentir ou se dit indisponible, sinon 0. */
  async pauseDemandee(reponse, essai) {
    if (reponse.status >= 500) return 1500 * (essai + 1);
    if (reponse.status !== 429 && reponse.status !== 403) return 0;
    const delai = +reponse.headers.get('retry-after') || 0;
    const epuise =
      reponse.headers.get('x-ratelimit-remaining') === '0' ||
      /rate limit/i.test(await reponse.clone().text());
    if (!delai && !epuise && reponse.status === 403) return 0;
    return Math.min(90, delai || 20 * (essai + 1)) * 1000;
  }

  traduireErreur(statut, ralenti) {
    if (statut === 401)
      return new ErreurRangement('jeton', 'La clé d’accès a expiré. Prévenez la personne qui gère l’arbre.');
    if (ralenti && statut < 500)
      return new ErreurRangement('debordement', 'Trop d’envois d’un coup : réessayez dans une heure.');
    if (statut === 403)
      return new ErreurRangement('droits', 'La clé d’accès n’a pas le droit d’écrire dans ce dépôt.');
    if (statut === 404)
      return new ErreurRangement(
        404,
        'Le rangement de la famille est introuvable. Prévenez la personne qui gère l’arbre.',
      );
    return new ErreurRangement(
      statut,
      `Le rangement en ligne ne répond pas bien (erreur ${statut}). Réessayez dans quelques minutes.`,
    );
  }

  /** Relève tout le contenu du dépôt. Sans connexion, reprend la dernière liste connue. */
  async relever() {
    try {
      this.index = await this.lireArborescence();
      this.horsConnexion = false;
      this.releveLe = Date.now();
      await this.retenirListe();
      trierCopies(new Set([this.cleListe, ...this.index.values()])); // sans attendre
    } catch (erreur) {
      if (erreur.genre !== 'reseau' || !(await this.reprendre())) throw erreur;
      this.horsConnexion = true;
    }
  }

  get cleListe() {
    return `${this.depot}/liste`;
  }

  retenirListe() {
    return garderCopie(this.cleListe, new TextEncoder().encode(JSON.stringify([...this.index])));
  }

  /** Reprend la liste de la dernière visite : l'arbre s'ouvre sans attendre le réseau. Faux s'il n'y en a pas. */
  async reprendre() {
    const ancienne = await retrouverCopie(this.cleListe);
    if (!ancienne) return false;
    this.index = new Map(JSON.parse(new TextDecoder().decode(ancienne)));
    this.releveLe = Date.now();
    return true;
  }

  /** Chemin → empreinte. Si le nom de la branche manque ou n'est plus le bon, on le demande à GitHub. */
  async lireArborescence() {
    const index = this.branche ? await this.lireBranche() : null;
    if (index) return index;
    this.branche = (await (await this.demander('')).json()).default_branch;
    return (await this.lireBranche()) ?? new Map(); // dépôt encore vide
  }

  /** Rend null si la branche n'existe pas. */
  async lireBranche() {
    try {
      const reponse = await this.demander(`/git/trees/${encodeURIComponent(this.branche)}?recursive=1`);
      const { tree } = await reponse.json();
      return new Map(tree.filter(f => f.type === 'blob').map(f => [f.path, f.sha]));
    } catch (erreur) {
      if (erreur.genre === 409 || erreur.genre === 404) return null;
      throw erreur;
    }
  }

  async lister() {
    if (Date.now() - this.releveLe > FRAICHEUR) await this.relever();
    return [...this.index.keys()]
      .filter(c => /^apports\/\d{8}-\d{6}-[a-z0-9]{8}\.enc$/.test(c))
      .map(c => c.slice(8, -4) + '.json');
  }

  possede(nom) {
    return !!this.index?.has(emplacement(nom));
  }

  async lire(nom) {
    const chemin = emplacement(nom);
    if (!this.possede(nom)) await this.relever();
    const empreinte = this.index.get(chemin);
    if (!empreinte) throw new ErreurRangement(404, 'Ce fichier n’est pas encore arrivé.');
    let fichier = await retrouverCopie(empreinte);
    if (!fichier) {
      const reponse = await this.demander(`/git/blobs/${empreinte}`, {
        headers: { Accept: 'application/vnd.github.raw+json' },
      });
      fichier = new Uint8Array(await reponse.arrayBuffer());
      if (fichier.length < MEMOIRE_MAX) await garderCopie(empreinte, fichier);
    }
    return dechiffrer(this.cle, chemin, fichier);
  }

  /** Les écritures passent une par une, comme GitHub le demande. */
  ecrire(nom, octets, { remplacer = false } = {}) {
    const ecriture = this.derniereEcriture.then(() => this.deposer(emplacement(nom), octets, remplacer));
    this.derniereEcriture = ecriture.catch(() => {});
    return ecriture;
  }

  async deposer(chemin, octets, remplacer) {
    const ferme = await chiffrer(this.cle, chemin, octets);
    const contenu = versBase64(ferme);
    for (let essai = 0; ; essai++) {
      const existant = this.index?.get(chemin);
      if (existant && !remplacer) return;
      try {
        await this.envoyer(chemin, contenu, existant);
        // le fichier est arrivé : une mémoire lente ne doit pas faire croire le contraire
        const copie = ferme.length < MEMOIRE_MAX ? garderCopie(this.index.get(chemin), ferme) : null;
        await Promise.race([Promise.all([copie, this.retenirListe()]), attendre(DELAI_COPIE)]);
        return;
      } catch (erreur) {
        // 409 ou 422 : quelqu'un d'autre écrivait au même moment
        if (![409, 422].includes(erreur.genre) || essai >= 5) throw erreur;
        await attendre(400 * 2 ** essai * (0.6 + Math.random() * 0.8));
        await this.relever();
      }
    }
  }

  async envoyer(chemin, contenu, existant) {
    const corps = { message: 'Mise à jour', content: contenu };
    if (existant) corps.sha = existant;
    const reponse = await this.demander(`/contents/${chemin}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corps),
    });
    this.index ??= new Map();
    this.index.set(chemin, (await reponse.json()).content.sha);
  }
}

// --- Commun aux deux rangements

/** Lit les ajouts pas encore connus. Un ajout illisible n'empêche pas de lire les autres. */
export async function lireApports(rangement, connus = new Set()) {
  const noms = (await rangement.lister()).filter(n => n.endsWith('.json') && !connus.has(n.slice(0, -5)));
  const apports = [];
  const illisibles = [];
  const lireLaSuite = async () => {
    while (noms.length) {
      const nom = noms.shift();
      try {
        const apport = JSON.parse(new TextDecoder().decode(await rangement.lire(nom)));
        if (`${apport.id}.json` !== nom) throw new Error('cet ajout porte le numéro d’un autre');
        apports.push(apport);
      } catch (erreur) {
        if (BLOQUANTES.includes(erreur.genre)) throw erreur;
        console.error(nom, erreur);
        illisibles.push(nom);
      }
    }
  };
  await Promise.all(Array.from({ length: LECTURES_ENSEMBLE }, lireLaSuite));
  return { apports, illisibles };
}

/**
 * Met en commun l'ordinateur et le site, dans les deux sens. Un fichier abîmé est sauté, pas les suivants.
 * Rend le nombre de fichiers reçus, envoyés, réparés en ligne et illisibles.
 */
export async function synchroniser(local, distant, progression = () => {}) {
  const bilan = { recus: 0, envoyes: 0, repares: 0, illisibles: 0 };
  const copier = async (nom, ici, la) => {
    if (!ici && !la) return;
    const [de, vers] = ici ? [local, distant] : [distant, local];
    try {
      if (ici && la) {
        if (await reparer(nom, local, distant)) bilan.repares++;
        return;
      }
      await vers.ecrire(nom, await de.lire(nom));
      bilan[ici ? 'envoyes' : 'recus']++;
      progression(bilan);
    } catch (erreur) {
      if (BLOQUANTES.includes(erreur.genre)) throw erreur;
      console.error(nom, erreur);
      bilan.illisibles++;
    }
  };
  const ici = new Set(await local.lister());
  const la = new Set(await distant.lister());
  const ajouts = new Set([...ici, ...la].filter(n => n.endsWith('.json')));
  for (const nom of ajouts) await copier(nom, ici.has(nom), la.has(nom));
  const { apports } = await lireApports(local);
  for (const apport of apports) {
    const fichier = apport?.fichier;
    if (typeof fichier !== 'string' || !NOM_DOCUMENT.test(fichier)) continue;
    await copier(fichier, ici.has(fichier), distant.possede(fichier));
  }
  return bilan;
}

/** Un fichier rangé ne change jamais : si sa copie en ligne a été touchée, celle de l'ordinateur la remplace. */
async function reparer(nom, local, distant) {
  const bonne = await local.lire(nom);
  if (bonne.length >= MEMOIRE_MAX) return false; // trop gros pour être relu en ligne à chaque mise à jour
  const enLigne = await distant.lire(nom).catch(erreur => {
    if (BLOQUANTES.includes(erreur.genre)) throw erreur;
    return null; // illisible : à remplacer
  });
  if (enLigne?.length === bonne.length && enLigne.every((octet, i) => octet === bonne[i])) return false;
  await distant.ecrire(nom, bonne, { remplacer: true });
  return true;
}
