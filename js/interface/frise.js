// La frise d'une vie : une ligne par étape. La toucher donne la date complète, le lieu, l'acte et la carte.
import { app } from '../app.js';
import { cle } from '../genealogie/lieux.js';
import { ecrireAge, etapesDeVie } from '../genealogie/vie.js';
import { peutEcrire } from '../partage/journal.js';
import { element, bouton, boutonIcone, pluriel } from './page.js';
import { allerA, selectionner } from './affichage.js';
import { ouvrirFiche } from './formulaires.js';
import { choisirPhoto } from './documents.js';

const PREMIER_JOUR_GREGORIEN = 1583; // avant, le jour de la semaine ne se calcule pas ainsi
const DATES_UTILES = ['naissance', 'deces']; // celles que l'on demande à la famille, une à la fois

let avecProches = false; // « Afficher plus » reste choisi d'une fiche à l'autre

export function sectionFrise(p) {
  const etapes = etapesDeVie(p, app.famille).filter(etape => etape.evenement || peutEcrire());
  if (!etapes.length) return [];
  const nbProches = etapes.filter(etape => etape.proche).length;
  const aDemander = etapes.find(({ type, evenement }) => DATES_UTILES.includes(type) && !evenement?.date);
  const liste = element(
    'ol',
    { className: 'frise' },
    etapes.map(etape => (etape.proche ? ligneProche(etape) : ligne(p, etape, etape === aDemander))),
  );
  const titre = element('h3', {}, 'Sa vie');
  if (nbProches === etapes.length) liste.classList.add('complete'); // rien d'autre à montrer
  if (!nbProches || nbProches === etapes.length) return [titre, liste];
  const plus = bouton('', () => basculer(!avecProches), 'plus');
  const basculer = visible => {
    avecProches = visible;
    liste.classList.toggle('complete', visible);
    plus.textContent = visible
      ? 'Afficher moins'
      : `Afficher plus : ${pluriel(nbProches, 'événement')} de sa famille`;
    plus.setAttribute('aria-expanded', visible);
  };
  basculer(avecProches);
  return [titre, liste, plus];
}

/** Une étape de sa vie : l'essentiel sur la ligne, le reste dessous. */
function ligne(p, { type, titre, evenement, age }, aDemander) {
  const resume = [annee(evenement?.date), quoi(titre, resumer(p, type, evenement), age, evenement?.suspect)];
  const contenu = evenement ? details(p, evenement) : [];
  const li = element('li', { className: 'etape' });
  li.dataset.fait = cle(type); // un ajout éclaire la ligne qu'il change : voir formulaires.js
  if (contenu.length) {
    li.append(
      element(
        'details',
        {},
        element('summary', {}, resume),
        element('div', { className: 'precisions' }, contenu),
      ),
    );
  } else {
    li.append(element('div', { className: 'resume' }, resume));
  }
  if (aDemander && peutEcrire()) {
    li.append(boutonIcone('plus', 'Vous connaissez la date ?', () => ouvrirFiche(p.id), 'invite'));
  }
  return li;
}

/** Un moment vécu avec un proche : le toucher ouvre la fiche de ce proche. */
function ligneProche({ titre, evenement, age, proche }) {
  const contenu = [annee(evenement.date), quoi(titre, jourEtVille(evenement), age)];
  return element(
    'li',
    { className: 'etape proche' },
    element('button', { type: 'button', className: 'resume', onclick: () => selectionner(proche) }, contenu),
  );
}

function annee(date) {
  const texte = date?.annee ? String(date.annee) : '?';
  const mot = date?.approx && /^(vers|avant|après|entre)/.exec(date.texte)?.[1];
  return element('span', { className: 'annee' }, mot ? element('i', {}, mot) : null, texte);
}

function quoi(titre, resume, age, suspect = false) {
  return element(
    'span',
    { className: 'quoi' },
    element('b', {}, titre),
    age ? element('span', { className: 'age' }, direAge(age)) : null,
    resume ? element('small', {}, resume) : null,
    suspect ? element('small', { className: 'doute' }, 'date à vérifier') : null,
  );
}

/** « à 57 ans », « vers 57 ans », « moins d’un an ». */
function direAge(age) {
  const texte = ecrireAge(age);
  return age.sur && age.ans ? `à ${texte}` : texte.replace('environ', 'vers');
}

function resumer(p, type, evenement) {
  if (evenement?.date?.annee) return jourEtVille(evenement);
  if (evenement?.ou) return `${jourEtVille(evenement)} · date inconnue`;
  return type === 'naissance' && !evenement ? `année estimée : vers ${p.annee}` : 'date inconnue';
}

/** « 14 juillet · Marseille 8ᵉ arr. » : l'année est déjà à gauche. */
function jourEtVille({ date, ou }) {
  const simple = date?.annee && !(date.approx && (date.mois || date.texte.startsWith('entre')));
  const jour = simple ? date.texte.replace(/^(vers|avant|après) /, '').replace(/ ?\d+$/, '') : date?.texte;
  const lieu = ou && insecable([ou.ville, ou.sous].filter(Boolean).join(' '));
  return [jour, lieu].filter(Boolean).join(' · ');
}

function details(p, evenement) {
  const { date, ou, precision, deduit } = evenement;
  const actes = (evenement.sources ?? []).map(id => app.famille.sources.get(id)).filter(Boolean);
  const phrases = [
    jourComplet(date),
    ou && lieuComplet(ou),
    precision && `Noté : ${precision}`,
    ou?.approx,
    deduit && 'Le fichier ne dit pas avec qui : c’est le seul couple possible.',
    ...actes.map(titre => `Source : ${titre}`),
  ].filter(Boolean);
  if (!phrases.length || (phrases.length === 1 && phrases[0] === date?.texte)) return []; // la ligne a déjà tout dit
  const gestes = gestesDeLEtape(p, ou?.situe, actes.length > 0);
  return [
    ...phrases.map(phrase => element('p', {}, phrase)),
    gestes.length ? element('div', { className: 'liens' }, gestes) : '',
  ];
}

function gestesDeLEtape(p, situe, aUnActe) {
  const gestes = [];
  if (situe && app.univers !== app.carte)
    gestes.push(boutonIcone('carte', 'Voir sur la carte', () => allerA(app.carte)));
  if (aUnActe && peutEcrire())
    gestes.push(boutonIcone('image', 'Ajouter l’image de l’acte', () => choisirPhoto(p.id, { acte: true })));
  return gestes;
}

/** « mardi 14 juillet 1789 » quand le jour est sûr. */
function jourComplet(date) {
  if (!date?.texte) return '';
  if (!date.jour || date.approx || date.annee < PREMIER_JOUR_GREGORIEN) return date.texte;
  const jour = new Date(Date.UTC(date.annee, date.mois - 1, date.jour));
  return `${jour.toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'UTC' })} ${date.texte}`;
}

/** « Lyon 2ᵉ arr., Rhône, France » : ici, rien n'est sous-entendu. */
function lieuComplet({ ville, sous, dep, pays }) {
  const departement = cle(dep) === cle(ville) ? '' : dep; // « Paris, Paris » → « Paris »
  return [[ville, sous].filter(Boolean).join(' '), departement, pays].filter(Boolean).join(', ');
}

/** Une ligne ne se coupe pas au milieu de « Marseille 8ᵉ arr. ». */
const insecable = texte => (texte.length < 24 ? texte.replaceAll(' ', '\u00a0') : texte);
