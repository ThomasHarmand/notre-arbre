// La recherche : une personne, un lieu, une année ou un siècle. Et les listes de lieux et de points à vérifier.
import { app, filtre } from '../app.js';
import { cle } from '../genealogie/lieux.js';
import { nomSiecle, ROMAINS, siecleDe } from '../genealogie/famille.js';
import {
  $,
  ajusterAuClavier,
  ecranTactile,
  element,
  enumerer,
  fermerDialogue,
  icone,
  ouvrirDialogue,
  pluriel,
  rang,
  libererMessage,
} from './page.js';
import { empiler, depiler } from './retour.js';
import { appliquer, carteEntiere, choisirZone, selectionner } from './affichage.js';
import { cacherFiche } from './fiche.js';
import { ressemblance } from './ressemblance.js';

const RESULTATS_MAX = 40;
const PROCHES_MAX = 6; // « Vouliez-vous dire… » : quelques noms, pas une liste
const GENERATIONS_PROPOSEES = 3; // avant de taper : la racine, ses parents et ses grands-parents
const LIEUX_PROPOSES = 3;

let resultats = []; // { score, titre, detail, icone, action }
let rangChoisi = 0;

export function brancherRecherche() {
  const fenetre = $('#chercher');
  const champ = $('#recherche');
  champ.oninput = () => chercher(champ.value);
  champ.onkeydown = auClavier;
  fenetre.querySelector('form').onsubmit = evenement => {
    evenement.preventDefault();
    if (ecranTactile() && resultats.length > 1)
      champ.blur(); // le clavier s'efface pour montrer la liste
    else prendre(rangChoisi);
  };
  const croix = fenetre.querySelector('.fermer');
  croix.onpointerdown = evenement => evenement.preventDefault(); // le clavier reste ouvert
  croix.onclick = effacerOuFermer;
  fenetre.addEventListener('cancel', evenement => {
    evenement.preventDefault();
    fermerRecherche();
  });
  fenetre.addEventListener('pointerdown', ({ clientX: x, clientY: y }) => {
    const cadre = fenetre.getBoundingClientRect();
    if (x < cadre.left || x > cadre.right || y < cadre.top || y > cadre.bottom) fermerRecherche(); // à côté
  });
}

export function ouvrirRecherche() {
  const champ = $('#recherche');
  champ.value = '';
  $('#chercher').showModal();
  empiler('recherche', fermerRecherche);
  ajusterAuClavier();
  chercher('');
  champ.focus(); // dans le geste même, sans quoi l'iPhone n'ouvre pas son clavier
}

function fermerRecherche() {
  if (!$('#chercher').open) return;
  libererMessage();
  $('#chercher').close();
  depiler('recherche');
}

/** La croix vide d'abord le champ ; s'il est déjà vide, elle ferme. */
function effacerOuFermer() {
  const champ = $('#recherche');
  if (!champ.value) return fermerRecherche();
  champ.value = '';
  chercher('');
  champ.focus();
}

function auClavier(evenement) {
  if (evenement.key !== 'ArrowDown' && evenement.key !== 'ArrowUp') return;
  evenement.preventDefault();
  const lignes = $('#resultats').children;
  lignes[rangChoisi]?.setAttribute('aria-selected', 'false');
  rangChoisi = Math.max(
    0,
    Math.min(resultats.length - 1, rangChoisi + (evenement.key === 'ArrowDown' ? 1 : -1)),
  );
  lignes[rangChoisi]?.setAttribute('aria-selected', 'true');
  lignes[rangChoisi]?.scrollIntoView({ block: 'nearest' });
  $('#recherche').setAttribute('aria-activedescendant', 'resultat-' + rangChoisi);
}

function prendre(numero) {
  const resultat = resultats[numero];
  if (!resultat) return;
  fermerRecherche();
  $('#toile').focus({ preventScroll: true });
  resultat.action();
}

function chercher(saisie) {
  const texte = cle(saisie);
  const exacts = texte
    ? [...chercherPersonnes(texte), ...chercherSiecle(texte), ...chercherLieux(texte)]
    : proposer();
  resultats = exacts.length ? classer(exacts, RESULTATS_MAX) : classer(chercherProches(texte), PROCHES_MAX);
  rangChoisi = 0;
  const mots = texte.split(' ').filter(Boolean);
  $('#resultats').replaceChildren(...resultats.map((r, i) => ligneResultat(r, i, mots)));
  $('#resultats').scrollTop = 0;
  $('#chercher .fermer').setAttribute('aria-label', saisie ? 'Effacer' : 'Fermer la recherche');
  $('#resultats-titre').textContent = texte ? compterReponses(exacts.length) : 'Pour commencer';
  $('#recherche').setAttribute('aria-activedescendant', resultats.length ? 'resultat-0' : '');
}

