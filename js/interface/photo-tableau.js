// La photo de l'arbre classique : tout ce qui est déplié, en grand, avec son titre et sa légende.
import { peindre } from '../scene/tableau-dessin.js';
import { grandsNoms } from '../genealogie/noms.js';
import { telecharger } from './page.js';
import { enPNG } from './exports.js';

const COTE_MAX = 8192; // points, plus grand côté accepté par la plupart des appareils
const POINTS_MAX = 24e6; // au-delà, l'image devient trop lourde à ouvrir
const POINTS_MAX_TACTILE = 12e6; // la mémoire d'un téléphone sature plus tôt
const FINESSE_MAX = 2;
const LARGEUR_MINIMALE = 1100; // la légende tient sur une ligne
const MARGE = { cote: 70, regle: 190, haut: 170, bas: 110 }; // en unités de l'arbre
const FOND = '#0f0c09';
const CREME = '#f7efdf';
const OR = '#e8bf72';
const SABLE = '#cdbfa5';

export async function exporterTableau(tableau, nom, titre, sousTitre) {
  const { gauche, droite, haut, bas } = tableau.bornes;
  const l = Math.max(LARGEUR_MINIMALE, droite - gauche + MARGE.regle + MARGE.cote);
  const h = bas - haut + MARGE.haut + MARGE.bas;
  const points = matchMedia('(pointer: coarse)').matches ? POINTS_MAX_TACTILE : POINTS_MAX;
  const finesse = Math.min(FINESSE_MAX, COTE_MAX / Math.max(l, h), Math.sqrt(points / (l * h)));
  const toile = document.createElement('canvas');
  toile.width = Math.round(l * finesse);
  toile.height = Math.round(h * finesse);
  const crayon = toile.getContext('2d');
  const vue = {
    x: (gauche + droite) / 2 - (MARGE.regle - MARGE.cote) / 2,
    y: (haut + bas) / 2 - (MARGE.haut - MARGE.bas) / 2,
    z: 1,
    l,
    h,
    finesse,
    place: { gauche: 68, droite: l, haut: 0, bas: h, titre: 0 },
  };
  peindre(crayon, vue, { ...tableau.etat(), survol: null, pastilles: [], battement: 1 });
  crayon.globalCompositeOperation = 'destination-over'; // le fond, derrière ce qui est déjà dessiné
  crayon.fillStyle = FOND;
  crayon.fillRect(0, 0, l, h);
  crayon.globalCompositeOperation = 'source-over';
  ecrireTitre(crayon, titre, sousTitre);
  ecrireLegende(crayon, grandsNoms(tableau.famille), h);
  encadrer(crayon, l, h);
  telecharger(await enPNG(toile), `${nom}-arbre.png`);
}

function ecrireTitre(crayon, titre, sousTitre) {
  crayon.textAlign = 'left';
  crayon.textBaseline = 'alphabetic';
  crayon.fillStyle = CREME;
  crayon.font = '500 54px "Cormorant Garamond", Georgia, serif';
  crayon.fillText(titre, 52, 84);
  crayon.fillStyle = OR;
  crayon.font = '400 21px "Source Serif 4", Georgia, serif';
  crayon.fillText(sousTitre, 54, 116);
}

/** Les couleurs des noms, puis les signes. */
function ecrireLegende(crayon, noms, h) {
  let x = 54;
  crayon.textBaseline = 'middle';
  crayon.font = '500 17px "Source Serif 4", Georgia, serif';
  for (const { nom, couleur } of noms) {
    crayon.fillStyle = couleur;
    crayon.fillRect(x, h - 71, 20, 5);
    crayon.fillStyle = CREME;
    crayon.fillText(nom, x + 28, h - 68);
    x += crayon.measureText(nom).width + 54;
  }
  crayon.fillStyle = SABLE;
  crayon.font = '400 16px "Source Serif 4", Georgia, serif';
  const signes =
    'Angles droits : homme   ·   bouts ronds : femme   ·   = mariage   ·   ° naissance   ·   † décès';
  crayon.fillText(`${signes}   ·   au-dessus : numéro Sosa`, 54, h - 38);
}

function encadrer(crayon, l, h) {
  crayon.strokeStyle = 'rgba(232, 191, 114, .45)';
  crayon.lineWidth = 2;
  crayon.strokeRect(20, 20, l - 40, h - 40);
}
