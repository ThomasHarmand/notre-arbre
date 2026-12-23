// La vie d'une personne : une phrase qui la résume, et ses étapes dans l'ordre du temps.
import { avecDe } from './gedcom.js';
import { cle } from './lieux.js';
import { accorder, de, majuscule } from './parente.js';

const AGE_DOUTEUX = 110; // ans : au-delà, une des deux dates est sans doute fausse
const VIE_LONGUE = 85; // ans : sans date de décès, on ne raconte rien au-delà
const SANS_DATE = 9000; // rang d'un événement non daté : après tous les autres
const EN_LETTRES = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix'];

// --- Âges

/** Âge à une date → { ans, sur }, ou null si l'une des deux manque. « sur » : l'anniversaire est situé. */
export function ageLe(naissance, date) {
  if (!naissance?.annee || !date?.annee || estBornee(naissance) || estBornee(date)) return null;
  const ecart = date.annee - naissance.annee;
  if (ecart < 0 || ecart > AGE_DOUTEUX) return null;
  const sur = anniversaireSitue(naissance, date);
  const jourDeLAnnee = ({ mois, jour }) => 100 * mois + (jour || 0);
  const ans = ecart - (sur && jourDeLAnnee(date) < jourDeLAnnee(naissance) ? 1 : 0);
  return ans < 0 ? null : { ans, sur };
}

/** « avant 1850 », « entre 1700 et 1710 » : pas assez précis pour en tirer un âge ; « vers 1850 » suffit. */
const estBornee = date => date.approx && !date.texte.startsWith('vers');

/** Les deux dates suffisent-elles à savoir si le dernier anniversaire était passé ? */
function anniversaireSitue(debut, fin) {
  if (debut.approx || fin.approx || !debut.mois || !fin.mois) return false;
  return debut.mois !== fin.mois || Boolean(debut.jour && fin.jour);
}

/** « 57 ans », « environ 57 ans », « moins d’un an ». */
export function ecrireAge(age) {
  if (!age) return '';
  if (age.ans < 1) return 'moins d’un an';
  return `${age.sur ? '' : 'environ '}${age.ans} an${age.ans > 1 ? 's' : ''}`;
}

// --- Le résumé

/** « Née à Beaune, couturière, mariée à Jean DURAND puis à Paul PETIT, mère de deux filles, décédée à 87 ans. » */
export function resumerVie(p, famille) {
  const { P } = famille;
  const unions = unionsDansLOrdre(p, famille).filter(union => P.has(union.conjoint));
  const origine = ouDansPhrase(p.naissance?.ou);
  const parents = [p.pere, p.mere].map(id => P.get(id)).filter(Boolean);
  const seul = !unions.length && !p.enfants.length;
  const morceaux = [
    origine && `${accorder(p, 'né', 'née')} ${origine}`,
    parents.length && (seul || !origine) && `${accorder(p, 'fils', 'fille')} ${parents.map(de).join(' et ')}`,
    ...p.metiers.map(metier => metier[0].toLowerCase() + metier.slice(1)),
    resumerUnions(p, unions, famille),
    resumerEnfants(p, P),
    resumerDeces(p),
  ].filter(Boolean);
  return morceaux.length ? `${majuscule(morceaux.join(', '))}.` : '';
}

/** « divorcé de Marie DURAND puis marié à Anne PETIT ». Sans date pour l'affirmer, « et » remplace « puis ». */
function resumerUnions(p, unions, famille) {
  const { P, F } = famille;
  const mots = {
    divorce: [accorder(p, 'divorcé', 'divorcée'), de],
    mariage: [accorder(p, 'marié', 'mariée'), conjoint => `à ${conjoint.nomComplet}`],
    couple: [accorder(p, 'conjoint', 'conjointe'), de],
  };
  let texte = '';
  let precedent = null;
  for (const union of unions) {
    const { evenements } = F.get(union.famille);
    const etat = ['divorce', 'mariage'].find(type => evenements.some(e => e.type === type)) ?? 'couple';
    const [mot, relier] = mots[etat];
    if (texte) texte += debutDUnion(union, famille) < SANS_DATE ? ' puis ' : ' et ';
    texte += `${etat === precedent ? '' : `${mot} `}${relier(P.get(union.conjoint))}`;
    precedent = etat;
  }
  return texte;
}

/** « père de Jeanne », « mère de deux filles », « père de six enfants » */
function resumerEnfants(p, P) {
  const enfants = p.enfants.map(id => P.get(id));
  if (!enfants.length) return '';
  const parent = accorder(p, 'père', 'mère');
  if (enfants.length === 1) return `${parent} ${avecDe(enfants[0].usuel || enfants[0].nomComplet)}`;
  const sexes = new Set(enfants.map(enfant => enfant.sexe));
  const mot = (sexes.size === 1 && { F: 'filles', M: 'fils' }[enfants[0].sexe]) || 'enfants';
  return `${parent} de ${EN_LETTRES[enfants.length] ?? enfants.length} ${mot}`;
}

function resumerDeces(p) {
  const age = ageLe(p.naissance?.date, p.deces?.date);
  const aQuelAge =
    age &&
    (age.ans < 1
      ? 'avant son premier anniversaire'
      : `${age.sur ? 'à' : 'vers'} ${age.ans} an${age.ans > 1 ? 's' : ''}`);
  const suite = [ouDansPhrase(p.deces?.ou), aQuelAge].filter(Boolean);
  const date = p.deces?.date;
  if (!suite.length && date?.annee && !date.approx) suite.push(`en ${date.annee}`);
  return suite.length ? [accorder(p, 'décédé', 'décédée'), ...suite].join(' ') : '';
}