const classer = (liste, nombre) => liste.sort((a, b) => b.score - a.score).slice(0, nombre);

function compterReponses(exactes) {
  if (exactes) return pluriel(resultats.length, 'réponse');
  if (resultats.length) return 'Vouliez-vous dire…';
  return 'Aucune personne ni aucun lieu à ce nom. Essayez le début du nom, ou une année.';
}

function ligneResultat(resultat, numero, mots) {
  const attributs = {
    role: 'option',
    id: 'resultat-' + numero,
    'aria-selected': String(numero === 0),
    onclick: () => prendre(numero),
  };
  return element(
    'li',
    attributs,
    icone(resultat.icone),
    element('span', {}, souligner(resultat.titre, mots), element('small', {}, resultat.detail)),
  );
}

/** Met en valeur le début des mots qui correspondent à ce qui est tapé. */
function souligner(texte, mots) {
  return texte.split(/([\s-]+)/).flatMap(partie => {
    const mot = mots.find(m => cle(partie).startsWith(m));
    return mot ? [element('mark', {}, partie.slice(0, mot.length)), partie.slice(mot.length)] : [partie];
  });
}

/** Avant de taper : les plus proches de la racine, puis les lieux où il s'est passé le plus de choses. */
function proposer() {
  const proches = [...app.famille.P.values()].filter(p => p.ancetre && p.gen <= GENERATIONS_PROPOSEES);
  const lieux = [...app.carte.tousLieux]
    .sort((a, b) => b.evenements.length - a.evenements.length)
    .slice(0, LIEUX_PROPOSES);
  return [
    ...proches.map(p => trouverPersonne(p, 100 - p.gen)),
    ...lieux.map((lieu, i) => trouverLieu(lieu, 50 - i)),
  ];
}

function trouverPersonne(personne, score) {
  const lieu = personne.naissance?.ou ? `, ${personne.naissance.ou.court}` : '';
  return {
    score,
    titre: personne.nomLong,
    detail: personne.vie + lieu,
    icone: 'personne',
    action: () => selectionner(personne.id),
  };
}

function trouverLieu(lieu, score) {
  return {
    score,
    titre: lieu.nom,
    detail: `Lieu, ${pluriel(lieu.evenements.length, 'événement')}`,
    icone: 'carte',
    action: () => montrerLieu(lieu),
  };
}

function chercherPersonnes(texte) {
  return [...app.famille.P.values()]
    .map(personne => trouverPersonne(personne, noter(personne, texte)))
    .filter(r => r.score);
}

/** Zéro si la personne ne correspond pas ; plus la note est haute, plus elle monte dans la liste. */
function noter(personne, texte) {
  if (/^\d{4}$/.test(texte)) {
    return [personne.naissance, personne.deces].some(e => e?.date?.annee === +texte) ? 5 : 0;
  }
  const mots = texte.split(' ');
  const nom = cle(`${personne.nomLong} ${personne.surnom}`);
  if (mots.every(mot => nom.split(' ').some(partie => partie.startsWith(mot)))) {
    const proximite = personne.ancetre ? 4 - personne.gen * 0.1 : 0;
    return 10 + proximite + (cle(personne.nomComplet).startsWith(texte) ? 5 : 0);
  }
  const lieux = cle([personne.naissance, personne.deces].map(e => e?.ou?.texte ?? '').join(' '));
  return mots.every(mot => `${nom} ${lieux}`.includes(mot)) ? 3 : 0;
}

/** « XVIIIe siècle », « 18e », « XVIII ». */
function chercherSiecle(texte) {
  const lu = /^([ivx]+|\d{1,2}) ?(?:e|eme|ieme)?(?: ?s[a-z]*)?$/.exec(texte);
  if (!lu) return [];
  const siecle =
    +lu[1] || +(Object.entries(ROMAINS).find(([, romain]) => romain.toLowerCase() === lu[1])?.[0] ?? 0);
  const personnes = [...app.dessinee.P.values()].filter(p => p.siecle === siecle);
  if (!personnes.length) return [];
  const estimees = personnes.filter(p => p.estimee).length;
  const reserve = estimees ? `, dont ${pluriel(estimees, 'estimée')} d’après la famille` : '';
  return [
    {
      score: 30,
      titre: nomSiecle(siecle),
      icone: 'chene',
      detail: `${pluriel(personnes.length, 'personne')}${reserve} : les éclairer`,
      action: () => {
        Object.assign(filtre, { siecle, lignee: null, selection: null });
        cacherFiche();
        appliquer();
      },
    },
  ];
}

