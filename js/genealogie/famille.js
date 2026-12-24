// Du GEDCOM à l'arbre : liens de famille, époques, numéros Sosa, rattachement de chacun au chêne, lignées.
import { analyserGedcom, anneeDe } from './gedcom.js';
import { accorder, calculerParentes, de, nomPrecis } from './parente.js';
import { controler, dresserChronologie } from './controles.js';
import { garderSaFamille, neGarderQue } from './sous-arbre.js';

// --- Réglages

const PERSONNES_MAX = 700; // au-delà, seules les plus proches de la racine sont gardées, pour rester fluide
const GENERATIONS_MAX = 40; // hauteur maximale de la numérotation Sosa
const SOSAS_MAX = 9; // numéros gardés pour un ancêtre qui apparaît plusieurs fois
const AGE_VIVANT_MAX = 105; // sans décès connu, on suppose la personne vivante jusqu'à cet âge

// Écarts moyens, en années, pour deviner une naissance inconnue.
const AGE_DU_PERE = 30;
const AGE_DE_LA_MERE = 27;
const AGE_A_LA_NAISSANCE_D_UN_ENFANT = 28;
const AGE_AU_MARIAGE = 25;
const AGE_AU_DECES = 60;
const NAISSANCE_PAR_DEFAUT = 1900;

// --- Siècles

export const ROMAINS = { 15: 'XV', 16: 'XVI', 17: 'XVII', 18: 'XVIII', 19: 'XIX', 20: 'XX', 21: 'XXI' };

export function siecleDe(annee) {
  return Math.floor((annee - 1) / 100) + 1;
}

/** 18 → « XVIIIᵉ siècle ». */
export function nomSiecle(siecle) {
  return `${ROMAINS[siecle] ?? siecle}ᵉ siècle`;
}

// --- Construction

/**
 * Construit toute la famille à partir du texte d'un GEDCOM.
 * « atlas » vient de creerAtlas (lieux.js) ; « racine » est l'identifiant ou le nom complet de la personne
 * au cœur de l'arbre. Sans racine, on prend celle qui a la plus longue ascendance connue.
 * « sousArbre » ne garde que la famille de la racine (voir sous-arbre.js).
 */
export function construireFamille(texte, atlas, { racine: racineVoulue, sousArbre = false } = {}) {
  const { personnes, familles, sources, illisibles, logiciel, date } = analyserGedcom(texte);
  if (!personnes.size) {
    throw new Error('Ce fichier ne contient aucune personne : est-ce bien un export GEDCOM (.ged) ?');
  }
  nommer(personnes);
  const allege = personnes.size > PERSONNES_MAX ? alleger(personnes, familles, racineVoulue) : null;
  relier(personnes, familles);
  const doublons = rattacherMariages(personnes, familles);
  if (atlas) situerEvenements(personnes, familles, doublons, atlas);
  estimerAnnees(personnes, familles);
  decrireVies(personnes);

  const racine = choisirRacine(personnes, allege?.racine ?? racineVoulue);
  if (sousArbre) {
    garderSaFamille(personnes, familles, racine);
    relier(personnes, familles);
  }
  const ancetres = numeroterAncetres(personnes, racine);
  const isoles = rattacherAuChene(personnes, racine, ancetres);
  calculerParentes(personnes, familles, racine);
  const lignees = partagerEnLignees(personnes, racine, ancetres);
  const evenements = dresserChronologie(personnes, familles);
  const presents = doublons.filter(({ personne, autre }) =>
    [personne, autre].every(p => personnes.has(p.id)),
  );
  const alertes = controler({ personnes, familles, racine, isoles, doublons: presents });

  return {
    P: personnes,
    F: familles,
    racine,
    ancetres,
    generations: ancetres.at(-1).gen,
    lignees,
    evenements,
    allege,
    alertes,
    isoles,
    sources,
    fichier: { illisibles, logiciel, date },
    de,
    nomPrecis,
  };
}

function nommer(personnes) {
  for (const personne of personnes.values()) {
    const { usuel, prenoms, nom } = personne;
    personne.nomComplet = [usuel, nom].filter(Boolean).join(' ') || 'Nom inconnu';
    personne.nomLong = [prenoms.join(' '), nom].filter(Boolean).join(' ') || 'Nom inconnu';
  }
  const porteurs = Map.groupBy(personnes.values(), personne => personne.nomComplet);
  for (const personne of personnes.values()) personne.homonyme = porteurs.get(personne.nomComplet).length > 1;
}

