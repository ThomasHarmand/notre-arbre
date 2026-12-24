// L'arbre classique, à plat : la place de chaque personne et le passage de chaque trait.
// Une rangée par génération, les plus anciens en haut. Les ancêtres directs sont au milieu, tous les autres à
// l'extérieur : personne ne se glisse entre deux époux, même quand on déplie une famille.
//
// Chaque famille est un bloc de cases. Un bloc connaît ses bords, rangée par rangée : on les serre l'un contre
// l'autre sans que rien ne se touche, ni les cases ni les traits qui passent entre deux rangées.

export const CASE = { largeur: 142, collateral: 116, hauteur: 80 }; // les ancêtres directs ont une case plus large
export const ETAGE = 152; // d'une génération à la suivante
const ENTRE = { epoux: 36, voisins: 16, familles: 36 }; // vides entre deux cases, en largeur

/**
 * Place les personnes dont l'identifiant est dans « visibles » (toutes, par défaut).
 * Rend :
 * - cases : Map identifiant → { id, x, y, rang, largeur }, x et y au centre de la case ; le rang est la
 *   génération, 0 pour la racine ;
 * - foyers : { id, parents, enfants, x, y, rang, voie } ; x est le milieu du couple, d'où descend le trait ;
 *   deux traits d'enfants qui se confondraient n'ont pas la même voie, donc pas la même hauteur ;
 * - bornes : { gauche, droite, haut, bas } ;
 * - rangs : { rang, y, ids }, de haut en bas.
 * Les grands-parents encore inconnus ont leur case, avec l'identifiant « attente-0 », « attente-1 »…
 */
export function disposerTableau(famille, visibles = null) {
  const reseau = nouer(famille, visibles);
  const chantier = { ...reseau, vus: new Set(), faits: new Set(), allies: [] };
  const bloc = poserLesAllies(chantier, batir(chantier, famille.racine.id, { rang: 0 }));
  for (const id of reseau.gens.keys()) {
    if (chantier.vus.has(id)) continue; // les personnes sans lien connu forment leur propre groupe, à droite
    const autre = poserLesAllies(chantier, batir(chantier, id, { rang: 0 }));
    joindre(bloc, contre(bloc, autre, 'droite', 3 * ENTRE.familles));
  }
  return relever(bloc, reseau);
}

/** Identifiant de la place gardée pour un grand-parent inconnu. */
export const idAttente = lignee => `attente-${lignee.index}`;

// --- Le réseau : qui est l'enfant de quel foyer, qui a fondé quel foyer

function nouer({ P, F, lignees }, visibles) {
  const garde = id => Boolean(id) && P.has(id) && (!visibles || visibles.has(id));
  const gens = new Map();
  const foyers = new Map();
  for (const { id, sexe, gen } of P.values()) {
    const largeur = gen === null ? CASE.collateral : CASE.largeur;
    if (garde(id)) gens.set(id, { id, sexe, largeur, origine: null, unions: [] });
  }
  for (const { id, mari, femme, enfants } of F.values()) {
    const [pere, mere] = [mari, femme].map(parent => (garde(parent) ? parent : null));
    foyers.set(id, { id, pere, mere, enfants: enfants.filter(garde) });
  }
  for (const lignee of lignees) {
    if (lignee.attente && garde(lignee.attente.enfant)) garderUnePlace(lignee, { P, gens, foyers });
  }
  for (const foyer of foyers.values()) {
    for (const id of foyer.enfants) gens.get(id).origine ??= foyer.id;
    for (const id of parentsDe(foyer)) gens.get(id).unions.push(foyer.id);
  }
  return { gens, foyers };
}

/** Un grand-parent inconnu : une case vide, au-dessus de son enfant. */
function garderUnePlace(lignee, { P, gens, foyers }) {
  const { enfant, lien } = lignee.attente;
  const cle = P.get(enfant).fratrie ?? `foyer-attente-${enfant}`;
  if (!foyers.has(cle)) foyers.set(cle, { id: cle, pere: null, mere: null, enfants: [enfant] });
  const id = idAttente(lignee);
  const sexe = lien === 'pere' ? 'M' : 'F';
  gens.set(id, { id, sexe, largeur: CASE.largeur, origine: null, unions: [] });
  foyers.get(cle)[lien] ??= id;
}

const parentsDe = ({ pere, mere }) => [pere, mere].filter(Boolean);

