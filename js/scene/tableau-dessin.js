// Le dessin de l'arbre classique : les rangées, les traits, les cases et les pastilles.
// Tout est en unités de l'arbre (voir CASE dans genealogie/tableau.js) ; la vue dit combien de pixels fait
// une unité. De loin, les noms grossissent dans leur case, puis laissent la place aux grands noms de famille.
import { CASE, ETAGE } from '../genealogie/tableau.js';

const NUIT = '#0c0a08';
const OR = '#e8bf72';
const OR_RVB = '232, 191, 114';
const CREME = '#f7efdf';
const SABLE = '#cdbfa5';
const DISCRET = '#9d8f76';
const BRUN = '#241703';
const FOND = { ancetre: '#241c12', collateral: '#16120d', survol: '#33270f' };
const TEXTE = '"Source Serif 4", Georgia, serif';
const TITRES = '"Cormorant Garamond", Georgia, serif';

const BARRE = 84; // sous le milieu du couple : hauteur du trait qui porte les enfants
const VOIES = [0, -9, 9, -18, 18]; // écart de hauteur de ces traits, pour que deux familles ne se confondent pas
export const PASTILLE = { sousLeCouple: 60, rayon: 13 };
const LIGNES = { prenom: -24, nom: -5, dates: 14, lieu: 30 }; // hauteurs dans la case, à partir de son milieu
const TAILLES = { prenom: 17, nom: 14.5, dates: 14, lieu: 12, sosa: 10.5 };
const LISIBLE = 12.5; // px : en dessous, les noms grossissent dans leur case
const NOMS = 0.24; // zoom à partir duquel les noms s'écrivent ; en dessous, la case prend leur couleur
const DETAILS = 0.82; // zoom à partir duquel les dates s'écrivent
const LIEUX = 0.98;
export const PASTILLES_VISIBLES = 0.32;
const REGLE_EN_LETTRES = 0.5; // zoom sous lequel une génération n'a plus que son numéro
const GRANDS_NOMS = 0.4; // zoom sous lequel les noms de famille s'écrivent en grand
const ESTOMPE = 0.2;

const police = (taille, graisse = 400, famille = TEXTE, style = '') =>
  `${style} ${graisse} ${Math.round(taille * 4) / 4}px ${famille}`.trim();

// --- Ce que l'on écrit dans une case, mesuré une fois pour toutes

/** Prépare les textes d'une personne et leur largeur pour une taille de 100. */
export function preparerCase(crayon, p, { couleur, racine }) {
  const dates = [dater('°', p.naissance?.date), p.deces && (dater('†', p.deces.date) || '† ?')].filter(
    Boolean,
  );
  const contenu = {
    prenom: p.usuel || p.prenoms?.[0] || '?',
    nom: (p.nom || 'nom inconnu').toLocaleUpperCase('fr'),
    dates: dates.join('   '),
    lieu: ecrireLieu(crayon, p.naissance?.ou ?? p.deces?.ou),
    sosa: p.sosa ? String(p.sosa) : '',
  };
  return { p, ...contenu, couleur, racine, sexe: p.sexe, mesures: mesurer(crayon, contenu) };
}

/** « Longes (Rhône) », ou « Saint-Martin-en-Haut » seul quand le département ne tient pas dans la case. */
function ecrireLieu(crayon, lieu) {
  if (!lieu) return '';
  crayon.font = police(TAILLES.lieu, 400, TEXTE, 'italic');
  return crayon.measureText(lieu.court).width <= CASE.collateral - 30 ? lieu.court : lieu.ville;
}

/** « ° 1864 », « † ~1890 » quand l'année est approchée ; rien si elle est inconnue. */
const dater = (signe, date) => (date?.annee ? `${signe} ${date.approx ? '~' : ''}${date.annee}` : '');

/** La case d'un grand-parent encore inconnu. */
export function preparerAttente(crayon, lignee) {
  const lui = lignee.attente.lien === 'pere';
  const contenu = { prenom: lui ? 'Son père' : 'Sa mère', nom: 'à compléter', dates: '', lieu: '', sosa: '' };
  return {
    attente: lignee,
    ...contenu,
    couleur: OR,
    sexe: lui ? 'M' : 'F',
    mesures: mesurer(crayon, contenu),
  };
}