function trouverPersonne(personnes, idOuNom) {
  if (!idOuNom) return undefined;
  const nom = idOuNom.toLowerCase();
  return [...personnes.values()].find(
    personne => personne.id === idOuNom || personne.nomComplet.toLowerCase() === nom,
  );
}

// --- Très gros fichiers

/** Ne garde que les personnes les plus proches de la racine. */
function alleger(personnes, familles, racineVoulue) {
  const total = personnes.size;
  const racine = trouverPersonne(personnes, racineVoulue) ?? plusJeuneAvecParents(personnes, familles);
  const gardees = plusProches(racine, listerVoisins(personnes, familles));
  neGarderQue(personnes, familles, gardees);
  return { total, gardees: personnes.size, racine: racine.id };
}

function plusJeuneAvecParents(personnes, familles) {
  const enfants = new Set();
  for (const famille of familles.values()) {
    if (famille.mari || famille.femme) famille.enfants.forEach(id => enfants.add(id));
  }
  const naissance = personne => anneeDe(personne.naissance) ?? 0;
  const candidats = [...personnes.values()].filter(personne => enfants.has(personne.id));
  candidats.sort((a, b) => naissance(b) - naissance(a));
  return candidats[0] ?? personnes.values().next().value;
}

/** Pour chaque personne, ses proches et leur éloignement : plus il est petit, plus on tient à les garder. */
function listerVoisins(personnes, familles) {
  const voisins = new Map([...personnes.keys()].map(id => [id, []]));
  const ajouter = (depart, id, eloignement) => {
    if (personnes.has(depart) && personnes.has(id)) voisins.get(depart).push({ id, eloignement });
  };
  for (const { mari, femme, enfants } of familles.values()) {
    for (const enfant of enfants) {
      for (const parent of [mari, femme]) {
        ajouter(enfant, parent, 10);
        ajouter(parent, enfant, 16);
      }
    }
    ajouter(mari, femme, 20);
    ajouter(femme, mari, 20);
  }
  return voisins;
}

/** S'éloigne de la racine par cercles croissants jusqu'à atteindre PERSONNES_MAX. */
function plusProches(racine, voisins) {
  const gardees = new Set();
  const eloignements = new Map([[racine.id, 0]]);
  const cercles = [[racine.id]]; // cercles[n] : les personnes à l'éloignement n
  for (let rayon = 0; rayon < cercles.length; rayon++) {
    for (const id of cercles[rayon] ?? []) {
      if (gardees.has(id)) continue;
      gardees.add(id);
      if (gardees.size >= PERSONNES_MAX) return gardees;
      for (const voisin of voisins.get(id)) {
        const eloignement = rayon + voisin.eloignement;
        if (eloignement >= (eloignements.get(voisin.id) ?? Infinity)) continue;
        eloignements.set(voisin.id, eloignement);
        cercles[eloignement] ??= [];
        cercles[eloignement].push(voisin.id);
      }
    }
  }
  return gardees;
}

// --- Liens directs

/** Donne à chacun son père, sa mère, ses unions, ses enfants et la famille où il est né (fratrie). */
function relier(personnes, familles) {
  for (const personne of personnes.values()) {
    Object.assign(personne, { pere: null, mere: null, unions: [], enfants: [] });
  }
  for (const famille of familles.values()) {
    if (!personnes.has(famille.mari)) famille.mari = null;
    if (!personnes.has(famille.femme)) famille.femme = null;
    famille.enfants = famille.enfants.filter(id => personnes.has(id));
    for (const id of famille.enfants) {
      const enfant = personnes.get(id);
      enfant.pere ??= famille.mari;
      enfant.mere ??= famille.femme;
      enfant.fratrie = famille.id;
    }
    ajouterUnion(personnes.get(famille.mari), famille, famille.femme);
    ajouterUnion(personnes.get(famille.femme), famille, famille.mari);
    if (famille.femme) personnes.get(famille.femme).role = 'F'; // sert si le sexe n'est pas précisé
  }
}

function ajouterUnion(personne, famille, conjoint) {
  if (!personne) return;
  personne.unions.push({ famille: famille.id, conjoint, enfants: famille.enfants });
  personne.enfants.push(...famille.enfants.filter(id => !personne.enfants.includes(id)));
}

