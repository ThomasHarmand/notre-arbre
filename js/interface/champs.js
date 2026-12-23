// Les champs simples des formulaires. Chacun rend { bloc, entree, valeur } ; `bloc` se place dans la page.
// Les dates et les lieux ont leur propre fichier : dates-et-lieux.js.
import { nettoyer } from '../genealogie/saisie.js';
import { element } from './page.js';

let compteur = 0;
const nouveauNom = () => `champ-${++compteur}`;

/**
 * Champ de texte, avec une ligne d'aide qui sert aussi à dire ce qui ne va pas.
 * `majuscules` : 'words' pour les noms, 'sentences' pour le reste ; c'est le clavier du téléphone qui s'en sert.
 */
export function champ(titre, valeur = '', options = {}) {
  const {
    aide = '',
    exemple = '',
    longueur = 200,
    remplissage = 'off',
    type = 'text',
    majuscules = 'sentences',
  } = options;
  const id = nouveauNom();
  const entree = element('input', {
    id,
    type,
    value: valeur,
    maxLength: longueur,
    placeholder: exemple,
    autocomplete: remplissage,
    spellcheck: false,
    'aria-describedby': id + '-aide',
  });
  entree.setAttribute('autocapitalize', type === 'password' ? 'none' : majuscules);
  entree.setAttribute('autocorrect', 'off');
  const note = element('small', { id: id + '-aide' }, aide);
  const bloc = element('div', { className: 'champ' }, element('label', { htmlFor: id }, titre), entree, note);
  return {
    bloc,
    entree,
    get valeur() {
      return nettoyer(entree.value, longueur);
    },
    dire: (texte, erreur = false) => annoter({ bloc, note, entrees: [entree], aide }, texte, erreur),
  };
}

/** Écrit sous un champ ce qui a été compris, ou ce qui ne va pas. Une chaîne vide remet l'aide d'origine. */
export function annoter({ bloc, note, entrees, aide }, texte, erreur) {
  note.textContent = texte || aide;
  bloc.classList.toggle('mal', erreur);
  bloc.classList.toggle('compris', !!texte && !erreur);
  for (const entree of entrees) entree.setAttribute('aria-invalid', erreur);
}

/** Liste à choix unique ; options = [[valeur, texte], …] */
export function choix(titre, options, valeur) {
  const id = nouveauNom();
  const entree = element(
    'select',
    { id },
    options.map(([v, texte]) => element('option', { value: v }, texte)),
  );
  if (valeur != null) entree.value = valeur;
  return {
    bloc: element('div', { className: 'champ' }, element('label', { htmlFor: id }, titre), entree),
    entree,
    get valeur() {
      return entree.value;
    },
  };
}

/** Choix unique présenté en boutons, quand il y a peu de réponses. `quandChange` reçoit la nouvelle valeur. */
export function choixVisible(titre, options, valeur, quandChange = () => {}) {
  const nom = nouveauNom();
  const entrees = options.map(([v]) =>
    element('input', { type: 'radio', name: nom, value: v, checked: v === valeur }),
  );
  const pastilles = options.map(([, texte], rang) =>
    element('label', {}, entrees[rang], element('span', {}, texte)),
  );
  const groupe = element(
    'div',
    { className: 'pastilles', role: 'radiogroup', 'aria-label': titre },
    pastilles,
  );
  groupe.addEventListener('change', evenement => quandChange(evenement.target.value));
  const legende = element('p', { className: 'titre-champ', 'aria-hidden': 'true' }, titre);
  return {
    bloc: element('div', { className: 'champ' }, legende, groupe),
    get valeur() {
      return entrees.find(e => e.checked)?.value ?? '';
    },
    set valeur(nouvelle) {
      for (const entree of entrees) entree.checked = entree.value === nouvelle;
    },
  };
}

export function caseACocher(titre, cochee = false) {
  const entree = element('input', { type: 'checkbox', checked: cochee });
  return {
    bloc: element('label', { className: 'coche' }, entree, element('span', {}, titre)),
    entree,
    get valeur() {
      return entree.checked;
    },
  };
}