function mesurer(crayon, { prenom, nom, dates, lieu }) {
  const largeur = (texte, graisse, style) => {
    crayon.font = police(100, graisse, TEXTE, style);
    return crayon.measureText(texte).width / 100;
  };
  return {
    prenom: largeur(prenom, 600),
    nom: largeur(nom, 600),
    dates: largeur(dates, 400),
    lieu: largeur(lieu, 400, 'italic'),
  };
}

// --- L'image entière

/**
 * Dessine une image. « vue » : { x, y, z, l, h, finesse } ; x, y est le point de l'arbre au milieu de l'écran.
 * « etat » vient de tableau.js : cases, foyers, pastilles, rangs, trajet, eclats…
 */
export function peindre(crayon, vue, etat) {
  const { l, h, finesse } = vue;
  crayon.setTransform(finesse, 0, 0, finesse, 0, 0);
  crayon.clearRect(0, 0, l, h);
  poserLaVue(crayon, vue);
  const cadre = cadreDe(vue);
  peindreQuadrillage(crayon, vue, cadre);
  peindreRangees(crayon, etat, cadre);
  surLEcran(crayon, vue, () => peindreRegle(crayon, vue, etat));
  peindreTraits(crayon, vue, etat, cadre);
  peindreTrajet(crayon, vue, etat);
  crayon.textAlign = 'center';
  crayon.textBaseline = 'middle';
  for (const place of etat.cases.values()) {
    if (place.presence > 0.01 && estDansLeCadre(place, cadre)) peindreCase(crayon, vue, etat, place);
  }
  if (vue.z >= PASTILLES_VISIBLES) {
    for (const pastille of etat.pastilles) peindrePastille(crayon, vue, etat, pastille);
  }
  if (vue.z < GRANDS_NOMS) surLEcran(crayon, vue, () => peindreGrandsNoms(crayon, vue, etat));
  crayon.globalAlpha = 1;
  crayon.setTransform(finesse, 0, 0, finesse, 0, 0);
}

/** Dessine en pixels de l'écran au lieu des unités de l'arbre. */
function surLEcran(crayon, vue, dessiner) {
  crayon.setTransform(vue.finesse, 0, 0, vue.finesse, 0, 0);
  dessiner();
  poserLaVue(crayon, vue);
}

function poserLaVue(crayon, { x, y, z, l, h, finesse }) {
  const echelle = z * finesse;
  crayon.setTransform(echelle, 0, 0, echelle, (l / 2 - x * z) * finesse, (h / 2 - y * z) * finesse);
}

/** La partie de l'arbre que montre l'écran. */
function cadreDe({ x, y, z, l, h }) {
  const [demiL, demiH] = [l / 2 / z, h / 2 / z];
  return { gauche: x - demiL, droite: x + demiL, haut: y - demiH, bas: y + demiH };
}

const estDansLeCadre = ({ x, y, largeur }, { gauche, droite, haut, bas }) =>
  x + largeur > gauche && x - largeur < droite && y + CASE.hauteur > haut && y - CASE.hauteur < bas;

/** Un papier millimétré très discret, qui s'efface quand on s'éloigne. */
function peindreQuadrillage(crayon, { z }, { gauche, droite, haut, bas }) {
  const force = Math.min(1, (z - 0.25) / 0.5);
  if (force <= 0) return;
  const pas = ETAGE / 4;
  crayon.beginPath();
  for (let x = Math.ceil(gauche / pas) * pas; x < droite; x += pas) {
    crayon.moveTo(x, haut);
    crayon.lineTo(x, bas);
  }
  for (let y = Math.ceil(haut / pas) * pas; y < bas; y += pas) {
    crayon.moveTo(gauche, y);
    crayon.lineTo(droite, y);
  }
  crayon.lineWidth = 0.7 / z;
  crayon.strokeStyle = `rgba(${OR_RVB}, ${0.045 * force})`;
  crayon.stroke();
}

