// Liens de parenté avec la racine de l'arbre, écrits en français : « Grand-tante de Marie Durand »…
import { avecDe } from './gedcom.js';

// \u00a0 est une espace insécable : le guillemet ne se retrouve jamais seul en bout de ligne.
const ARRIERE = '«\u00a0arrière\u00a0»';

// --- Français

/** Choisit le masculin ou le féminin. Sexe non précisé : la place dans le couple tranche. */
export function accorder(personne, masculin, feminin) {
  const sexe = personne.sexe === 'X' ? personne.role : personne.sexe;
  return sexe === 'F' ? feminin : masculin;
}

/** « de Marie Durand », « d’Anne Durand ». */
export function de(personne) {
  return avecDe(personne.nomComplet);
}

/** Le nom, avec les dates si une autre personne porte le même : « Jean Durand (1850 – 1912) ». */
export function nomPrecis({ nomComplet, homonyme, vie }) {
  return homonyme ? `${nomComplet} (${vie})` : nomComplet;
}

const deQui = personne => avecDe(nomPrecis(personne));

export function majuscule(texte) {
  return texte.charAt(0).toUpperCase() + texte.slice(1);
}

// --- Liens du sang

/**
 * Donne à chaque personne :
 * - sang : { a, b, commun, demi } ou null. « commun » est l'ancêtre commun le plus proche, « a » le nombre
 *   de générations de la racine à cet ancêtre, « b » celui de la personne à cet ancêtre ;
 * - proximite : 'sang', 'conjoint' (d'un parent par le sang), 'allie' (la famille d'un conjoint) ou 'aucune' ;
 * - parente : { titre, detail }, les textes de la fiche.
 */
export function calculerParentes(personnes, familles, racine) {
  const ascendance = remonter(racine, personnes);
  const arbre = { personnes, familles, racine, ascendance };
  for (const personne of personnes.values()) personne.sang = chercherSang(personne, arbre);
  for (const personne of personnes.values()) {
    personne.proximite = mesurerProximite(personne, personnes);
    personne.parente = decrireParente(personne, arbre);
  }
}

function mesurerProximite(personne, personnes) {
  if (personne.sang) return 'sang';
  if (!personne.support) return 'aucune';
  return personne.unions.some(union => personnes.get(union.conjoint)?.sang) ? 'conjoint' : 'allie';
}

/** Tous les ascendants, du plus proche au plus lointain : id → { rang, enfant par lequel on y arrive }. */
function remonter(depart, personnes) {
  const ascendance = new Map([[depart.id, { rang: 0, enfant: null }]]);
  // La boucle parcourt aussi les ascendants ajoutés en cours de route.
  for (const [id, { rang }] of ascendance) {
    const { pere, mere } = personnes.get(id);
    for (const parent of [pere, mere]) {
      if (parent && !ascendance.has(parent)) ascendance.set(parent, { rang: rang + 1, enfant: id });
    }
  }
  return ascendance;
}

/** Cherche l'ancêtre commun qui donne le chemin le plus court entre la personne et la racine. */
function chercherSang(personne, arbre) {
  const ascendance = remonter(personne, arbre.personnes);
  let sang = null;
  for (const [id, { rang: b }] of ascendance) {
    if (!arbre.ascendance.has(id)) continue;
    const a = arbre.ascendance.get(id).rang;
    if (!sang || a + b < sang.a + sang.b) sang = { a, b, commun: id };
  }
  if (sang) sang.demi = estDemiSang(sang, ascendance, arbre);
  return sang;
}

