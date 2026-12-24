// Planche à imprimer, au format A3 : toute l'ascendance dessinée comme un arbre, en SVG.
import * as THREE from 'three';
import { ROMAINS } from '../genealogie/famille.js';
import { couleurLignee, couleurSiecle } from '../scene/chene.js';
import { alea } from '../scene/scene.js';
import { pluriel, telecharger } from './page.js';

// Toutes les longueurs sont en millimètres, les angles en radians à partir de la verticale.
const LARGEUR = 420;
const HAUTEUR = 297;
const PIED = { x: LARGEUR / 2, y: 236 }; // le haut du tronc
const PARENTS = { x: 9, y: PIED.y - 22 }; // les deux parents, de part et d'autre du milieu
const CENTRE = { x: PIED.x, y: PIED.y - 20 }; // d'où rayonnent les grandes branches
const MARGE = 12; // aucun nom à moins de 12 mm du bord
const BAS_DES_NOMS = 262; // plus bas commence le nom de la racine
const OUVERTURE = 0.86; // éventail des branches, en part du demi-cercle
const PART_MINIMALE = 0.1; // part de l'éventail assurée à chaque grand-parent
const BLANC = 0.08; // vide de chaque côté d'une grande branche
const OUVERTURE_PETITE = 0.6; // pour une famille de six branches ou moins
const LARGEUR_TITRE = 138;
const LARGEUR_LEGENDE = 80;
const BAS_LEGENDE = 283; // en bas de la feuille, de part et d'autre du tronc
const LIGNE_LEGENDE = 6;
const PAS_MAXIMAL = 45; // longueur d'une génération, pour une petite famille
const BORD_TITRE = 186; // du milieu de la feuille au bord du titre
const ORIENTATIONS = 24; // directions essayées pour chaque nom
const POINTS_PAR_BRANCHE = 48; // les noms évitent ces points
const TOURS = 12; // passages pour que les noms s'accordent entre eux

const PAPIER = '#fbf5e6';
const ENCRE = '#33230f';
const ENCRE_CLAIRE = '#7a6242';
const FILET = '#b08a4a';
const BOIS = '#8a6233';
const BOIS_JEUNE = '#c2ab7c'; // branche d'un grand-parent encore inconnu
const BOURGEON = '#9db56a';
const VERTS = ['#6f8f4e', '#8aa35c', '#557a4b', '#a8a65a'];
const POLICE = "'Source Serif 4', Georgia, serif";
const POLICE_TITRE = "'Cormorant Garamond', Georgia, serif";

const TAU = Math.PI * 2;
const mm = valeur => valeur.toFixed(2);

// --- Fenêtre et téléchargement

/** Ouvre la planche dans une nouvelle fenêtre, ou la télécharge si le navigateur bloque la fenêtre. */
export function exporterPlanche(famille) {
  const svg = composerPlanche(famille);
  const enregistrer = () => telecharger(new Blob([svg], { type: 'image/svg+xml' }), 'planche-arbre.svg');
  const fenetre = window.open('', '_blank');
  if (!fenetre) {
    enregistrer();
    return;
  }
  // la page est montée pièce par pièce : la politique de sécurité du site refuse le code écrit dans une page
  const page = fenetre.document;
  const creer = (balise, proprietes) => Object.assign(page.createElement(balise), proprietes);
  page.documentElement.lang = 'fr';
  page.title = `Planche ${famille.de(famille.racine)}`;
  const styles = new URL('css/planche.css', document.baseURI).href;
  page.head.append(creer('link', { rel: 'stylesheet', href: styles }));
  const aide = creer('p', { className: 'aide' });
  aide.append(
    creer('button', { textContent: 'Imprimer ou enregistrer en PDF', onclick: () => fenetre.print() }),
    creer('button', { textContent: 'Télécharger l’image', onclick: enregistrer }),
    creer('span', { textContent: 'Format A3 paysage, sans marges.' }),
  );
  const dessin = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  page.body.append(aide, dessin);
}