/** Une génération sur deux est à peine plus claire : l'œil suit la rangée. */
function peindreRangees(crayon, { rangs }, { gauche, droite, haut, bas }) {
  crayon.fillStyle = `rgba(${OR_RVB}, .035)`;
  for (const { rang, y } of rangs) {
    if (rang % 2 || y + ETAGE < haut || y - ETAGE > bas) continue;
    crayon.fillRect(gauche, y - ETAGE / 2, droite - gauche, ETAGE);
  }
}

// --- Les traits

/** Les points par où passe le trait d'un enfant à un de ses parents, de milieu de case à milieu de case. */
export function cheminEnfantParent(enfant, foyer, parent) {
  const barre = hauteurDeLaBarre(foyer);
  return [
    [enfant.x, enfant.y],
    [enfant.x, barre],
    [foyer.x, barre],
    [foyer.x, hauteurDuCouple(foyer)],
    ...(foyer.contourne ? [[parent.x, hauteurDuCouple(foyer)]] : []),
    [parent.x, parent.y],
  ];
}

const hauteurDeLaBarre = foyer => foyer.y + BARRE + VOIES[foyer.voie % VOIES.length];

/** Un troisième conjoint est plus loin sur la rangée : son trait passe sous les cases qui les séparent. */
export const hauteurDuCouple = foyer => foyer.y + (foyer.contourne ? CASE.hauteur / 2 + 9 : 0);

function peindreTraits(crayon, vue, etat, cadre) {
  const { cases, foyers, eclairer } = etat;
  crayon.lineCap = 'round';
  crayon.lineJoin = 'round';
  const epaisseur = Math.max(1.5, 0.8 / vue.z);
  for (const foyer of foyers) {
    if (foyer.y > cadre.bas + ETAGE || foyer.y + ETAGE < cadre.haut) continue;
    const parents = foyer.parents.map(id => cases.get(id));
    const enfants = foyer.enfants.map(id => cases.get(id));
    const presence = Math.min(...parents.map(p => p.presence), foyer.presence);
    crayon.globalAlpha = presence * Math.max(...[...parents, ...enfants].map(eclairer), 0.3) * 0.72;
    crayon.strokeStyle = OR;
    crayon.lineWidth = epaisseur;
    if (parents.length > 1) unir(crayon, foyer, parents);
    if (enfants.length) descendre(crayon, foyer, enfants);
    if (foyer.divorce && parents.length > 1) barrer(crayon, foyer, epaisseur);
    if (vue.z >= DETAILS && foyer.annee && parents.length > 1) ecrireAnnee(crayon, foyer);
  }
  peindreLiensLointains(crayon, etat, epaisseur);
  crayon.globalAlpha = 1;
}

/** Le signe « = » du mariage, tendu d'une case à l'autre. */
function unir(crayon, foyer, [a, b]) {
  const y = hauteurDuCouple(foyer);
  crayon.beginPath();
  for (const ecart of [-2.4, 2.4]) {
    if (foyer.contourne) {
      crayon.moveTo(a.x - ecart, a.y);
      crayon.lineTo(a.x - ecart, y + ecart);
      crayon.lineTo(b.x + ecart, y + ecart);
      crayon.lineTo(b.x + ecart, b.y);
    } else {
      crayon.moveTo(a.x, y + ecart);
      crayon.lineTo(b.x, y + ecart);
    }
  }
  crayon.stroke();
}

/** Après un divorce, le « = » est barré : « ≠ ». */
function barrer(crayon, foyer, epaisseur) {
  const y = hauteurDuCouple(foyer);
  crayon.beginPath();
  crayon.moveTo(foyer.x - 6, y + 11);
  crayon.lineTo(foyer.x + 6, y - 11);
  crayon.lineWidth = 1.5 * epaisseur;
  crayon.strokeStyle = CREME;
  crayon.stroke();
}

