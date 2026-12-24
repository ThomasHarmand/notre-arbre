// Les phrases de l'histoire racontée sur la carte : un moment important à la fois, assez longtemps pour le lire.
import { app } from '../app.js';
import { avecDe } from '../genealogie/gedcom.js';
import { distanceKm } from '../genealogie/lieux.js';
import { majuscule } from '../genealogie/parente.js';
import { DUREE_TRAJET } from '../scene/carte-recit.js';
import { enumerer, pluriel } from './page.js';

const VOYAGE = 8; // km, en dessous on reste au pays : le trajet se voit, mais n'a pas sa phrase
const FAMILLE_NOMMEE = 3; // avantage d'une famille qui a sa couleur, à distance égale

/**
 * Phrases d'une histoire, dans l'ordre : { debut, texte }. ecart : années entre deux phrases, au moins.
 * Les grands voyages d'abord ; là où il n'y en a pas, un résumé de ce qui s'est passé au pays.
 */
export function ecrireRecit(ecart) {
  const { annees, evenements } = app.carte;
  const connus = evenements.filter(x => !x.estime);
  const phrases = [];
  let depuis = annees[0];
  for (const voyage of espacer(grandsVoyages(), ecart)) {
    phrases.push(...combler(connus, depuis, voyage.debut, ecart), voyage);
    depuis = voyage.debut + ecart;
  }
  return [...phrases, ...combler(connus, depuis, annees[1], ecart)];
}

/** Premier voyage de chaque famille entre deux lieux ; poids : plus grand = plus marquant. */
function grandsVoyages() {
  const { carte } = app;
  const routes = new Map();
  for (const { avant, apres, annee, nom } of carte.trajets) {
    if (avant.estime || apres.estime || !nom) continue;
    const cle = `${nom}>${avant.ou.cle}>${apres.ou.cle}`;
    const km = distanceKm([avant.ou.lat, avant.ou.lon], [apres.ou.lat, apres.ou.lon]);
    if (routes.has(cle)) routes.get(cle).poids += 0.5;
    if (routes.has(cle) || km < VOYAGE) continue;
    const texte = `${annee} · Les ${nom}, ${deLaVille(avant.ou.ville)} ${aLaVille(apres.ou.ville)}`;
    const poids = Math.log2(km) + (carte.familleDe(nom) ? FAMILLE_NOMMEE : 0);
    routes.set(cle, { debut: annee - DUREE_TRAJET, texte, poids });
  }
  return [...routes.values()].sort((a, b) => a.debut - b.debut);
}

/** Parmi des voyages dans l'ordre, ceux qui, assez espacés pour être lus, ont ensemble le plus de poids. */
function espacer(voyages, ecart) {
  const choix = [{ poids: 0, liste: [] }]; // choix[i] : le meilleur parmi les i premiers voyages
  voyages.forEach((voyage, i) => {
    const rang = voyages.findLastIndex(autre => autre.debut <= voyage.debut - ecart) + 1;
    const { poids, liste } = choix[rang];
    const avec = { poids: poids + voyage.poids, liste: [...liste, voyage] };
    choix.push(avec.poids > choix[i].poids ? avec : choix[i]);
  });
  return choix.at(-1).liste;
}

/** Résumés d'une période sans grand voyage, coupée en morceaux assez longs pour être lus. */
function combler(connus, debut, fin, ecart) {
  const morceaux = Math.max(0, Math.floor((fin - debut) / ecart));
  const duree = (fin - debut) / morceaux;
  return Array.from({ length: morceaux }, (_, i) => debut + i * duree)
    .map(annee => [annee, connus.filter(x => x.annee >= annee && x.annee < annee + duree)])
    .filter(([, evenements]) => evenements.length)
    .map(([annee, evenements]) => ({ debut: annee, texte: resumer(evenements) }));
}

/** Deux lignes au plus sur un téléphone, pour ne pas cacher la carte. La frise donne déjà l'année. */
function resumer(evenements) {
  if (evenements.length === 1) {
    const [seul] = evenements;
    return `${seul.annee} · ${seul.texte}, ${seul.ou.ville}`;
  }
  const noms = plusFrequents(
    evenements.flatMap(e => e.qui.map(id => app.famille.P.get(id).nom)),
    2,
  );
  const [ville] = plusFrequents(
    evenements.map(e => e.ou.ville),
    1,
  );
  const compter = type => evenements.filter(e => e.type === type).length;
  const faits = [
    ['naissance', 'naissance'],
    ['mariage', 'mariage'],
    ['deces', 'décès'],
  ]
    .filter(([type]) => compter(type))
    .map(([type, mot]) => pluriel(compter(type), mot));
  const quiEtOu = noms.length ? `Les ${enumerer(noms)} ${aLaVille(ville)}` : ville;
  return `${quiEtOu} : ${enumerer(faits) || pluriel(evenements.length, 'événement')}`;
}

function plusFrequents(liste, nombre) {
  const comptes = new Map();
  for (const mot of liste) if (mot) comptes.set(mot, (comptes.get(mot) ?? 0) + 1);
  return [...comptes]
    .sort((a, b) => b[1] - a[1])
    .slice(0, nombre)
    .map(([mot]) => mot);
}

// « le » et « les » se fondent avec « à » et « de » : au Creusot, des Mées ; « la » et « l’ » restent
const ARTICLE = /^(Les?) /;

/** « à Beaune », « au Creusot », « aux Mées » */
function aLaVille(ville) {
  const article = ARTICLE.exec(ville)?.[1];
  if (!article) return `à ${ville}`;
  return ville.replace(ARTICLE, article === 'Le' ? 'au ' : 'aux ');
}

/** « de Beaune », « d’Autun », « du Creusot », « des Mées » */
function deLaVille(ville) {
  const article = ARTICLE.exec(ville)?.[1];
  if (!article) return avecDe(ville);
  return ville.replace(ARTICLE, article === 'Le' ? 'du ' : 'des ');
}

export function ecrireConclusion() {
  const connus = app.carte.evenements.filter(e => !e.estime);
  if (!connus.length) return 'Toute l’histoire est sur la carte.';
  const [premier, dernier] = [connus[0], connus.at(-1)];
  return (
    `${majuscule(deLaVille(premier.ou.ville))} en ${premier.annee} ` +
    `${aLaVille(dernier.ou.ville)} en ${dernier.annee} : ` +
    `${pluriel(app.famille.generations, 'génération')}, ` +
    `${pluriel(app.carte.tousLieux.length, 'lieu', 'lieux')}.`
  );
}
