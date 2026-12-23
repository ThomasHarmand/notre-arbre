// Greffer une autre branche : un fichier GEDCOM d'un autre côté de la famille. Chargé seulement quand on s'en sert.
import { app } from '../app.js';
import { nouvelIdentifiant } from '../genealogie/apports.js';
import { proposerRaccords, listerPersonnes } from '../genealogie/branches.js';
import { cle } from '../genealogie/lieux.js';
import { journal, preparer, ranger, essayer } from '../partage/journal.js';
import { pluriel } from './page.js';
import { champ, choix } from './champs.js';
import { ouvrirFormulaire, actualiser } from './formulaires.js';

/** Greffe un autre fichier GEDCOM sur une personne déjà dans l'arbre. */
export async function ajouterBranche(texte, nomFichier) {
  const nouvelles = listerPersonnes(texte);
  if (!nouvelles.length) throw new Error('ce fichier ne contient aucune personne');
  const [propose] = classerRaccords(proposerRaccords(journal.gedcom, texte));
  const titre = champ('Nom de cette branche', nomFichier.replace(/\.ged(com)?$/i, '').replaceAll('_', ' '), {
    longueur: 80,
  });
  const connues = trierParNom([...app.famille.P.values()].map(p => [p.id, `${p.nomComplet} (${p.vie})`]));
  const apportees = trierParNom(nouvelles.map(p => [p.source, p.annee ? `${p.nom} (${p.annee})` : p.nom]));
  const ici = choix('Personne déjà dans notre arbre', connues, propose?.personne ?? app.famille.racine.id);
  const la = choix('La même personne dans le nouveau fichier', apportees, propose?.source);
  const conseil = propose
    ? 'L’arbre a reconnu une personne présente des deux côtés : vérifiez que c’est bien la même.'
    : 'Choisissez une personne présente des deux côtés : c’est là que la branche se greffera.';
  const intro = `Ce fichier contient ${pluriel(nouvelles.length, 'personne')}. ${conseil}`;
  await ouvrirFormulaire({
    titre: 'Greffer une autre branche',
    intro,
    blocs: [titre.bloc, ici.bloc, la.bloc],
    action: 'Greffer cette branche',
    async enregistrer() {
      const id = nouvelIdentifiant();
      const raccords = [{ source: la.valeur, personne: ici.valeur }];
      const apport = preparer('branche', { fichier: `${id}.ged`, titre: titre.valeur, raccords }, id);
      const essai = essayer(apport, new Map([[apport.fichier, texte]]));
      const refus = essai.refuses.find(r => r.apport.id === id);
      if (refus) throw new Error(`Greffe impossible : ${refus.motif}.`);
      const avant = app.famille.P.size;
      await ranger(apport, new TextEncoder().encode(texte));
      await actualiser({ choisir: ici.valeur, voler: true });
      return `La branche est greffée : ${pluriel(app.famille.P.size - avant, 'personne')} de plus dans l’arbre.`;
    },
  });
}

/** D'abord les personnes les plus proches de la racine : ce sont les raccords les plus sûrs. */
function classerRaccords(propositions) {
  const distance = r => app.famille.P.get(r.personne)?.distance ?? Infinity;
  return propositions.sort((a, b) => distance(a) - distance(b));
}

const trierParNom = options => options.sort((a, b) => cle(a[1]).localeCompare(cle(b[1])));
