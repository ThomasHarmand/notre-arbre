// Lecture d'un fichier GEDCOM (5.5.1 ou 7) : octets → texte → personnes et familles.
// Fonctionne dans le navigateur comme dans Node.

// --- Encodages

// Caractères 128 à 255 des anciens fichiers DOS (page de code 850).
const CARACTERES_DOS =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐' +
  '└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';

// ANSEL, l'ancien encodage des généalogistes : accents, à combiner avec la lettre qui suit…
const ACCENTS_ANSEL = {
  0xe0: '\u0309',
  0xe1: '\u0300',
  0xe2: '\u0301',
  0xe3: '\u0302',
  0xe4: '\u0303',
  0xe5: '\u0304',
  0xe6: '\u0306',
  0xe7: '\u0307',
  0xe8: '\u0308',
  0xe9: '\u030c',
  0xea: '\u030a',
  0xf0: '\u0327',
};
// … et lettres spéciales.
const LETTRES_ANSEL = {
  0xa1: 'Ł',
  0xa2: 'Ø',
  0xa3: 'Đ',
  0xa5: 'Æ',
  0xa6: 'Œ',
  0xb1: 'ł',
  0xb2: 'ø',
  0xb3: 'đ',
  0xb5: 'æ',
  0xb6: 'œ',
  0xc0: '°',
  0xcf: 'ß',
};
const ILLISIBLE = '\ufffd';

/** Décode les octets d'un .ged : UTF-8, UTF-16, ANSI, ANSEL, DOS ou Macintosh. */
export function decoderOctets(tampon) {
  const octets = new Uint8Array(tampon);
  const utf16 = detecterUtf16(octets);
  if (utf16) return new TextDecoder(utf16).decode(octets);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(octets);
  } catch {
    return decoderSelonEntete(octets);
  }
}

function detecterUtf16(octets) {
  if (octets[0] === 0xff && octets[1] === 0xfe) return 'utf-16le';
  if (octets[0] === 0xfe && octets[1] === 0xff) return 'utf-16be';
  // Sans marque de début : le « 0 » de « 0 HEAD » est suivi d'un octet nul.
  if (octets[0] && octets[1] === 0) return 'utf-16le';
  return null;
}

/** Le fichier n'est pas en UTF-8 : la ligne « 1 CHAR … » de l'en-tête dit comment le lire. */
function decoderSelonEntete(octets) {
  const debut = new TextDecoder('windows-1252').decode(octets.subarray(0, 4000));
  const encodage = /^\s*1 CHAR\s+(\S+)/m.exec(debut)?.[1].toUpperCase() ?? '';
  if (encodage === 'ANSEL') return decoderAnsel(octets);
  if (/^(IBM|OEM|DOS|CP437|CP850)/.test(encodage)) return decoderDos(octets);
  return new TextDecoder(encodage.startsWith('MAC') ? 'macintosh' : 'windows-1252').decode(octets);
}

function decoderDos(octets) {
  let texte = '';
  for (const octet of octets) {
    texte += octet < 128 ? String.fromCharCode(octet) : CARACTERES_DOS[octet - 128];
  }
  return texte;
}

/** En ANSEL l'accent précède la lettre, en Unicode il la suit : on le garde en attente. */
function decoderAnsel(octets) {
  let texte = '';
  let accents = '';
  for (const octet of octets) {
    if (ACCENTS_ANSEL[octet]) {
      accents = ACCENTS_ANSEL[octet] + accents;
      continue;
    }
    const lettre = octet < 128 ? String.fromCharCode(octet) : (LETTRES_ANSEL[octet] ?? ILLISIBLE);
    texte += lettre + accents;
    accents = '';
  }
  return texte.normalize('NFC');
}

// --- Lignes

const NIVEAU_MAX = 99; // la norme n'en permet pas plus
const DATE_MAX = 120; // en lettres : un texte plus long n'est pas une date

/**
 * Range les lignes « niveau @id@ TAG valeur » en un arbre de nœuds { tag, val, id, enfants }.
 * Les lignes illisibles sont ignorées, mais comptées.
 */
