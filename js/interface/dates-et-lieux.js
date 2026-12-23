// La saisie d'une date et d'un lieu, pensée pour le doigt : des cases courtes, et des propositions à toucher.
//
// L'arbre écrit sous chaque case ce qu'il a compris, pour qu'une erreur se voie tout de suite.
import { app } from '../app.js';
import { nettoyer, comprendreDate, comprendreLieu, suggererLieux } from '../genealogie/saisie.js';
import { completerAtlas } from '../partage/depots.js';
import { element, bouton, icone } from './page.js';
import { annoter, champ, choixVisible } from './champs.js';

const MOIS = 'janvier février mars avril mai juin juillet août septembre octobre novembre décembre'.split(
  ' ',
);
const PRECISIONS = [
  ['', 'Exacte'],
  ['vers', 'Vers'],
  ['avant', 'Avant'],
  ['après', 'Après'],
  ['libre', 'Autrement'],
];
const PRECISION_GEDCOM = { ABT: 'vers', BEF: 'avant', AFT: 'après' };
const DATE_SIMPLE = /^(?:(ABT|BEF|AFT)\.?\s+)?(?:\d{1,2}\s+)?(?:[A-Z]{3}\s+)?\d{4}$/i; // « ABT 12 JAN 1850 »
const LONGUEUR_DATE = 70;
const LIEUX_PROPOSES = 5;
const PAUSE_FRAPPE = 130; // ms : on attend une pause dans la frappe avant de chercher un lieu

const surveiller = (bloc, geste, action) => bloc.addEventListener(geste, action);

/** Une date et un lieu, sous un même titre : « Naissance », « Mariage avec… ». */
export function champEvenement(titre, evenement) {
  const date = new ChampDate(titre, evenement?.date);
  const avant = evenement?.ou?.court ?? '';
  const lieu = new ChampLieu(avant);
  const cote = element('div', { className: 'duo' }, date.bloc, lieu.bloc);
  return {
    bloc: element('fieldset', {}, element('legend', {}, titre), cote),
    /** Seulement ce qui a changé : { date, lieu }, ou null. Lève une erreur si la date n'est pas comprise. */
    lire() {
      const change = {};
      if (date.valeur !== date.depart) change.date = date.lire();
      if (lieu.valeur !== avant) change.lieu = comprendreLieu(lieu.valeur, app.atlas)?.gedcom ?? '';
      return Object.keys(change).length ? change : null;
    },
  };
}

// --- Dates

/**
 * Une date en trois cases : jour et année au clavier numérique, mois dans une liste. Une date incertaine s'écrit
 * « vers », « avant » ou « après », et le reste (« entre 1700 et 1710 », calendrier républicain) en toutes lettres.
 */
class ChampDate {
  constructor(titre, date) {
    const avant = decouperDate(date);
    this.titre = titre;
    this.jour = caseNumerique('Jour', avant.jour, 2);
    this.mois = listeDesMois(avant.mois);
    this.annee = caseNumerique('Année', avant.annee, 4);
    this.libre = element('input', {
      type: 'text',
      value: avant.libre,
      maxLength: LONGUEUR_DATE,
      placeholder: 'entre 1700 et 1710',
      autocomplete: 'off',
      'aria-label': 'Date en toutes lettres',
    });
    this.precision = choixVisible('Précision de la date', PRECISIONS, avant.precision, () =>
      this.changerPrecision(),
    );
    this.precisionDesCases = this.enLettres ? '' : avant.precision;
    this.composer();
    this.montrerCases();
    this.depart = this.valeur;
    this.departEnLettres = this.enLettres;
  }

  composer() {
    this.parties = element('div', { className: 'date-parties' }, this.jour, this.mois, this.annee);
    this.pastilles = this.precision.bloc.lastChild;
    this.devoiler = bouton('Date incertaine ?', () => this.montrerPrecision(true), 'discret');
    this.note = element('small', { role: 'status' });
    this.bloc = element(
      'div',
      { className: 'champ', role: 'group', 'aria-label': `${this.titre}, date` },
      element('p', { className: 'titre-champ', 'aria-hidden': 'true' }, 'Date'),
      this.parties,
      this.libre,
      this.note,
      this.devoiler,
      this.pastilles,
    );
    surveiller(this.bloc, 'input', () => this.dire(''));
    surveiller(this.bloc, 'change', () => this.relire());
  }

  /** « Autrement » reprend en toutes lettres la date des cases. */
  changerPrecision() {
    if (!this.enLettres) this.precisionDesCases = this.precision.valeur;
    else if (!this.libre.value || this.libre.value === this.reprise) {
      this.reprise = this.ecrireCases();
      this.libre.value = this.reprise;
    }
    this.montrerCases();
  }

  /** Trois cases, ou une seule pour les dates en toutes lettres. */
  montrerCases() {
    this.parties.hidden = this.enLettres;
    this.libre.hidden = !this.enLettres;
    this.montrerPrecision(this.precision.valeur !== '');
  }

  montrerPrecision(visible) {
    this.pastilles.hidden = !visible;
    this.devoiler.hidden = visible;
  }

