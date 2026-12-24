// L'arbre classique, à plat : la place de chaque personne et le passage de chaque trait.
// Une rangée par génération, les plus anciens en haut. Les frères et sœurs d'un père vont à sa gauche, ceux
// d'une mère à sa droite : les deux époux restent côte à côte, au-dessus de leurs enfants.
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
 * - foyers : { id, parents, enfants, x, y, rang } ; x est le milieu du couple, d'où descend le trait ;
 * - bornes : { gauche, droite, haut, bas } ;
 * - rangs : { rang, y, ids }, de haut en bas.
 * Les grands-parents encore inconnus ont leur case, avec l'identifiant « attente-0 », « attente-1 »…
 */
export function disposerTableau(famille, visibles = null) {
  const reseau = nouer(famille, visibles);
  const chantier = { ...reseau, vus: new Set(), faits: new Set() };
  const bloc = batir(chantier, famille.racine.id, 0, null);
  for (const id of reseau.gens.keys()) {
    if (chantier.vus.has(id)) continue; // les personnes sans lien connu forment leur propre groupe, à droite
    joindre(bloc, aDroiteDe(bloc, batir(chantier, id, 0, null), 3 * ENTRE.familles));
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
  for (const { id, sexe, annee, gen } of P.values()) {
    const largeur = gen === null ? CASE.collateral : CASE.largeur;
    if (garde(id)) gens.set(id, { id, sexe, annee, largeur, origine: null, unions: [] });
  }
  for (const { id, mari, femme, enfants } of F.values()) {
    const foyer = { id, pere: garde(mari) ? mari : null, mere: garde(femme) ? femme : null };
    foyer.enfants = enfants.filter(garde).sort((a, b) => gens.get(a).annee - gens.get(b).annee);
    foyers.set(id, foyer);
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
  gens.set(id, { id, sexe, annee: 0, largeur: CASE.largeur, origine: null, unions: [] });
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

/** Pose un bloc juste à droite d'un autre, au plus près. */
function aDroiteDe(gauche, bloc, vide = ENTRE.voisins) {
  const place = jeu(gauche, bloc, vide);
  return decaler(bloc, Number.isFinite(place) ? -place : 0);
}

// --- Bâtir une famille

/**
 * Le bloc d'une personne et de tous ceux qu'elle amène : ses conjoints, leurs enfants, puis ses frères et
 * sœurs, ses parents et tout ce qu'il y a au-dessus.
 * @param cote 'gauche' pour un père (les siens vont à gauche), 'droite' pour une mère, null sinon
 * @param sauf foyer d'où l'on vient, déjà placé par ailleurs
 */
function batir(chantier, id, rang, cote, sauf = null) {
  const { gens, foyers, vus, faits } = chantier;
  vus.add(id);
  const bloc = fonderSesFoyers(chantier, id, rang, cote, sauf);
  const origine = foyers.get(gens.get(id).origine);
  if (!origine || faits.has(origine.id) || !parentsDe(origine).some(parent => !vus.has(parent))) return bloc;
  faits.add(origine.id);
  const fratrie = origine.enfants.filter(enfant => enfant === id || !vus.has(enfant));
  const rangee = alignerFratrie(chantier, { id, bloc, fratrie, rang, cote });
  return coiffer(chantier, { rangee, origine, fratrie, rang });
}

/** Les frères et sœurs dans l'ordre des naissances ; un père reste au bord droit, une mère au bord gauche. */
function alignerFratrie(chantier, { id, bloc, fratrie, rang, cote }) {
  const autres = fratrie.filter(enfant => enfant !== id);
  const ordre = { gauche: [...autres, id], droite: [id, ...autres] }[cote] ?? fratrie;
  const blocs = ordre.map(enfant => (enfant === id ? bloc : batir(chantier, enfant, rang, null)));
  return blocs.reduce((rangee, suivant) => joindre(rangee, aDroiteDe(rangee, suivant)));
}

/** Pose les parents, et tout ce qu'ils amènent, au-dessus de leurs enfants. */
function coiffer(chantier, { rangee, origine, fratrie, rang }) {
  const { vus } = chantier;
  const milieu = milieuDe(rangee, fratrie);
  tendreLaBarre(rangee, fratrie, milieu, rang);
  const pere = origine.pere && !vus.has(origine.pere) ? origine.pere : null;
  const mere = origine.mere && !vus.has(origine.mere) ? origine.mere : null;
  const duPere = pere && batir(chantier, pere, rang + 1, mere ? 'gauche' : null, origine.id);
  const deLaMere = mere && batir(chantier, mere, rang + 1, pere ? 'droite' : null, origine.id);
  if (!duPere || !deLaMere) {
    const seul = duPere || deLaMere;
    decaler(seul, milieu - xDe(seul, pere ?? mere));
    decaler(rangee, -Math.min(0, jeu(seul, rangee, ENTRE.voisins)));
    return conclure(joindre(rangee, seul), origine, fratrie, rang);
  }
  decaler(duPere, milieu - ENTRE.epoux / 2 - bordDroit(duPere, pere));
  decaler(deLaMere, milieu + ENTRE.epoux / 2 - bordGauche(deLaMere, mere));
  // les cousins peuvent gêner les enfants : chaque côté s'écarte juste ce qu'il faut
  decaler(duPere, Math.min(0, jeu(duPere, rangee, ENTRE.familles)));
  decaler(deLaMere, -Math.min(0, jeu(rangee, deLaMere, ENTRE.familles)));
  const manque = Math.min(0, jeu(duPere, deLaMere, ENTRE.voisins));
  decaler(duPere, manque / 2);
  decaler(deLaMere, -manque / 2);
  recentrer(rangee, {
    duPere,
    deLaMere,
    ecart: (bordDroit(duPere, pere) + bordGauche(deLaMere, mere)) / 2 - milieu,
  });
  return conclure(joindre(joindre(rangee, duPere), deLaMere), origine, fratrie, rang);
}

/** Ramène les enfants sous le milieu du couple, autant que leurs cousins le permettent. */
function recentrer(rangee, { duPere, deLaMere, ecart }) {
  const aGauche = Math.max(0, jeu(duPere, rangee, ENTRE.familles));
  const aDroite = Math.max(0, jeu(rangee, deLaMere, ENTRE.familles));
  decaler(rangee, Math.max(-aGauche, Math.min(aDroite, ecart)));
}

function conclure(bloc, { id, pere, mere }, fratrie, rang) {
  const parents = [pere, mere].filter(parent => bloc.cases.has(parent));
  const x = parents.length > 1 ? (bordDroit(bloc, pere) + bordGauche(bloc, mere)) / 2 : xDe(bloc, parents[0]);
  bloc.foyers.set(id, { id, x, rang: rang + 1, parents, enfants: fratrie });
  tendreLaBarre(bloc, fratrie, x, rang);
  return bloc;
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
function fonderSesFoyers(chantier, id, rang, cote, sauf) {
  const { gens, foyers, faits } = chantier;
  const { sexe, unions } = gens.get(id);
  const bloc = creerBloc(gens.get(id), rang);
  const aFonder = unions.filter(cle => cle !== sauf && !faits.has(cle)).map(cle => foyers.get(cle));
  for (const foyer of aFonder) faits.add(foyer.id);
  aFonder.forEach((foyer, n) => {
    const premierADroite = cote ? cote === 'droite' : sexe !== 'F';
    const aDroite = cote || n > 1 ? premierADroite : premierADroite === (n === 0);
    fonder(chantier, { bloc, foyer, id, rang, sens: aDroite ? 1 : -1 });
  });
  return bloc;
}

/** Ajoute au bloc un conjoint, d'un côté ou de l'autre, et les enfants de ce couple. */
function fonder(chantier, { bloc, foyer, id, rang, sens }) {
  const { gens, vus } = chantier;
  const conjoint = parentsDe(foyer).find(parent => parent !== id && !vus.has(parent));
  const enfants = foyer.enfants.filter(enfant => !vus.has(enfant));
  const x = xDe(bloc, id);
  const bord = bloc.bords.get(2 * rang);
  const libre = sens > 0 ? bord.droite : bord.gauche;
  const rangee = enfants.length
    ? enfants
        .map(enfant => batir(chantier, enfant, rang - 1, null))
        .reduce((tous, suivant) => joindre(tous, aDroiteDe(tous, suivant)))
    : null;
  let milieu = conjoint ? libre + (sens * ENTRE.epoux) / 2 : x;
  if (rangee) {
    tendreLaBarre(rangee, enfants, milieuDe(rangee, enfants), rang - 1);
    decaler(rangee, milieu - milieuDe(rangee, enfants));
    ecarter(rangee, bloc, sens, ENTRE.familles);
  }
  if (conjoint) {
    const sien = batir(chantier, conjoint, rang, sens > 0 ? 'droite' : 'gauche', foyer.id);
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
  if (enfants.length) tendreLaBarre(bloc, enfants, milieu, rang - 1);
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
  return {
    cases,
    foyers: [...foyers.values()].map(foyer => ({
      ...foyer,
      y: -foyer.rang * ETAGE,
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
