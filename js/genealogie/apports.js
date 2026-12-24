// Les ajouts de la famille. Le fichier d'origine n'est jamais modifié : on rejoue les ajouts par-dessus à chaque ouverture.
//
// Un ajout est un petit objet { v, id, type, profil, auteur, date, … } qui ne change plus une fois écrit.
// Types : fiche, union, personne, note, document, branche, profil, et retrait (qui annule un autre ajout).
import { lireLignes, lireDate } from './gedcom.js';
import { nettoyer } from './saisie.js';
import {
  Refus,
  noeud,
  fils,
  valeur,
  valeurs,
  oter,
  poser,
  lier,
  completerLiens,
  ecrireGedcom,
} from './noeuds.js';
import { raccorderBranche } from './branches.js';

export const NATURES = [
  'Acte de naissance',
  'Acte de baptême',
  'Acte de mariage',
  'Acte de décès',
  'Livret de famille',
  'Photo',
  'Lettre',
  'Papier militaire',
  'Article',
  'Autre document',
];
export const LIENS = {
  pere: 'père',
  mere: 'mère',
  conjoint: 'conjoint',
  enfant: 'enfant',
  fratrie: 'frère ou sœur',
};

const EVENEMENTS = { naissance: 'BIRT', bapteme: 'BAPM', deces: 'DEAT', inhumation: 'BURI' };
const FORME_ID = /^\d{8}-\d{6}-[a-z0-9]{8}$/;
const FORME_REFERENCE = /^@[A-Za-z0-9_-]{1,60}@$/;
const FORME_FICHIER = /^\d{8}-\d{6}-[a-z0-9]{8}\.(jpg|png|webp|gif|pdf)$/;
const FORME_VIGNETTE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]{20,120000}$/;
const NOTE_MAX = 6000;

/** Identifiant unique, rangé par date : 20261222-181757-4zszx4rc. */
export function nouvelIdentifiant(date = new Date()) {
  const lettres = 'abcdefghjkmnpqrstuvwxyz234567890';
  const hasard = [...crypto.getRandomValues(new Uint8Array(8))].map(x => lettres[x % 32]).join('');
  const [jour, heure] = date.toISOString().replace(/[-:]/g, '').split('T');
  return `${jour}-${heure.slice(0, 6)}-${hasard}`;
}

// --- Contrôle : rien de ce qui arrive n'est cru sur parole

class Invalide extends Error {}

function exiger(condition) {
  if (!condition) throw new Invalide();
}

function identifiant(texte) {
  exiger(typeof texte === 'string' && FORME_ID.test(texte));
  return texte;
}

function reference(texte) {
  exiger(typeof texte === 'string' && FORME_REFERENCE.test(texte));
  return texte;
}

const referenceOuRien = texte => (texte == null ? null : reference(texte));