/** Du couple à ses enfants : un trait qui descend, une barre, puis un trait par enfant. */
function descendre(crayon, foyer, enfants) {
  const barre = hauteurDeLaBarre(foyer);
  const depart = hauteurDuCouple(foyer) + (foyer.parents.length > 1 ? 2.4 : 0);
  const rayon = 9;
  crayon.beginPath();
  crayon.moveTo(foyer.x, depart);
  crayon.lineTo(foyer.x, barre);
  for (const enfant of enfants) {
    if (enfant.presence < 0.01) continue;
    const ecart = enfant.x - foyer.x;
    const bas = barre + (enfant.y - CASE.hauteur / 2 - barre) * enfant.presence;
    crayon.moveTo(foyer.x, barre);
    if (Math.abs(ecart) > rayon) {
      crayon.lineTo(enfant.x - Math.sign(ecart) * rayon, barre);
      crayon.quadraticCurveTo(enfant.x, barre, enfant.x, barre + rayon);
    } else crayon.lineTo(enfant.x, barre);
    crayon.lineTo(enfant.x, bas);
  }
  crayon.stroke();
}

function ecrireAnnee(crayon, foyer) {
  crayon.font = police(11, 500);
  crayon.textAlign = 'center';
  crayon.textBaseline = 'middle';
  crayon.fillStyle = CREME;
  crayon.fillText(foyer.annee, foyer.x, hauteurDuCouple(foyer) - (foyer.divorce ? 20 : 12));
}

/** Deux branches qui se rejoignent : un pointillé d'une case à l'autre. */
function peindreLiensLointains(crayon, { cases, lointains }, epaisseur) {
  if (!lointains.length) return;
  crayon.setLineDash([6, 6]);
  crayon.lineWidth = epaisseur;
  crayon.strokeStyle = SABLE;
  crayon.globalAlpha = 0.5;
  crayon.beginPath();
  for (const { de, vers } of lointains) {
    const [a, b] = [cases.get(de), cases.get(vers)];
    crayon.moveTo(a.x, a.y);
    crayon.bezierCurveTo(a.x, (a.y + b.y) / 2, b.x, (a.y + b.y) / 2, b.x, b.y);
  }
  crayon.stroke();
  crayon.setLineDash([]);
}

/** Le chemin de la racine à la personne choisie : un trait d'or qui avance, une étincelle à sa pointe. */
function peindreTrajet(crayon, { z }, { trajet }) {
  if (!trajet || trajet.avance <= 0 || trajet.points.length < 2) return;
  const { points, avance } = trajet;
  const longueurs = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
  let reste = longueurs.reduce((somme, n) => somme + n, 0) * avance;
  let pointe = points[0];
  crayon.beginPath();
  crayon.moveTo(...pointe);
  for (let i = 0; i < longueurs.length && reste > 0; i++) {
    const part = longueurs[i] ? Math.min(1, reste / longueurs[i]) : 1;
    pointe = points[i].map((depart, axe) => depart + (points[i + 1][axe] - depart) * part);
    crayon.lineTo(...pointe);
    reste -= longueurs[i];
  }
  crayon.lineCap = 'round';
  crayon.lineJoin = 'round';
  crayon.strokeStyle = `rgba(${OR_RVB}, .22)`;
  crayon.lineWidth = Math.max(11, 6 / z);
  crayon.stroke();
  crayon.strokeStyle = '#ffdf9e';
  crayon.lineWidth = Math.max(3.4, 2 / z);
  crayon.stroke();
  if (avance >= 1) return;
  crayon.beginPath();
  crayon.arc(...pointe, Math.max(7, 4 / z), 0, 2 * Math.PI);
  crayon.fillStyle = '#fff3d6';
  crayon.fill();
}

// --- Les cases

