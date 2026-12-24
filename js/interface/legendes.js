// Les siècles, les lignées et les grands noms : les boutons colorés qui éclairent une partie de l'arbre.
import { app, filtre } from '../app.js';
import { nomSiecle, ROMAINS } from '../genealogie/famille.js';
import { grandsNoms } from '../genealogie/noms.js';
import { couleurLignee, couleurSiecle } from '../scene/chene.js';
import { $, element, fermerDialogue, ouvrirDialogue, pluriel } from './page.js';
import { appliquer, enHexa, montrerEnsemble, toutDeselectionner } from './affichage.js';
import { commencerBranche } from './atelier.js';

const tous = selecteur => document.querySelectorAll(selecteur);

/** Remplit les légendes du titre et du panneau « Affichage ». */
export function remplirLegendes() {
  const { lignees } = app.dessinee;
  const branches = () => [
    ...lignees.filter(l => !l.attente).map(boutonLignee),
    ...lignees.filter(l => l.attente).map(boutonAttente),
  ];
  for (const zone of tous('[data-legende=siecles]')) zone.replaceChildren(...boutonsSiecles());
  for (const zone of tous('[data-legende=lignees]')) zone.replaceChildren(...branches());
  $('#noms').replaceChildren(
    ...grandsNoms(app.dessinee).map(({ nom, couleur }) => boutonNom(nom, nom, couleur)),
  );
  const horsBranches = compterHorsBranches();
  $('#hors-branches').textContent = `Hors des branches : ${horsBranches}.`;
  $('#hors-branches').hidden = !horsBranches;
}

function boutonsSiecles() {
  const dates = [...app.dessinee.P.values()].filter(p => !p.estimee);
  const siecles = [...new Set(dates.map(p => p.siecle))].sort((a, b) => b - a);
  return siecles.map(siecle => {
    const couleur = enHexa(couleurSiecle(siecle));
    const b = boutonLegende(`${ROMAINS[siecle] ?? siecle}ᵉ`, nomSiecle(siecle), couleur, () => {
      filtre.siecle = filtre.siecle === siecle ? 0 : siecle;
      appliquer();
    });
    b.dataset.siecle = siecle;
    return b;
  });
}

function boutonLignee({ index, titre, precision, effectif }) {
  const detail = [precision, pluriel(effectif, 'personne')].filter(Boolean).join(', ');
  const texte = element('span', {}, titre, element('small', {}, detail));
  const b = boutonLegende(texte, '', enHexa(couleurLignee(index)), () => choisirLignee(index));
  b.dataset.lignee = index;
  return b;
}

/** Éclaire une lignée, ou tous ceux d'un même nom, et s'en approche. Choisie deux fois, elle rend tout l'arbre. */
function choisirLignee(choix) {
  const lignee = filtre.lignee === choix ? null : choix;
  toutDeselectionner();
  Object.assign(filtre, { lignee, siecle: 0 });
  appliquer();
  if (app.univers !== app.carte) montrerEnsemble();
}

/** Les lignées portent le nom du grand-père ou de la grand-mère dont elles partent. */
export function proposerLignees() {
  const { lignees, P } = app.dessinee;
  const grandsParents = lignees.map(lignee => {
    if (lignee.attente) return boutonAttente(lignee);
    const { nomComplet } = P.get(lignee.tete);
    return quiReferme(boutonLignee({ ...lignee, titre: nomComplet }), lignee.index);
  });
  const parGrandParent = [
    element('p', {}, 'Choisissez un grand-parent : sa famille s’éclaire et l’arbre s’en approche.'),
    element('div', { className: 'legende lignees' }, grandsParents),
  ];
  const enTableau = app.univers === app.tableau;
  const contenu = enTableau
    ? [...parNom(), element('h3', {}, 'Par grand-parent'), ...parGrandParent]
    : parGrandParent;
  ouvrirDialogue('Voir une lignée', contenu, { petite: true });
}

/** Les grands noms de la famille, de la couleur qu'ils ont dans l'arbre classique. */
function parNom() {
  const boutons = grandsNoms(app.dessinee).map(({ nom, effectif, couleur }) => {
    const texte = element('span', {}, nom, element('small', {}, pluriel(effectif, 'personne')));
    return quiReferme(boutonNom(texte, nom, couleur), nom);
  });
  return [
    element('h3', {}, 'Par nom de famille'),
    element('div', { className: 'legende lignees noms' }, boutons),
  ];
}

function boutonNom(texte, nom, couleur) {
  const b = boutonLegende(texte, '', couleur, () => choisirLignee(nom));
  b.dataset.nom = nom;
  return b;
}

function quiReferme(b, choix) {
  b.addEventListener('click', fermerDialogue);
  b.setAttribute('aria-pressed', filtre.lignee === choix);
  return b;
}

/** Une branche qui n'a encore personne : la toucher ouvre le même formulaire que dans « Compléter ». */
function boutonAttente({ titre, precision, attente }) {
  return element(
    'button',
    { type: 'button', className: 'attente', onclick: () => commencerBranche(attente) },
    element('i'),
    element('span', {}, titre, element('small', {}, precision)),
  );
}

/** Les personnes qu'aucune branche ne porte : la famille des conjoints, et ceux que le fichier ne relie à personne. */
function compterHorsBranches() {
  const compter = proximite => [...app.dessinee.P.values()].filter(p => p.proximite === proximite).length;
  const [allies, isoles] = [compter('allie'), compter('aucune')];
  return [allies && `${allies} par alliance`, isoles && `${isoles} sans lien connu`]
    .filter(Boolean)
    .join(', ');
}

function boutonLegende(texte, title, couleur, onclick) {
  const b = element(
    'button',
    { type: 'button', title, onclick, 'aria-pressed': 'false' },
    element('i'),
    texte,
  );
  b.style.setProperty('--c', couleur);
  return b;
}