// --- Les blocs

/**
 * Un bloc : la place de ses cases, les milieux de ses foyers et ses bords. La clé d'un bord est deux fois le
 * rang pour une rangée de cases, et le nombre impair au-dessus pour les traits qui la relient à la suivante.
 */
function creerBloc({ id, largeur }, rang) {
  return {
    cases: new Map([[id, { id, x: 0, rang, largeur }]]),
    foyers: new Map(),
    bords: new Map([[2 * rang, { gauche: -largeur / 2, droite: largeur / 2 }]]),
  };
}

const xDe = (bloc, id) => bloc.cases.get(id).x;
const bordDroit = (bloc, id) => xDe(bloc, id) + bloc.cases.get(id).largeur / 2;
const bordGauche = (bloc, id) => xDe(bloc, id) - bloc.cases.get(id).largeur / 2;

function decaler(bloc, pas) {
  if (!pas) return bloc;
  for (const place of bloc.cases.values()) place.x += pas;
  for (const foyer of bloc.foyers.values()) foyer.x += pas;
  for (const bord of bloc.bords.values()) {
    bord.gauche += pas;
    bord.droite += pas;
  }
  return bloc;
}

/** Ajoute à un bloc ce que porte un autre, là où il est. */
function joindre(bloc, autre) {
  for (const [id, place] of autre.cases) bloc.cases.set(id, place);
  for (const [id, foyer] of autre.foyers) bloc.foyers.set(id, foyer);
  for (const [cle, { gauche, droite }] of autre.bords) elargir(bloc, cle, gauche, droite);
  return bloc;
}

function elargir({ bords }, cle, gauche, droite) {
  const bord = bords.get(cle);
  if (!bord) bords.set(cle, { gauche, droite });
  else {
    bord.gauche = Math.min(bord.gauche, gauche);
    bord.droite = Math.max(bord.droite, droite);
  }
}

/** De combien « droite » peut encore glisser vers la gauche avant de toucher « gauche » ; négatif s'ils se croisent. */
function jeu(gauche, droite, vide) {
  let place = Infinity;
  for (const [cle, bord] of droite.bords) {
    const voisin = gauche.bords.get(cle);
    if (voisin) place = Math.min(place, bord.gauche - voisin.droite - vide);
  }
  return place;
}

/** Amène un bloc contre un autre, à sa gauche ou à sa droite, au plus près. */
function contre(bloc, autre, cote, vide = ENTRE.voisins) {
  const place = cote === 'droite' ? jeu(bloc, autre, vide) : jeu(autre, bloc, vide);
  if (!Number.isFinite(place)) return autre;
  return decaler(autre, cote === 'droite' ? -place : place);
}

// --- Bâtir une famille
//
// Le « contexte » d'une personne :
// - rang : sa génération ;
// - cote : 'gauche' pour un père, 'droite' pour une mère : ce qu'elle amène va de ce côté-là ;
// - sauf : le foyer d'où l'on vient, déjà placé par ailleurs ;
// - versant : pour un parent éloigné, de quel côté des ancêtres directs il se trouve ;
// - murs : la liste des côtés interdits. Un mur, à un rang, garde un conjoint contre l'autre : les familles qui
//   tomberaient entre les deux sont renvoyées de l'autre côté, et leur trait passe par-dessus.

const oppose = cote => (cote === 'gauche' ? 'droite' : 'gauche');
const murContre = (cote, rang, suite) => ({ rang, ferme: oppose(cote), renvois: [], suite });

/** Le bloc d'une personne et de tous ceux qu'elle amène : conjoints, enfants, frères et sœurs, ancêtres. */
function batir(chantier, id, contexte) {
  let etape = { ...contexte, id, bloc: fonderSesFoyers(chantier, id, contexte), vers: contexte.cote };
  while (etape.id) etape = monter(chantier, etape);
  return etape.bloc;
}

/**
 * Les parents, frères et sœurs des conjoints, posés en dernier : au-dessus d'eux si la place est libre, sinon
 * plus loin à l'extérieur, d'où leur trait les rejoint.
 */