function chercherLieux(texte) {
  const correspond = lieu =>
    cle(lieu.nom).startsWith(texte) ||
    cle(lieu.nom)
      .split(' ')
      .some(mot => mot.startsWith(texte));
  return app.carte.tousLieux.filter(correspond).map(lieu => trouverLieu(lieu, 12));
}

/** Les noms proches de ce qui est tapé, quand rien ne correspond. À fautes égales, les ancêtres d'abord. */
function chercherProches(texte) {
  if (/\d/.test(texte)) return [];
  const personnes = [...app.famille.P.values()].map(p => {
    const note = ressemblance(texte, `${p.nomLong} ${p.surnom}`);
    return trouverPersonne(p, note && note + (p.ancetre ? 0.5 - p.gen * 0.01 : 0));
  });
  const ville = lieu => lieu.nom.replace(/[(,].*/, ''); // sans le département : « bone » n'est pas « Rhône »
  const lieux = app.carte.tousLieux.map(lieu => trouverLieu(lieu, ressemblance(texte, ville(lieu))));
  return [...personnes, ...lieux].filter(r => r.score);
}

// --- Listes

/** Ferme la fenêtre avant d'agir. */
const puis = action => () => {
  fermerDialogue();
  action();
};

export function montrerTousLieux() {
  const lieux = [...app.carte.tousLieux].sort((a, b) => b.evenements.length - a.evenements.length);
  const lignes = lieux.map(lieu => {
    const { evenements } = lieu;
    const annees = evenements.filter(e => !e.estime).map(e => e.annee);
    const [debut, fin] = [annees[0], annees.at(-1)];
    const quand = debut === fin ? `en ${debut}` : `de ${debut} à ${fin}`;
    const detail = pluriel(evenements.length, 'événement') + (annees.length ? `, ${quand}` : '');
    return rang(lieu.nom, detail, () => montrerLieu(lieu));
  });
  ouvrirDialogue('Tous les lieux', [
    element('p', {}, 'Choisissez un lieu pour lire ce qui s’y est passé.'),
    ...lignes,
  ]);
}

export function montrerLieu(lieu) {
  const personnes = new Set(lieu.evenements.flatMap(e => e.qui));
  const resume = [`${pluriel(lieu.evenements.length, 'événement')}, ${pluriel(personnes.size, 'personne')}.`];
  if (lieu.communes.length > 1) resume.push(`Regroupe ${lieu.communes.join(', ')}.`);
  if (lieu.note) resume.push(`${lieu.note}.`);
  ouvrirDialogue(lieu.nom, [
    element('p', {}, resume.join(' ')),
    boutonVersCarte(lieu),
    ...evenementsParSiecle(lieu),
  ]);
}

function boutonVersCarte(lieu) {
  const { carte, univers } = app;
  const zone = carte.zones.find(z => z.id === lieu.zone);
  if (zone && (univers !== carte || carte.zone !== zone.id)) {
    return element(
      'button',
      { type: 'button', className: 'or', onclick: puis(() => choisirZone(zone.id)) },
      `Entrer dans ${zone.article}`,
    );
  }
  if (!zone && univers !== carte) {
    return element(
      'button',
      { type: 'button', className: 'or', onclick: puis(() => choisirZone(carteEntiere())) },
      'Voir sur la carte',
    );
  }
  return null;
}

function evenementsParSiecle(lieu) {
  const lignes = [];
  let titre = '';
  const sansDate = lieu.evenements.filter(e => e.estime); // à la fin : leur siècle n'est que deviné
  for (const evenement of [...lieu.evenements.filter(e => !e.estime), ...sansDate]) {
    const suivant = evenement.estime ? 'Date inconnue' : nomSiecle(siecleDe(evenement.annee));
    if (suivant !== titre) lignes.push(element('h3', {}, suivant));
    titre = suivant;
    const ou = lieu.communes.length > 1 ? evenement.ou.ville : evenement.ou.sous;
    const detail =
      [evenement.date.texte, ou].filter(Boolean).join(', ') + (evenement.suspect ? ' (date à vérifier)' : '');
    lignes.push(
      rang(
        evenement.texte,
        detail,
        puis(() => selectionner(evenement.qui[0])),
      ),
    );
  }
  return lignes;
}

export function montrerAlertes() {
  const lignes = app.famille.alertes.map(({ texte, qui }) => {
    const noms = enumerer(qui.map(id => app.famille.nomPrecis(app.famille.P.get(id))));
    return rang(texte, noms, qui.length ? puis(() => selectionner(qui[0])) : null);
  });
  const intro = 'Repérés automatiquement dans le fichier. Rien n’a été corrigé : à confirmer avec les actes.';
  ouvrirDialogue('Points à vérifier', [element('p', {}, intro), ...lignes]);
}
