// Où écrire chaque nom : contre son bourgeon, du côté où il gêne le moins les autres noms, les bourgeons
// voisins et les grandes branches. Tout est en pixels, pour l'arbre vu de face.
import { borne } from './scene.js';

const ECART = { dessous: 12, dessus: 12, cote: 15 }; // entre un bourgeon et son nom
const DEMI_LIGNE = 13; // à côté de son bourgeon, la première ligne d'un nom est à sa hauteur
const GLISSEMENTS = [0, -0.2, 0.2, -0.42, 0.42]; // dessus ou dessous, en part de la largeur du nom
const DECALAGES = [0, -9, 9, -18, 18]; // à côté : pixels, un peu plus haut ou plus bas que son bourgeon
const GLISSEMENTS_D_UN_TITRE = [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3, -0.42, 0.42];
const RANGEES = [0, 1]; // au-dessus des cimes, les titres serrés se répartissent sur deux rangées
const RECULS = [0, 24, 48]; // pixels : faute de place, un nom s'écarte, et un trait le relie à son bourgeon
const MARGE_DU_MOTEUR = 2; // la boîte d'un nom commence un peu plus haut que lui
const DOUTE = 14; // un bourgeon à peine plus loin que le sien fait déjà hésiter
const DOUTE_DU_RIVAL = 4;
const AIR = { cote: 6, hauteur: 4 }; // entre deux étiquettes, marges comprises
const MARGE_D_UN_TRAIT = -7; // un trait peut passer dans la marge d'un nom, sans toucher ses lettres
// combinaisons de places menées de front, les moins chères ; plus pour les titres, qui se gênent tous
const ESSAIS_GARDES = { titre: 300, nom: 48 };
const PAR_PLACE = 1 / 8; // part que peut prendre une même place, pour que le nom suivant ait aussi la sienne

// Ce que coûte une place
const PRIX = {
  secondChoix: 6, // un autre côté que celui qu'il préfère
  glissement: 12, // pour un glissement d'une largeur entière
  rangee: 10, // un titre de la rangée du haut
  decalage: 0.7, // pour chaque pixel plus haut ou plus bas que son bourgeon
  recul: 0.8, // pour chaque pixel dont un nom s'écarte
  bourgeonVoisin: 9, // un bourgeon sans nom, plus près de ce nom que le sien…
  ancetreVoisin: 20, // … ou celui d'un ancêtre sans nom…
  nommeVoisin: 45, // … ou un bourgeon qui a son propre nom : on se tromperait de personne
  mauvaisSens: 40, // du côté de l'autre, dans un couple
  rival: 400, // plus près du bourgeon de son rival que du sien : tout vaut mieux, même s'écarter
  bois: 7, // chaque point d'une autre grande branche sous le nom…
  sonBois: 2, // … ou de la sienne
  // seulement si se taire serait pire : voir SILENCE dans chene-plan-ensemble.js et chene-plan-choisi.js
  bourgeonCouvert: 3000, // le nom cache un bourgeon qui a le sien : en le touchant, on ouvrirait l'autre
  // jamais, tant que l'on peut se taire
  chevauchement: 1e6,
  debord: 1e6,
};

/**
 * noms : { cle, id, x, y, largeur, hauteur, marge, cote, place, silence }, dans l'ordre où on les place.
 * (x, y) : son bourgeon ; marge : de chaque côté du texte ; cote : 'dessous', 'dessus' ou 'cote', celui qu'il
 * préfère, ou 'cime' pour un titre au-dessus du feuillage ; ecarte : ce qu'il manque s'il doit en changer ;
 * sens : −1 ou 1 s'il préfère la gauche ou la droite ; ecarts : ses propres distances, au lieu de ECART ;
 * recul : ce que lui coûte chaque pixel dont il s'écarte, au lieu de PRIX.recul ;
 * rival : id de la personne avec qui on ne doit surtout pas le confondre ;
 * plafond : hauteur de l'écran que son bord du haut ne doit pas dépasser ;
 * place : { dx, dy } si elle est imposée ;
 * silence : ce qu'il coûte de ne pas l'écrire, si l'on préfère cela à un mauvais endroit ;
 * facultatif : se taire ne compte pas alors comme un manque.
 * voisins : { id, x, y, nomme, ancetre }, les bourgeons ; bois : { id, x, y, rayon }, points des branches ;
 * cadre : { gauche, droite, haut, bas, pris }, la zone libre, moins les rectangles « pris ».
 * Rend { places, manque } ; places : par clé, { dx, dy } du bourgeon au milieu du haut du nom, ou null ;
 * manque : 0 si chaque nom est écrit sans rien gêner, plus grand à mesure que la place manque.
 */