const CONTROLES = {
  retrait: a => ({ cible: identifiant(a.cible) }),
  profil: a => {
    const nom = nettoyer(a.nom, 60);
    exiger(nom.length >= 2);
    return {
      nom,
      personne: referenceOuRien(a.personne),
      cible: a.cible == null ? null : identifiant(a.cible),
    };
  },
  fiche: a => {
    const champs = controlerChamps(a.champs);
    exiger(Object.keys(champs).length);
    return { personne: reference(a.personne), champs };
  },
  union: a => {
    const evenements = controlerCouple(a);
    exiger(Object.keys(evenements).length);
    return { personne: reference(a.personne), famille: reference(a.famille), ...evenements };
  },
  personne: a => {
    const champs = controlerChamps(a.champs);
    exiger(Object.hasOwn(LIENS, a.lien) && (champs.prenoms || champs.nom));
    const couple = a.lien === 'conjoint' ? controlerCouple(a) : {};
    return {
      personne: reference(a.personne),
      lien: a.lien,
      famille: referenceOuRien(a.famille),
      champs,
      ...couple,
    };
  },
  note: a => {
    exiger(typeof a.texte === 'string');
    const texte = a.texte
      .replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
      .trim();
    exiger(texte);
    const reponse = a.reponse == null ? null : identifiant(a.reponse);
    return { personne: reference(a.personne), texte: texte.slice(0, NOTE_MAX), reponse };
  },
  document: a => {
    exiger(typeof a.fichier === 'string' && FORME_FICHIER.test(a.fichier));
    return {
      personne: reference(a.personne),
      fichier: a.fichier,
      titre: nettoyer(a.titre, 140) || 'Document',
      nature: NATURES.includes(a.nature) ? a.nature : 'Autre document',
      portrait: a.portrait === true && !a.fichier.endsWith('.pdf'),
      vignette: typeof a.vignette === 'string' && FORME_VIGNETTE.test(a.vignette) ? a.vignette : '',
    };
  },
  branche: a => {
    exiger(typeof a.fichier === 'string' && /^\d{8}-\d{6}-[a-z0-9]{8}\.ged$/.test(a.fichier));
    exiger(Array.isArray(a.raccords) && a.raccords.length && a.raccords.length <= 50);
    const raccords = a.raccords.map(r => {
      exiger(typeof r?.source === 'string' && /^@[^@\s]{1,60}@$/.test(r.source));
      return { source: r.source, personne: reference(r.personne) };
    });
    return { fichier: a.fichier, titre: nettoyer(a.titre, 80) || 'Autre branche', raccords };
  },
};

const UN_JOUR = 86_400_000; // ms : les horloges des appareils ne sont pas toutes à l'heure

/** Copie propre d'un ajout, ou null s'il n'a pas la forme attendue. */
export function valider(brut) {
  try {
    exiger(brut && typeof brut === 'object' && brut.v === 1);
    exiger(typeof brut.type === 'string' && Object.hasOwn(CONTROLES, brut.type));
    const id = identifiant(brut.id);
    exiger(Date.parse(dateDe(id)) < Date.now() + UN_JOUR); // ni date impossible, ni ajout venu du futur
    return {
      v: 1,
      id,
      type: brut.type,
      profil: brut.profil == null ? null : identifiant(brut.profil),
      auteur: nettoyer(brut.auteur, 60) || 'Quelqu’un',
      date: dateDe(id),
      ...CONTROLES[brut.type](brut),
    };
  } catch (erreur) {
    // un ajout mal formé, même d'une façon imprévue, ne doit jamais cacher ceux des autres
    if (!(erreur instanceof Invalide)) console.error('Ajout écarté', erreur);
    return null;
  }
}

/** La date est celle de l'identifiant : 20261222-181757-… → 2026-12-22T18:17:57Z. */
function dateDe(id) {
  const [, a, m, j, h, mn, s] = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)/.exec(id);
  return `${a}-${m}-${j}T${h}:${mn}:${s}Z`;
}

function controlerChamps(brut) {
  const champs = {};
  if (!brut || typeof brut !== 'object') return champs;
  for (const nom of ['prenoms', 'nom', 'surnom']) {
    // la barre oblique sépare le nom de famille dans un GEDCOM : elle ne peut pas en faire partie
    if (typeof brut[nom] === 'string') champs[nom] = nettoyer(brut[nom].replaceAll('/', ' '), 120);
  }
  if (brut.sexe === 'M' || brut.sexe === 'F') champs.sexe = brut.sexe;
  for (const nom of Object.keys(EVENEMENTS)) {
    const evenement = controlerEvenement(brut[nom]);
    if (evenement) champs[nom] = evenement;
  }
  if (Array.isArray(brut.metiers))
    champs.metiers = brut.metiers
      .map(m => nettoyer(m, 120))
      .filter(Boolean)
      .slice(0, 12);
  return champs;
}

/** Le mariage et le divorce d'un couple, s'ils sont donnés. */
function controlerCouple(brut) {
  const evenements = Object.keys(DU_COUPLE).map(type => [type, controlerEvenement(brut[type])]);
  return Object.fromEntries(evenements.filter(([, evenement]) => evenement));
}