function poserLesAllies(chantier, bloc) {
  for (const { id, rang, cote } of chantier.allies) {
    if (!estOuvert(chantier, id)) continue;
    let etape = { id, rang, cote, vers: cote, murs: null, bloc: creerBloc(chantier.gens.get(id), rang) };
    while (etape.id) etape = monter(chantier, etape);
    const siens = etape.bloc;
    decaler(siens, xDe(bloc, id) - xDe(siens, id));
    siens.cases.delete(id); // le conjoint a déjà sa case
    siens.bords.delete(2 * rang);
    siens.bords.delete(2 * rang + 1);
    for (const { x, rang: autre, largeur } of siens.cases.values())
      if (autre === rang) elargir(siens, 2 * rang, x - largeur / 2, x + largeur / 2);
    const aDroite = Math.max(0, -jeu(bloc, siens, ENTRE.familles));
    const aGauche = Math.max(0, -jeu(siens, bloc, ENTRE.familles));
    decaler(siens, aGauche < aDroite ? -aGauche : aDroite); // du côté le plus proche
    joindre(bloc, siens);
  }
  chantier.allies.length = 0;
  return bloc;
}

/** Vrai s'il reste au-dessus de cette personne des parents à placer. */
function estOuvert({ gens, foyers, vus, faits }, id) {
  const origine = foyers.get(gens.get(id).origine);
  return Boolean(origine) && !faits.has(origine.id) && parentsDe(origine).some(parent => !vus.has(parent));
}

/**
 * Pose les frères et sœurs d'une personne, puis ses parents au-dessus. Rend l'étape suivante : le bloc agrandi
 * et celui des deux parents par lequel continuer, s'il y en a un.
 */
function monter(chantier, { bloc, id, rang, cote, murs, vers }) {
  const { gens, foyers, faits } = chantier;
  if (!estOuvert(chantier, id)) return { bloc };
  const origine = foyers.get(gens.get(id).origine);
  faits.add(origine.id);
  const versant = vers ?? cote ?? (gens.get(id).sexe === 'F' ? 'droite' : 'gauche');
  const autres = batirEnfants(chantier, origine, { rang, murs, versant });
  if (versant === 'gauche') autres.reverse();
  for (const { bloc: sien } of autres) joindre(bloc, contre(bloc, sien, versant));
  const fratrie = [id, ...autres.map(autre => autre.id)];
  return coiffer(chantier, { bloc, origine, fratrie, rang, murs, vers });
}

/** Un bloc par enfant pas encore placé, dans l'ordre du fichier : l'âge ne compte pas. */
function batirEnfants(chantier, { enfants }, contexte) {
  const blocs = [];
  for (const id of enfants) {
    if (!chantier.vus.has(id)) blocs.push({ id, bloc: batir(chantier, id, contexte) });
  }
  return blocs;
}

/** Pose les deux parents au-dessus de leurs enfants. */
function coiffer(chantier, { bloc, origine, fratrie, rang, murs, vers }) {
  const { vus } = chantier;
  const [pere, mere] = [origine.pere, origine.mere].map(parent => (vus.has(parent) ? null : parent));
  for (const parent of [pere, mere]) if (parent) vus.add(parent);
  const milieu = milieuDe(bloc, fratrie);
  tendreLaBarre(bloc, fratrie, milieu, rang);
  const couple = { pere, mere, rang: rang + 1, sauf: origine.id, murs, vers };
  const { duPere, deLaMere, suite } = batirCouple(chantier, couple);
  accueillirRenvois(bloc, murs, [duPere, deLaMere]);
  if (duPere && deLaMere) entourer(bloc, { duPere, deLaMere, pere, mere, milieu });
  else surmonter(bloc, duPere ?? deLaMere, { id: pere ?? mere, milieu, aGauche: Boolean(duPere) });
  conclure(bloc, origine, fratrie, rang);
  return { murs, vers, ...suite, bloc };
}

/**
 * Les blocs des deux parents, et la suite du chemin vers les plus anciens.
 * - Un seul a encore des ancêtres : l'autre reste contre lui, et l'on continue par le premier.
 * - Les deux en ont : chacun emmène les siens de son côté, un mur entre les deux. Mais si l'un n'a au-dessus de
 *   lui que ses propres parents, la famille de l'autre l'enjambe : c'est plus court qu'un renvoi.
 */