/** Demi-sang : un seul ancêtre commun, dont les deux branches viennent de deux unions différentes. */
function estDemiSang({ a, b, commun }, ascendance, arbre) {
  if (a === 0 || b === 0) return false;
  const cotePersonne = (id, rang) => ascendance.get(id)?.rang === rang;
  const coteRacine = (id, rang) => arbre.ascendance.get(id)?.rang === rang;
  const communs = [...ascendance.keys()].filter(id => cotePersonne(id, b) && coteRacine(id, a));
  const unions = arbre.personnes.get(commun).unions.filter(union => union.enfants.length);
  if (communs.length > 1 || unions.length < 2) return false;
  // Les enfants d'une même union restent frères et sœurs à part entière, même si l'autre parent est inconnu.
  const memeUnion = unions.some(
    ({ conjoint, enfants }) =>
      !conjoint && enfants.some(id => cotePersonne(id, b - 1)) && enfants.some(id => coteRacine(id, a - 1)),
  );
  return !memeUnion;
}

/** L'ascendant de la racine situé à ce rang, sur le chemin qui descend de l'ancêtre commun. */
function ascendantAuRang(rang, sang, arbre) {
  let id = sang.commun;
  for (let etage = sang.a; etage > rang; etage--) id = arbre.ascendance.get(id).enfant;
  return arbre.personnes.get(id);
}

// --- Termes de parenté

function decrireParente(personne, arbre) {
  if (personne === arbre.racine) return { titre: 'Le cœur de l’arbre', detail: '' };
  if (personne.sang) return decrireLienDuSang(personne, personne.sang, arbre);
  if (personne.support) return decrireAlliance(personne, arbre);
  return {
    titre: 'Lien de parenté à retrouver',
    detail: 'Aucune famille du fichier ne rattache cette personne à l’arbre.',
  };
}

function decrireLienDuSang(personne, sang, arbre) {
  const { a, b } = sang;
  if (b === 0) return decrireAscendant(personne, sang, arbre);
  if (a === 0) return decrireDescendant(personne, sang, arbre);
  if (a === 1 && b === 1) return { titre: majuscule(termeFratrie(personne, arbre.racine)), detail: '' };
  if (a === 1) return decrireNeveu(personne, sang, arbre);
  if (b === 1) return decrireOncle(personne, sang, arbre);
  return decrireCousin(personne, sang, arbre);
}

function decrireAscendant(personne, { a: rang }, { racine }) {
  if (rang > 5) {
    return {
      titre: `Ancêtre à la ${rang}ᵉ génération ${de(racine)}`,
      detail: `${accorder(personne, 'Grand-père', 'Grand-mère')} avec ${rang - 2} ${ARRIERE}`,
    };
  }
  let terme = accorder(personne, 'père', 'mère');
  if (rang > 1) terme = 'arrière-'.repeat(rang - 2) + accorder(personne, 'grand-père', 'grand-mère');
  return { titre: `${majuscule(terme)} ${de(racine)}`, detail: '' };
}

function decrireDescendant(personne, { b: rang }, { racine }) {
  let terme = `${accorder(personne, 'Descendant', 'Descendante')} à la ${rang}ᵉ génération`;
  if (rang === 1) terme = accorder(personne, 'Fils', 'Fille');
  if (rang === 2) terme = accorder(personne, 'Petit-fils', 'Petite-fille');
  return { titre: `${terme} ${de(racine)}`, detail: '' };
}

/** « frère de … », ou « demi-frère de … » s'ils n'ont pas les deux mêmes parents. */
function termeFratrie(personne, autre) {
  const memesParents = personne.pere === autre.pere && personne.mere === autre.mere;
  return `${memesParents ? '' : 'demi-'}${accorder(personne, 'frère', 'sœur')} ${deQui(autre)}`;
}

function decrireNeveu(personne, { b, demi }, { racine }) {
  const arrieres = b - 3;
  const details = [];
  let terme = accorder(personne, 'petit-neveu', 'petite-nièce');
  if (b === 2) terme = accorder(personne, 'neveu', 'nièce');
  else if (arrieres <= 2) terme = 'arrière-'.repeat(arrieres) + terme;
  else details.push(`avec ${arrieres} ${ARRIERE}`);
  if (demi) details.push('par demi-sang');
  return { titre: `${majuscule(terme)} ${de(racine)}`, detail: majuscule(details.join(', ')) };
}