/**
 * { date, lieu, fait } : une chaîne vide efface l'information, une clé absente n'y touche pas.
 * `fait` : vrai si l'événement est certain mais sans date, faux s'il avait été noté par erreur.
 */
function controlerEvenement(brut) {
  if (!brut || typeof brut !== 'object') return null;
  const evenement = {};
  if (typeof brut.date === 'string') {
    evenement.date = nettoyer(brut.date, 60);
    exiger(!evenement.date || lireDate(evenement.date)?.annee != null);
  }
  if (typeof brut.lieu === 'string') evenement.lieu = nettoyer(brut.lieu, 160);
  if (typeof brut.fait === 'boolean') evenement.fait = brut.fait;
  return Object.keys(evenement).length ? evenement : null;
}

// --- Application

const ACTIONS = {
  fiche: completerFiche,
  union: completerUnion,
  personne: ajouterPersonne,
  note: ajouterNote,
  document: ajouterDocument,
  branche: raccorderBranche,
};

/**
 * Rejoue les ajouts dans l'ordre des dates.
 * @returns {{texte, liste, retires, refuses, profils, suivi}} `suivi` donne, par personne, ses notes, documents et modifications.
 */
export function appliquerApports(texte, bruts, { fichiers = new Map(), pourExport = false } = {}) {
  const liste = bruts
    .map(valider)
    .filter(Boolean)
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const retires = trouverRetires(liste);
  const actifs = liste.filter(a => a.type !== 'retrait' && !retires.has(a.id));
  const arbre = ouvrirArbre(texte, fichiers, pourExport);
  const refuses = [];
  for (const apport of actifs) {
    if (!ACTIONS[apport.type]) continue;
    try {
      ACTIONS[apport.type](arbre, apport);
    } catch (erreur) {
      // un ajout abîmé ne doit jamais cacher ceux des autres
      const prevu = erreur instanceof Refus;
      if (!prevu) console.error(apport.id, erreur);
      refuses.push({ apport, motif: prevu ? erreur.message : 'cet ajout est abîmé' });
    }
  }
  return {
    texte: fermerArbre(arbre),
    liste,
    retires,
    refuses,
    profils: lireProfils(actifs),
    suivi: arbre.suivi,
  };
}

/** Du plus récent au plus ancien : retirer un retrait rétablit l'ajout d'origine. */
function trouverRetires(liste) {
  const retires = new Set();
  for (const a of [...liste].reverse()) {
    if (a.type === 'retrait' && !retires.has(a.id)) retires.add(a.cible);
  }
  return retires;
}

function lireProfils(actifs) {
  const profils = new Map();
  for (const a of actifs) {
    if (a.type !== 'profil') continue;
    const id = a.cible ?? a.id;
    if (!a.cible || profils.has(id)) profils.set(id, { id, nom: a.nom, personne: a.personne });
  }
  return profils;
}

function ouvrirArbre(texte, fichiers, pourExport) {
  const { racine } = lireLignes(texte);
  const arbre = {
    racine,
    fichiers,
    pourExport,
    personnes: new Map(),
    familles: new Map(),
    nouveaux: [],
    suivi: new Map(),
  };
  for (const n of racine.enfants) {
    if (n.id && n.tag === 'INDI') arbre.personnes.set(n.id, n);
    if (n.id && n.tag === 'FAM') arbre.familles.set(n.id, n);
  }
  completerLiens(arbre.personnes, arbre.familles);
  return arbre;
}

function fermerArbre({ racine, nouveaux, pourExport }) {
  const entete = racine.enfants.find(n => n.tag === 'HEAD');
  if (pourExport && entete) poser(entete, 'CHAR', 'UTF-8');
  const fin = racine.enfants.findIndex(n => n.tag === 'TRLR');
  racine.enfants.splice(fin < 0 ? racine.enfants.length : fin, 0, ...nouveaux);
  return ecrireGedcom(racine);
}