// --- Mariages et divorces notés sur une personne

/**
 * Certains logiciels notent un mariage ou un divorce sur la personne au lieu du couple. On le déplace sur
 * la bonne union quand elle est sûre, sinon il reste où il est.
 * Rend les « doublons » : un même mariage noté chez deux personnes qui ne forment pas un couple.
 */
function rattacherMariages(personnes, familles) {
  const notes = relever(personnes);
  const doublons = [];
  // Plusieurs tours : chaque union complétée laisse moins de choix pour les suivantes.
  for (let tour = 0; tour < 3; tour++) {
    for (const note of notes) {
      if (note.classee) continue;
      const unions = note.personne.unions.map(union => familles.get(union.famille));
      const libres = unions.filter(famille => !contient(famille, note.evenement.type));
      const certaine = unionCertaine(note, unions, libres, notes);
      const doublon = certaine ? null : chercherDoublon(note, libres, notes, personnes);
      const possibles = unionsPossibles(note.evenement, libres);
      if (certaine) {
        completerUnion(certaine, note.evenement);
        note.classee = true;
      } else if (doublon) {
        doublons.push(doublon);
        note.classee = true;
      } else if (possibles.length === 1 && (unions.length === 1 || tour > 0)) {
        completerUnion(possibles[0], note.evenement, unions.length > 1);
        note.classee = true;
      }
    }
  }
  const classes = new Set(notes.filter(note => note.classee).map(note => note.evenement));
  for (const personne of personnes.values()) {
    personne.evenements = personne.evenements.filter(evenement => !classes.has(evenement));
  }
  return doublons;
}

/** Les mariages puis les divorces notés sur des personnes. */
function relever(personnes) {
  const notes = [...personnes.values()].flatMap(personne =>
    personne.evenements.map(evenement => ({ personne, evenement, classee: false })),
  );
  const deType = type => notes.filter(note => note.evenement.type === type);
  return [...deType('mariage'), ...deType('divorce')];
}

function contient(famille, type) {
  return famille.evenements.some(evenement => evenement.type === type);
}

/** Même événement, même date et même lieu, recopié chez une autre personne. */
function sontJumelles(note, autre) {
  const a = note.evenement;
  const b = autre.evenement;
  return (
    note.personne !== autre.personne &&
    a.type === b.type &&
    Boolean(a.date?.brut) &&
    a.date.brut === b.date?.brut &&
    (a.lieu?.brut ?? '') === (b.lieu?.brut ?? '')
  );
}

/** L'union où l'événement est déjà noté la même année, ou dont le conjoint porte la même note. */
function unionCertaine(note, unions, libres, notes) {
  const { type } = note.evenement;
  const annee = anneeDe(note.evenement);
  const memeAnnee = unions.find(famille =>
    famille.evenements.some(evenement => evenement.type === type && anneeDe(evenement) === annee),
  );
  if (memeAnnee) return memeAnnee;
  return libres.find(famille =>
    notes.some(
      autre => [famille.mari, famille.femme].includes(autre.personne.id) && sontJumelles(note, autre),
    ),
  );
}

/** Pour un divorce, on préfère les couples dont le mariage est connu et antérieur. */
function unionsPossibles(evenement, libres) {
  if (evenement.type !== 'divorce') return libres;
  const annee = anneeDe(evenement);
  const maries = libres.filter(famille =>
    famille.evenements.some(autre => {
      const mariage = autre.type === 'mariage' && anneeDe(autre);
      return mariage && (!annee || mariage <= annee);
    }),
  );
  return maries.length ? maries : libres;
}

/**
 * Même mariage que dans un autre couple, alors que celui-ci avait déjà un enfant depuis plus de trois ans :
 * c'est sans doute une erreur de saisie. On le retire d'ici et on le signale.
 */
function chercherDoublon(note, libres, notes, personnes) {
  const { personne, evenement } = note;
  if (evenement.type !== 'mariage') return null;
  const jumelles = notes.filter(autre => sontJumelles(note, autre));
  const naissances = libres
    .flatMap(famille => famille.enfants)
    .map(id => anneeDe(personnes.get(id).naissance) ?? Infinity);
  const aine = Math.min(...naissances);
  if (!jumelles.length || aine >= anneeDe(evenement) - 3) return null;
  const jumelle = jumelles.find(autre => autre.personne.sexe === personne.sexe) ?? jumelles[0];
  return { personne, evenement, aine, autre: jumelle.personne };
}