// --- Composition

/** Rend le texte SVG de la planche. */
function composerPlanche(famille) {
  const plan = disposer(famille);
  etirer(plan);
  const ramure = dessinerRamure(plan);
  const titre = placerTitre(plan);
  const noms = orienterNoms(plan, ramure.ecorce, titre);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LARGEUR} ${HAUTEUR}"
  width="${LARGEUR}mm" height="${HAUTEUR}mm"
  font-family="${POLICE}" fill="${ENCRE}">
${dessinerFond()}
<g>${ramure.feuilles.join('\n')}</g>
${dessinerTronc()}
<g fill="none" stroke-linecap="round">${ramure.branches.join('\n')}</g>
${dessinerUnion(plan, famille)}
${noms.map(nom => dessinerNom(nom)).join('\n')}
${dessinerRacine(famille.racine)}
${dessinerTitre(famille, titre)}
${dessinerLegende(famille)}
</svg>`;
}

/**
 * Les deux parents sont côte à côte en haut du tronc. Au-dessus, chaque grand-parent ouvre une grande branche :
 * une part d'éventail assurée, et le reste selon le nombre de ses ascendants. Le rayon va de 0 à 1.
 */
function disposer(famille) {
  const { P, racine, ancetres, generations, lignees } = famille;
  const attentes = lignees.filter(lignee => lignee.attente).map(lignee => grandParentInconnu(lignee, P));
  const parentsDe = personne =>
    ['pere', 'mere']
      .map(lien => P.get(personne[lien]) ?? attentes.find(a => a.enfant === personne.id && a.lien === lien))
      .filter(parent => parent?.gen === personne.gen + 1);
  const boutsDe = personne => parentsDe(personne).reduce((somme, parent) => somme + boutsDe(parent), 0) || 1;
  const affiches = [...ancetres.filter(personne => personne !== racine), ...attentes];
  const positions = new Map([[racine.id, { angle: 0, rayon: 0 }]]);
  parentsDe(racine).forEach(parent => {
    const cote = parent.id === racine.pere || parent.lien === 'pere' ? -1 : 1;
    const fixe = [PIED.x + cote * PARENTS.x, PARENTS.y];
    positions.set(parent.id, { angle: (cote * Math.PI) / 2, rayon: 0, fixe });
  });
  const tetes = lignees.map(({ index, tete }) => P.get(tete) ?? attentes.find(a => a.lignee === index));
  ouvrirEventail(tetes, { positions, parentsDe, boutsDe, generations });
  const mesurer = creerMesure();
  return {
    racine,
    positions,
    parentsDe,
    boutsDe,
    ancetres: affiches,
    longueurs: new Map(affiches.map(personne => [personne.id, longueurDuNom(personne, mesurer)])),
    legende: { branches: lignees.length, siecles: sieclesDe(ancetres).length },
    portee: PAS_MAXIMAL * Math.max(4, generations),
    etirement: { x: 190, y: 190 }, // des rayons 0 à 1 aux millimètres, ajusté par etirer()
  };
}

/** Une place gardée dans l'arbre, dessinée comme une jeune branche à compléter. */
function grandParentInconnu({ index, titre, precision, attente }, P) {
  const gen = P.get(attente.enfant).gen + 1;
  return {
    id: `attente-${index}`,
    ...attente,
    gen,
    lignee: index,
    nomComplet: titre,
    vie: precision,
    enAttente: true,
  };
}

const sieclesDe = ancetres => [...new Set(ancetres.map(personne => personne.siecle))].sort((a, b) => b - a);

function ouvrirEventail(tetes, { positions, parentsDe, boutsDe, generations }) {
  const rayonDe = personne => {
    const rayon = 0.13 + (0.87 * personne.gen) / Math.max(4, generations);
    return parentsDe(personne).length ? rayon : Math.max(rayon, 0.36);
  };
  // près du centre, deux noms voisins ont besoin d'un plus grand angle pour ne pas se toucher
  const placeVoulue = personne =>
    parentsDe(personne).reduce((somme, parent) => somme + placeVoulue(parent), 0) || 1 / rayonDe(personne);
  const branches = tetes.filter(tete => tete.gen > 1);
  const poids = branches.map(tete => (tete.enAttente ? 0 : boutsDe(tete)));
  const total = poids.reduce((somme, p) => somme + p, 0);
  const ouverture = Math.PI * (total > 6 ? OUVERTURE : OUVERTURE_PETITE);
  const reste = 1 - PART_MINIMALE * branches.length;
  let debut = -ouverture / 2;
  branches.forEach((tete, i) => {
    const part = total ? poids[i] / total : 1 / branches.length;
    const secteur = ouverture * (PART_MINIMALE + reste * part);
    const place = (secteur - 2 * BLANC) / placeVoulue(tete);
    let angleLibre = debut + BLANC;
    const poser = personne => {
      const parents = parentsDe(personne);
      let angle = angleLibre + (placeVoulue(personne) * place) / 2;
      if (parents.length) angle = parents.map(poser).reduce((somme, a) => somme + a, 0) / parents.length;
      else angleLibre += placeVoulue(personne) * place;
      positions.set(personne.id, { angle, rayon: rayonDe(personne) });
      return angle;
    };
    poser(tete);
    debut += secteur;
  });
}

const tailleDuNom = personne => (personne.gen <= 3 ? 4 : 3);
const datesDe = personne => (personne.vie === 'dates inconnues' ? '' : personne.vie);

function creerMesure() {
  const crayon = document.createElement('canvas').getContext('2d');
  crayon.font = `400 100px ${POLICE}`;
  return (texte, taille) => (crayon.measureText(texte).width * taille) / 100;
}

/** Longueur du nom sur le papier, ou de ses dates si elles sont plus longues, avec un peu de blanc. */
function longueurDuNom(personne, mesurer) {
  const taille = tailleDuNom(personne);
  return Math.max(mesurer(personne.nomComplet, taille), mesurer(datesDe(personne), taille * 0.7)) + 4;
}

/** Étire l'éventail en largeur et en hauteur jusqu'à remplir la feuille, noms compris. */
function etirer(plan) {
  const { etirement, positions, longueurs, ancetres, portee } = plan;
  for (let tour = 0; tour < 12; tour++) {
    let x = 400;
    let y = 400;
    for (const { id } of ancetres) {
      const { angle, rayon, fixe } = positions.get(id);
      if (fixe) continue;
      const direction = directionDe(plan, id);
      const cote = Math.abs(Math.sin(angle));
      const montee = Math.cos(angle);
      const longueur = longueurs.get(id);
      if (cote > 0.05) {
        x = Math.min(x, (CENTRE.x - 15 - longueur * Math.abs(Math.sin(direction))) / (cote * rayon));
      }
      if (montee > 0.05) y = Math.min(y, (CENTRE.y - 16 - longueur * Math.cos(direction)) / (montee * rayon));
    }
    // on s'approche à moitié à chaque tour : la direction des noms change avec l'étirement
    etirement.x = (etirement.x + Math.min(x, y * 2.1, portee)) / 2;
    etirement.y = (etirement.y + Math.min(y, x * 1.5, portee)) / 2;
  }
}

/** Direction de la branche à son arrivée, et donc du nom qui la prolonge. */
function directionDe({ positions, etirement }, id) {
  const { angle } = positions.get(id);
  return Math.atan2(Math.sin(angle) * etirement.x, Math.cos(angle) * etirement.y);
}

function pointDe(plan, id) {
  const { angle, rayon, fixe } = plan.positions.get(id);
  return fixe ?? pointPolaire(plan, angle, rayon);
}

function pointPolaire({ etirement }, angle, rayon) {
  return [CENTRE.x + Math.sin(angle) * rayon * etirement.x, CENTRE.y - Math.cos(angle) * rayon * etirement.y];
}

// --- Branches et feuilles

/** Rend les branches et les feuilles en SVG, et l'écorce : des points des branches, que les noms évitent. */
function dessinerRamure(plan) {
  const ramure = { branches: [], feuilles: [], ecorce: [] };
  for (const enfant of [plan.racine, ...plan.ancetres]) {
    for (const parent of plan.parentsDe(enfant)) {
      const courbe = courbeEntre(plan, enfant, parent);
      const bouts = plan.boutsDe(parent);
      ramure.branches.push(dessinerBranche(courbe, parent, bouts));
      const demiEpaisseur = 0.2 + 0.48 * Math.sqrt(bouts);
      for (let i = 0; i <= POINTS_PAR_BRANCHE; i++) {
        ramure.ecorce.push([...pointDeCourbe(courbe, i / POINTS_PAR_BRANCHE), demiEpaisseur, parent.lignee]);
      }
      if (parent.gen > 1) ramure.feuilles.push(...dessinerFeuilles(plan, courbe, parent));
    }
  }
  return ramure;
}

/** Les quatre points d'une courbe de Bézier entre un enfant et son parent. */
function courbeEntre(plan, enfant, parent) {
  const a = plan.positions.get(enfant.id);
  const b = plan.positions.get(parent.id);
  const arrivee = pointDe(plan, parent.id);
  if (enfant === plan.racine) {
    const x = PIED.x + Math.sign(arrivee[0] - PIED.x) * 1.8;
    return [[x, PIED.y + 6], [x, PIED.y - 8], [arrivee[0], arrivee[1] + 11], arrivee];
  }
  const depart = pointDe(plan, enfant.id);
  if (a.fixe)
    return [depart, [depart[0], depart[1] - 13], pointPolaire(plan, b.angle, b.rayon * 0.55), arrivee];
  const ecart = b.rayon - a.rayon;
  return [
    depart,
    pointPolaire(plan, a.angle + (b.angle - a.angle) * 0.3, a.rayon + ecart * 0.22),
    pointPolaire(plan, b.angle, a.rayon + ecart * 0.5),
    arrivee,
  ];
}

function pointDeCourbe([p0, p1, p2, p3], t) {
  const u = 1 - t;
  const melanger = (a, b, c, d) => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
  return [melanger(p0[0], p1[0], p2[0], p3[0]), melanger(p0[1], p1[1], p2[1], p3[1])];
}

const epaisseurDe = bouts => 0.3 + 0.95 * Math.sqrt(bouts);

function dessinerBranche(courbe, parent, bouts) {
  const [depart, ...suite] = courbe.map(([x, y]) => `${mm(x)} ${mm(y)}`);
  const bois = parent.enAttente ? BOIS_JEUNE : assombrir(couleurLignee(parent.lignee));
  const couleur = parent.gen === 1 ? BOIS : bois;
  const epaisseur = mm(Math.max(parent.gen === 1 ? 3.4 : 0, epaisseurDe(bouts)));
  const tirets = parent.enAttente ? ' stroke-dasharray="3.2 2.6"' : '';
  return `<path d="M${depart}C${suite.join(' ')}" stroke="${couleur}" stroke-width="${epaisseur}"${tirets}/>`;
}

/** Feuilles semées au hasard autour d'une branche, plus serrées au bout des branches sans parents. */
function dessinerFeuilles(plan, courbe, parent) {
  const hasard = alea('planche' + parent.id);
  const bout = !plan.parentsDe(parent).length;
  const feuilles = [];
  const touffe = bout ? 24 : 11;
  const nombre = parent.enAttente ? 6 : touffe;
  for (let i = 0; i < nombre; i++) {
    const [x, y] = pointDeCourbe(courbe, bout ? 0.6 + 0.4 * hasard() : 0.35 + 0.65 * hasard());
    const angle = hasard() * TAU;
    const distance = (bout ? 10 : 6) * Math.sqrt(hasard());
    const place = `${mm(x + Math.cos(angle) * distance)} ${mm(y + Math.sin(angle) * distance)}`;
    const taille = mm(0.55 + 0.75 * hasard());
    const verte = parent.enAttente || hasard() < 0.72;
    const couleur = verte ? VERTS[Math.floor(hasard() * 4)] : assombrir(couleurLignee(parent.lignee), 0.8);
    const rotation = Math.round(hasard() * 360);
    const opacite = mm(0.22 + 0.34 * hasard());
    feuilles.push(
      `<use href="#feuille" transform="translate(${place}) rotate(${rotation}) scale(${taille})" ` +
        `fill="${couleur}" opacity="${opacite}"/>`,
    );
  }
  return feuilles;
}

// --- Orientation des noms

/** Bord de la feuille d'où part un texte. sens : 1 à droite, -1 à gauche. */
const bord = sens => ({ sens, x: PIED.x + sens * BORD_TITRE });

/** Le titre va dans le coin du haut le plus dégagé. */
function placerTitre(plan) {
  const plafond = sens =>
    Math.min(
      ...plan.ancetres.map(({ id }) => {
        const [x, y] = pointDe(plan, id);
        const direction = directionDe(plan, id);
        const boutX = x + Math.sin(direction) * plan.longueurs.get(id);
        const boutY = y - Math.cos(direction) * plan.longueurs.get(id);
        const dansLeCoin = sens * (boutX - PIED.x) > 45 || sens * (x - PIED.x) > 45;
        return dansLeCoin ? Math.min(y, boutY) : HAUTEUR;
      }),
    );
  return bord(plafond(1) >= plafond(-1) ? 1 : -1);
}

/**
 * Chaque nom essaie plusieurs directions et garde celle qui évite le mieux les autres noms, les bourgeons,
 * les branches, le titre et le bord. On recommence, car chaque choix gêne ou libère les voisins.
 */
function orienterNoms(plan, ecorce, titre) {
  const etiquettes = plan.ancetres.map(personne => {
    const [x, y] = pointDe(plan, personne.id);
    const taille = tailleDuNom(personne);
    return {
      personne,
      x,
      y,
      taille,
      naturelle: directionDe(plan, personne.id),
      longueur: plan.longueurs.get(personne.id),
      saut: 2 + epaisseurDe(plan.boutsDe(personne)) / 2, // blanc entre le bourgeon et le nom
      haut: taille * 0.9,
      bas: datesDe(personne) ? taille * 0.85 : taille * 0.35,
    };
  });
  const obstacles = { etiquettes, ecorce, reserves: placesReservees(plan, titre) };
  const noms = etiquettes.map(etiquette => tourner(etiquette, etiquette.naturelle));
  for (let tour = 0; tour < TOURS; tour++) {
    noms.forEach((nom, i) => {
      if (nom.etiquette.personne.gen === 1) return; // les deux parents se lisent sur la même ligne
      noms[i] = meilleureOrientation(nom, noms, obstacles);
    });
  }
  return noms;
}

function meilleureOrientation(nom, noms, obstacles) {
  let meilleur = nom;
  let moindreGene = gene(nom, noms, obstacles);
  for (let k = 1 - ORIENTATIONS / 2; k <= ORIENTATIONS / 2; k++) {
    const essai = tourner(nom.etiquette, nom.etiquette.naturelle + (k * TAU) / ORIENTATIONS);
    const geneEssai = gene(essai, noms, obstacles);
    if (geneEssai >= moindreGene - 0.01) continue;
    meilleur = essai;
    moindreGene = geneEssai;
  }
  return meilleur;
}

/** Rectangle occupé par un nom : direction du texte (u), direction en travers (v), et ses quatre coins. */
function tourner(etiquette, direction) {
  const { x, y, longueur, saut, haut, bas } = etiquette;
  const u = [Math.sin(direction), -Math.cos(direction)];
  const versGauche = u[0] < 0; // le texte reste lisible : jamais la tête en bas
  const v = versGauche ? [u[1], -u[0]] : [-u[1], u[0]];
  const fin = saut + longueur - 3;
  const coins = [
    [saut, -haut],
    [fin, -haut],
    [fin, bas],
    [saut, bas],
  ].map(([long, travers]) => [x + u[0] * long + v[0] * travers, y + u[1] * long + v[1] * travers]);
  return { etiquette, direction, versGauche, u, v, coins };
}

/** Rectangles gardés libres pour le titre et pour les deux colonnes de la légende. */
function placesReservees({ legende }, titre) {
  const rectangle = ({ sens, x }, largeur, haut, bas) => ({
    u: [1, 0],
    v: [0, 1],
    coins: [
      [x, haut],
      [x - sens * largeur, haut],
      [x - sens * largeur, bas],
      [x, bas],
    ],
  });
  const colonne = (sens, lignes, largeur) =>
    rectangle(bord(sens), largeur, BAS_LEGENDE - LIGNE_LEGENDE * (lignes + 0.5), BAS_LEGENDE);
  return [
    rectangle(titre, LARGEUR_TITRE, 16, 50),
    colonne(-1, legende.branches, LARGEUR_LEGENDE),
    colonne(1, legende.siecles, LARGEUR_LEGENDE / 2),
  ];
}

/** Gêne causée par un nom à cet endroit : plus c'est grand, moins la place est bonne. */
function gene(nom, noms, { etiquettes, ecorce, reserves }) {
  const { etiquette } = nom;
  let total = 0;
  for (const autre of noms) {
    if (autre.etiquette !== etiquette && seTouchent(nom, autre)) total += 12;
  }
  for (const autre of etiquettes) {
    if (autre !== etiquette && contient(nom, autre.x, autre.y, 1)) total += 7;
  }
  total += geneDuBois(nom, ecorce);
  for (const [x, y] of nom.coins) {
    if (x < MARGE || x > LARGEUR - MARGE || y < MARGE || y > BAS_DES_NOMS) total += 50;
  }
  if (reserves.some(reserve => seTouchent(nom, reserve))) total += 40;
  return total + Math.abs(nom.direction - etiquette.naturelle) * 0.9;
}

/** Un nom qui coupe une autre grande branche gêne plus que sur la sienne. */
function geneDuBois(nom, ecorce) {
  const { personne, x, y } = nom.etiquette;
  return ecorce
    .filter(
      ([px, py, demiEpaisseur]) => Math.hypot(px - x, py - y) > 3.4 && contient(nom, px, py, demiEpaisseur),
    )
    .reduce((somme, [, , , lignee]) => somme + (lignee === personne.lignee ? 0.9 : 4), 0);
}

/** Deux rectangles inclinés se touchent si aucun de leurs quatre axes ne les sépare. */
function seTouchent(a, b) {
  return ![a.u, a.v, b.u, b.v].some(axe => {
    const etendue = ({ coins }) => {
      const projections = coins.map(([x, y]) => x * axe[0] + y * axe[1]);
      return [Math.min(...projections), Math.max(...projections)];
    };
    const [minA, maxA] = etendue(a);
    const [minB, maxB] = etendue(b);
    return maxA < minB + 0.05 || maxB < minA + 0.05;
  });
}

/** Vrai si le point tombe dans le rectangle du nom, élargi de « marge ». */
function contient({ etiquette, u, v }, x, y, marge) {
  const dx = x - etiquette.x;
  const dy = y - etiquette.y;
  const long = dx * u[0] + dy * u[1];
  const travers = dx * v[0] + dy * v[1];
  return (
    long > etiquette.saut - marge &&
    long < etiquette.saut + etiquette.longueur - 3 + marge &&
    travers > -etiquette.haut - marge &&
    travers < etiquette.bas + marge
  );
}

// --- Dessin

function assombrir(couleur, part = 0.62) {
  return '#' + new THREE.Color(couleur).multiplyScalar(part).getHexString();
}

const SIGNES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const echapper = texte => String(texte).replace(/[&<>"]/g, signe => SIGNES[signe]);

function dessinerFond() {
  const cadre = (marge, epaisseur) =>
    `<rect x="${marge}" y="${marge}" width="${LARGEUR - 2 * marge}" ` +
    `height="${HAUTEUR - 2 * marge}" fill="none" stroke="${FILET}" stroke-width="${epaisseur}"/>`;
  return `<defs>
