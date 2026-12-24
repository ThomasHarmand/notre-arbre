// Les notes et souvenirs d'une personne, présentés comme une conversation : on lit, on écrit en bas, on envoie.
import { app } from '../app.js';
import { journal, peutEcrire, auteurDe, monProfil, preparer, ranger } from '../partage/journal.js';
import { element, bouton, icone, dateProche, message, ouvrirDialogue } from './page.js';
import { lireBrouillon, garderBrouillon, oublierBrouillon } from './brouillons.js';
import { actualiser, confirmerRetrait } from './formulaires.js';
import { demanderProfil, pastille } from './profils.js';

const APERCU = 2; // notes montrées sur la fiche
const LONGUEUR_MAX = 6000; // la même limite que NOTE_MAX, dans genealogie/apports.js
const INVITE =
  'Racontez ce dont vous vous souvenez : un métier, une maison, une recette, une histoire entendue enfant.';

const notesDe = id => journal.suivi.get(id)?.notes ?? [];

// --- Sur la fiche

/** Les dernières notes, et un faux champ qui ouvre la conversation. */
/** Ce que la fiche montre : { nombre, contenu }, ou null si l'on ne peut que lire et qu'il n'y a rien. */
export function sectionNotes(p) {
  const liste = notesDe(p.id);
  if (!liste.length && !peutEcrire()) return null;
  const toutLire = bouton(`Lire les ${liste.length} souvenirs`, () => ouvrirNotes(p.id), 'discret');
  const contenu = [
    ...liste.slice(-APERCU).map(note => carteNote(note)),
    liste.length > APERCU ? toutLire : '',
    peutEcrire() ? fauxChamp(p.id) : '',
  ];
  return { nombre: liste.length, contenu };
}

function fauxChamp(id) {
  const texte = lireBrouillon(cleBrouillon(id))
    ? 'Reprendre votre récit…'
    : 'Une anecdote, une question, une piste…';
  const ouvrir = () => ouvrirNotes(id, { ecrire: true });
  return element(
    'button',
    { type: 'button', className: 'ouvre-notes', onclick: ouvrir },
    icone('bulle'),
    texte,
  );
}

// --- La conversation

/** `ecrire` : le clavier s'ouvre tout de suite. Rend la zone où l'on écrit, ou null si l'on ne peut que lire. */
export function ouvrirNotes(id, { ecrire = false } = {}) {
  const fil = element('div', { className: 'fil' });
  const zone = peutEcrire() ? new ZoneEcriture(id, fil) : null;
  remplirFil(fil, id, zone);
  ouvrirDialogue(`Souvenirs ${app.famille.de(app.famille.P.get(id))}`, [fil, zone?.bloc]);
  fil.lastElementChild.scrollIntoView({ block: 'nearest' });
  if (ecrire) zone?.champ.focus();
  return zone;
}

/** Chaque note, suivie de ses réponses. */
function remplirFil(fil, id, zone) {
  const liste = notesDe(id);
  const premieres = liste.filter(note => !liste.some(autre => autre.id === note.reponse));
  const lignes = premieres.flatMap(note => [
    carteNote(note, suitesDe(note, zone)),
    ...liste.filter(r => r.reponse === note.id).map(r => carteNote(r, suitesDe(r, zone), 'reponse')),
  ]);
  fil.replaceChildren(...(lignes.length ? lignes : [element('p', { className: 'mot' }, INVITE)]));
}

function suitesDe(note, zone) {
  if (!zone) return null;
  const repondre = bouton('Répondre', () => zone.repondreA(note), 'discret');
  const retirer = bouton('Retirer', () => confirmerRetrait(note), 'discret');
  return element('div', { className: 'suites' }, note.reponse ? null : repondre, retirer);
}

function carteNote(note, suites = null, classe = '') {
  const deMoi = note.profil && note.profil === monProfil()?.id;
  const bulle = element(
    'div',
    { className: 'bulle' },
    element('b', {}, auteurDe(note)),
    ' ',
    element('time', { dateTime: note.date }, dateProche(note.date)),
    element('p', {}, note.texte),
  );
  return element(
    'article',
    { className: `note ${classe} ${deMoi ? 'de-moi' : ''}` },
    pastille(note),
    bulle,
    suites,
  );
}

// --- Écrire

const cleBrouillon = id => `note-${id}`;

