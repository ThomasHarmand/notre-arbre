// Lieux : retrouve chaque lieu du GEDCOM dans les répertoires locaux (communes de France, villes d'Europe)
// et le place sur la carte. Rien n'est envoyé sur internet.

// Au-delà de ces distances, les coordonnées du fichier sont jugées fausses.
const ECART_MAX_COMMUNE = 25; // km entre le point du fichier et la commune
const ECART_MAX_DEPARTEMENT = 130; // km entre le point du fichier et le centre du département

// Centre de chaque arrondissement [latitude, longitude], dans l'ordre des numéros.
const ARRONDISSEMENTS = {
  paris: [
    [48.8625, 2.3363],
    [48.8683, 2.3428],
    [48.8629, 2.3601],
    [48.8543, 2.3576],
    [48.8444, 2.3507],
    [48.8491, 2.3329],
    [48.8562, 2.3122],
    [48.8727, 2.3125],
    [48.8772, 2.3375],
    [48.8761, 2.3607],
    [48.8591, 2.3801],
    [48.8402, 2.388],
    [48.8283, 2.3623],
    [48.8292, 2.3266],
    [48.8401, 2.2928],
    [48.8604, 2.262],
    [48.8873, 2.3067],
    [48.8926, 2.3487],
    [48.8871, 2.3848],
    [48.8634, 2.4012],
  ],
  lyon: [
    [45.7697, 4.8292],
    [45.7495, 4.8262],
    [45.7536, 4.8694],
    [45.7784, 4.8237],
    [45.756, 4.8021],
    [45.7726, 4.852],
    [45.7339, 4.8375],
    [45.7343, 4.8693],
    [45.7817, 4.8081],
  ],
};

// Autres façons d'écrire un pays, dans les fichiers venus d'ailleurs → son code dans villes.txt.
const PAYS_AUTREMENT = {
  italia: 'IT',
  italy: 'IT',
  sverige: 'SE',
  sweden: 'SE',
  espana: 'ES',
  spain: 'ES',
  deutschland: 'DE',
  germany: 'DE',
  belgium: 'BE',
  switzerland: 'CH',
  schweiz: 'CH',
  angleterre: 'GB',
  england: 'GB',
  ecosse: 'GB',
  'pays bas': 'NL',
};

// Pays hors de villes.txt, souvent écrits en capitales sans accent.
const PAYS_A_ACCENT = { senegal: 'Sénégal', algerie: 'Algérie', bresil: 'Brésil', vietnam: 'Viêt Nam' };

// --- Projection

const CENTRE = { lon: 10, lat: 52, x: 4_321_000, y: 3_210_000 };
const EXCENTRICITE = 0.0818191910428158;
const ELLIPSOIDE = preparerEllipsoide(6_378_137);

/**
 * Longitude, latitude (degrés) → mètres, dans la projection officielle de l'Europe (Lambert azimutal équivalent,
 * EPSG:3035). Toutes les cartes du site sont faites avec elle : elles se superposent exactement.
 */
export function projeter(lon, lat) {
  const { q, rayon, b0, d } = ELLIPSOIDE;
  const b = Math.asin(surfaceAuthalique(Math.sin((lat * Math.PI) / 180)) / q);
  const ecart = ((lon - CENTRE.lon) * Math.PI) / 180;
  const cosinus = Math.sin(b0) * Math.sin(b) + Math.cos(b0) * Math.cos(b) * Math.cos(ecart);
  const echelle = rayon * Math.sqrt(2 / (1 + cosinus));
  return [
    CENTRE.x + echelle * d * Math.cos(b) * Math.sin(ecart),
    CENTRE.y + (echelle / d) * (Math.cos(b0) * Math.sin(b) - Math.sin(b0) * Math.cos(b) * Math.cos(ecart)),
  ];
}

function surfaceAuthalique(sinus) {
  const e = EXCENTRICITE;
  return (1 - e * e) * (sinus / (1 - (e * sinus) ** 2) + Math.atanh(e * sinus) / e);
}

function preparerEllipsoide(demiGrandAxe) {
  const sinus = Math.sin((CENTRE.lat * Math.PI) / 180);
  const q = surfaceAuthalique(1);
  const rayon = demiGrandAxe * Math.sqrt(q / 2);
  const b0 = Math.asin(surfaceAuthalique(sinus) / q);
  const parallele = Math.sqrt(1 - sinus ** 2) / Math.sqrt(1 - (EXCENTRICITE * sinus) ** 2);
  return { q, rayon, b0, d: (demiGrandAxe * parallele) / (rayon * Math.cos(b0)) };
}