<path id="feuille" d="M0 0C1.2-1.3 3-1.3 4.2 0 3 1.3 1.2 1.3 0 0Z"/>
<linearGradient id="tronc" x1="0" x2="1">
<stop offset="0" stop-color="#6b4a25"/>
<stop offset=".45" stop-color="#a87b42"/>
<stop offset="1" stop-color="#6b4a25"/>
</linearGradient>
</defs>
<rect width="${LARGEUR}" height="${HAUTEUR}" fill="${PAPIER}"/>
${cadre(7, 0.7)}${cadre(9, 0.25)}`;
}

function dessinerTronc() {
  const x = decalage => mm(PIED.x + decalage);
  return (
    `<path fill="url(#tronc)" d="M${x(-27)} 265C${x(-12)} 263.5 ${x(-5)} 258 ${x(-3.6)} ${PIED.y - 2}` +
    `H${x(3.6)}C${x(5)} 258 ${x(12)} 263.5 ${x(27)} 265C${x(13)} 265.5 ${x(6)} 266.5 ${x(0)} 268.5` +
    ` ${x(-6)} 266.5 ${x(-13)} 265.5 ${x(-27)} 265Z"/>`
  );
}

/** Le lien d'or entre les deux parents, avec deux anneaux s'ils sont mariés. */
function dessinerUnion({ racine, parentsDe }, { F }) {
  const [pere, mere] = parentsDe(racine);
  const union = pere?.unions?.find(({ conjoint }) => conjoint === mere?.id);
  if (!union) return '';
  const types = F.get(union.famille).evenements.map(evenement => evenement.type);
  if (types.includes('divorce')) return '';
  const { y } = PARENTS;
  const anneau = decalage =>
    `<circle cx="${PIED.x + decalage}" cy="${y}" r="2.1" fill="${PAPIER}" fill-opacity="0"/>`;
  const fil = `<path d="M${PIED.x - PARENTS.x + 2.6} ${y}q${PARENTS.x - 2.6} 3.4 ${2 * PARENTS.x - 5.2} 0"/>`;
  const dessin = types.includes('mariage') ? anneau(-1.4) + anneau(1.4) : fil;
  return `<g fill="none" stroke="${FILET}" stroke-width=".7" stroke-linecap="round">${dessin}</g>`;
}