export function lireLignes(texte) {
  const racine = { tag: 'RACINE', val: '', id: null, enfants: [] };
  const pile = [{ niveau: -1, noeud: racine }];
  let illisibles = 0;
  for (const ligne of texte.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    if (!ligne.trim()) continue;
    const morceaux = /^\s*(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?: (.*))?$/.exec(ligne);
    if (!morceaux || Number(morceaux[1]) > NIVEAU_MAX) {
      illisibles++;
      continue;
    }
    const niveau = Number(morceaux[1]);
    const id = morceaux[2] ?? null;
    const tag = morceaux[3].toUpperCase();
    const val = morceaux[4] ?? '';

    while (pile.at(-1).niveau >= niveau) pile.pop();
    const parent = pile.at(-1).noeud;
    if (tag === 'CONC') {
      parent.val += val; // la ligne précédente continue
    } else if (tag === 'CONT') {
      parent.val += '\n' + val; // même texte, à la ligne
    } else {
      const noeud = { tag, val, id, enfants: [] };
      parent.enfants.push(noeud);
      pile.push({ niveau, noeud });
    }
  }
  return { racine, illisibles };
}

/** Les sous-lignes d'un nœud qui portent ce tag. */
function sousLignes(noeud, tag) {
  return noeud.enfants.filter(ligne => ligne.tag === tag);
}

/** Texte trouvé en suivant un chemin de tags, ou '' : valeur(lieu, 'MAP', 'LATI'). */
function valeur(noeud, ...chemin) {
  for (const tag of chemin) {
    noeud = noeud?.enfants.find(ligne => ligne.tag === tag);
  }
  return noeud?.val.trim() ?? '';
}

// --- Dates