function decrireOncle(personne, sang, arbre) {
  const rang = sang.a;
  const frere = ascendantAuRang(rang - 1, sang, arbre);
  const fratrie = majuscule(termeFratrie(personne, frere));
  const grandOncle = accorder(personne, 'grand-oncle', 'grand-tante');
  // Au-delà de deux « arrière », le lien de fratrie est plus parlant.
  if (rang > 5) {
    return {
      titre: fratrie,
      detail: `${majuscule(grandOncle)} ${de(arbre.racine)}, avec ${rang - 3} ${ARRIERE}`,
    };
  }
  const terme = rang === 2 ? accorder(personne, 'oncle', 'tante') : 'arrière-'.repeat(rang - 3) + grandOncle;
  return { titre: `${majuscule(terme)} ${de(arbre.racine)}`, detail: fratrie };
}

function decrireCousin(personne, sang, arbre) {
  const { a, b, demi } = sang;
  const cousin = accorder(personne, 'Cousin', 'Cousine');
  const degre = `${a + b}ᵉ degré`; // degré civil : une génération montée ou descendue par degré
  if (a < b) return { titre: `${cousin} ${de(arbre.racine)}`, detail: `Au ${degre}` };

  let terme = `${cousin} au ${2 * b}ᵉ degré`;
  if (b === 2) terme = accorder(personne, 'Cousin germain', 'Cousine germaine');
  if (b === 3) terme = accorder(personne, 'Cousin issu de germain', 'Cousine issue de germain');
  // De la même génération que la racine, ou que l'un de ses ascendants.
  const contemporain = ascendantAuRang(a - b, sang, arbre);
  const titre = `${terme} ${deQui(contemporain)}`;

  if (a === b && b > 3) return { titre, detail: demi ? 'Par demi-sang' : '' }; // le titre dit déjà le degré
  const parent = accorder(personne, 'Parent', 'Parente');
  return { titre, detail: `${parent} ${de(arbre.racine)} au ${degre}${demi ? ', par demi-sang' : ''}` };
}

function decrireAlliance(personne, arbre) {
  const { personnes, familles } = arbre;
  const proche = personnes.get(personne.support);
  if (personne.lien === 'conjoint') {
    return { titre: `${termeConjoint(personne, proche, familles)} ${deQui(proche)}`, detail: 'Par alliance' };
  }
  // La famille d'un conjoint : son lien avec ce conjoint, puis le couple qui la relie à l'arbre.
  const allie = remonterAuConjoint(personne, personnes);
  if (!allie) return { titre: `${termeSimple(personne)} ${deQui(proche)}`, detail: 'Par alliance' };
  const parent = personnes.get(allie.support);
  const autour = { personnes, familles, racine: allie, ascendance: remonter(allie, personnes) };
  const sang = chercherSang(personne, autour);
  const titre = sang
    ? decrireLienDuSang(personne, sang, autour).titre
    : `${termeSimple(personne)} ${deQui(proche)}`;
  const couple = `${allie.nomComplet}, ${termeConjoint(allie, parent, familles).toLowerCase()} ${deQui(parent)}`;
  return { titre, detail: `Par alliance : ${couple}` };
}

const termeSimple = personne =>
  personne.lien === 'parent' ? accorder(personne, 'Père', 'Mère') : accorder(personne, 'Fils', 'Fille');

/** Le conjoint d'un parent par le sang par qui passe le chemin de cette personne vers la racine. */
function remonterAuConjoint(personne, personnes) {
  let etape = personne;
  while (etape && !(etape.lien === 'conjoint' && personnes.get(etape.support).sang)) {
    etape = personnes.get(etape.support);
  }
  return etape;
}

function termeConjoint(personne, conjoint, familles) {
  const union = personne.unions.find(autre => autre.conjoint === conjoint.id);
  const types = familles.get(union.famille).evenements.map(evenement => evenement.type);
  if (types.includes('divorce')) return accorder(personne, 'Ex-époux', 'Ex-épouse');
  if (types.includes('mariage')) return accorder(personne, 'Époux', 'Épouse');
  return accorder(personne, 'Conjoint', 'Conjointe');
}