const couleurDuBourgeon = ({ enAttente, siecle }) =>
  enAttente ? BOURGEON : assombrir(couleurSiecle(siecle));

/** Un bourgeon à la couleur du siècle, puis le nom et les dates le long de la direction choisie. */
function dessinerNom({ etiquette, direction, versGauche }) {
  const { personne, x, y, taille, saut } = etiquette;
  const degres = (direction * 180) / Math.PI + (versGauche ? 90 : -90);
  const debut = versGauche ? -saut : saut;
  const dates = datesDe(personne);
  const endroit = `translate(${mm(x)} ${mm(y)})`;
  const lignes = [
    `<text x="${debut}" y="${mm(dates ? -0.15 : taille * 0.34)}" font-size="${taille}">` +
      `${echapper(personne.nomComplet)}</text>`,
  ];
  if (dates) {
    lignes.push(
      `<text x="${debut}" y="${mm(taille * 0.72)}" font-size="${mm(taille * 0.7)}" ` +
        `fill="${ENCRE_CLAIRE}">${echapper(dates)}</text>`,
    );
  }
  // un liseré couleur papier sépare les lettres des feuilles qui passent dessous
  return (
    `<circle cx="${mm(x)}" cy="${mm(y)}" r="${personne.gen <= 3 ? 1.7 : 1.15}" ` +
    `fill="${couleurDuBourgeon(personne)}" stroke="${PAPIER}" stroke-width=".4"/>
<g transform="${endroit} rotate(${mm(degres)})" text-anchor="${versGauche ? 'end' : 'start'}" ` +
    `paint-order="stroke" stroke="${PAPIER}" stroke-width="1" stroke-linejoin="round"` +
    `${personne.enAttente ? ' font-style="italic"' : ''}>` +
    `${lignes.join('')}</g>`
  );
}

