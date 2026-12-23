// La porte d'entrée du site en ligne. Sans le mot de passe, la page ne contient que du code et des fichiers illisibles.
import { ouvrirCoffre, dechiffrer, dechiffrerObjet, retenirCle, cleRetenue, toutOublier } from './coffre.js';
import { GITHUB, RangementGitHub, source } from './depots.js';

const PAUSE_MAX = 8000; // en millisecondes, entre deux mauvais mots de passe
const SORTIE = 'arbre-sortie'; // canal entre les onglets d'un même appareil

let annoncerLaPorte;
/** Tenue une fois la porte dessinée à l'écran : les gros calculs peuvent alors commencer. */
export const porteAffichee = new Promise(tenir => {
  annoncerLaPorte = tenir;
});

/** Le site en ligne porte <meta name="arbre" content="coffre"> ; la version locale n'a pas de porte. */
export function siteChiffre() {
  return document.querySelector('meta[name="arbre"]')?.content === 'coffre';
}

/** Demande le mot de passe si besoin, puis rend le rangement de la famille. */
export async function entrer(annoncer) {
  if (self !== top) throw new Error('Cette page ne s’affiche pas à l’intérieur d’un autre site.');
  if (!crypto.subtle) throw new Error('Son adresse doit commencer par « https ».');
  const [serrure, accesFerme] = await Promise.all([lireFichier('cle.json'), lireFichier('acces.enc')]);
  const enveloppe = JSON.parse(new TextDecoder().decode(serrure));
  const { cle, acces } =
    (await cleConnue(enveloppe, accesFerme)) ?? (await demanderMotDePasse(enveloppe, accesFerme));
  annoncer('Ouverture de l’arbre…');
  suivreLesAutresOnglets();
  const rangement = new RangementGitHub(acces, cle, acces.adresse);
  await rangement.reprendre();
  brancherSource(cle, acces.fichiers);
  return rangement;
}

/** L'arbre de départ, tel que l'ordinateur de la famille l'a envoyé : { original, corrections }. */
export async function lireBase(rangement) {
  const { gedcom, corrections } = JSON.parse(new TextDecoder().decode(await rangement.lire('base')));
  return { original: gedcom, corrections };
}

async function lireFichier(nom) {
  const reponse = await fetch('coffre/' + nom, { cache: 'no-cache' }).catch(() => {
    throw new Error('Pas de connexion à internet. Réessayez une fois connecté.');
  });
  if (!reponse.ok) throw new Error('Le site est incomplet. Prévenez la personne qui gère l’arbre.');
  return new Uint8Array(await reponse.arrayBuffer());
}

/** `accesFerme`, une fois ouvert : le nom du rangement privé, sa clé d'accès et la liste des fichiers du coffre. */
async function cleConnue(enveloppe, accesFerme) {
  const cle = await cleRetenue(enveloppe);
  if (!cle) return null;
  try {
    return { cle, acces: await dechiffrerObjet(cle, 'acces', accesFerme) };
  } catch {
    return null;
  }
}

/** La carte et les communes se lisent désormais dans le coffre. */
function brancherSource(cle, fichiers) {
  source.lire = async nom => {
    if (!fichiers[nom])
      throw new Error(`Un fichier du site manque (${nom}). Prévenez la personne qui gère l’arbre.`);
    return new Response(await dechiffrer(cle, nom, await lireFichier(fichiers[nom])));
  };
}

function demanderMotDePasse(enveloppe, accesFerme) {
  const formulaire = document.querySelector('#porte');
  const champ = formulaire.querySelector('#mot');
  const bouton = formulaire.querySelector('[type=submit]');
  const etat = formulaire.querySelector('#porte-etat');
  const accueil = document.querySelector('#accueil');
  let erreurs = 0;

  const dire = (texte, erreur = false) => {
    etat.textContent = texte;
    etat.classList.toggle('mal', erreur);
  };
  formulaire.querySelector('#montrer').onclick = evenement => {
    const cache = champ.type === 'password';
    champ.type = cache ? 'text' : 'password';
    evenement.target.textContent = cache ? 'Cacher' : 'Montrer';
    champ.focus();
  };
  accueil.classList.add('verrouille');
  formulaire.hidden = false;
  champ.focus();
  requestAnimationFrame(() => setTimeout(annoncerLaPorte));

  return new Promise(ouvert => {
    formulaire.onsubmit = async evenement => {
      evenement.preventDefault();
      if (bouton.disabled || !champ.value.trim()) return;
      bouton.disabled = true;
      dire('Vérification…');
      ouvrirLaLigne();
      try {
        const cle = await ouvrirCoffre(champ.value, enveloppe);
        const acces = await dechiffrerObjet(cle, 'acces', accesFerme);
        if (formulaire.querySelector('#garder').checked) await retenirCle(enveloppe, cle);
        champ.value = '';
        formulaire.hidden = true;
        accueil.classList.remove('verrouille');
        ouvert({ cle, acces });
      } catch (erreur) {
        erreurs++;
        await new Promise(fini => setTimeout(fini, Math.min(PAUSE_MAX, 200 * 2 ** erreurs)));
        dire(erreur.message, true);
        bouton.disabled = false;
        champ.select();
      }
    };
  });
}

/** Établit la connexion à GitHub pendant que la clé se calcule. */
function ouvrirLaLigne() {
  const lien = document.createElement('link');
  Object.assign(lien, { rel: 'preconnect', href: GITHUB, crossOrigin: 'anonymous' });
  document.head.append(lien);
}

/** Si l'on se déconnecte dans un autre onglet, celui-ci se referme aussi. */
function suivreLesAutresOnglets() {
  new BroadcastChannel(SORTIE).onmessage = () => {
    sessionStorage.clear(); // les brouillons
    location.reload();
  };
}

/** Oublie le mot de passe et vide la mémoire de l'appareil. */
export async function sortir() {
  await toutOublier();
  new BroadcastChannel(SORTIE).postMessage('sortie');
  location.reload();
}