function batirCouple(chantier, { pere, mere, rang, sauf, murs, vers }) {
  const coteDe = id => (id === pere ? 'gauche' : 'droite');
  const seul = id => id && fonderSesFoyers(chantier, id, { rang, cote: coteDe(id), sauf, murs });
  const ouverts = [pere, mere].filter(id => id && estOuvert(chantier, id));
  if (ouverts.length < 2) {
    const [id] = ouverts;
    return { duPere: seul(pere), deLaMere: seul(mere), suite: { id, rang, cote: coteDe(id), vers } };
  }
  const entier = id => {
    const cote = coteDe(id);
    return batir(chantier, id, { rang, cote, sauf, murs: murContre(cote, rang, murs) });
  };
  const grand = [mere, pere].find(id => peutEnjamber(chantier, id, id === pere ? mere : pere));
  if (!grand) return { duPere: entier(pere), deLaMere: entier(mere) };
  const petit = entier(grand === pere ? mere : pere);
  const cote = coteDe(grand);
  const sansMur = { rang, ferme: null, renvois: [], suite: murs };
  const depart = { bloc: seul(grand), id: grand, rang, cote, murs: sansMur, vers: cote };
  const { bloc, ...suite } = monter(chantier, depart);
  const [duPere, deLaMere] = grand === pere ? [bloc, petit] : [petit, bloc];
  return { duPere, deLaMere, suite: { ...suite, murs, vers: cote } };
}

/** Vrai si les parents du « petit » n'ont pas d'ancêtres, et si un seul parent du « grand » en a. */
function peutEnjamber(chantier, grand, petit) {
  const ouvertsAuDessus = id => {
    const origine = chantier.foyers.get(chantier.gens.get(id).origine);
    return parentsDe(origine).filter(parent => estOuvert(chantier, parent)).length;
  };
  return ouvertsAuDessus(petit) === 0 && ouvertsAuDessus(grand) < 2;
}

/** Pose, du côté permis, les familles que le mur a renvoyées. Leur ordre reste celui de leurs parents. */
function accueillirRenvois(bloc, murs, sources) {
  if (!murs?.renvois.length) return;
  const cote = oppose(murs.ferme);
  const sens = cote === 'droite' ? 1 : -1;
  const xDuFoyer = cle => sources.find(source => source?.foyers.has(cle))?.foyers.get(cle).x ?? 0;
  const renvois = murs.renvois.splice(0).map(renvoi => ({ ...renvoi, x: xDuFoyer(renvoi.foyer) }));
  renvois.sort((a, b) => sens * (a.x - b.x));
  for (const { rangee } of renvois) joindre(bloc, contre(bloc, rangee, cote, ENTRE.familles));
}

/** Pose le père et les siens à gauche, la mère et les siens à droite, au-dessus de leurs enfants. */
function entourer(bloc, { duPere, deLaMere, pere, mere, milieu }) {
  decaler(duPere, milieu - ENTRE.epoux / 2 - bordDroit(duPere, pere));
  decaler(deLaMere, milieu + ENTRE.epoux / 2 - bordGauche(deLaMere, mere));
  // les cousins peuvent gêner les enfants : chaque côté s'écarte juste ce qu'il faut
  decaler(duPere, Math.min(0, jeu(duPere, bloc, ENTRE.familles)));
  decaler(deLaMere, -Math.min(0, jeu(bloc, deLaMere, ENTRE.familles)));
  const manque = Math.min(0, jeu(duPere, deLaMere, ENTRE.voisins));
  decaler(duPere, manque / 2);
  decaler(deLaMere, -manque / 2);
  // les enfants reviennent sous le milieu du couple, autant que leurs cousins le permettent
  const ecart = (bordDroit(duPere, pere) + bordGauche(deLaMere, mere)) / 2 - milieu;
  const aGauche = Math.max(0, jeu(duPere, bloc, ENTRE.familles));
  const aDroite = Math.max(0, jeu(bloc, deLaMere, ENTRE.familles));
  decaler(bloc, Math.max(-aGauche, Math.min(aDroite, ecart)));
  joindre(joindre(bloc, duPere), deLaMere);
}

/** Pose un parent seul au-dessus de ses enfants. */
function surmonter(bloc, parent, { id, milieu, aGauche }) {
  decaler(parent, milieu - xDe(parent, id));
  ecarter(parent, bloc, aGauche ? -1 : 1, ENTRE.voisins);
  joindre(bloc, parent);
}

