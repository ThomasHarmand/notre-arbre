// Souvenirs à garder : photo en grand format et film. La planche à imprimer est dans planche.js.
import * as THREE from 'three';
import { borne } from '../scene/scene.js';
import { policeDe } from '../scene/etiquettes.js';
import { filmer } from './mp4.js';
import { telecharger } from './page.js';

export { exporterPlanche } from './planche.js';
export { exporterTableau } from './photo-tableau.js';

// --- Photo
const LARGEUR_PHOTO = 3840; // points visés en largeur
const COTE_MAX = 8192; // points, plus grand côté accepté par la plupart des appareils
const POINTS_MAX = 16e6; // au-delà, les téléphones refusent de créer l'image
const POINTS_MAX_TACTILE = 8e6; // la mémoire graphique d'un téléphone sature plus tôt
const LIGNE_DE_BASE = 0.76; // part d'une ligne au-dessus du pied des lettres, dans nos deux polices
const TIRETS = [3, 3]; // px, contour d'une branche en attente
const OMBRE = /(rgba?\([^)]+\)) (-?[\d.]+)px (-?[\d.]+)px ([\d.]+)px/g; // couleur, décalages, flou

// --- Film
const FILM = { largeur: 1920, hauteur: 1080, duree: 9 }; // duree en secondes
const FINESSE_FILM = 1.25; // scène calculée un peu plus grande, puis réduite : contours plus doux
const IMAGE_TROP_LENTE = 38; // ms par image : au-delà, le film passe de 60 à 30 images par seconde
const RAPPROCHEMENT = 0.26; // la caméra s'approche d'un quart au milieu du tour
const BALANCEMENT_CARTE = 0.95; // rad, la carte se balance au lieu de faire un tour complet
const DEBIT_SECOURS = 16e6; // bits par seconde, si le navigateur n'a pas d'encodeur H.264

const CREME = '#f5ecd9';
const OR = '#e8bf72';
const NOIR = '#050403';
const TAU = Math.PI * 2;

// --- Photo

export async function exporterPhoto(scene, nom) {
  telecharger(await composerPhoto(scene), `${nom}.png`);
}

/** Refait l'image à l'écran en grand format, avec ses étiquettes et son titre. Rend un Blob PNG. */
export async function composerPhoto(scene, largeurVisee = LARGEUR_PHOTO) {
  const agrandissement = agrandissementPossible(scene, largeurVisee);
  scene.fige = true;
  try {
    scene.dimensionner(innerWidth, innerHeight, agrandissement);
    scene.image(0);
    const toile = document.createElement('canvas');
    toile.width = Math.round(innerWidth * agrandissement);
    toile.height = Math.round(innerHeight * agrandissement);
    const crayon = toile.getContext('2d');
    crayon.drawImage(scene.toile, 0, 0, toile.width, toile.height);
    crayon.scale(agrandissement, agrandissement);
    for (const vue of scene.etiquettes.vues.values()) {
      if (!vue.effaceDepuis) dessinerEtiquette(crayon, vue.element, agrandissement);
    }
    dessinerTitre(crayon, agrandissement);
    return await enPNG(toile);
  } finally {
    scene.fige = false;
    scene.dimensionner(); // relance aussi les images
  }
}

function agrandissementPossible(scene, largeurVisee) {
  const cote = Math.min(COTE_MAX, scene.rendu.capabilities.maxTextureSize);
  const points = matchMedia('(pointer: coarse)').matches ? POINTS_MAX_TACTILE : POINTS_MAX;
  return Math.min(
    largeurVisee / innerWidth,
    cote / Math.max(innerWidth, innerHeight),
    Math.sqrt(points / (innerWidth * innerHeight)),
  );
}

/** Redessine une étiquette comme la page la montre : son fond, son contour, puis ses une ou deux lignes. */
function dessinerEtiquette(crayon, element, agrandissement) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const { backgroundColor, borderRadius, outlineStyle, outlineColor } = getComputedStyle(element);
  crayon.beginPath();
  crayon.roundRect(left, top, width, height, parseFloat(borderRadius));
  crayon.fillStyle = backgroundColor;
  crayon.fill();
  if (outlineStyle === 'dashed') {
    crayon.setLineDash(TIRETS);
    crayon.strokeStyle = outlineColor;
    crayon.stroke();
  }
  dessinerLigne(crayon, element, agrandissement);
  const sous = element.querySelector('small');
  if (sous) dessinerLigne(crayon, sous, agrandissement);
}

