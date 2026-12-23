// Fait grandir l'arbre : un autre fichier GEDCOM se greffe sur une personne déjà présente.
//
// On part d'au moins une personne commune (le « raccord »). De proche en proche, ses parents, ses frères et sœurs
// et ses conjoints sont reconnus dans les deux fichiers et fondus en une seule fiche. L'arbre en place a toujours
// raison : le nouveau fichier ne fait que remplir les blancs et apporter de nouvelles personnes.
import { lireLignes, lireDate } from './gedcom.js';
import { cle } from './lieux.js';
import { Refus, fils, valeur, valeurs, lier, completerLiens } from './noeuds.js';

const UNIQUES = ['NAME', 'SEX', 'BIRT', 'DEAT', 'BAPM', 'CHR', 'BURI']; // une seule fois par personne
const LIENS = ['FAMC', 'FAMS', 'HUSB', 'WIFE', 'CHIL'];
const ECART_ANNEES = 2; // écart de date toléré entre deux fichiers pour la même personne

/** Ajoute à l'arbre les personnes et les familles d'un autre fichier. */
export function raccorderBranche(arbre, apport) {
  const texte = arbre.fichiers.get(apport.fichier);
  if (texte == null) throw new Refus('le fichier de cette branche n’est pas encore arrivé');
  const branche = lireBranche(texte, apport.id.slice(-8));
  const paires = apport.raccords.map(r => [
    arbre.personnes.get(r.personne),
    branche.personnes.get(branche.ids.get(r.source)),
  ]);
  if (paires.some(([ici, la]) => !ici || !la)) throw new Refus('la personne de raccord est introuvable');
  const jumeaux = reconnaitre(arbre, branche, paires);
  fondre(arbre, branche, jumeaux);
}

/** Lit le fichier et renomme ses numéros, pour qu'ils ne se mélangent pas avec ceux de l'arbre. */
function lireBranche(texte, suffixe) {
  const { racine } = lireLignes(texte);
  const utiles = racine.enfants.filter(n => n.id && ['INDI', 'FAM', 'SOUR'].includes(n.tag));
  const ids = new Map(utiles.map((n, i) => [n.id, `@B${suffixe}-${i}@`]));
  const renommer = n => {
    if (ids.has(n.id)) n.id = ids.get(n.id);
    const cible = n.val.trim();
    if (ids.has(cible)) n.val = ids.get(cible);
    n.enfants.forEach(renommer);
  };
  utiles.forEach(renommer);
  const garder = tag => new Map(utiles.filter(n => n.tag === tag).map(n => [n.id, n]));
  const personnes = garder('INDI');
  const familles = garder('FAM');
  completerLiens(personnes, familles);
  return { ids, personnes, familles, autres: utiles.filter(n => n.tag === 'SOUR') };
}

// --- Reconnaître les personnes présentes des deux côtés

/** Table « numéro dans la branche → numéro dans l'arbre », pour les personnes et les familles. */
function reconnaitre(arbre, branche, paires) {
  const jumeaux = new Map();
  const pris = new Set();
  const file = [];
  const associer = (ici, la) => {
    if (!ici || !la || jumeaux.has(la.id) || pris.has(ici.id)) return;
    jumeaux.set(la.id, ici.id);
    pris.add(ici.id);
    file.push([ici, la]);
  };
  paires.forEach(([ici, la]) => associer(ici, la));
  while (file.length) {
    const [ici, la] = file.shift();
    const parentsIci = arbre.familles.get(valeur(ici, 'FAMC'));
    const parentsLa = branche.familles.get(valeur(la, 'FAMC'));
    if (parentsIci && parentsLa) associerFamilles(arbre, branche, parentsIci, parentsLa, associer, jumeaux);
    for (const idLa of valeurs(la, 'FAMS')) {
      const unionLa = branche.familles.get(idLa);
      const unionIci =
        unionLa &&
        valeurs(ici, 'FAMS')
          .map(id => arbre.familles.get(id))
          .find(f => f && memeConjoint(arbre, branche, f, unionLa, ici, la));
      if (unionIci) associerFamilles(arbre, branche, unionIci, unionLa, associer, jumeaux);
    }
  }
  return jumeaux;
}

/** Même famille : le père est le père, la mère est la mère, et les enfants se reconnaissent à leur prénom. */
function associerFamilles(arbre, branche, ici, la, associer, jumeaux) {
  if (jumeaux.has(la.id)) return;
  jumeaux.set(la.id, ici.id);
  for (const role of ['HUSB', 'WIFE']) {
    associer(arbre.personnes.get(valeur(ici, role)), branche.personnes.get(valeur(la, role)));
  }
  const enfantsIci = valeurs(ici, 'CHIL')
    .map(id => arbre.personnes.get(id))
    .filter(Boolean);
  for (const id of valeurs(la, 'CHIL')) {
    const enfant = branche.personnes.get(id);
    if (enfant)
      associer(
        enfantsIci.find(e => seRessemblent(e, enfant)),
        enfant,
      );
  }
}