// Le rang dans la liste donne le numéro du mois (la case 0 est vide).
const MOIS = ['', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const NOMS_MOIS = [
  '',
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

// Calendrier républicain : les mois, puis le jour de septembre où commencent les ans I à XIV.
const MOIS_REPUBLICAINS = [
  'VEND',
  'BRUM',
  'FRIM',
  'NIVO',
  'PLUV',
  'VENT',
  'GERM',
  'FLOR',
  'PRAI',
  'MESS',
  'THER',
  'FRUC',
  'COMP',
];
const DEBUTS_REPUBLICAINS = [22, 22, 22, 23, 22, 22, 22, 23, 23, 23, 23, 24, 23, 23];

// Mots placés devant une date approchée, selon qu'elle donne le jour ou non (sinon « vers »).
const AVANT_JOUR = { BEF: 'avant le ', AFT: 'après le ', FROM: 'à partir du ', TO: 'jusqu’au ' };
const AVANT_MOIS = { BEF: 'avant ', AFT: 'après ', TO: 'jusqu’en ' };

/**
 * « 14 JUL 1789 », « ABT 1840 », « BET 1700 AND 1710 »…
 * → { annee, mois, jour, texte, approx, tri, brut }, ou null si la date est vide.
 * Une date incomprise garde son texte, avec annee et tri à null.
 */
export function lireDate(brut) {
  const source = (brut || '').replace(/\s+/g, ' ').trim().slice(0, DATE_MAX);
  if (!source) return null;
  return (
    lireIntervalle(source) ??
    lireDateApprochee(source) ??
    lireDateExacte(source) ?? {
      annee: null,
      texte: source.replace(/^\(|\)$/g, ''),
      approx: true,
      tri: null,
      brut: source,
    }
  );
}

function lireIntervalle(source) {
  const morceaux = /^(?:BET|FROM)\s+(.+?)\s+(?:AND|TO)\s+(.+)$/i.exec(source);
  if (!morceaux) return null;
  const debut = lireJour(morceaux[1]);
  const fin = lireJour(morceaux[2]);
  if (!debut || !fin) return null;
  const borne = date => (date.jour ? 'le ' : '') + ecrireJour(date);
  return composerDate(debut, `entre ${borne(debut)} et ${borne(fin)}`, true, source);
}

function lireDateApprochee(source) {
  const morceaux = /^(ABT|EST|CAL|BEF|AFT|INT|FROM|TO)\.?\s+(.+?)(?:\s*\(.*\))?$/i.exec(source);
  if (!morceaux) return null;
  const mot = morceaux[1].toUpperCase();
  const date = lireJour(morceaux[2]);
  if (!date) return null;
  const ecrite = ecrireJour(date);
  let texte;
  if (date.jour) texte = (AVANT_JOUR[mot] ?? 'vers le ') + ecrite;
  else if (mot === 'FROM') texte = `à partir ${avecDe(ecrite)}`;
  else texte = (AVANT_MOIS[mot] ?? 'vers ') + ecrite;
  return composerDate(date, texte, true, source);
}

function lireDateExacte(source) {
  const date = lireJour(source);
  return date && composerDate(date, ecrireJour(date), false, source);
}

/** « tri » est l'année avec décimales : il sert à ranger les événements dans l'ordre. */
function composerDate({ annee, mois, jour }, texte, approx, brut) {
  const tri = annee + (mois ? (mois - 1) / 12 : 0) + (jour ? jour / 372 : 0);
  return { annee, mois, jour, texte, approx, tri, brut };
}

/** Une date simple → { annee, mois, jour } avec 0 pour ce qui manque, ou null. */
function lireJour(texte) {
  const source = texte.trim();
  if (/^@#DFRENCH R@/i.test(source)) return lireJourRepublicain(source);
  const forme = /^(?:@#[^@]+@\s*)?(?:(\d{1,2})\s+)?(?:([A-Z]{3})\s+)?(\d{3,4})(?:\/\d{2})?(\s*B\.?C\.?)?$/i;
  const morceaux = forme.exec(source);
  if (!morceaux) return null;
  const [, jour, nomMois = '', annee, avantJesusChrist] = morceaux;
  const mois = MOIS.indexOf(nomMois.toUpperCase());
  if (mois < 0 || (jour && !mois)) return null;
  return {
    annee: avantJesusChrist ? -Number(annee) : Number(annee),
    mois,
    jour: Number(jour ?? 0),
  };
}

/** « @#DFRENCH R@ 18 BRUM 8 » → la date de notre calendrier (ici le 9 novembre 1799). */
function lireJourRepublicain(source) {
  const morceaux = /^@#DFRENCH R@\s*(?:(\d{1,2})\s+)?([A-Z]{4})\s+(\d{1,2})$/i.exec(source);
  if (!morceaux) return null;
  const [, jour, nomMois, texteAn] = morceaux;
  const an = Number(texteAn);
  const mois = MOIS_REPUBLICAINS.indexOf(nomMois.toUpperCase());
  const premierJour = DEBUTS_REPUBLICAINS[an - 1];
  if (!premierJour || mois < 0) return null;
  // Tous les mois républicains ont 30 jours ; Date fait passer seul au mois ou à l'année d'après.
  const joursEcoules = mois * 30 + (jour ? Number(jour) - 1 : 0);
  const date = new Date(Date.UTC(1791 + an, 8, premierJour + joursEcoules));
  return {
    annee: date.getUTCFullYear(),
    mois: date.getUTCMonth() + 1,
    jour: jour ? date.getUTCDate() : 0,
  };
}

/** { annee: 1789, mois: 7, jour: 14 } → « 14 juillet 1789 ». */
function ecrireJour({ annee, mois, jour }) {
  const morceaux = [];
  if (jour) morceaux.push(jour === 1 ? '1ᵉʳ' : jour);
  if (mois) morceaux.push(NOMS_MOIS[mois]);
  morceaux.push(annee);
  return morceaux.join(' ');
}

/** Ajoute « de » ou « d’ » : « d’Anne », « d’août 1890 », « de Yann », « de 1890 ». */
export function avecDe(texte) {
  const sansAccent = texte.normalize('NFD');
  // Devant une voyelle, le y se prononce comme une consonne : « d’Yves », mais « de Yann ».
  const elision = /^(?:[aeiouhœæ]|y(?![aeiou]))/i.test(sansAccent);
  return (elision ? 'd’' : 'de ') + texte;
}

// --- Personnes et familles

// Types écrits en toutes lettres par certains logiciels, dans une ligne « EVEN ».
const TYPES_ECRITS = {
  MARRIAGE: 'mariage',
  MARIAGE: 'mariage',
  DIVORCE: 'divorce',
  BIRTH: 'naissance',
  NAISSANCE: 'naissance',
  DEATH: 'deces',
  DÉCÈS: 'deces',
};
const EVENEMENTS_PERSONNELS = {
  BAPM: 'baptême',
  CHR: 'baptême',
  BURI: 'inhumation',
  RESI: 'résidence',
  EMIG: 'émigration',
  IMMI: 'immigration',
  NATU: 'naturalisation',
  CENS: 'recensement',
  GRAD: 'diplôme',
  RETI: 'retraite',
};
// Précisions qui n'apprennent rien : elles répètent le nom de l'événement.
const PRECISION_BANALE =
  /^(birth|naissance|death|d[ée]c[èe]s|marriage|mariage|married|divorce|unknown|inconnue?)$/i;

/** Texte GEDCOM → { personnes, familles, sources, illisibles, logiciel, date }. */
export function analyserGedcom(texte) {
  const { racine, illisibles } = lireLignes(texte);
  const personnes = new Map();
  const familles = new Map();
  const sources = new Map();
  for (const noeud of racine.enfants) {
    if (!noeud.id) continue;
    if (noeud.tag === 'INDI') personnes.set(noeud.id, lirePersonne(noeud));
    if (noeud.tag === 'FAM') familles.set(noeud.id, lireFamille(noeud));
    if (noeud.tag === 'SOUR') sources.set(noeud.id, valeur(noeud, 'TITL'));
  }
  const entete = racine.enfants.find(noeud => noeud.tag === 'HEAD');
  return {
    personnes,
    familles,
    sources,
    illisibles,
    logiciel: valeur(entete, 'SOUR'),
    date: lireDate(valeur(entete, 'DATE')),
  };
}

function lireFamille(noeud) {
  const evenements = [];
  for (const ligne of noeud.enfants) {
    let type = null;
    if (ligne.tag === 'MARR') type = 'mariage';
    if (ligne.tag === 'DIV') type = 'divorce';
    if (ligne.tag === 'EVEN') type = TYPES_ECRITS[valeur(ligne, 'TYPE').toUpperCase()];
    if (type) evenements.push(lireEvenement(ligne, type));
  }
  return {
    id: noeud.id,
    mari: valeur(noeud, 'HUSB') || null,
    femme: valeur(noeud, 'WIFE') || null,
    enfants: sousLignes(noeud, 'CHIL').map(ligne => ligne.val.trim()),
    evenements,
  };
}

function lirePersonne(noeud) {
  const personne = {
    id: noeud.id,
    ...lireNom(noeud.enfants.find(ligne => ligne.tag === 'NAME')),
    sexe: lireSexe(noeud),
    naissance: null,
    deces: null,
    evenements: [],
    metiers: [],
    notes: sousLignes(noeud, 'NOTE')
      .map(ligne => ligne.val)
      .filter(note => note && !note.startsWith('@')),
    famillesParents: sousLignes(noeud, 'FAMC').map(ligne => ligne.val.trim()),
    famillesUnions: sousLignes(noeud, 'FAMS').map(ligne => ligne.val.trim()),
    sources: sousLignes(noeud, 'SOUR').map(ligne => ligne.val),
  };
  for (const ligne of noeud.enfants) ajouterLigneDeVie(personne, ligne);
  return personne;
}

/** « Marie, Louise /DURAND/ » et ses sous-lignes → prénoms, nom, prénom usuel, surnom. */
function lireNom(noeud) {
  if (!noeud) return { prenoms: [], nom: '', usuel: '', surnom: '', nomEpouse: false };
  const [, avantBarre, entreBarres = ''] = /^([^/]*)(?:\/([^/]*)\/)?/.exec(noeud.val);
  const prenoms = (valeur(noeud, 'GIVN') || avantBarre)
    .split(',')
    .map(prenom => prenom.trim())
    .filter(Boolean);
  const nomDetaille = [valeur(noeud, 'SPFX'), valeur(noeud, 'SURN')].filter(Boolean).join(' ');
  return {
    prenoms,
    nom: nomDetaille || entreBarres.trim(),
    usuel: valeur(noeud, '_RUFNAME') || prenoms[0] || '',
    surnom: valeur(noeud, 'NICK'),
    nomEpouse: valeur(noeud, 'TYPE').toLowerCase() === 'married',
  };
}

/** 'M', 'F', ou 'X' quand le fichier ne le dit pas. */
function lireSexe(noeud) {
  const sexe = valeur(noeud, 'SEX').toUpperCase();
  return sexe === 'M' || sexe === 'F' ? sexe : 'X';
}

/** Range une ligne du fichier dans la vie de la personne : naissance, décès, métier ou autre événement. */
function ajouterLigneDeVie(personne, ligne) {
  if (ligne.tag === 'BIRT') {
    personne.naissance ??= lireEvenement(ligne, 'naissance');
  } else if (ligne.tag === 'DEAT') {
    personne.deces ??= lireEvenement(ligne, 'deces');
  } else if (ligne.tag === 'OCCU') {
    if (ligne.val.trim()) personne.metiers.push(ligne.val.trim());
  } else {
    const type = typeEvenementPersonnel(ligne);
    if (type) personne.evenements.push(lireEvenement(ligne, type));
  }
}

function typeEvenementPersonnel(ligne) {
  if (ligne.tag === 'EVEN') {
    const type = valeur(ligne, 'TYPE');
    return TYPES_ECRITS[type.toUpperCase()] ?? type.toLowerCase();
  }
  // Gramps range parfois la date d'un mariage dans « nombre de mariages ».
  if (ligne.tag === 'NMR') return valeur(ligne, 'DATE') ? 'mariage' : null;
  return EVENEMENTS_PERSONNELS[ligne.tag];
}

function lireEvenement(noeud, type) {
  return {
    type,
    precision: lirePrecision(noeud),
    date: lireDate(valeur(noeud, 'DATE')),
    lieu: lireLieu(noeud),
    sources: sousLignes(noeud, 'SOUR').map(ligne => ligne.val),
    age: valeur(noeud, 'AGE'),
  };
}

/** Détail noté à côté de l'événement, par exemple la date républicaine d'origine. */
function lirePrecision(noeud) {
  if (noeud.tag === 'EVEN') return ''; // là, TYPE donne la nature de l'événement
  const precision = valeur(noeud, 'TYPE');
  return PRECISION_BANALE.test(precision) ? '' : precision.replace(/^naissance\s+/i, '');
}

/** → { brut, lat, lon } avec des coordonnées à null si le fichier n'en donne pas, ou null sans lieu. */
function lireLieu(evenement) {
  const lieu = evenement.enfants.find(ligne => ligne.tag === 'PLAC');
  if (!lieu || !lieu.val.replace(/[,\s]/g, '')) return null;
  return {
    brut: lieu.val.trim(),
    lat: lireCoordonnee(valeur(lieu, 'MAP', 'LATI'), 'S'),
    lon: lireCoordonnee(valeur(lieu, 'MAP', 'LONG'), 'W'),
  };
}

/** « N10.50 » ou « W20.25 » → degrés, négatifs du côté indiqué (sud ou ouest). */
function lireCoordonnee(texte, coteNegatif) {
  const degres = parseFloat(texte.replace(/^[NSEW]/i, ''));
  if (!Number.isFinite(degres)) return null;
  return texte[0].toUpperCase() === coteNegatif ? -Math.abs(degres) : degres;
}

/** Année d'un événement, ou null s'il est absent ou sans date lisible. */
export function anneeDe(evenement) {
  return evenement?.date?.annee ?? null;
}