/** Écrit le texte que porte un élément de la page, au même endroit et avec les mêmes ombres. */
function dessinerLigne(crayon, element, agrandissement) {
  const style = getComputedStyle(element);
  const ligne = document.createRange();
  ligne.selectNodeContents(element.firstChild);
  const { left, top, width, height } = ligne.getBoundingClientRect();
  const nom = ligne.toString();
  const texte = style.textTransform === 'uppercase' ? nom.toLocaleUpperCase('fr') : nom;
  const x = left + width / 2;
  const y = top + height * LIGNE_DE_BASE;
  const dehors = 2 * innerWidth;
  crayon.save();
  crayon.font = policeDe(style);
  crayon.letterSpacing = style.letterSpacing; // sans effet dans les Safari qui ne le connaissent pas
  crayon.textAlign = 'center';
  crayon.fillStyle = '#000';
  // chaque ombre est portée par un texte écrit hors de l'image : le nom lui-même n'est tracé qu'une fois
  for (const [, couleur, dx, dy, flou] of style.textShadow.matchAll(OMBRE)) {
    crayon.shadowColor = couleur;
    crayon.shadowOffsetX = (dehors + Number(dx)) * agrandissement; // l'ombre ignore l'échelle du crayon
    crayon.shadowOffsetY = dy * agrandissement;
    crayon.shadowBlur = flou * agrandissement;
    crayon.fillText(texte, x - dehors, y);
  }
  crayon.shadowColor = 'transparent';
  crayon.fillStyle = style.color;
  crayon.fillText(texte, x, y);
  crayon.restore();
}

/** Nom et sous-titre de la page, en bas à gauche. */
function dessinerTitre(crayon, agrandissement) {
  const texteDe = selecteur => document.querySelector(selecteur).textContent;
  crayon.shadowColor = '#030809'; // lisible aussi sur le laiton du plateau et sur les terres de la carte
  crayon.shadowBlur = 9 * agrandissement;
  crayon.textAlign = 'left';
  crayon.textBaseline = 'middle';
  crayon.fillStyle = CREME;
  crayon.font = '500 38px "Cormorant Garamond"';
  crayon.fillText(texteDe('#nom-racine'), 34, innerHeight - 58);
  crayon.fillStyle = OR;
  crayon.font = '400 15px "Source Serif 4"';
  crayon.fillText(texteDe('#surtitre'), 35, innerHeight - 30);
}

export function enPNG(toile) {
  return new Promise((accepter, refuser) => {
    toile.toBlob(blob => {
      if (blob) accepter(blob);
      else refuser(new Error('image trop grande pour ce navigateur'));
    }, 'image/png');
  });
}

// --- Film

/** Un tour complet de l'arbre, calculé image par image : fluide même sur une machine lente. */
export async function exporterFilm(scene, nom, progres, titre = '', duree = FILM.duree) {
  const { largeur, hauteur } = FILM;
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  const crayon = toile.getContext('2d', { alpha: false });
  crayon.imageSmoothingQuality = 'high';
  const retablir = preparerTournage(scene);
  try {
    scene.dimensionner(largeur, hauteur, FINESSE_FILM);
    const trajet = trajetDeCamera(scene);
    let ips = 60;
    const dessiner = (numero, avance) => {
      trajet(avance);
      scene.image(1 / ips);
      crayon.drawImage(scene.toile, 0, 0, largeur, hauteur);
      habillerImage(crayon, avance, titre);
    };
    if (mesurerImage(scene, dessiner) > IMAGE_TROP_LENTE) {
      ips = 30;
      scene.dimensionner(largeur, hauteur, 1);
    }
    const film =
      (await filmer({ toile, ips, duree, dessiner, progres })) ?? (await enregistrer(toile, duree, dessiner));
    telecharger(film, `${nom}.${film.type.includes('mp4') ? 'mp4' : 'webm'}`);
    return film;
  } finally {
    retablir();
  }
}