function conclure(bloc, { id, pere, mere }, fratrie, rang) {
  const parents = [pere, mere].filter(parent => bloc.cases.has(parent));
  const x = parents.length > 1 ? (bordDroit(bloc, pere) + bordGauche(bloc, mere)) / 2 : xDe(bloc, parents[0]);
  bloc.foyers.set(id, { id, x, rang: rang + 1, parents, enfants: fratrie });
  tendreLaBarre(bloc, fratrie, x, rang);
}

function milieuDe(bloc, ids) {
  const places = ids.map(id => xDe(bloc, id));
  return (Math.min(...places) + Math.max(...places)) / 2;
}

/** Réserve, entre deux rangées, le passage du trait qui relie le couple à ses enfants. */
function tendreLaBarre(bloc, enfants, x, rang) {
  const places = [x, ...enfants.map(id => xDe(bloc, id))];
  elargir(bloc, 2 * rang + 1, Math.min(...places), Math.max(...places));
}

/** La personne, ses conjoints à côté d'elle et leurs enfants dessous. */
function fonderSesFoyers(chantier, id, contexte) {
  const { gens, foyers, vus, faits } = chantier;
  const { sexe, unions } = gens.get(id);
  const { rang, cote, sauf } = contexte;
  vus.add(id);
  const bloc = creerBloc(gens.get(id), rang);
  const aFonder = unions.filter(cle => cle !== sauf && !faits.has(cle)).map(cle => foyers.get(cle));
  for (const foyer of aFonder) faits.add(foyer.id);
  aFonder.forEach((foyer, n) => {
    const premierADroite = cote ? cote === 'droite' : sexe !== 'F';
    const aDroite = cote || n > 1 ? premierADroite : premierADroite === (n === 0);
    fonder(chantier, { bloc, foyer, id, sens: aDroite ? 1 : -1, contexte });
  });
  return bloc;
}

/** Ajoute au bloc un conjoint, d'un côté ou de l'autre, et les enfants de ce couple. */
function fonder(chantier, { bloc, foyer, id, sens, contexte }) {
  const { gens, vus } = chantier;
  const { rang, murs } = contexte;
  const cote = sens > 0 ? 'droite' : 'gauche';
  const versant = contexte.versant ?? cote;
  const conjoint = parentsDe(foyer).find(parent => parent !== id && !vus.has(parent));
  if (conjoint) vus.add(conjoint);
  const { enfants, rangee } = batirRangee(chantier, foyer, { rang: rang - 1, murs, versant });
  const bord = bloc.bords.get(2 * rang);
  const libre = sens > 0 ? bord.droite : bord.gauche;
  let milieu = conjoint ? libre + (sens * ENTRE.epoux) / 2 : xDe(bloc, id);
  if (rangee) {
    tendreLaBarre(rangee, enfants, milieuDe(rangee, enfants), rang - 1);
    decaler(rangee, milieu - milieuDe(rangee, enfants));
    ecarter(rangee, bloc, sens, ENTRE.familles);
  }
  if (conjoint) {
    const sien = fonderSesFoyers(chantier, conjoint, { rang, cote, sauf: foyer.id, versant, murs });
    chantier.allies.push({ id: conjoint, rang, cote: versant });
    const demi = gens.get(conjoint).largeur / 2;
    decaler(sien, libre + sens * (ENTRE.epoux + demi) - xDe(sien, conjoint));
    ecarter(sien, bloc, sens, ENTRE.voisins);
    if (rangee) ecarter(sien, rangee, sens, ENTRE.familles);
    milieu = (libre + xDe(sien, conjoint) - sens * demi) / 2;
    joindre(bloc, sien);
  }
  if (rangee) joindre(bloc, rangee);
  const parents = [id, conjoint].filter(Boolean);
  if (!enfants.length && parents.length < 2) return;
  bloc.foyers.set(foyer.id, { id: foyer.id, x: milieu, rang, parents, enfants });
  if (rangee) tendreLaBarre(bloc, enfants, milieu, rang - 1);
}

/** Les enfants d'un couple, côte à côte. Si un mur les gêne, ils lui sont confiés et « rangee » est absente. */
function batirRangee(chantier, foyer, { rang, murs, versant }) {
  let mur = murs;
  while (mur && mur.rang !== rang) mur = mur.suite;
  const renvoyes = mur?.ferme === versant;
  const place = renvoyes ? oppose(versant) : versant;
  const blocs = batirEnfants(chantier, foyer, { rang, murs, versant: place });
  const enfants = blocs.map(({ id }) => id);
  if (!enfants.length) return { enfants };
  const [{ bloc: rangee }, ...suivants] = blocs;
  for (const { bloc } of suivants) joindre(rangee, contre(rangee, bloc, 'droite'));
  if (!renvoyes) return { enfants, rangee };
  tendreLaBarre(rangee, enfants, milieuDe(rangee, enfants), rang);
  mur.renvois.push({ foyer: foyer.id, rangee });
  return { enfants };
}

