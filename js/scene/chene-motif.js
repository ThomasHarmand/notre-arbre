// L'image des feuilles, dessinée par la page elle-même : trois rameaux de chêne et une feuille seule.
// Ce n'est pas une photo mais une carte de matière. Rouge : relief et nervures ; vert : ton propre à chaque
// feuille ; bleu : transparence à la lumière ; opacité : le contour. Les couleurs viennent de la saison.
import * as THREE from 'three';
import { alea } from './scene.js';

const COTE_MOTIF = 1024; // points ; moitié moins en version sobre
const CASE = COTE_MOTIF / 2; // quatre cases : rameau, rameau, rameau, feuille seule
const LARGEUR_FEUILLE = 0.6; // par rapport à sa longueur
const LOBES = 4.3;
const FEUILLE_SEULE = { x: 0, y: -CASE * 0.04, angle: 0, longueur: CASE * 0.92, courbure: 0.1, ton: 0.5 };

const lerp = THREE.MathUtils.lerp;

const dessines = new Map(); // l'image ne dépend pas de la famille : on la garde d'un arbre au suivant

/** `sobre` : une image deux fois plus petite, quatre fois plus vite dessinée (téléphones). */
export function creerMotif(sobre) {
  if (!dessines.has(sobre)) dessines.set(sobre, dessiner(sobre ? 0.5 : 1));
  return dessines.get(sobre);
}

/** Les dessins sont prévus pour COTE_MOTIF points ; `echelle` les réduit. */
function dessiner(echelle) {
  const cote = COTE_MOTIF * echelle;
  const toile = document.createElement('canvas');
  toile.width = cote;
  toile.height = cote;
  const encre = toile.getContext('2d', { willReadFrequently: true });
  encre.scale(echelle, echelle);
  const hasard = alea('motif');
  for (let rang = 0; rang < 4; rang++) {
    encre.save();
    encre.translate(((rang % 2) + 0.5) * CASE, (Math.floor(rang / 2) + 1) * CASE); // milieu du bas de la case
    if (rang < 3) dessinerRameau(encre, hasard);
    else dessinerFeuille(encre, FEUILLE_SEULE);
    encre.restore();
  }
  return enTexture(encre.getImageData(0, 0, cote, cote).data, cote);
}

/** Une brindille et ses feuilles, de part et d'autre puis au bout ; celles du bas d'abord. */
function dessinerRameau(encre, hasard) {
  const penche = (hasard() - 0.5) * 0.16;
  const tige = t => [Math.sin(t * 3) * penche * CASE, -CASE * (0.05 + 0.56 * t)];
  encre.strokeStyle = 'rgb(90, 90, 0)';
  encre.lineWidth = CASE * 0.013;
  encre.beginPath();
  for (let t = 0; t <= 1; t += 0.1) encre.lineTo(...tige(t));
  encre.stroke();
  const poses = [
    // place sur la brindille, angle en radians, longueur
    [0.16, -1.25, 0.4],
    [0.26, 1.2, 0.42],
    [0.5, -0.95, 0.42],
    [0.62, 0.98, 0.42],
    [0.86, -0.62, 0.38],
    [0.92, 0.6, 0.37],
    [0.97, 0.02, 0.37],
  ];
  for (const [t, angle, longueur] of poses) {
    const [x, y] = tige(t);
    dessinerFeuille(encre, {
      x,
      y,
      angle: angle + (hasard() - 0.5) * 0.4,
      longueur: CASE * longueur * (0.86 + 0.2 * hasard()),
      courbure: (hasard() - 0.5) * 0.7,
      ton: hasard(),
    });
  }
}