function personneDe(arbre, id) {
  const personne = arbre.personnes.get(id);
  if (!personne) throw new Refus('cette personne n’est plus dans l’arbre');
  return personne;
}

function suiviDe(arbre, id) {
  if (!arbre.suivi.has(id)) arbre.suivi.set(id, { documents: [], notes: [], champs: {}, creation: null });
  return arbre.suivi.get(id);
}

/** Retient qui a changé quoi, et la valeur du fichier d'origine. */
function noter(arbre, id, champ, apport, avant) {
  const champs = suiviDe(arbre, id).champs;
  champs[champ] = { apport, avant: champs[champ] ? champs[champ].avant : avant };
}

function completerFiche(arbre, apport) {
  const personne = personneDe(arbre, apport.personne);
  poserChamps(personne, apport.champs, (champ, avant) => noter(arbre, apport.personne, champ, apport, avant));
}

const SEXES = { F: 'femme', M: 'homme' };

function poserChamps(personne, champs, retenir = () => {}) {
  if (champs.prenoms != null || champs.nom != null || champs.surnom != null)
    retenir('nom', poserNom(personne, champs));
  if (champs.sexe) {
    retenir('sexe', SEXES[valeur(personne, 'SEX')]);
    poser(personne, 'SEX', champs.sexe);
  }
  for (const [champ, tag] of Object.entries(EVENEMENTS)) {
    if (champs[champ]) retenir(champ, poserEvenement(personne, tag, champs[champ]));
  }
  if (champs.metiers) {
    retenir('metier', valeurs(personne, 'OCCU').join(', '));
    oter(personne, 'OCCU');
    personne.enfants.push(...champs.metiers.map(m => noeud('OCCU', m)));
  }
}

function poserNom(personne, champs) {
  let nom = fils(personne, 'NAME');
  if (!nom) {
    nom = noeud('NAME', '//');
    personne.enfants.unshift(nom);
  }
  const [, prenomsAvant = '', nomAvant = ''] = /^([^/]*)(?:\/([^/]*)\/)?/.exec(nom.val) ?? [];
  const prenoms = champs.prenoms == null ? prenomsAvant.trim() : separerPrenoms(champs.prenoms);
  const famille = champs.nom ?? nomAvant;
  nom.val = `${prenoms} /${famille}/`;
  if (champs.prenoms != null) {
    poser(nom, 'GIVN', prenoms);
    oter(nom, '_RUFNAME');
  }
  if (champs.nom != null) {
    poser(nom, 'SURN', famille);
    oter(nom, 'SPFX', 'TYPE');
  }
  if (champs.surnom != null) poser(nom, 'NICK', champs.surnom);
  return `${prenomsAvant} ${nomAvant}`.replace(/\s+/g, ' ').trim();
}

/** « Marie Louise » → « Marie, Louise » : la virgule sépare les prénoms dans le fichier. */
function separerPrenoms(texte) {
  const separateur = texte.includes(',') ? ',' : ' ';
  return texte
    .split(separateur)
    .map(p => p.trim())
    .filter(Boolean)
    .join(', ');
}

/** Écrit la date et le lieu d'un événement ; rend ce qu'il y avait avant, en clair. */
function poserEvenement(parent, tag, { date, lieu, fait }, existant = fils(parent, tag)) {
  const avant = decrireEvenement(existant);
  if (fait === false) {
    parent.enfants = parent.enfants.filter(n => n !== existant);
    return avant;
  }
  const evenement = existant ?? noeud(tag);
  if (!existant) parent.enfants.push(evenement);
  if (date != null) {
    poser(evenement, 'DATE', date);
    if (evenement.tag !== 'EVEN') oter(evenement, 'TYPE'); // détail lié à l'ancienne date
  }
  if (lieu != null) poser(evenement, 'PLAC', lieu);
  const vide = !fils(evenement, 'DATE') && !fils(evenement, 'PLAC');
  if (!vide) evenement.val = '';
  else if (fait || tag === 'DEAT')
    evenement.val = 'Y'; // décès certain, date inconnue
  else parent.enfants = parent.enfants.filter(n => n !== evenement);
  return avant;
}