function memeConjoint(arbre, branche, unionIci, unionLa, ici, la) {
  const autre = (union, moi) =>
    ['HUSB', 'WIFE'].map(role => valeur(union, role)).find(id => id && id !== moi.id);
  const conjointIci = arbre.personnes.get(autre(unionIci, ici));
  const conjointLa = branche.personnes.get(autre(unionLa, la));
  return !!conjointIci && !!conjointLa && seRessemblent(conjointIci, conjointLa);
}

/** Résumé d'une personne pour comparer deux fichiers. */
export function identite(personne) {
  const nom = fils(personne, 'NAME');
  const [, avantNom = '', entreBarres = ''] = /^([^/]*)(?:\/([^/]*)\/)?/.exec(nom?.val ?? '') ?? [];
  const prenoms = cle(valeur(nom, 'GIVN') || avantNom);
  const famille = cle(valeur(nom, 'SURN') || entreBarres);
  const naissance = lireDate(valeur(fils(personne, 'BIRT'), 'DATE'));
  return { prenom: prenoms.split(' ')[0], famille, annee: naissance?.annee ?? null };
}

/** Même premier prénom, même nom quand il est connu, et années de naissance compatibles. */
function seRessemblent(a, b) {
  const [x, y] = [identite(a), identite(b)];
  if (!x.prenom || x.prenom !== y.prenom) return false;
  if (x.famille && y.famille && x.famille !== y.famille) return false;
  return x.annee == null || y.annee == null || Math.abs(x.annee - y.annee) <= ECART_ANNEES;
}

// --- Réunir

function fondre(arbre, branche, jumeaux) {
  const traduire = n => {
    if (LIENS.includes(n.tag) && jumeaux.has(n.val.trim())) n.val = jumeaux.get(n.val.trim());
  };
  for (const n of [...branche.personnes.values(), ...branche.familles.values()]) n.enfants.forEach(traduire);
  for (const personne of branche.personnes.values()) {
    if (jumeaux.has(personne.id))
      completer(arbre.personnes.get(jumeaux.get(personne.id)), personne, ['FAMS', 'FAMC']);
    else ajouter(arbre, arbre.personnes, personne);
  }
  for (const famille of branche.familles.values()) {
    if (jumeaux.has(famille.id))
      completer(arbre.familles.get(jumeaux.get(famille.id)), famille, ['HUSB', 'WIFE', 'CHIL']);
    else ajouter(arbre, arbre.familles, famille);
  }
  arbre.nouveaux.push(...branche.autres);
}

function ajouter(arbre, table, n) {
  table.set(n.id, n);
  arbre.nouveaux.push(n);
}

/** Remplit les blancs d'une fiche avec ce que dit l'autre fichier. */
function completer(ici, la, liens) {
  for (const n of la.enfants) {
    if (liens.includes(n.tag)) {
      const unique = ['HUSB', 'WIFE', 'FAMC'].includes(n.tag);
      if (!unique || !fils(ici, n.tag)) lier(ici, n.tag, n.val.trim());
      continue;
    }
    const deja = fils(ici, n.tag);
    if (UNIQUES.includes(n.tag) || n.tag === 'MARR' || n.tag === 'DIV') {
      if (!deja) ici.enfants.push(n);
      else completerEvenement(deja, n);
    } else if (!ici.enfants.some(e => e.tag === n.tag && e.val === n.val && memeDate(e, n))) {
      ici.enfants.push(n);
    }
  }
}

function completerEvenement(ici, la) {
  for (const tag of ['DATE', 'PLAC']) {
    if (fils(ici, tag) || !fils(la, tag)) continue;
    ici.enfants.push(fils(la, tag));
    if (ici.val === 'Y') ici.val = '';
  }
}

const memeDate = (a, b) => valeur(a, 'DATE') === valeur(b, 'DATE');

// --- Pour l'assistant de raccord

/** Personnes du nouveau fichier qui semblent déjà dans l'arbre : [{ source, personne, nom, annee }]. */
export function proposerRaccords(texteArbre, texteBranche) {
  const lire = texte => lireLignes(texte).racine.enfants.filter(n => n.tag === 'INDI' && n.id);
  const parNom = new Map();
  for (const p of lire(texteArbre)) {
    const { prenom, famille } = identite(p);
    const cleNom = `${prenom} ${famille}`;
    if (prenom && famille) parNom.set(cleNom, [...(parNom.get(cleNom) ?? []), p]);
  }
  const propositions = [];
  for (const p of lire(texteBranche)) {
    const { prenom, famille, annee } = identite(p);
    const memes = (parNom.get(`${prenom} ${famille}`) ?? []).filter(q => seRessemblent(p, q));
    if (memes.length === 1) propositions.push({ source: p.id, personne: memes[0].id, annee });
  }
  return propositions;
}

/** Noms des personnes d'un fichier, pour choisir un raccord à la main. */
export function listerPersonnes(texte) {
  return lireLignes(texte)
    .racine.enfants.filter(n => n.tag === 'INDI' && n.id)
    .map(n => {
      const nom = (fils(n, 'NAME')?.val ?? '').replaceAll('/', '').replace(/\s+/g, ' ').trim();
      return { source: n.id, nom: nom || 'Sans nom', annee: identite(n).annee };
    });
}