/** Pousse un bloc vers son côté jusqu'à ce qu'il ne touche plus l'autre. */
function ecarter(bloc, autre, sens, vide) {
  const place = sens > 0 ? jeu(autre, bloc, vide) : jeu(bloc, autre, vide);
  if (place < 0) decaler(bloc, -place * sens);
}

// --- Le relevé final

function relever({ cases, foyers }, reseau) {
  const parRang = Map.groupBy(cases.values(), place => place.rang);
  const rangs = [...parRang.keys()].sort((a, b) => b - a);
  for (const place of cases.values()) place.y = -place.rang * ETAGE;
  const places = [...cases.values()];
  const voies = repartirLesVoies([...foyers.values()], cases);
  return {
    cases,
    foyers: [...foyers.values()].map(foyer => ({
      ...foyer,
      y: -foyer.rang * ETAGE,
      voie: voies.get(foyer.id) ?? 0,
      contourne: estSepare(foyer, cases),
    })),
    lointains: liensLointains(cases, foyers, reseau),
    rangs: rangs.map(rang => ({ rang, y: -rang * ETAGE, ids: parRang.get(rang).map(place => place.id) })),
    bornes: {
      gauche: Math.min(...places.map(({ x, largeur }) => x - largeur / 2)),
      droite: Math.max(...places.map(({ x, largeur }) => x + largeur / 2)),
      haut: -rangs[0] * ETAGE - CASE.hauteur / 2,
      bas: -rangs.at(-1) * ETAGE + CASE.hauteur / 2,
    },
  };
}

/** Une voie par trait d'enfants : 0 pour les plus courts, puis 1, 2… pour ceux qui passeraient sur un autre. */
function repartirLesVoies(foyers, cases) {
  const traits = foyers
    .filter(foyer => foyer.enfants.length)
    .map(({ id, rang, x, enfants }) => {
      const places = [x, ...enfants.map(enfant => cases.get(enfant).x)];
      return { id, rang, gauche: Math.min(...places), droite: Math.max(...places) };
    })
    .sort((a, b) => a.droite - a.gauche - (b.droite - b.gauche));
  const voies = new Map();
  const seCroisent = (a, b) =>
    a.rang === b.rang && a.gauche < b.droite + ENTRE.voisins && b.gauche < a.droite + ENTRE.voisins;
  for (const trait of traits) {
    const prises = traits.filter(autre => seCroisent(trait, autre)).map(autre => voies.get(autre.id));
    let voie = 0;
    while (prises.includes(voie)) voie++;
    voies.set(trait.id, voie);
  }
  return voies;
}

/**
 * Les liens que les rangées ne peuvent pas montrer, quand deux branches se rejoignent : un parent ou un enfant
 * déjà placé ailleurs. Ils sont dessinés en pointillé, d'une case à l'autre.
 */
function liensLointains(cases, foyers, reseau) {
  const liens = [];
  for (const { id, pere, mere, enfants } of reseau.foyers.values()) {
    const place = foyers.get(id);
    const parents = parentsDe({ pere, mere });
    for (const enfant of enfants) {
      const montres = place?.enfants.includes(enfant) ? place.parents : [];
      for (const parent of parents) if (!montres.includes(parent)) liens.push({ de: parent, vers: enfant });
    }
    if (parents.length === 2 && place?.parents.length !== 2)
      liens.push({ de: pere, vers: mere, epoux: true });
  }
  return liens.filter(({ de, vers }) => cases.has(de) && cases.has(vers));
}

/** Vrai si une autre case se trouve entre les deux conjoints : leur trait doit la contourner. */
function estSepare({ parents }, cases) {
  if (parents.length < 2) return false;
  const [a, b] = parents.map(id => cases.get(id));
  const entre = c => c.rang === a.rang && (c.x - a.x) * (c.x - b.x) < 0;
  return [...cases.values()].some(entre);
}
