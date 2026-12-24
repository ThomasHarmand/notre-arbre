// Avant d'enregistrer une date surprenante, on la fait confirmer : « Âge au décès de 188 ans. Est-ce bien 1832 ? »
import { app } from '../app.js';
import { appliquerApports } from '../genealogie/apports.js';
import { construireFamille } from '../genealogie/famille.js';
import { lireDate } from '../genealogie/gedcom.js';
import { journal } from '../partage/journal.js';

const DOUTES_MONTRES = 2; // une année fausse en fait naître beaucoup : deux suffisent pour comprendre

/** Ce que les dates de ces ajouts, pas encore enregistrés, ont de surprenant. Une chaîne vide si tout va bien. */
export function trouverDoute(ajouts) {
  const autres = new Set(controlerSans(['lieu', 'date'], ajouts)); // ce qui ne vient pas de ces dates
  const doutes = controlerSans(['lieu'], ajouts).filter(doute => !autres.has(doute));
  return doutes.length ? `${doutes.slice(0, DOUTES_MONTRES).join(' ')} ${demander(ajouts)}` : '';
}

/** Les points à vérifier de l'arbre complété, en laissant de côté certaines données des ajouts. */
function controlerSans(exclues, ajouts) {
  const retenus = JSON.stringify(ajouts, (nom, valeur) => (exclues.includes(nom) ? undefined : valeur));
  const { texte } = appliquerApports(journal.gedcom, JSON.parse(retenus));
  const { alertes } = construireFamille(texte, app.atlas, { racine: app.famille.racine.id });
  return alertes.map(alerte => alerte.texte);
}

/** La question nomme l'année si une seule date a été écrite. */
function demander(ajouts) {
  const evenements = ajouts.flatMap(({ mariage, divorce, champs }) => [
    mariage,
    divorce,
    ...Object.values(champs ?? {}),
  ]);
  const annees = evenements.map(evenement => lireDate(evenement?.date ?? '')?.annee).filter(Boolean);
  return `Est-ce bien ${annees.length === 1 ? annees[0] : 'cela'} ?`;
}