/** « à Beaune », « au Havre », « à Porto (Portugal) » ; vide si l'on ne connaît que le département ou le pays. */
function ouDansPhrase(ou) {
  if (!ou?.ville) return '';
  const { ville, dep, pays, etranger } = ou;
  const ecrits = ou.brut.split(',').map(cle);
  const sansVille = ville === pays || (ville === dep && ecrits.filter(mot => mot === cle(dep)).length < 2);
  if (sansVille && ou.brut.includes(',')) return '';
  const article = /^(Le|Les) /.exec(ville)?.[1];
  const nom = article
    ? `${article === 'Le' ? 'au' : 'aux'} ${ville.slice(article.length + 1)}`
    : `à ${ville}`;
  return etranger && pays ? `${nom} (${pays})` : nom;
}

// --- Les étapes

/**
 * Tout ce qui date une vie, dans l'ordre : { type, titre, evenement, age, proche }.
 * « evenement » est null quand on sait que l'étape a eu lieu sans savoir quand.
 * « proche » : l'étape est celle d'un enfant, d'un parent ou d'un conjoint, dont voici l'identifiant.
 * « age » est celui de la personne, sauf au décès d'un proche : c'est alors celui du proche.
 */
export function etapesDeVie(p, famille) {
  const naissance = p.naissance?.date;
  const etapes = [
    { type: 'naissance', titre: 'Naissance', evenement: p.naissance, rang: -Infinity },
    ...unionsDansLOrdre(p, famille).flatMap(union => etapesDuCouple(union, famille)),
    ...p.evenements.map(e => ({ type: e.type, titre: majuscule(e.type), evenement: e, rang: rangDe(e) })),
    ...etapesDesProches(p, famille),
  ];
  if (p.deces || !p.vivant)
    etapes.push({ type: 'deces', titre: 'Décès', evenement: p.deces, rang: Infinity });
  return etapes
    .sort((a, b) => (a.rang === b.rang ? 0 : a.rang - b.rang))
    .map(({ type, titre, evenement, proche = null, neLe = naissance }) => ({
      type,
      titre,
      evenement,
      proche,
      age: type === 'naissance' && !proche ? null : ageLe(neLe, evenement?.date),
    }));
}

function etapesDuCouple({ famille: id, conjoint }, { P, F }) {
  const { evenements } = F.get(id);
  const mariage = evenements.find(e => e.type === 'mariage');
  return evenements.map(e => {
    const lien = { mariage: ' avec', divorce: ' d’avec' }[e.type];
    const titre =
      majuscule(e.type) + (lien && P.has(conjoint) ? `${lien} ${P.get(conjoint).nomComplet}` : '');
    const rang = e.date?.tri ?? rangDe(mariage) + 0.01; // un divorce sans date suit son mariage
    return { type: e.type, titre, evenement: e, rang };
  });
}

/** Naissance de ses enfants, décès de ses parents, de ses conjoints et de ses enfants, tant qu'elle vit. */
function etapesDesProches(p, { P, F }) {
  const fin = p.deces?.date?.tri ?? (p.vivant ? Infinity : p.annee + VIE_LONGUE);
  const etape = (lien, q, quoi, evenement, neLe) => {
    const rang = evenement?.date?.tri;
    if (rang == null || rang > fin || rang < (p.naissance?.date?.tri ?? -Infinity)) return [];
    const titre = `${majuscule(quoi)} de ${lien(q)} ${q.usuel || q.nomComplet}`;
    return [{ type: quoi, titre, evenement, rang, proche: q.id, neLe }];
  };
  const connus = ids => ids.map(id => P.get(id)).filter(Boolean);
  const enfants = connus(p.enfants);
  const encoreUnis = p.unions.filter(
    ({ famille }) => !F.get(famille).evenements.some(e => e.type === 'divorce'),
  );
  const enfant = q => ({ F: 'sa fille', M: 'son fils' })[q.sexe] ?? 'son enfant';
  const parent = q => (q.id === p.mere ? 'sa mère' : 'son père');
  const conjoint = q => accorder(q, 'son conjoint', 'sa conjointe');
  return [
    ...enfants.flatMap(q => etape(enfant, q, 'naissance', q.naissance)),
    ...enfants.flatMap(q => etape(enfant, q, 'décès', q.deces, q.naissance?.date ?? null)),
    ...connus([p.pere, p.mere]).flatMap(q => etape(parent, q, 'décès', q.deces, q.naissance?.date ?? null)),
    ...connus(encoreUnis.map(union => union.conjoint)).flatMap(q =>
      etape(conjoint, q, 'décès', q.deces, q.naissance?.date ?? null),
    ),
  ];
}

const rangDe = evenement => evenement?.date?.tri ?? SANS_DATE;

/** Les unions d'une personne, de la première à la dernière. */
export function unionsDansLOrdre(p, famille) {
  return [...p.unions].sort((a, b) => debutDUnion(a, famille) - debutDUnion(b, famille));
}

/** Date du mariage ou, à défaut, année du premier enfant. */
function debutDUnion({ famille, enfants }, { P, F }) {
  const mariage = F.get(famille).evenements.find(e => e.type === 'mariage');
  return mariage?.date?.tri ?? Math.min(SANS_DATE, ...enfants.map(id => P.get(id).annee));
}
