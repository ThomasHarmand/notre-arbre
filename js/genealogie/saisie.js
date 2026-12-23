// Comprend ce que la famille écrit en français (« vers 1840 », « Beaune (Côte-d'Or) ») et le traduit en GEDCOM.
import { lireDate } from './gedcom.js';
import { cle } from './lieux.js';

const MOIS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DEBUT_MOIS = ['janv', 'fev', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
const MOIS_REPUBLICAINS = {
  vendemiaire: 'VEND',
  brumaire: 'BRUM',
  frimaire: 'FRIM',
  nivose: 'NIVO',
  pluviose: 'PLUV',
  ventose: 'VENT',
  germinal: 'GERM',
  floreal: 'FLOR',
  prairial: 'PRAI',
  messidor: 'MESS',
  thermidor: 'THER',
  fructidor: 'FRUC',
  complementaire: 'COMP',
};
const ANS_REPUBLICAINS = [
  '',
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x',
  'xi',
  'xii',
  'xiii',
  'xiv',
];
const APPROCHES = [
  [/^(?:vers|environ|env\.?|circa|ca\.?|~)\s*(.+)$/, 'ABT'],
  [/^avant (?:le |l'an )?(.+)$/, 'BEF'],
  [/^apres (?:le |l'an )?(.+)$/, 'AFT'],
];

/** Texte d'une seule ligne, sans caractère invisible, de longueur limitée. */
export function nettoyer(texte, longueur = 200) {
  if (typeof texte !== 'string') return '';
  return texte
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, longueur);
}

const sansAccents = texte =>
  texte
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// --- Dates

/** « 14 juillet 1789 », « vers 1840 », « entre 1700 et 1710 », « 18 brumaire an VIII » → { gedcom, texte } ou null. */
export function comprendreDate(saisie) {
  const texte = sansAccents(nettoyer(saisie, 80)).replace(/[’`]/g, "'").replace(/ᵉʳ/g, 'er');
  const gedcom = traduireDate(texte);
  const lue = gedcom && lireDate(gedcom);
  return lue?.annee != null ? { gedcom, texte: lue.texte } : null;
}

function traduireDate(texte) {
  const intervalle =
    /^entre (?:le )?(.+) et (?:le )?(.+)$/.exec(texte) ?? /^(\d{4}) ?(?:-|ou) ?(\d{4})$/.exec(texte);
  if (intervalle) {
    const debut = traduireJour(intervalle[1]);
    const fin = traduireJour(intervalle[2]);
    return debut && fin ? `BET ${debut} AND ${fin}` : null;
  }
  const decennie = /^(?:les )?annees (\d{3})0$/.exec(texte);
  if (decennie) return `BET ${decennie[1]}0 AND ${decennie[1]}9`;
  for (const [forme, tag] of APPROCHES) {
    const approche = forme.exec(texte);
    if (!approche) continue;
    const jour = traduireJour(approche[1]);
    return jour && `${tag} ${jour}`;
  }
  return traduireJour(texte);
}

/** Une date simple, précise ou réduite au mois ou à l'année. */
function traduireJour(brut) {
  const texte = brut
    .replace(/^(?:le|en|du)\s+/, '')
    .replace(/\b(?:1er|premier)\b/, '1')
    .trim();
  const republicaine = /^(?:(\d{1,2})\s+)?([a-z]+)\s+(?:de\s+)?(?:l')?an\s+([ivx]+|\d{1,2})$/.exec(texte);
  if (republicaine) return traduireRepublicaine(republicaine);

  let [jour, mois, annee] = [0, 0, 0];
  let lu;
  if ((lu = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/.exec(texte)))
    [jour, mois, annee] = [+lu[1], +lu[2], +lu[3]];
  else if ((lu = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texte))) [annee, mois, jour] = [+lu[1], +lu[2], +lu[3]];
  else if ((lu = /^(\d{1,2})[/.-](\d{4})$/.exec(texte))) [mois, annee] = [+lu[1], +lu[2]];
  else if ((lu = /^(?:(\d{1,2})\s+)?([a-z]{3,})\.?\s+(\d{4})$/.exec(texte)))
    [jour, mois, annee] = [+(lu[1] ?? 0), numeroMois(lu[2]), +lu[3]];
  else if ((lu = /^(\d{4})$/.exec(texte))) annee = +lu[1];
  else return null;

  const attendMois = !/^\d{4}$/.test(texte);
  if (attendMois && !(mois >= 1 && mois <= 12)) return null;
  if (!dateExiste(jour, mois, annee)) return null;
  return [jour || '', mois ? MOIS[mois - 1] : '', annee].filter(Boolean).join(' ');
}

function numeroMois(nom) {
  const abrege = nom.length === 3 && nom !== 'jui'; // « jui » : juin ou juillet ?
  return DEBUT_MOIS.findIndex(m => nom.startsWith(m) || (abrege && m.startsWith(nom))) + 1;
}

/** Refuse le 31 février, les années avant 1000 et l'avenir. */
function dateExiste(jour, mois, annee) {
  if (annee < 1000) return false;
  const dernierJour = new Date(Date.UTC(annee, mois || 12, 0)).getUTCDate();
  if (jour > dernierJour) return false;
  return Date.UTC(annee, (mois || 1) - 1, jour || 1) <= Date.now();
}

function traduireRepublicaine([, jour, mois, an]) {
  const code = MOIS_REPUBLICAINS[mois];
  const annee = /^\d/.test(an) ? +an : ANS_REPUBLICAINS.indexOf(an);
  const dernierJour = code === 'COMP' ? 6 : 30;
  if (!code || annee < 1 || annee > 14 || (jour && (+jour < 1 || +jour > dernierJour))) return null;
  return `@#DFRENCH R@ ${jour ? +jour + ' ' : ''}${code} ${annee}`;
}

// --- Lieux

/** « Beaune (Côte-d'Or) », « Beaune », « Turin, Italie » → { gedcom, texte, situe } ou null. */
export function comprendreLieu(saisie, atlas) {
  const propre = nettoyer(saisie, 160);
  if (!propre) return null;
  const parentheses = /^(.+?)\s*\(([^)]+)\)$/.exec(propre);
  const morceaux = parentheses
    ? [parentheses[1], parentheses[2]]
    : propre
        .split(',')
        .map(m => m.trim())
        .filter(Boolean);
  const gedcom = morceaux.length > 3 ? propre : ecrireLieu(morceaux, atlas);
  const lieu = atlas.resoudre({ brut: gedcom, lat: null, lon: null });
  return { gedcom, texte: lieu?.court ?? propre, situe: !!lieu?.situe };
}

/** Met le lieu sous la forme « arrondissement, ville, département, pays ». */
function ecrireLieu([premier, deuxieme = '', troisieme = ''], atlas) {
  const quartier = /^(paris|lyon|marseille) (\d{1,2})(?: ?(?:e|er|eme))?(?: arr.*)?$/.exec(cle(premier));
  const ville = quartier ? quartier[1][0].toUpperCase() + quartier[1].slice(1) : premier;
  const sous = quartier ? `${+quartier[2]}${+quartier[2] === 1 ? 'er' : 'ème'}` : '';
  const { departement, pays } = atlas.chercherCode(deuxieme);
  if (troisieme) return `${sous}, ${ville}, ${atlas.nomDe(departement) || deuxieme}, ${troisieme}`;
  if (departement) return `${sous}, ${ville}, ${atlas.nomDe(departement)}, France`;
  if (deuxieme) return `${sous}, ${ville}, , ${atlas.nomDe(pays) || deuxieme}`;
  const [commune] = atlas.nommees(ville);
  if (!commune) return premier;
  const region = atlas.nomDe(commune.dep);
  return atlas.chercherCode(commune.dep).pays
    ? `, ${commune.nom}, , ${region}`
    : `${sous}, ${commune.nom}, ${region}, France`;
}

/** Villes dont le nom commence par ce qui est tapé, les plus peuplées d'abord : « Beaune (Côte-d'Or) ». */
export function suggererLieux(saisie, atlas, nombre = 8) {
  const debut = cle(saisie.replace(/[(,].*$/, ''));
  if (debut.length < 2) return [];
  const exactes = atlas.nommees(debut);
  const autres = atlas.toutes.filter(c => (c.cle ??= cle(c.nom)).startsWith(debut) && !exactes.includes(c));
  autres.sort((a, b) => b.pop - a.pop);
  return [...exactes, ...autres].slice(0, nombre).map(c => `${c.nom} (${atlas.nomDe(c.dep)})`);
}