function peindreCase(crayon, vue, etat, place) {
  const { contenu, x, y, largeur, presence } = place;
  const { z } = vue;
  const choisie = etat.selection === place.id;
  const survolee = etat.survol === place.id;
  const surLeTrajet = etat.surLeTrajet.has(place.id);
  const echelle = 0.86 + 0.14 * presence + (choisie ? 0.05 * etat.ouverture : 0);
  crayon.save();
  crayon.translate(x, y);
  crayon.scale(echelle, echelle);
  crayon.globalAlpha = presence;
  tracerCase(crayon, contenu, largeur);
  crayon.fillStyle = NUIT; // les traits passent derrière la case, même estompée
  crayon.fill();
  crayon.globalAlpha = presence * (ESTOMPE + (1 - ESTOMPE) * place.eclat);
  if (choisie) entourer(crayon, contenu, largeur, etat.battement);
  tracerCase(crayon, contenu, largeur);
  crayon.fillStyle = fondDe(crayon, contenu, { survolee, z });
  crayon.fill();
  crayon.lineWidth = Math.max(contenu.sosa ? 1.8 : 1.1, (choisie || surLeTrajet ? 2 : 0.9) / z);
  if (contenu.attente) crayon.setLineDash([7, 6]);
  crayon.strokeStyle = choisie || surLeTrajet ? '#ffdf9e' : contenu.couleur;
  crayon.stroke();
  crayon.setLineDash([]);
  ecrireCase(crayon, contenu, { z, largeur });
  crayon.restore();
}

/** Un homme a une case à angles droits, une femme une case aux bouts ronds : l'usage des arbres scientifiques. */
function tracerCase(crayon, { sexe }, largeur, marge = 0) {
  const [l, h] = [largeur + 2 * marge, CASE.hauteur + 2 * marge];
  const rayon = { M: 3, F: 26 }[sexe] ?? 12;
  crayon.beginPath();
  crayon.roundRect(-l / 2, -h / 2, l, h, rayon + marge);
}

function fondDe(crayon, contenu, { survolee, z }) {
  if (contenu.racine) {
    const dorure = crayon.createLinearGradient(0, -CASE.hauteur / 2, 0, CASE.hauteur / 2);
    dorure.addColorStop(0, '#f5dba4');
    dorure.addColorStop(1, '#e3b868');
    return dorure;
  }
  if (survolee) return FOND.survol;
  if (z < NOMS) return contenu.sosa ? contenu.couleur : `${contenu.couleur}66`;
  return contenu.sosa ? FOND.ancetre : FOND.collateral;
}

/** Deux anneaux autour de la personne choisie ; l'un s'élargit et s'efface, comme une onde. */
function entourer(crayon, contenu, largeur, battement) {
  crayon.save();
  tracerCase(crayon, contenu, largeur, 7);
  crayon.fillStyle = `rgba(${OR_RVB}, .2)`;
  crayon.fill();
  if (battement < 1) {
    crayon.globalAlpha *= 1 - battement;
    tracerCase(crayon, contenu, largeur, 7 + 34 * battement);
    crayon.lineWidth = 2.5;
    crayon.strokeStyle = '#ffdf9e';
    crayon.stroke();
  }
  crayon.restore();
}

function ecrireCase(crayon, contenu, { z, largeur }) {
  const { mesures, racine } = contenu;
  const place = largeur - 18;
  const clair = racine ? BRUN : CREME;
  const teinte = racine ? BRUN : contenu.couleur;
  if (contenu.sosa && z >= LIEUX) numeroter(crayon, contenu.sosa, largeur);
  if (z < DETAILS || (!contenu.dates && !contenu.lieu)) {
    ecrireEnGrand(crayon, contenu, { z, place, clair, teinte });
    return;
  }
  const taille = (base, mesure, large) => Math.min(base, large / Math.max(mesure, 0.01));
  const ecrire = (texte, y, base, mesure, couleur, graisse = 400, style = '') => {
    if (!texte) return;
    const large = style && contenu.sexe === 'F' ? place - 12 : place; // en bas, les coins ronds rognent
    crayon.font = police(taille(base, mesure, large), graisse, TEXTE, style);
    crayon.fillStyle = couleur;
    crayon.fillText(texte, 0, y);
  };
  const lieu = z >= LIEUX ? contenu.lieu : '';
  const descente = lieu ? 0 : 5; // sans lieu, le texte se recentre
  ecrire(contenu.prenom, LIGNES.prenom + descente, TAILLES.prenom, mesures.prenom, clair, 600);
  ecrire(contenu.nom, LIGNES.nom + descente, TAILLES.nom, mesures.nom, teinte, 600);
  ecrire(contenu.dates, LIGNES.dates + descente, TAILLES.dates, mesures.dates, racine ? BRUN : SABLE);
  ecrire(lieu, LIGNES.lieu, TAILLES.lieu, mesures.lieu, racine ? BRUN : DISCRET, 400, 'italic');
}