// --- Outils

/** Forme simplifiée pour comparer deux noms : « St-Étienne » → « saint etienne ». */
export function cle(nom) {
  return (nom || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/\bste?\b/g, abrege => (abrege === 'st' ? 'saint' : 'sainte'))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Distance entre deux points [latitude, longitude], juste à l'échelle d'un pays. */
export function distanceKm(a, b) {
  const radian = Math.PI / 180;
  const x = (b[1] - a[1]) * radian * Math.cos(((a[0] + b[0]) / 2) * radian);
  const y = (b[0] - a[0]) * radian;
  return 6371 * Math.hypot(x, y);
}

/** « CÔTE D'OR » → « Côte D'Or ». Un nom déjà en minuscules reste tel quel. */
function adoucirCapitales(nom) {
  if (nom !== nom.toUpperCase()) return nom;
  return nom.toLowerCase().replace(/(?:^|[\s'’-])\p{L}/gu, initiale => initiale.toUpperCase());
}

/** Les départements ont un numéro (21, 2A), les pays deux lettres (IT). */
const estDepartement = code => /^\d/.test(code);

// --- Répertoires

/**
 * Lit communes.txt et villes.txt, faits de la même façon. Première ligne : « code=nom;… », les départements ou les
 * pays. Puis une commune par ligne : « nom|code|lat|lon|habitants|autres noms ».
 * lieux.txt, le résumé pour le site en ligne, ajoute le centre des départements (« 69=Rhône=45.8,4.6 ») et les lieux
 * que l'on sait introuvables (« ?lieu »).
 */
function lireRepertoires(...textes) {
  const repertoire = {
    noms: new Map(),
    toutes: [],
    parCle: new Map(),
    centres: new Map(),
    citees: new Set(), // communes dont la famille a besoin
    perdus: new Set(), // lieux sans position
    perdusConnus: new Set(),
  };
  for (const texte of textes) {
    const [entete, ...lignes] = texte.split(/\r?\n/);
    for (const paire of entete.split(';')) {
      const [code, nom, centre] = paire.split('=');
      if (nom) repertoire.noms.set(code, nom);
      if (centre) repertoire.centres.set(code, centre.split(',').map(Number));
    }
    for (const ligne of lignes) rangerCommune(ligne, repertoire);
  }
  repertoire.codes = new Map([...repertoire.noms].map(([code, nom]) => [cle(nom), code]));
  if (!repertoire.centres.size) repertoire.centres = centresDesDepartements(repertoire.toutes);
  return repertoire;
}

function rangerCommune(ligne, { toutes, parCle, perdusConnus }) {
  if (ligne.startsWith('?')) perdusConnus.add(ligne.slice(1));
  const [nom, dep, lat, lon, habitants, autres] = ligne.split('|');
  if (!lon) return;
  const commune = { nom, dep, lat: Number(lat), lon: Number(lon), pop: Number(habitants), ligne };
  toutes.push(commune);
  for (const nomPossible of autres ? [nom, ...autres.split(';')] : [nom]) {
    const cleNom = cle(nomPossible);
    if (!parCle.has(cleNom)) parCle.set(cleNom, []);
    parCle.get(cleNom).push(commune);
  }
}

/** Le contraire de lireRepertoires, réduit à ce que la famille utilise : quelques Ko au lieu de 3 Mo. */
function resumer({ noms, centres, citees, perdus }) {
  const entete = [...noms].map(([code, nom]) => {
    const centre = centres.get(code);
    return centre ? `${code}=${nom}=${centre.join(',')}` : `${code}=${nom}`;
  });
  return [entete.join(';'), ...[...citees].map(c => c.ligne), ...[...perdus].map(lieu => '?' + lieu)].join(
    '\n',
  );
}

/** Code du département → [latitude, longitude] moyennes de ses communes. */
function centresDesDepartements(communes) {
  const sommes = new Map();
  for (const { dep, lat, lon } of communes) {
    if (!estDepartement(dep)) continue;
    const somme = sommes.get(dep) ?? { lat: 0, lon: 0, nombre: 0 };
    somme.lat += lat;
    somme.lon += lon;
    somme.nombre++;
    sommes.set(dep, somme);
  }
  return new Map([...sommes].map(([dep, { lat, lon, nombre }]) => [dep, [lat / nombre, lon / nombre]]));
}

// --- Atlas

/**
 * Prépare l'atlas. `corrections` vient de corrections.json, partie « lieux ».
 * atlas.resoudre(lieu) rend la description complète d'un lieu du GEDCOM { brut, lat, lon }.
 */
export function creerAtlas(communes, villes = '', corrections = {}) {
  let repertoire = lireRepertoires(communes, villes);
  const corriges = new Map();
  for (const [lieu, correction] of Object.entries(corrections.lieux ?? {})) {
    corriges.set(lieu.split('|').map(cle).join('|'), correction);
  }
  const dejaVus = new Map();

  function resoudre(lieu) {
    if (!lieu) return null;
    const signature = `${lieu.brut}|${lieu.lat}|${lieu.lon}`;
    if (!dejaVus.has(signature)) dejaVus.set(signature, decrireLieu(lieu, repertoire, corriges));
    return dejaVus.get(signature);
  }
  return {
    resoudre,
    /** Vrai quand l'atlas vient de lieux.txt : voir completerAtlas dans depots.js. */
    partiel: false,
    get toutes() {
      return repertoire.toutes;
    },
    /** Un lieu récent n'est pas dans le résumé : il faut les répertoires complets pour le placer. */
    incomplet() {
      return this.partiel && [...repertoire.perdus].some(lieu => !repertoire.perdusConnus.has(lieu));
    },
    completer(...textes) {
      repertoire = lireRepertoires(...textes);
      dejaVus.clear();
      this.partiel = false;
    },
    resumer: () => resumer(repertoire),
    /** « Rhône » pour 69, « Italie » pour IT. */
    nomDe: code => repertoire.noms.get(code) ?? '',
    /** L'inverse : { departement, pays }, l'un des deux ou aucun. */
    chercherCode: texte => ({
      departement: codeDepartement(texte, repertoire),
      pays: codePays(texte, repertoire),
    }),
    /** Communes et villes qui portent ce nom, les plus peuplées d'abord. */
    nommees: nom => parPopulation(repertoire.parCle.get(cle(nom)) ?? []),
  };
}

function decrireLieu(lieu, repertoire, corriges) {
  const ecrit = decouperLieu(lieu.brut);
  const correction = corriges.get(`${cle(ecrit.ville)}|${cle(ecrit.dep)}`);
  const territoire = lireTerritoire(ecrit, repertoire);
  const { enFrance, code, dep, pays } = territoire;

  // Le répertoire rend l'orthographe officielle : « Nuits Saint Georges » → « Nuits-Saint-Georges ».
  const villeCherchee = correction?.nom || ecrit.ville;
  const commune = enFrance || code ? chercherCommune(villeCherchee, code, repertoire) : undefined;
  const ville = correction?.nom || commune?.nom || villeCherchee;
  const arrondissement = lireArrondissement(ecrit.sous);
  const position = situer(lieu, { ville, arrondissement, commune, correction, territoire });

  const description = {
    cle: `${cle(ville)}|${enFrance && code ? code : cle(ecrit.dep)}|${cle(pays)}`,
    ville: ville || dep || pays,
    sous: arrondissement ? `${arrondissement}${arrondissement === 1 ? 'ᵉʳ' : 'ᵉ'} arr.` : ecrit.sous,
    dep,
    code: enFrance ? code : null,
    pays,
    etranger: !enFrance,
    lat: position.lat,
    lon: position.lon,
    situe: position.lat != null && position.lon != null,
    precision: position.precision ?? 'commune',
    approx: correction?.note ?? '',
    alertes: [correction?.alerte, position.alerte].filter(Boolean),
    brut: lieu.brut,
  };
  ecrireNoms(description);
  if (description.situe) [description.x, description.y] = projeter(position.lon, position.lat);
  else repertoire.perdus.add(lieu.brut);
  return description;
}

/** Département et pays, en toutes lettres et en code : { enFrance, code, dep, pays, centre }. */
function lireTerritoire({ dep, pays }, repertoire) {
  const { noms, centres } = repertoire;
  if (cle(pays) && cle(pays) !== 'france') {
    const code = codePays(pays, repertoire);
    return {
      enFrance: false,
      code,
      dep: adoucirCapitales(dep),
      pays: noms.get(code) ?? PAYS_A_ACCENT[cle(pays)] ?? adoucirCapitales(pays),
    };
  }
  const code = codeDepartement(dep, repertoire);
  const nom = code ? (noms.get(code) ?? dep) : adoucirCapitales(dep);
  return { enFrance: true, code, dep: nom, pays: 'France', centre: centres.get(code) };
}

/** « 15ème », « 1er », « 3e arr. » → 15, 1, 3 ; mais « 12 Esplanade » → 0. */
function lireArrondissement(sous) {
  return Number(/^(\d{1,2})\s*(?:er|e|ème|eme|ᵉʳ?)(?!\p{L})/iu.exec(sous)?.[1] ?? 0);
}

/** Forme de Gramps « Sous-division, Ville, Département, Pays » ; s'il en manque, les premiers sautent. */
function decouperLieu(brut) {
  const morceaux = brut.split(',').map(morceau => morceau.trim());
  if (morceaux.length < 4) {
    const [ville, dep = '', pays = ''] = morceaux;
    return { sous: '', ville, dep, pays };
  }
  return {
    sous: morceaux.slice(0, -3).filter(Boolean).join(', '),
    ville: morceaux.at(-3),
    dep: morceaux.at(-2),
    pays: morceaux.at(-1),
  };
}

/** « Côte d'Or » ou « 21 » → « 21 » ; null si ce n'est pas un département. */
function codeDepartement(dep, { codes }) {
  const code = codes.get(cle(dep));
  if (code && estDepartement(code)) return code;
  return /^\d[\dab]\d?$/i.test(dep) ? dep : null;
}

/** « ITALIE », « Italia » ou « IT » → « IT » ; null si ce pays n'est pas dans villes.txt. */
function codePays(pays, { codes, noms }) {
  const nom = cle(pays);
  const code = codes.get(nom) ?? PAYS_AUTREMENT[nom] ?? nom.toUpperCase();
  return noms.has(code) && !estDepartement(code) ? code : null;
}

/** La commune de ce nom, la plus peuplée s'il y en a plusieurs. Sans code, on ne cherche qu'en France. */
function chercherCommune(ville, code, { parCle, citees }) {
  const homonymes = parCle.get(cle(ville)) ?? [];
  const [commune] = parPopulation(homonymes.filter(({ dep }) => (code ? dep === code : estDepartement(dep))));
  if (commune) citees.add(commune);
  return commune;
}

const parPopulation = communes => [...communes].sort((a, b) => b.pop - a.pop);

/** Choisit la position la plus sûre → { lat, lon, precision?, alerte? }. */
function situer(lieu, { ville, arrondissement, commune, correction, territoire }) {
  const quartier = ARRONDISSEMENTS[cle(ville)]?.[arrondissement - 1];
  if (quartier) return { lat: quartier[0], lon: quartier[1], precision: 'arrondissement' };
  if (correction?.lat) return { lat: correction.lat, lon: correction.lon };

  const duFichier = { lat: lieu.lat, lon: lieu.lon };
  if (lieu.lat == null) return commune ? { lat: commune.lat, lon: commune.lon } : duFichier;

  if (commune) {
    const ecart = distanceKm([lieu.lat, lieu.lon], [commune.lat, commune.lon]);
    if (ecart <= ECART_MAX_COMMUNE) return duFichier;
    const alerte = `${ville} : le fichier place ce lieu à ${Math.round(ecart)} km de la commune. La carte montre la commune.`;
    return { lat: commune.lat, lon: commune.lon, alerte };
  }
  const { centre, dep } = territoire;
  if (centre && distanceKm([lieu.lat, lieu.lon], centre) > ECART_MAX_DEPARTEMENT) {
    return { lat: null, lon: null, alerte: `Le fichier place ce lieu hors du département ${dep}.` };
  }
  return duFichier;
}

/** Ajoute « texte » (complet) et « court » : « Beaune, Côte-d'Or » et « Beaune (Côte-d'Or) ». */
function ecrireNoms(lieu) {
  const dep = lieu.dep && cle(lieu.dep) !== cle(lieu.ville) ? lieu.dep : ''; // « Paris, Paris » → « Paris »
  const pays = lieu.etranger ? lieu.pays : '';
  const ville = lieu.sous ? `${lieu.ville} ${lieu.sous}` : lieu.ville;
  lieu.texte = [ville, dep, pays].filter(Boolean).join(', ');
  lieu.court = lieu.ville;
  if (pays) lieu.court += `, ${pays}`;
  else if (dep) lieu.court += ` (${dep})`;
}