/** « deduit » : le couple a été trouvé par élimination, la fiche le précise. */
function completerUnion(famille, evenement, deduit) {
  const connu = famille.evenements.find(autre => autre.type === evenement.type);
  if (!connu) {
    famille.evenements.push({ ...evenement, deduit });
    return;
  }
  if (evenement.date?.jour && !connu.date?.jour) connu.date = evenement.date;
  connu.lieu ??= evenement.lieu;
}

// --- Lieux et époques

function situerEvenements(personnes, familles, doublons, atlas) {
  const situer = evenement => {
    if (evenement?.lieu) evenement.ou = atlas.resoudre(evenement.lieu);
  };
  for (const { naissance, deces, evenements } of personnes.values()) {
    [naissance, deces, ...evenements].forEach(situer);
  }
  for (const famille of familles.values()) famille.evenements.forEach(situer);
  for (const doublon of doublons) situer(doublon.evenement);
}

/** Année de naissance de chacun : connue, sinon devinée de proche en proche d'après la famille. */
function estimerAnnees(personnes, familles) {
  for (const personne of personnes.values()) {
    personne.annee = anneeDe(personne.naissance);
    personne.estimee = personne.annee === null;
  }
  for (let tour = 0; tour < 40; tour++) {
    const trouvees = new Map();
    for (const personne of personnes.values()) {
      const annee = personne.annee ?? devinerAnnee(personne, personnes, familles);
      if (annee !== personne.annee) trouvees.set(personne, annee);
    }
    if (!trouvees.size) break;
    // Appliquées d'un bloc, pour que l'ordre du fichier ne change pas le résultat.
    for (const [personne, annee] of trouvees) personne.annee = annee;
  }
  for (const personne of personnes.values()) {
    personne.annee ??= NAISSANCE_PAR_DEFAUT;
    personne.siecle = siecleDe(personne.annee);
  }
}

/** Moyenne des indices : parents et enfants d'abord, sinon conjoints et mariages, sinon décès. */
function devinerAnnee(personne, personnes, familles) {
  const indices = [];
  const ajouter = (id, ecart) => {
    const annee = personnes.get(id)?.annee ?? null;
    if (annee !== null) indices.push(annee + ecart);
  };
  personne.enfants.forEach(id => ajouter(id, -AGE_A_LA_NAISSANCE_D_UN_ENFANT));
  ajouter(personne.pere, AGE_DU_PERE);
  ajouter(personne.mere, AGE_DE_LA_MERE);
  if (!indices.length) {
    for (const union of personne.unions) {
      ajouter(union.conjoint, 0);
      const { evenements } = familles.get(union.famille);
      const mariage = anneeDe(evenements.find(evenement => evenement.type === 'mariage'));
      if (mariage) indices.push(mariage - AGE_AU_MARIAGE);
    }
  }
  const deces = anneeDe(personne.deces);
  if (!indices.length && deces) indices.push(deces - AGE_AU_DECES);
  if (!indices.length) return null;
  const somme = indices.reduce((total, annee) => total + annee, 0);
  return Math.round(somme / indices.length);
}

/** Ajoute « vivant » et « vie » : « 1850 – 1912 », « née en 1984 », « ? – 1790 »… */
function decrireVies(personnes) {
  const limite = new Date().getFullYear() - AGE_VIVANT_MAX;
  for (const personne of personnes.values()) {
    const naissance = anneeDe(personne.naissance);
    const deces = anneeDe(personne.deces);
    personne.vivant = !personne.deces && personne.annee > limite;
    personne.vie = `${naissance ?? '?'} – ${deces ?? '?'}`;
    if (naissance === null && deces === null) personne.vie = 'dates inconnues';
    else if (personne.vivant) personne.vie = `${accorder(personne, 'né', 'née')} en ${naissance}`;
  }
}

// --- Racine et ancêtres

function choisirRacine(personnes, racineVoulue) {
  const voulue = trouverPersonne(personnes, racineVoulue);
  if (voulue) return voulue;
  const candidats = [...personnes.values()]
    .filter(personne => personne.pere || personne.mere)
    .map(personne => ({ personne, hauteur: hauteurAscendance(personne, personnes) }));
  candidats.sort((a, b) => b.hauteur - a.hauteur || b.personne.annee - a.personne.annee);
  return candidats[0]?.personne ?? personnes.values().next().value;
}

