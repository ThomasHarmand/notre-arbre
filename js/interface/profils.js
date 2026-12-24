// Les profils : chacun dit qui il est, pour que la famille sache qui a écrit quoi.
//
// Le mot de passe est commun à toute la famille. Le profil n'est donc pas une preuve d'identité, juste une signature.
import { app } from '../app.js';
import { journal, monProfil, choisirProfil, preparer, ranger, recomposer } from '../partage/journal.js';
import { cle } from '../genealogie/lieux.js';
import { element, bouton, ouvrirDialogue, fermerDialogue, message, pluriel } from './page.js';
import { champ } from './champs.js';

const COULEURS = ['#8a5a2b', '#3f6b52', '#4a5f8a', '#8a4a5f', '#6b5a8a', '#2f6f78', '#7a6a2a', '#94503a'];

/** Petit rond : la photo de la personne si elle est dans l'arbre, sinon ses initiales. */
export function pastille({ profil, auteur }) {
  const fiche = journal.profils.get(profil);
  const nom = fiche?.nom ?? auteur;
  const photo = photoDe(fiche?.personne);
  if (photo) return element('span', { className: 'pastille' }, element('img', { src: photo, alt: '' }));
  const initiales = nom
    .split(/[\s-]+/)
    .slice(0, 2)
    .map(m => m[0])
    .join('')
    .toUpperCase();
  const rond = element('span', { className: 'pastille', 'aria-hidden': 'true' }, initiales);
  rond.style.background =
    COULEURS[[...(profil ?? nom)].reduce((s, c) => s + c.charCodeAt(0), 0) % COULEURS.length];
  return rond;
}

function photoDe(idPersonne) {
  const documents = journal.suivi.get(idPersonne)?.documents ?? [];
  return documents.filter(d => d.portrait && d.vignette).at(-1)?.vignette;
}

/** Nombre d'ajouts en place par profil. */
export function compterAjouts(idProfil) {
  return journal.liste.filter(
    a => a.profil === idProfil && !['profil', 'retrait'].includes(a.type) && !journal.retires.has(a.id),
  ).length;
}

/** Rend le profil de cet appareil, en le demandant si besoin ; null si la personne renonce. */
export async function signer(suite) {
  return monProfil() ?? demanderProfil(suite);
}

/** « Qui êtes-vous ? » : choisir son profil ou en créer un. `suite` rappelle le formulaire qui vient après. */
export function demanderProfil(suite = '') {
  return new Promise(repondre => {
    const finir = profil => {
      if (profil) choisirProfil(profil);
      repondre(monProfil()); // avant la fermeture, qui vaut renoncement
      fermerDialogue();
    };
    const connus = [...journal.profils.values()].map(p => boutonProfil(p, () => finir(p.id)));
    ouvrirDialogue(
      'Qui êtes-vous ?',
      [
        suite ? element('p', {}, `Dites d’abord qui vous êtes ; « ${suite} » vient juste après.`) : null,
        element('p', {}, 'Votre nom accompagnera ce que vous ajoutez. Cet appareil s’en souviendra.'),
        connus.length ? element('div', { className: 'profils' }, connus) : null,
        connus.length ? element('h3', {}, 'Je ne suis pas dans la liste') : null,
        formulaireProfil(null, finir),
      ],
      { surFermeture: () => repondre(null) },
    );
  });
}

function boutonProfil(profil, action) {
  return element(
    'button',
    { type: 'button', className: 'profil', onclick: action },
    pastille({ profil: profil.id }),
    element(
      'span',
      {},
      element('b', {}, profil.nom),
      element('small', {}, pluriel(compterAjouts(profil.id), 'ajout')),
    ),
  );
}

/** Nouveau profil, ou modification d'un profil existant. */
function formulaireProfil(ancien, finir) {
  const nom = champ('Votre prénom et votre nom', ancien?.nom ?? '', {
    exemple: 'Marie Durand',
    longueur: 60,
    remplissage: 'name',
    majuscules: 'words',
  });
  nom.entree.enterKeyHint = 'done';
  const etat = element('p', { className: 'etat-envoi', role: 'status' });
  const valider = element(
    'button',
    { type: 'submit', className: 'or' },
    ancien ? 'Enregistrer' : 'Continuer',
  );
  const formulaire = element(
    'form',
    { className: 'saisie', noValidate: true },
    nom.bloc,
    element('div', { className: 'pied' }, etat, valider),
  );
  formulaire.onsubmit = async evenement => {
    evenement.preventDefault();
    if (nom.valeur.length < 2) {
      nom.dire('Indiquez votre prénom et votre nom.', true);
      nom.entree.focus();
      return;
    }
    valider.disabled = true;
    etat.classList.remove('mal');
    etat.textContent = 'Enregistrement…';
    try {
      const deja = !ancien && [...journal.profils.values()].find(p => cle(p.nom) === cle(nom.valeur));
      finir(deja ? deja.id : await enregistrerProfil(nom.valeur, ancien));
    } catch (erreur) {
      console.error(erreur);
      etat.textContent = `${erreur.message} Vous pouvez réessayer.`;
      etat.classList.add('mal');
      valider.disabled = false;
      if (!formulaire.isConnected) message(etat.textContent, 9000);
    }
  };
  return formulaire;
}

async function enregistrerProfil(nom, ancien) {
  const personne = [...app.famille.P.values()].find(p => cle(p.nomComplet) === cle(nom))?.id ?? null;
  const apport = preparer('profil', { nom, personne, cible: ancien?.id ?? null });
  await ranger(apport);
  recomposer();
  return ancien?.id ?? apport.id;
}

/** Changer son nom, ou passer à un autre profil sur un appareil partagé. */
export function gererMonProfil(apres) {
  const moi = monProfil();
  if (!moi) {
    demanderProfil().then(apres);
    return;
  }
  const finir = () => {
    fermerDialogue();
    apres();
  };
  ouvrirDialogue('Mon profil', [
    element('p', {}, `${pluriel(compterAjouts(moi.id), 'ajout')} à votre nom.`),
    bouton('Ce n’est pas moi : changer de profil', () => demanderProfil().then(apres), 'bouton'),
    element('h3', {}, 'Corriger mon nom'),
    formulaireProfil(moi, finir),
  ]);
}
