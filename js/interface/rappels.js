// Les rappels posés sur l'arbre : ce qui est éclairé, ce qui est caché, et le retour à la personne de départ.
// Toucher un rappel annule ce qu'il rappelle.
import { app, filtre } from '../app.js';
import { nomSiecle } from '../genealogie/famille.js';
import { couleurLignee, couleurSiecle } from '../scene/chene.js';
import { journal } from '../partage/journal.js';
import { $, ecranTactile } from './page.js';
import { appliquer, enHexa, montrerEnsemble, recentrerSur } from './affichage.js';

const CLE_CONSEIL = 'arbre-conseil-lu';

let depart = null; // la personne au cœur de l'arbre à l'ouverture du site

export function brancherRappels() {
  $('#filtre-actif').onclick = leverLesFiltres;
  $('#generations-reduites').onclick = montrerToutesLesGenerations;
  $('#revenir').onclick = () => recentrerSur(depart.id);
  donnerConseil();
}

/** Première visite : une ligne dit quoi faire. Elle part au premier toucher et ne revient plus sur cet appareil. */
function donnerConseil() {
  const conseil = $('#conseil');
  if (conseilLu()) return conseil.remove();
  if (!ecranTactile()) conseil.textContent = 'Cliquez sur un nom pour ouvrir sa fiche';
  const partir = () => {
    conseil.remove();
    conseilLu(true);
  };
  addEventListener('pointerdown', partir, { once: true, capture: true });
}

/** Retient que le conseil a été lu, ou dit s'il l'a déjà été. */
function conseilLu(retenir = false) {
  try {
    if (retenir) localStorage.setItem(CLE_CONSEIL, 'oui');
    return localStorage.getItem(CLE_CONSEIL) !== null;
  } catch {
    return false; // mémoire du navigateur interdite : le conseil reviendra
  }
}

/** Montre les rappels utiles, cache les autres. */
export function refleterRappels() {
  ecrireRappel($('#filtre-actif'), decrireFiltre());
  ecrireRappel($('#generations-reduites'), decrireGenerations());
  ecrireRappel($('#revenir'), decrireRetour());
}

/** `suite` complète la phrase pour les lecteurs d'écran : ce qui se passe quand on touche le rappel. */
function ecrireRappel(rappel, contenu) {
  rappel.hidden = !contenu;
  if (!contenu) return;
  rappel.querySelector('span').textContent = contenu.texte;
  rappel.setAttribute('aria-label', contenu.texte + (contenu.suite ?? ''));
  rappel.style.setProperty('--c', contenu.couleur ?? 'var(--or)');
}

/** Un siècle, une branche, ou tous ceux qui portent le même nom. */
function decrireFiltre() {
  const { siecle, lignee } = filtre;
  const suite = ' : tout rallumer';
  if (siecle) return { texte: nomSiecle(siecle), couleur: enHexa(couleurSiecle(siecle)), suite };
  if (typeof lignee === 'string') return { texte: `Les ${lignee}`, suite };
  if (lignee == null) return null;
  const { tete, titre } = app.famille.lignees[lignee];
  const parent = app.famille.P.get(tete);
  const texte = parent ? `Lignée ${app.famille.de(parent)}` : titre;
  return { texte, couleur: enHexa(couleurLignee(lignee)), suite };
}

/** « 7 générations sur 14 », tant que le curseur du panneau « Affichage » en cache. */
function decrireGenerations() {
  const { generations } = app.famille;
  if (filtre.generations >= generations) return null;
  const montrees = `${filtre.generations} génération${filtre.generations > 1 ? 's' : ''}`;
  return { texte: `${montrees} sur ${generations}`, suite: ' : toutes les montrer' };
}

/** Quelqu'un d'autre est au cœur de l'arbre : de quoi revenir à la personne de départ. */
function decrireRetour() {
  const { racine } = app.famille;
  depart ??= racine;
  if (journal.autreFichier || racine.id === depart.id) return null;
  return { texte: `Revenir à ${depart.usuel || depart.nomComplet}` };
}

export function leverLesFiltres() {
  const deLoin = filtre.lignee != null && !filtre.selection && app.univers !== app.carte;
  Object.assign(filtre, { siecle: 0, lignee: null });
  appliquer();
  if (deLoin) montrerEnsemble();
}

function montrerToutesLesGenerations() {
  filtre.generations = app.famille.generations;
  $('#generations').value = filtre.generations;
  appliquer();
  if (!filtre.selection && app.univers !== app.carte) montrerEnsemble(1.4);
}