/** Nombre de générations connues au-dessus d'une personne, elle comprise. */
function hauteurAscendance(personne, personnes) {
  let generation = new Set([personne]);
  let hauteur = 0;
  // le plafond arrête aussi les boucles d'un fichier fautif
  while (generation.size && hauteur < GENERATIONS_MAX) {
    hauteur++;
    const parents = [...generation].flatMap(p => [personnes.get(p.pere), personnes.get(p.mere)]);
    generation = new Set(parents.filter(Boolean));
  }
  return hauteur;
}

/**
 * Numérotation Sosa : la racine porte le n° 1, un père le double de son enfant, une mère le double plus un.
 * Grands entiers (BigInt), car le numéro double à chaque génération.
 * Rend les ancêtres, racine comprise, de bas en haut.
 */
function numeroterAncetres(personnes, racine) {
  for (const personne of personnes.values()) {
    Object.assign(personne, { sosa: null, sosas: [], gen: null });
  }
  const file = [{ id: racine.id, sosa: 1n, gen: 0 }];
  while (file.length) {
    const { id, sosa, gen } = file.shift();
    const personne = personnes.get(id);
    if (gen > GENERATIONS_MAX || personne.sosas.length >= SOSAS_MAX) continue;
    personne.sosas.push(sosa);
    personne.sosa ??= sosa;
    personne.gen ??= gen;
    if (personne.pere) file.push({ id: personne.pere, sosa: 2n * sosa, gen: gen + 1 });
    if (personne.mere) file.push({ id: personne.mere, sosa: 2n * sosa + 1n, gen: gen + 1 });
  }
  return [...personnes.values()]
    .filter(personne => personne.gen !== null)
    .sort((a, b) => a.gen - b.gen || (a.sosa < b.sosa ? -1 : 1));
}

// --- Rattachement au chêne

/**
 * Accroche chacun à l'arbre par le chemin le plus court depuis la racine :
 * « support » est la personne qui le porte, « lien » leur relation, « rameaux » ceux qu'il porte à son tour.
 * Rend les personnes isolées, sans aucun lien avec la racine.
 */
function rattacherAuChene(personnes, racine, ancetres) {
  for (const personne of personnes.values()) {
    Object.assign(personne, { support: null, lien: null, distance: Infinity, rameaux: [] });
  }
  racine.distance = 0;
  const restantes = new Set(personnes.values());
  let porteuse = racine;
  while (porteuse) {
    restantes.delete(porteuse);
    for (const { id, lien, longueur } of attaches(porteuse)) {
      const personne = personnes.get(id);
      const distance = porteuse.distance + longueur;
      if (!restantes.has(personne) || distance >= personne.distance - 1e-9) continue;
      Object.assign(personne, { support: porteuse.id, lien, distance });
    }
    porteuse = plusProcheDeLaRacine(restantes);
  }

  // Un ancêtre repose toujours sur l'enfant que donne son numéro Sosa : c'est le tronc.
  const parSosa = new Map(ancetres.map(ancetre => [ancetre.sosa, ancetre]));
  for (const ancetre of ancetres) {
    if (ancetre === racine) continue;
    ancetre.support = parSosa.get(ancetre.sosa / 2n).id;
    ancetre.lien = 'parent';
  }

  for (const personne of personnes.values()) {
    if (personne.support) personnes.get(personne.support).rameaux.push(personne.id);
  }
  for (const personne of personnes.values()) {
    personne.rameaux.sort((a, b) => personnes.get(a).annee - personnes.get(b).annee);
  }
  return [...personnes.values()].filter(personne => personne !== racine && !personne.support);
}

/** Les proches d'une personne. À distance égale, le sang passe avant l'alliance, le père avant la mère. */
function attaches(personne) {
  const versEnfant = personne.sexe === 'F' ? 1.02 : 1.01;
  return [
    { id: personne.pere, lien: 'parent', longueur: 1 },
    { id: personne.mere, lien: 'parent', longueur: 1.0001 },
    ...personne.enfants.map(id => ({ id, lien: 'enfant', longueur: versEnfant })),
    ...personne.unions.map(union => ({ id: union.conjoint, lien: 'conjoint', longueur: 1.2 })),
  ].filter(attache => attache.id);
}