/** Seulement le prénom et le nom, aussi grands qu'il le faut pour rester lisibles. */
function ecrireEnGrand(crayon, { prenom, nom, mesures, attente }, { z, place, clair, teinte }) {
  if (z < NOMS) return;
  const voulue = Math.max(TAILLES.prenom, LISIBLE / z);
  const duPrenom = Math.min(voulue, 31, place / mesures.prenom);
  const duNom = Math.min(voulue * 0.88, 27, place / mesures.nom);
  const ecart = Math.max(10, (duPrenom + duNom) * 0.29);
  crayon.font = police(duPrenom, 600);
  crayon.fillStyle = clair;
  crayon.fillText(prenom, 0, -ecart);
  crayon.font = police(duNom, attente ? 400 : 600, TEXTE, attente ? 'italic' : '');
  crayon.fillStyle = teinte;
  crayon.fillText(nom, 0, ecart);
}

/** Le numéro Sosa : la racine porte le 1, un père le double de son enfant, une mère le double plus un. */
function numeroter(crayon, sosa, largeur) {
  crayon.font = police(TAILLES.sosa, 400);
  crayon.textAlign = 'right';
  crayon.fillStyle = DISCRET;
  crayon.fillText(sosa, largeur / 2 - 2, -CASE.hauteur / 2 - 9);
  crayon.textAlign = 'center';
}

// --- Les pastilles « + 5 »

/** Le centre d'une pastille dans l'arbre, ou null si sa personne n'est pas dessinée. */
export function centrePastille({ place, foyer, ancre }, { cases, foyerDe }) {
  const personne = cases.get(ancre);
  if (place === 'trait') {
    const trait = foyerDe.get(foyer);
    return trait && { x: trait.x, y: trait.y + PASTILLE.sousLeCouple, presence: trait.presence };
  }
  if (!personne) return null;
  const sens = place === 'dessous' ? 1 : -1;
  return { x: personne.x, y: personne.y + sens * (CASE.hauteur / 2 + 18), presence: personne.presence };
}

export const rayonPastille = z => Math.min(20, Math.max(PASTILLE.rayon, 10.5 / z));

function peindrePastille(crayon, { z }, etat, pastille) {
  const centre = centrePastille(pastille, etat);
  if (!centre) return;
  const { ouvert, nombre, place } = pastille;
  const rayon = rayonPastille(z) * (etat.pastilleSurvolee === pastille.foyer ? 1.14 : 1);
  crayon.save();
  crayon.translate(centre.x, centre.y);
  crayon.globalAlpha = centre.presence * (0.35 + 0.65 * etat.eclairer(etat.cases.get(pastille.ancre)));
  if (place !== 'trait') {
    crayon.beginPath();
    crayon.moveTo(0, 0);
    crayon.lineTo(0, place === 'dessous' ? -18 : 18);
    crayon.strokeStyle = OR;
    crayon.lineWidth = Math.max(1.5, 0.8 / z);
    crayon.stroke();
  }
  const texte = ouvert ? '–' : `+${nombre}`;
  const demi = rayon + (texte.length > 2 ? rayon * 0.45 : 0);
  crayon.beginPath();
  crayon.roundRect(-demi, -rayon, 2 * demi, 2 * rayon, rayon);
  crayon.fillStyle = ouvert ? '#1f1912' : OR;
  crayon.fill();
  crayon.lineWidth = Math.max(1.4, 1 / z);
  crayon.strokeStyle = ouvert ? `rgba(${OR_RVB}, .6)` : NUIT;
  crayon.stroke();
  crayon.font = police(rayon * 1.12, 700);
  crayon.fillStyle = ouvert ? OR : BRUN;
  crayon.fillText(texte, 0, rayon * 0.08);
  crayon.restore();
}

// --- Posé sur l'écran : les générations à gauche, les grands noms de loin

const RANGS = { 0: '', 1: 'Parents', 2: 'Grands-parents', 3: 'Arrière-grands-parents' };
const DESCENDANTS = { 1: 'Enfants', 2: 'Petits-enfants', 3: 'Arrière-petits-enfants' };