/** Le champ du bas. Le texte y reste tant que l'envoi n'a pas réussi. */
class ZoneEcriture {
  constructor(id, fil) {
    this.id = id;
    this.fil = fil;
    this.reponse = null; // note à laquelle on répond
    this.champ = element('textarea', {
      rows: 1,
      maxLength: LONGUEUR_MAX,
      placeholder: 'Votre souvenir…',
      value: lireBrouillon(cleBrouillon(id)) ?? '',
      'aria-label': 'Votre souvenir',
    });
    this.bouton = element(
      'button',
      { type: 'button', className: 'envoi' },
      element('span', {}, 'Envoyer'),
      icone('envoyer'),
    );
    this.etat = element('p', { className: 'etat-envoi', role: 'status' });
    this.signature = element('div', { className: 'signature' });
    const ligne = element('div', { className: 'ligne-note' }, this.signature, this.bouton);
    this.bloc = element('div', { className: 'ecrire' }, this.etat, this.champ, ligne);
    this.ecouter();
    this.presenter();
    requestAnimationFrame(() => this.agrandir());
  }

  ecouter() {
    this.champ.addEventListener('input', () => {
      this.agrandir();
      if (this.champ.value.trim()) garderBrouillon(cleBrouillon(this.id), this.champ.value);
      else oublierBrouillon(cleBrouillon(this.id));
    });
    this.champ.addEventListener('keydown', evenement => {
      if (evenement.key === 'Enter' && (evenement.ctrlKey || evenement.metaKey)) this.envoyer();
    });
    this.bouton.addEventListener('pointerdown', evenement => evenement.preventDefault()); // le clavier reste ouvert
    this.bouton.addEventListener('click', () => this.envoyer());
  }

  /** Le champ prend la hauteur de ce qui est écrit. */
  agrandir() {
    this.champ.style.height = 'auto';
    this.champ.style.height = `${this.champ.scrollHeight + 2}px`;
  }

  repondreA(note) {
    this.reponse = note;
    this.presenter();
    this.champ.focus();
  }

  /** « Vous signez Marie Durand », ou « En réponse à… ». */
  presenter() {
    const moi = monProfil();
    const lignes = moi
      ? [`Vous signez ${moi.nom}`, bouton('Changer', () => this.changerProfil(), 'discret')]
      : [];
    const annuler = bouton('Annuler', () => this.repondreA(null), 'discret');
    const enReponse = this.reponse && [`En réponse à ${auteurDe(this.reponse)}`, annuler];
    this.signature.replaceChildren(...(enReponse ?? lignes));
  }

  /** La conversation se rouvre avec le texte déjà tapé, gardé en brouillon, et la note à laquelle on répondait. */
  async changerProfil() {
    await demanderProfil();
    const zone = ouvrirNotes(this.id, { ecrire: true });
    if (this.reponse) zone.repondreA(this.reponse);
    return zone;
  }

  async envoyer() {
    const texte = this.champ.value.trim();
    if (!texte || this.bouton.disabled) return this.champ.focus();
    if (!monProfil()) {
      const zone = await this.changerProfil();
      if (monProfil()) zone.envoyer(); // on vient de dire qui l'on est : pas besoin d'appuyer deux fois
      return;
    }
    this.bouton.disabled = true;
    this.dire('Envoi…');
    try {
      await ranger(preparer('note', { personne: this.id, texte, reponse: this.reponse?.id ?? null }));
      await this.noterEnvoi();
    } catch (erreur) {
      console.error(erreur);
      const suite = erreur.range
        ? erreur.message
        : `Pas encore envoyée : ${erreur.message} Touchez « Envoyer » pour réessayer.`;
      this.dire(suite, true);
      if (!this.champ.isConnected) message(suite, 9000); // la fenêtre a été fermée entre-temps
    }
    this.bouton.disabled = false;
  }

  async noterEnvoi() {
    oublierBrouillon(cleBrouillon(this.id));
    this.champ.value = '';
    this.reponse = null;
    this.dire('');
    this.presenter();
    this.agrandir();
    await actualiser({ arbre: false, montrer: '.note:last-of-type' });
    remplirFil(this.fil, this.id, this);
    this.fil.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  dire(texte, erreur = false) {
    this.etat.textContent = texte;
    this.etat.classList.toggle('mal', erreur);
  }
}