  get enLettres() {
    return this.precision.valeur === 'libre';
  }

  get valeur() {
    return this.enLettres ? nettoyer(this.libre.value, LONGUEUR_DATE) : this.ecrireCases();
  }

  /** « 12 mars 1850 », « vers 1850 », ou une chaîne vide. */
  ecrireCases() {
    const date = [Number(this.jour.value) || '', this.mois.value, this.annee.value].filter(Boolean).join(' ');
    return date && `${this.precisionDesCases} ${date}`.trim();
  }

  dire(texte, erreur = false) {
    const entrees = [this.jour, this.mois, this.annee, this.libre];
    annoter({ bloc: this.bloc, note: this.note, entrees, aide: '' }, texte, erreur);
  }

  /** Dès que la date est complète, écrit dessous ce qui a été compris. */
  relire() {
    const complete = this.enLettres ? this.libre.value : this.annee.value.length === 4;
    if (!complete || this.valeur === this.depart) return;
    const comprise = comprendreDate(this.valeur);
    if (comprise) this.dire(comprise.texte);
    else this.dire(this.expliquer(), true);
  }

  /** Rend la date en GEDCOM, ou une chaîne vide. Lève une erreur, et montre pourquoi, si elle n'est pas comprise. */
  lire() {
    const comprise = comprendreDate(this.valeur);
    if (comprise) return comprise.gedcom;
    // vider la date connue est permis ; la perdre en changeant de précision ne l'est pas
    if (!this.valeur && this.enLettres === this.departEnLettres) return '';
    this.dire(this.expliquer(), true);
    this.caseFautive().focus({ preventScroll: true });
    this.bloc.scrollIntoView({ block: 'center' });
    throw new Error(`${this.titre} : la date est à revoir.`);
  }

  expliquer() {
    if (!this.valeur) return 'Écrivez la date, ou revenez au choix précédent.';
    if (this.enLettres) return 'Essayez « entre 1700 et 1710 », « années 1840 » ou « 18 brumaire an VIII ».';
    if (!this.annee.value) return 'Il manque l’année.';
    if (this.annee.value.length < 4) return 'L’année s’écrit avec quatre chiffres.';
    if (this.jour.value && !this.mois.value) return 'Il manque le mois.';
    return 'Cette date n’existe pas, ou n’est pas encore arrivée.';
  }

  caseFautive() {
    if (this.enLettres) return this.libre;
    return this.annee.value.length < 4 ? this.annee : this.jour;
  }
}

function listeDesMois(choisi) {
  const options = MOIS.map(mois => element('option', { value: mois }, mois));
  const liste = element(
    'select',
    { 'aria-label': 'Mois' },
    element('option', { value: '' }, 'Mois'),
    options,
  );
  liste.value = choisi;
  return liste;
}

function caseNumerique(titre, valeur, longueur) {
  const entree = element('input', {
    type: 'text',
    value: valeur,
    maxLength: longueur,
    placeholder: titre,
    autocomplete: 'off',
    'aria-label': titre,
  });
  entree.setAttribute('inputmode', 'numeric');
  surveiller(entree, 'input', () => {
    const chiffres = entree.value.replace(/\D/g, '');
    if (chiffres !== entree.value) entree.value = chiffres;
  });
  // toucher la case choisit tout son contenu : la frappe le remplace, au lieu d'être refusée faute de place
  for (const geste of ['focus', 'click']) surveiller(entree, geste, () => entree.select());
  return entree;
}

/** Range une date connue dans les cases ; ce qui n'y tient pas reste en toutes lettres. */
function decouperDate(date) {
  const vide = { jour: '', mois: '', annee: '', libre: '', precision: '' };
  if (!date) return vide;
  const simple = DATE_SIMPLE.exec(date.brut ?? '');
  if (!simple || !date.annee) return { ...vide, libre: date.texte, precision: 'libre' };
  return {
    ...vide,
    jour: String(date.jour || ''),
    mois: MOIS[date.mois - 1] ?? '',
    annee: String(date.annee),
    precision: PRECISION_GEDCOM[simple[1]?.toUpperCase()] ?? '',
  };
}

// --- Lieux

let communesEnRoute = null;

/** Rend une promesse si la liste des communes est en train d'arriver, sinon null. */
export const attendreLesCommunes = () => communesEnRoute;

/** En ligne, les communes ne se chargent que si l'on saisit un lieu. Sans réseau, on fait sans. */
function demanderLesCommunes() {
  communesEnRoute ??= completerAtlas(app.atlas)
    .catch(erreur => console.error(erreur))
    .finally(() => {
      communesEnRoute = null;
    });
  return communesEnRoute;
}