export function choisirLesPlaces({ noms, voisins, bois, cadre }) {
  let essais = [{ prix: 0, manque: 0, places: [], boites: cadre.pris }];
  for (const nom of noms) {
    const choix = evaluerLesPlaces(nom, voisins, bois, cadre);
    const suites = essais.flatMap(essai => choix.map(ajout => estimer(essai, ajout)));
    suites.sort((a, b) => a.prix - b.prix);
    essais = garder(suites, nom.titre ? ESSAIS_GARDES.titre : ESSAIS_GARDES.nom).map(poursuivre);
  }
  const [{ places, manque }] = essais;
  return { places: new Map(noms.map(({ cle }, i) => [cle, places[i]])), manque };
}

/** Ce que coûterait cet essai avec un nom de plus. */
function estimer(essai, ajout) {
  const gene = ajout.manque + prixDesNoms(ajout.prises, essai.boites);
  return { essai, ajout, prix: essai.prix + ajout.prix + gene, manque: essai.manque + gene };
}

/** Les moins chers, sans qu'une même place du dernier nom les occupe tous. */
function garder(suites, nombre) {
  const parPlace = new Map();
  const retenus = suites.filter(({ ajout }) => {
    const deja = parPlace.get(ajout) ?? 0;
    parPlace.set(ajout, deja + 1);
    return deja < nombre * PAR_PLACE;
  });
  return retenus.slice(0, nombre);
}

function poursuivre({ essai: { places, boites }, ajout, prix, manque }) {
  return { prix, manque, places: [...places, ajout.place], boites: [...boites, ...ajout.prises] };
}

/** Chaque place possible d'un nom, les boîtes qu'il y prend, et son prix avant de compter les autres noms. */
function evaluerLesPlaces(nom, voisins, bois, cadre) {
  const { plafond = -Infinity } = nom;
  const possibles = placesPossibles(nom, cadre).filter(({ place }) => nom.y + place.dy >= plafond);
  const choix = possibles.map(({ place, prix, manque = 0 }) => {
    const boite = boiteDe(nom, place);
    const voisinage = nom.cote === 'cime' ? 0 : prixDesVoisins(nom, boite, voisins);
    return {
      place,
      prises: place.relie ? [boite, traitVers(nom, boite)] : [boite],
      prix: prix + voisinage + prixDuBois(nom, boite, bois),
      manque: manque + prixDuCadre(boite, cadre) + prixDesCouverts(nom, boite, voisins),
    };
  });
  if (!nom.silence) return choix;
  const entiers = choix.filter(({ manque }) => manque < PRIX.debord);
  const [prix, manque] = nom.facultatif ? [nom.silence, 0] : [0, nom.silence];
  return [...entiers, { place: null, prises: [], prix, manque }];
}

function placesPossibles(nom, cadre) {
  if (nom.place) return [{ place: nom.place, prix: 0 }];
  if (nom.cote === 'cime') return placesSurLaCime(nom, cadre);
  const { largeur, hauteur, cote, ecarte = 0, sens = 0, ecarts = ECART } = nom;
  const prixDuRecul = nom.recul ?? PRIX.recul;
  return RECULS.flatMap(recul => {
    const placer = (cotePris, dx, dy, prix = 0) => ({
      place: { dx, dy, relie: recul > 0 },
      prix:
        prix +
        (cotePris === cote ? 0 : PRIX.secondChoix) +
        prixDuRecul * recul +
        (sens * dx < 0 ? PRIX.mauvaisSens : 0),
      manque: cotePris === cote ? 0 : ecarte,
    });
    const aCote = largeur / 2 + ecarts.cote + recul;
    return [
      ...(recul ? [0] : DECALAGES).flatMap(decalage =>
        [-aCote, aCote].map(dx =>
          placer('cote', dx, decalage - DEMI_LIGNE, PRIX.decalage * Math.abs(decalage)),
        ),
      ),
      ...glissementsDe(nom, cadre).flatMap(({ dx, prix }) => [
        placer('dessous', dx, ecarts.dessous + recul, prix),
        placer('dessus', dx, -hauteur - ecarts.dessus - recul, prix),
      ]),
    ];
  });
}