function nommerRang(rang, court) {
  if (court) return rang > 0 ? String(rang) : '';
  if (rang < 0) return DESCENDANTS[-rang] ?? `${-rang}ᵉ génération de descendants`;
  return RANGS[rang] ?? `${rang}ᵉ génération`;
}

/** La règle passe derrière les cases : elle n'en cache jamais une. */
function peindreRegle(crayon, vue, { rangs }) {
  const { z, h, y, place } = vue;
  const enLettres = z >= REGLE_EN_LETTRES;
  const interligne = (ETAGE - CASE.hauteur) / 2; // du haut de la rangée au haut de ses cases
  const gauche = place.gauche - 14;
  crayon.textAlign = 'left';
  crayon.textBaseline = 'middle';
  for (const { rang, y: milieu, annees } of rangs) {
    const repere = enLettres ? milieu - ETAGE / 2 + interligne / 2 : milieu;
    const hauteur = (repere - y) * z + h / 2;
    if (hauteur < place.titre + 10 || hauteur > place.bas) continue;
    const nom = nommerRang(rang, !enLettres);
    if (!nom) continue;
    crayon.font = police(12.5, 500);
    crayon.fillStyle = OR;
    crayon.fillText(nom, gauche, hauteur);
    if (!enLettres || !annees) continue;
    const suite = gauche + crayon.measureText(nom).width + 9;
    crayon.font = police(12, 400);
    crayon.fillStyle = DISCRET;
    crayon.fillText(annees, suite, hauteur);
  }
}

/** De loin, chaque lignée porte son nom en grand, à côté de son plus vieil ancêtre et jamais sur une case. */
function peindreGrandsNoms(crayon, vue, { grandsNoms, cases, eclairer }) {
  const occupes = [...cases.values()].map(place => surface(place, vue));
  crayon.textAlign = 'center';
  crayon.textBaseline = 'middle';
  for (const { nom, couleur, ids } of grandsNoms) {
    const places = ids.map(id => cases.get(id)).filter(Boolean);
    if (!places.length) continue;
    const taille = 15 + Math.min(7, places.length);
    crayon.font = police(taille, 600, TITRES);
    const texte = nom.toLocaleUpperCase('fr');
    const demi = { l: crayon.measureText(texte).width / 2 + 5, h: taille * 0.6 };
    const libre = trouverUnePlace(places.reverse(), demi, { vue, occupes });
    if (!libre) continue;
    occupes.push(libre);
    crayon.globalAlpha = places[0].presence * (0.25 + 0.75 * eclairer(places[0]));
    crayon.fillStyle = couleur;
    crayon.fillText(texte, libre.x, libre.y + 1);
  }
}

const surface = ({ x, y, largeur }, vue) => ({
  x: (x - vue.x) * vue.z + vue.l / 2,
  y: (y - vue.y) * vue.z + vue.h / 2,
  demiL: (largeur / 2) * vue.z,
  demiH: (CASE.hauteur / 2) * vue.z,
});

/** Au-dessus, à gauche ou à droite du plus ancien, sinon de l'un de ses descendants. */
function trouverUnePlace(places, demi, { vue, occupes }) {
  const [gauche, droite] = [vue.place.gauche + demi.l, vue.place.droite - demi.l];
  for (const place of places) {
    const { x, y, demiL, demiH } = surface(place, vue);
    if (x < vue.place.gauche || x > vue.place.droite) continue; // sa case n'est pas à l'écran
    const essais = [
      [Math.max(gauche, Math.min(droite, x)), y - demiH - demi.h - 2],
      [x - demiL - demi.l - 2, y],
      [x + demiL + demi.l + 2, y],
    ];
    for (const [ex, ey] of essais) {
      const gene = o => Math.abs(o.x - ex) < o.demiL + demi.l && Math.abs(o.y - ey) < o.demiH + demi.h;
      const entier = ex >= gauche && ex <= droite;
      if (entier && !occupes.some(gene)) return { x: ex, y: ey, demiL: demi.l, demiH: demi.h };
    }
  }
  return null;
}