/** Fige la page pendant le tournage. Rend la fonction qui remet tout en place. */
function preparerTournage(scene) {
  const { univers, controles, toile, etiquettes } = scene;
  const tournait = univers.tourne;
  const vue = { position: scene.camera.position.clone(), cible: controles.target.clone() };
  scene.fige = true;
  univers.tourne = false;
  etiquettes.actif = false;
  controles.enableDamping = false;
  toile.style.objectFit = 'contain'; // le film est en 16/9 : l'aperçu à l'écran n'est pas déformé
  return () => {
    toile.style.objectFit = '';
    controles.enableDamping = true;
    etiquettes.actif = true;
    univers.tourne = tournait;
    scene.fige = false;
    scene.dimensionner(); // relance aussi les images
    scene.placer(vue);
  };
}

/** Rend la fonction qui place la caméra pour un avancement de 0 à 1. */
function trajetDeCamera(scene) {
  const { univers, camera, controles } = scene;
  const vue = univers.vueInitiale(true);
  scene.placer(vue);
  const depart = new THREE.Spherical().setFromVector3(vue.position.clone().sub(vue.cible));
  return avance => {
    const adouci = avance * avance * (3 - 2 * avance);
    const approche = Math.sin(Math.PI * adouci);
    const tour = univers.nom === 'carte' ? BALANCEMENT_CARTE * Math.sin(TAU * adouci) : TAU * adouci;
    const recul = new THREE.Spherical(
      depart.radius * (1 - RAPPROCHEMENT * approche),
      depart.phi - 0.07 * approche,
      depart.theta + tour,
    );
    camera.position.setFromSpherical(recul).add(vue.cible);
    controles.target.copy(vue.cible);
  };
}

/** Le titre au début puis à la fin, l'ouverture et la fermeture au noir. */
function habillerImage(crayon, avance, titre) {
  const { largeur, hauteur } = FILM;
  const titreDebut = borne(avance * 9, 0, 1) * borne((0.3 - avance) * 9, 0, 1);
  const titreFin = borne((avance - 0.86) * 8, 0, 1);
  const presence = Math.max(titreDebut, titreFin);
  const noir = Math.max(borne(1 - avance * 14, 0, 1), borne((avance - 0.96) * 25, 0, 1));
  if (titre && presence > 0) {
    crayon.globalAlpha = presence;
    crayon.textAlign = 'center';
    crayon.fillStyle = CREME;
    crayon.shadowColor = '#000';
    crayon.shadowBlur = 26;
    crayon.font = '500 104px "Cormorant Garamond"';
    crayon.fillText(titre, largeur / 2, hauteur - 96);
    crayon.shadowBlur = 0;
  }
  crayon.globalAlpha = noir;
  crayon.fillStyle = NOIR;
  crayon.fillRect(0, 0, largeur, hauteur);
  crayon.globalAlpha = 1;
}

/** Temps moyen d'une image, en ms, dessin compris : lire un point oblige la carte graphique à finir. */
function mesurerImage(scene, dessiner) {
  const essais = 6;
  const gl = scene.rendu.getContext();
  const debut = performance.now();
  for (let i = 0; i < essais; i++) {
    dessiner(0, 0.1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  return (performance.now() - debut) / essais;
}

/** Repli pour les navigateurs sans encodeur H.264 : la toile est enregistrée en temps réel. */
async function enregistrer(toile, duree, dessiner) {
  const types = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  const type = types.find(candidat => window.MediaRecorder?.isTypeSupported(candidat));
  if (!type) throw new Error('la vidéo n’est pas prise en charge par ce navigateur');
  const reglages = { mimeType: type, videoBitsPerSecond: DEBIT_SECOURS };
  const magneto = new MediaRecorder(toile.captureStream(30), reglages);
  const morceaux = [];
  magneto.ondataavailable = evenement => {
    if (evenement.data.size) morceaux.push(evenement.data);
  };
  const fini = new Promise(suite => {
    magneto.onstop = suite;
  });
  magneto.start();
  const debut = performance.now();
  for (let avance = 0; avance < 1;) {
    avance = Math.min(1, (performance.now() - debut) / 1000 / duree);
    dessiner(0, avance);
    await new Promise(requestAnimationFrame);
  }
  magneto.stop();
  await fini;
  const film = new Blob(morceaux, { type });
  if (film.size < 1000) throw new Error('le film est vide');
  return film;
}