function dessinerRacine(racine) {
  const { naissance } = racine;
  const origine = [naissance?.date?.texte, naissance?.ou?.ville].filter(Boolean).join(', ');
  return (
    `<g text-anchor="middle">
<text x="${PIED.x}" y="278.5" font-size="11" font-family="${POLICE_TITRE}" font-weight="600">` +
    `${echapper(racine.nomComplet)}</text>
<text x="${PIED.x}" y="284.5" font-size="3.8" fill="${ENCRE_CLAIRE}">${echapper(origine)}</text>
</g>`
  );
}

const ancrage = sens => (sens > 0 ? 'end' : 'start');

function dessinerTitre(famille, { sens, x }) {
  const { racine, ancetres, generations } = famille;
  const titre = `Arbre généalogique ${famille.de({ nomComplet: racine.usuel || racine.nomComplet })}`;
  return (
    `<g text-anchor="${ancrage(sens)}">
<text x="${x}" y="36" font-size="19" font-family="${POLICE_TITRE}" font-weight="600">${echapper(titre)}</text>
<text x="${x}" y="45" font-size="4.3" fill="${ENCRE_CLAIRE}">` +
    `${pluriel(ancetres.length - 1, 'ancêtre')} sur ${pluriel(generations, 'génération')}</text>
</g>`
  );
}