/** Un lieu, avec des propositions sous le champ : d'abord les lieux de la famille, puis toutes les communes. */
class ChampLieu {
  constructor(avant) {
    this.avant = avant;
    this.saisie = champ('Lieu', avant, { exemple: 'Beaune (Côte-d’Or)', longueur: 160, majuscules: 'words' });
    this.entree = this.saisie.entree;
    this.bloc = this.saisie.bloc;
    this.rang = -1; // proposition désignée au clavier
    this.minuterie = 0;
    this.liste = element('ul', {
      id: `${this.entree.id}-liste`,
      className: 'propositions',
      role: 'listbox',
      'aria-label': 'Lieux proposés',
      hidden: true,
    });
    this.entree.after(this.liste);
    this.entree.setAttribute('role', 'combobox');
    this.entree.setAttribute('aria-autocomplete', 'list');
    this.entree.setAttribute('aria-controls', this.liste.id);
    this.entree.setAttribute('aria-expanded', 'false');
    this.ecouter();
  }

  get valeur() {
    return this.saisie.valeur;
  }

  ecouter() {
    const { entree, liste } = this;
    surveiller(liste, 'pointerdown', evenement => evenement.preventDefault()); // le champ garde le clavier
    surveiller(entree, 'focus', () => this.ouvrir());
    surveiller(entree, 'blur', () => this.montrer([]));
    surveiller(entree, 'input', () => this.attendreUnePause());
    surveiller(entree, 'keydown', evenement => this.auClavier(evenement));
    surveiller(entree, 'change', () => this.relire());
  }

  async ouvrir() {
    if (app.atlas.partiel) {
      this.saisie.dire('Les communes arrivent…');
      await demanderLesCommunes();
      this.saisie.dire('');
    }
    if (document.activeElement !== this.entree) this.relire();
    else if (!this.valeur || this.valeur !== this.avant) this.proposer();
  }

  attendreUnePause() {
    this.saisie.dire('');
    clearTimeout(this.minuterie);
    this.minuterie = setTimeout(() => {
      if (document.activeElement === this.entree && !communesEnRoute) this.proposer();
    }, PAUSE_FRAPPE);
  }

  proposer() {
    this.montrer(this.valeur ? suggerer(this.valeur) : lieuxDeLaFamille().slice(0, LIEUX_PROPOSES));
  }

  montrer(noms) {
    this.rang = -1;
    const lignes = noms.map((nom, i) => {
      const attributs = { id: `${this.liste.id}-${i}`, role: 'option', 'aria-selected': 'false' };
      return element('li', { ...attributs, onclick: () => this.choisir(nom) }, icone('carte'), nom);
    });
    this.liste.replaceChildren(...lignes);
    this.liste.hidden = !noms.length;
    this.entree.setAttribute('aria-expanded', String(noms.length > 0));
    this.entree.removeAttribute('aria-activedescendant');
  }

  choisir(nom) {
    this.entree.value = nom;
    this.montrer([]);
    this.entree.dispatchEvent(new Event('change', { bubbles: true }));
  }

  auClavier(evenement) {
    if (this.liste.hidden) return;
    const { key } = evenement;
    const valide = key === 'Enter' && this.rang >= 0;
    if (!valide && !['ArrowDown', 'ArrowUp', 'Escape'].includes(key)) return;
    evenement.preventDefault(); // Entrée n'envoie pas le formulaire, Échap ne ferme que la liste
    evenement.stopPropagation();
    if (valide) this.choisir(this.liste.children[this.rang].textContent);
    else if (key === 'Escape') this.montrer([]);
    else this.designer(key === 'ArrowDown' ? 1 : -1);
  }

  designer(pas) {
    const lignes = this.liste.children;
    lignes[this.rang]?.setAttribute('aria-selected', 'false');
    this.rang = (Math.max(this.rang, pas > 0 ? -1 : 0) + pas + lignes.length) % lignes.length;
    lignes[this.rang].setAttribute('aria-selected', 'true');
    this.entree.setAttribute('aria-activedescendant', lignes[this.rang].id);
  }

  /** Dit si le lieu est connu de la carte. */
  relire() {
    if (!this.valeur || this.valeur === this.avant || communesEnRoute) return;
    const compris = comprendreLieu(this.valeur, app.atlas);
    if (compris.situe) this.saisie.dire(`Trouvé sur la carte : ${compris.texte}`);
    else if (app.atlas.partiel)
      this.saisie.dire('Gardé tel quel : la liste des communes n’a pas pu se charger.');
    else this.saisie.dire('Gardé tel quel, mais introuvable sur la carte.');
  }
}

function suggerer(saisie) {
  const debut = saisie.toLocaleLowerCase('fr');
  const connus = lieuxDeLaFamille().filter(nom => nom.toLocaleLowerCase('fr').startsWith(debut));
  return [...new Set([...connus.slice(0, 2), ...suggererLieux(saisie, app.atlas)])].slice(0, LIEUX_PROPOSES);
}

/** Lieux déjà présents dans l'arbre, les plus fréquents d'abord. */
function lieuxDeLaFamille() {
  const comptes = new Map();
  const evenements = [...app.famille.P.values()].flatMap(p => [p.naissance, p.deces]);
  for (const evenement of evenements) {
    const nom = evenement?.ou?.court;
    if (nom) comptes.set(nom, (comptes.get(nom) ?? 0) + 1);
  }
  return [...comptes].sort((a, b) => b[1] - a[1]).map(([nom]) => nom);
}