/** Demi-largeur du limbe à la hauteur t (0 = tige, 1 = pointe), en part de la demi-longueur. */
function demiLargeur(t) {
  const montee = Math.pow(Math.max(0, (t - 0.1) / 0.9), 1.35);
  const enveloppe = Math.pow(Math.max(0, Math.sin(Math.PI * montee)), 0.62);
  let x = 0.5;
  for (let essai = 0; essai < 5; essai++) {
    // les lobes montent en biais : leur hauteur dépend de la largeur
    const lobe = Math.sqrt(Math.abs(Math.cos(Math.PI * (t * LOBES - x * 0.55 + 0.32))));
    x = (x + enveloppe * lerp(0.46, 0.98, lobe)) / 2;
  }
  return Math.max(t < 0.16 ? 0.035 : 0, x) * LARGEUR_FEUILLE;
}

function dessinerFeuille(encre, { x, y, angle, longueur, courbure, ton }) {
  const vert = Math.round(ton * 255);
  const place = (t, cote) => {
    // point du limbe, la nervure centrale étant courbée
    const milieu = courbure * t * t * longueur * 0.35;
    return [milieu + (cote * longueur) / 2, -t * longueur];
  };
  const contour = new Path2D();
  const pas = 72;
  for (let i = 0; i <= pas; i++) contour.lineTo(...place(i / pas, -demiLargeur(i / pas)));
  for (let i = pas; i >= 0; i--) contour.lineTo(...place(i / pas, demiLargeur(i / pas)));
  contour.closePath();

  encre.save();
  encre.translate(x, y);
  encre.rotate(angle);
  porterOmbre(encre, contour);

  const degrade = encre.createLinearGradient(0, 0, 0, -longueur);
  degrade.addColorStop(0, `rgb(95, ${vert}, 210)`);
  degrade.addColorStop(0.45, `rgb(165, ${vert}, 255)`);
  degrade.addColorStop(1, `rgb(200, ${vert}, 255)`);
  encre.fillStyle = degrade;
  encre.fill(contour);
  encre.clip(contour);
  nervurer(encre, place, longueur, vert);
  encre.restore();
}

/** Ombre douce sur les feuilles déjà dessinées dessous, sans déborder sur le vide. */
function porterOmbre(encre, contour) {
  const { a, b, c, d, e, f } = encre.getTransform();
  const echelle = Math.hypot(a, b); // une ombre ne suit pas l'échelle du dessin : on l'y met
  const loin = COTE_MOTIF * 4; // la forme est tracée hors de l'image, seule son ombre y tombe
  encre.save();
  encre.globalCompositeOperation = 'source-atop';
  encre.shadowColor = 'rgba(20, 128, 150, 0.85)';
  encre.shadowBlur = CASE * 0.05 * echelle;
  encre.shadowOffsetX = loin;
  encre.setTransform(a, b, c, d, e - loin, f);
  encre.fill(contour);
  encre.restore();
}

function nervurer(encre, place, longueur, vert) {
  encre.lineCap = 'round';
  // un creux sombre de chaque côté des nervures, puis la nervure claire
  const traits = [
    [`rgba(70, ${vert}, 200, 0.55)`, 0.03],
    [`rgb(255, ${vert}, 150)`, 0.009],
  ];
  for (const [couleur, epaisseur] of traits) {
    encre.strokeStyle = couleur;
    encre.lineWidth = longueur * epaisseur * 1.5;
    encre.beginPath();
    for (let t = 0; t <= 0.96; t += 0.06) encre.lineTo(...place(t, 0));
    encre.stroke();
    encre.lineWidth = longueur * epaisseur * 0.8;
    for (let t = 0.2; t < 0.86; t += 1 / LOBES / 1.9) {
      for (const cote of [-1, 1]) {
        encre.beginPath();
        encre.moveTo(...place(t, 0));
        encre.quadraticCurveTo(...place(t + 0.05, cote * 0.25), ...place(t + 0.16, cote * 0.58));
        encre.stroke();
      }
    }
  }
}

function enTexture(points, cote) {
  for (let i = 0; i < points.length; i += 4) {
    if (points[i + 3] > 8) continue;
    points[i] = 150; // teinte moyenne dans le vide : sans elle, un liseré noir borderait les feuilles de loin
    points[i + 1] = 128;
    points[i + 2] = 255;
  }
  const texture = new THREE.DataTexture(new Uint8Array(points.buffer), cote, cote);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