/** À gauche une ligne par grande branche (un trait de couleur), à droite une ligne par siècle (un rond). */
function dessinerLegende({ lignees, ancetres }) {
  const branches = lignees.map(({ index, titre, precision, tete }) => {
    const couleur = tete ? assombrir(couleurLignee(index)) : BOIS_JEUNE;
    const tirets = tete ? '' : ' stroke-dasharray="2.2 2.2"';
    return {
      nom: [titre, precision].filter(Boolean).join(', '),
      signe: `<path d="M0 -1.2H7" stroke="${couleur}" stroke-width="1.7" stroke-linecap="round"${tirets}/>`,
    };
  });
  const siecles = sieclesDe(ancetres).map(siecle => ({
    nom: `${ROMAINS[siecle] ?? siecle}ᵉ siècle`,
    signe: `<circle cx="-3.5" cy="-1.2" r="1.5" fill="${assombrir(couleurSiecle(siecle))}"/>`,
  }));
  return dessinerColonne(branches, bord(-1)) + dessinerColonne(siecles, bord(1));
}

function dessinerColonne(lignes, { sens, x }) {
  return lignes
    .map(({ nom, signe }, i) => {
      const y = BAS_LEGENDE - 2 - LIGNE_LEGENDE * (lignes.length - 1 - i);
      return (
        `<g transform="translate(${x} ${y})">${signe}` +
        `<text x="${-sens * 10}" text-anchor="${ancrage(sens)}" font-size="3.7">${echapper(nom)}</text></g>`
      );
    })
    .join('\n');
}