function placesSurLaCime(nom, cadre) {
  const etage = nom.hauteur + MARGE_DU_MOTEUR + AIR.hauteur + 1;
  return RANGEES.flatMap(rangee =>
    glissementsDe(nom, cadre, GLISSEMENTS_D_UN_TITRE).map(({ dx, prix }) => ({
      place: { dx, dy: -nom.hauteur - nom.ecart - rangee * etage, relie: true },
      prix: prix + rangee * PRIX.rangee,
    })),
  );
}

/** Un nom posé dessus ou dessous glisse un peu, sans sortir du cadre ni quitter l'aplomb de son bourgeon. */
function glissementsDe({ x, largeur, marge }, cadre, parts = GLISSEMENTS) {
  const demi = largeur / 2;
  return parts.map(part => {
    const milieu = borne(x + part * largeur, cadre.gauche + marge + demi, cadre.droite - marge - demi);
    const dx = borne(milieu - x, -demi, demi);
    return { dx, prix: (PRIX.glissement * Math.abs(dx)) / largeur };
  });
}

/** Le texte, et sa marge de chaque côté. */
function boiteDe({ x, y, largeur, hauteur, marge }, { dx, dy }) {
  const milieu = x + dx;
  return {
    gauche: milieu - largeur / 2,
    droite: milieu + largeur / 2,
    haut: y + dy - MARGE_DU_MOTEUR,
    bas: y + dy + hauteur,
    marge,
  };
}

/** Le trait qui relie à son bourgeon un nom qui s'en écarte : aucun autre nom ne doit le couper. */
function traitVers({ x, y }, { gauche, droite, haut, bas }) {
  const boutX = borne(x, gauche, droite);
  const boutY = borne(y, haut, bas);
  return {
    gauche: Math.min(x, boutX),
    droite: Math.max(x, boutX),
    haut: Math.min(y, boutY),
    bas: Math.max(y, boutY),
    marge: MARGE_D_UN_TRAIT,
  };
}

function prixDuCadre({ gauche, droite, haut, bas, marge }, cadre) {
  const dedans =
    gauche - marge >= cadre.gauche - 0.5 &&
    droite + marge <= cadre.droite + 0.5 &&
    haut >= cadre.haut &&
    bas <= cadre.bas;
  return dedans ? 0 : PRIX.debord;
}

function prixDesNoms(prises, dejaPrises) {
  let prix = 0;
  for (const a of prises) {
    for (const b of dejaPrises) {
      const air = AIR.cote + a.marge + b.marge;
      const deCote = b.gauche < a.droite + air && b.droite > a.gauche - air;
      if (deCote && b.haut < a.bas + AIR.hauteur && b.bas > a.haut - AIR.hauteur) prix += PRIX.chevauchement;
    }
  }
  return prix;
}

function prixDuBois(nom, boite, bois) {
  const dessous = bois.filter(point => distance(boite, point) <= point.rayon);
  return dessous.reduce((somme, { id }) => somme + (id === nom.id ? PRIX.sonBois : PRIX.bois), 0);
}

function prixDesCouverts(nom, boite, voisins) {
  const couverts = voisins.filter(v => v.nomme && v.id !== nom.id && distance(boite, v) === 0);
  return couverts.length * PRIX.bourgeonCouvert;
}

/** Le bourgeon le plus proche d'un nom doit être le sien, et nettement si l'autre aussi porte un nom. */
function prixDesVoisins(nom, boite, voisins) {
  const leSien = distance(boite, nom);
  let prix = 0;
  for (const voisin of voisins) {
    if (voisin.id === nom.id) continue;
    const ecart = distance(boite, voisin) - leSien;
    if (voisin.id === nom.rival) prix += PRIX.rival * borne(1 - ecart / DOUTE_DU_RIVAL, 0, 1);
    if (voisin.nomme) prix += PRIX.nommeVoisin * borne(1 - ecart / DOUTE, 0, 1);
    else if (ecart < 0) prix += voisin.ancetre ? PRIX.ancetreVoisin : PRIX.bourgeonVoisin;
  }
  return prix;
}

/** Du point au bord du rectangle ; 0 s'il est dedans. */
function distance({ gauche, droite, haut, bas }, { x, y }) {
  return Math.hypot(Math.max(gauche - x, 0, x - droite), Math.max(haut - y, 0, y - bas));
}