function decrireEvenement(evenement) {
  if (!evenement) return '';
  const lieu = valeur(evenement, 'PLAC')
    .split(',')
    .map(m => m.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(', ');
  return [lireDate(valeur(evenement, 'DATE'))?.texte, lieu].filter(Boolean).join(', ') || 'sans date ni lieu';
}

const estEcrit = (n, forme) => n.tag === 'EVEN' && forme.test(valeur(n, 'TYPE'));
const DU_COUPLE = {
  mariage: {
    tag: 'MARR',
    estLui: n => ['MARR', 'NMR'].includes(n.tag) || estEcrit(n, /^(mariage|marriage)$/i),
  },
  divorce: { tag: 'DIV', estLui: n => n.tag === 'DIV' || estEcrit(n, /^divorce$/i) },
};

function completerUnion(arbre, apport) {
  const famille = arbre.familles.get(apport.famille);
  if (!famille) throw new Refus('cette union n’est plus dans l’arbre');
  const epoux = ['HUSB', 'WIFE'].map(role => arbre.personnes.get(valeur(famille, role))).filter(Boolean);
  for (const [type, avant] of poserCouple(famille, epoux, apport)) {
    for (const personne of epoux) noter(arbre, personne.id, type, apport, avant);
  }
}

/** Écrit le mariage et le divorce donnés par l'ajout ; rend, pour chacun, ce qu'il y avait avant. */
function poserCouple(famille, epoux, apport) {
  const donnes = Object.entries(DU_COUPLE).filter(([type]) => apport[type]);
  return donnes.map(([type, { tag, estLui }]) => {
    reprendre(famille, epoux, { tag, estLui, change: apport[type] });
    return [type, poserEvenement(famille, tag, apport[type], famille.enfants.find(estLui))];
  });
}

/**
 * Certains logiciels notent aussi le mariage ou le divorce sur la personne. S'il n'y a qu'une union, il passe
 * sur l'union. S'il y est déjà et que sa date change, la copie de l'ancienne date disparaît.
 */
function reprendre(famille, epoux, { tag, estLui, change }) {
  const connu = famille.enfants.find(estLui);
  if (connu) {
    const annee = anneeEcrite(connu);
    const estCopie = n => estLui(n) && annee && anneeEcrite(n) === annee;
    if (change.date == null && change.fait !== false) return;
    for (const p of epoux) p.enfants = p.enfants.filter(n => !estCopie(n));
    return;
  }
  const unique = epoux.filter(p => valeurs(p, 'FAMS').length === 1);
  const porteur = unique.find(p => p.enfants.some(estLui));
  if (!porteur) return;
  famille.enfants.push({ ...porteur.enfants.find(estLui), tag, val: '' });
  for (const p of unique) p.enfants = p.enfants.filter(n => !estLui(n));
}

const anneeEcrite = evenement => lireDate(valeur(evenement, 'DATE'))?.annee;

function ajouterNote(arbre, apport) {
  const personne = personneDe(arbre, apport.personne);
  suiviDe(arbre, apport.personne).notes.push(apport);
  if (arbre.pourExport)
    personne.enfants.push(noeud('NOTE', `${apport.texte}\n(${apport.auteur}, ${apport.date.slice(0, 10)})`));
}

function ajouterDocument(arbre, apport) {
  const personne = personneDe(arbre, apport.personne);
  suiviDe(arbre, apport.personne).documents.push(apport);
  if (!arbre.pourExport) return;
  const fichier = noeud('FILE', `apports/${apport.fichier}`);
  personne.enfants.push(noeud('OBJE', '', fichier, noeud('TITL', `${apport.nature} : ${apport.titre}`)));
}

// --- Nouvelle personne

function ajouterPersonne(arbre, apport) {
  const proche = personneDe(arbre, apport.personne);
  const nouvelle = noeud('INDI');
  nouvelle.id = `@N${apport.id}@`;
  RATTACHEMENTS[apport.lien](arbre, proche, nouvelle, apport);
  if (apport.lien === 'pere') poser(nouvelle, 'SEX', 'M');
  if (apport.lien === 'mere') poser(nouvelle, 'SEX', 'F');
  poserChamps(nouvelle, apport.champs);
  arbre.personnes.set(nouvelle.id, nouvelle);
  arbre.nouveaux.push(nouvelle);
  suiviDe(arbre, nouvelle.id).creation = apport;
}

const RATTACHEMENTS = {
  pere: (arbre, proche, nouvelle, apport) => rattacherParent(arbre, proche, nouvelle, apport, 'HUSB'),
  mere: (arbre, proche, nouvelle, apport) => rattacherParent(arbre, proche, nouvelle, apport, 'WIFE'),
  fratrie: (arbre, proche, nouvelle, apport) => rattacherEnfant(foyerDes(arbre, proche, apport), nouvelle),
  enfant: (arbre, proche, nouvelle, apport) => {
    const famille = arbre.familles.get(apport.famille);
    const convient = famille && [valeur(famille, 'HUSB'), valeur(famille, 'WIFE')].includes(proche.id);
    rattacherEnfant(convient ? famille : creerUnion(arbre, proche, apport), nouvelle);
  },
  conjoint: (arbre, proche, nouvelle, apport) => {
    // l'union d'un parent seul ne se complète que si l'ajout le dit : ses enfants peuvent avoir un autre parent
    const incomplete = valeurs(proche, 'FAMS')
      .map(id => arbre.familles.get(id))
      .filter(f => f && !(fils(f, 'HUSB') && fils(f, 'WIFE')))
      .find(f => (apport.famille ? f.id === apport.famille : !fils(f, 'CHIL')));
    const famille = incomplete ?? creerUnion(arbre, proche, apport);
    famille.enfants.unshift(noeud(fils(famille, 'HUSB') ? 'WIFE' : 'HUSB', nouvelle.id));
    lier(nouvelle, 'FAMS', famille.id);
    poserCouple(famille, [proche, nouvelle], apport);
  },
};

function creerFamille(arbre, apport) {
  const famille = noeud('FAM');
  famille.id = `@F${apport.id}@`;
  arbre.familles.set(famille.id, famille);
  arbre.nouveaux.push(famille);
  return famille;
}

function creerUnion(arbre, personne, apport) {
  const famille = creerFamille(arbre, apport);
  famille.enfants.push(noeud(valeur(personne, 'SEX') === 'F' ? 'WIFE' : 'HUSB', personne.id));
  lier(personne, 'FAMS', famille.id);
  return famille;
}

/** La famille où cette personne est enfant, créée si elle n'existe pas encore. */
function foyerDes(arbre, enfant, apport) {
  const connue = arbre.familles.get(valeur(enfant, 'FAMC'));
  if (connue) return connue;
  const famille = creerFamille(arbre, apport);
  rattacherEnfant(famille, enfant);
  return famille;
}

function rattacherParent(arbre, enfant, parent, apport, role) {
  const connue = arbre.familles.get(valeur(enfant, 'FAMC'));
  if (connue && fils(connue, role))
    throw new Refus(role === 'HUSB' ? 'le père est déjà dans l’arbre' : 'la mère est déjà dans l’arbre');
  const famille = foyerDes(arbre, enfant, apport);
  famille.enfants.unshift(noeud(role, parent.id));
  lier(parent, 'FAMS', famille.id);
}

function rattacherEnfant(famille, enfant) {
  lier(famille, 'CHIL', enfant.id);
  lier(enfant, 'FAMC', famille.id);
}