function plusProcheDeLaRacine(restantes) {
  let proche = null;
  for (const personne of restantes) {
    if (personne.distance < (proche?.distance ?? Infinity)) proche = personne;
  }
  return proche;
}

// --- Lignées : les grandes branches de l'arbre, une par grand-parent de la racine

/**
 * Rend les branches de gauche à droite : père du père, mère du père, père de la mère, mère de la mère.
 * Un grand-parent inconnu garde sa place : « tete » vaut null et « attente » dit qui il reste à ajouter.
 * Chaque personne reçoit dans « lignee » le numéro de sa branche, ou null pour la famille d'un conjoint et pour
 * une personne sans lien connu.
 */
function partagerEnLignees(personnes, racine, ancetres) {
  for (const personne of personnes.values()) personne.lignee = null;
  const lignees = ouvrirBranches(personnes, racine);
  for (const { tete, index } of lignees) teindreAscendance(personnes.get(tete), index, personnes);
  // Les parents de la racine, puis la racine, prennent la couleur de la branche qui porte leur nom.
  for (const ancetre of [...ancetres].reverse()) {
    const enAttente = lignees.find(({ attente }) => attente?.enfant === ancetre.id);
    ancetre.lignee ??= parentDeMemeNom(ancetre, personnes)?.lignee ?? enAttente?.index ?? 0;
  }
  teindreRameaux(racine, racine.lignee, personnes);
  return lignees;
}

function ouvrirBranches(personnes, racine) {
  const places = ['pere', 'mere'].flatMap(lien => {
    const parent = personnes.get(racine[lien]);
    return parent ? ['pere', 'mere'].map(l => ({ enfant: parent, lien: l })) : [{ enfant: racine, lien }];
  });
  return places.map(({ enfant, lien }, index) => {
    const parente = `${lien === 'pere' ? 'père' : 'mère'} ${de({ nomComplet: enfant.usuel || enfant.nomComplet })}`;
    const tete = personnes.get(enfant[lien]);
    const cote = `côté ${lien === 'pere' ? 'du' : 'de la'} ${parente}`;
    if (tete) return { index, ...presenterBranche(tete, personnes), precision: cote };
    const titre = `${lien === 'pere' ? 'Le' : 'La'} ${parente}`;
    const attente = { enfant: enfant.id, lien };
    return { index, tete: null, nom: titre, titre, precision: 'à compléter', effectif: 0, attente };
  });
}

function presenterBranche(tete, personnes) {
  const nom = nomDeLignee(tete, personnes);
  const titre = nom ? `Famille ${nom}` : 'Famille sans nom connu';
  return {
    tete: tete.id,
    nom: nom ?? titre,
    titre,
    effectif: compterRameaux(tete, personnes),
    attente: null,
  };
}

/** Nombre de personnes portées par une branche, sa tête comprise, sans la famille des conjoints. */
function compterRameaux(personne, personnes) {
  const elle = personne.proximite === 'allie' ? 0 : 1;
  return personne.rameaux.reduce((somme, id) => somme + compterRameaux(personnes.get(id), personnes), elle);
}

/** Nom de la tête de lignée ou, s'il manque, du premier ascendant nommé en remontant de père en père. */
function nomDeLignee(tete, personnes) {
  let personne = tete;
  for (let etage = 0; personne && etage < 60; etage++) {
    if (personne.nom || personne.usuel) return personne.nom || personne.usuel;
    personne = personnes.get(personne.pere);
  }
  return null;
}

function teindreAscendance(personne, lignee, personnes) {
  if (!personne || personne.lignee !== null) return;
  personne.lignee = lignee;
  teindreAscendance(personnes.get(personne.pere), lignee, personnes);
  teindreAscendance(personnes.get(personne.mere), lignee, personnes);
}

function parentDeMemeNom(personne, personnes) {
  const parents = [personne.pere, personne.mere].filter(Boolean).map(id => personnes.get(id));
  return parents.find(parent => parent.nom === personne.nom) ?? parents[0];
}

/** Chaque rameau prend la branche de la personne qui le porte, sauf la famille des conjoints. */
function teindreRameaux(personne, lignee, personnes) {
  for (const id of personne.rameaux) {
    const rameau = personnes.get(id);
    if (rameau.proximite !== 'allie') rameau.lignee ??= lignee;
    teindreRameaux(rameau, rameau.lignee ?? lignee, personnes);
  }
}
