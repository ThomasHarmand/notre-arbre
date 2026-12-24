// Ouvrir, recadrer et alléger les photos et les PDF choisis. Rien ne s'affiche ici : voir documents.js et recadrage.js.
import { element } from './page.js';

const TAILLE_LUE_MAX = 80e6; // octets, avant allègement
const TAILLE_RANGEE_MAX = 20e6;
const COTE_MAX = 2000; // px : assez pour relire un acte
const COTE_APERCU = 1100; // px : la copie que l'on recadre à l'écran
const COTE_VIGNETTE = 320;
const POIDS_VISE = 500e3; // octets, pour une photo : le site reste léger
const QUALITES = [0.86, 0.78, 0.7, 0.6]; // essayées dans l'ordre, jusqu'au poids visé
const PHOTOS_SITUEES = ['jpg', 'heic', 'webp']; // redessinées même petites : la position GPS du téléphone disparaît
const PATIENCE = 25_000; // ms : au-delà, l'appareil n'ouvrira pas cette image

export const MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  pdf: 'application/pdf',
};

/** La photo entière, telle qu'elle a été prise. `x`, `y`, `l` et `h` sont des parts de sa largeur et de sa hauteur. */
export const PHOTO_ENTIERE = { cadre: { x: 0, y: 0, l: 1, h: 1 }, tours: 0 };

/** Vraie nature d'un fichier, lue dans ses premiers octets : l'extension peut mentir. */
export function reconnaitreType(octets) {
  const debut = String.fromCharCode(...octets.subarray(0, 12));
  if (debut.startsWith('\xff\xd8\xff')) return 'jpg';
  if (debut.startsWith('\x89PNG')) return 'png';
  if (debut.startsWith('GIF8')) return 'gif';
  if (debut.startsWith('%PDF-')) return 'pdf';
  if (debut.startsWith('RIFF') && debut.endsWith('WEBP')) return 'webp';
  if (/^....ftyp(hei|hev|mif|msf)/s.test(debut)) return 'heic'; // photo d'iPhone
  return null;
}

/**
 * Lit un fichier choisi, ou lève une erreur qui dit pourquoi il est refusé.
 * Rend { nom, extension, contenu, apercu } ; `apercu` est une petite copie dessinée, ou null pour un PDF.
 */
export async function ouvrirDocument(fichier) {
  if (!fichier.size) throw new Error('ce fichier est vide');
  if (fichier.size > TAILLE_LUE_MAX) throw new Error(`ce fichier dépasse ${decrireTaille(TAILLE_LUE_MAX)}`);
  const octets = new Uint8Array(await fichier.arrayBuffer());
  const extension = reconnaitreType(octets);
  if (!extension) throw new Error('seuls les photos (JPEG, PNG, WebP) et les PDF sont acceptés');
  const contenu = new Blob([octets], { type: MIME[extension] });
  const document = { nom: fichier.name, extension, contenu, apercu: null };
  if (extension === 'pdf') {
    verifierTaille(octets);
    return document;
  }
  const image = await decoder(contenu, extension);
  document.apercu = dessiner(image, PHOTO_ENTIERE, COTE_APERCU);
  image.close?.();
  return document;
}

/** Le document prêt à ranger, recadré et allégé : { octets, extension, vignette }. `propre` : déjà passé par ici. */
export async function terminerDocument({ contenu, extension, propre }, coupe = PHOTO_ENTIERE) {
  if (extension === 'pdf') return { octets: await lireOctets(contenu), extension, vignette: '' };
  const image = await decoder(contenu, extension);
  const vignette = dessiner(image, coupe, COTE_VIGNETTE).toDataURL('image/jpeg', 0.74);
  const lourde = contenu.size > POIDS_VISE || Math.max(image.width, image.height) > COTE_MAX;
  const aRefaire = PHOTOS_SITUEES.includes(extension) || (lourde && extension !== 'gif');
  const telleQuelle = estEntiere(coupe) && (propre || !aRefaire);
  const octets = telleQuelle ? await lireOctets(contenu) : await alleger(dessiner(image, coupe, COTE_MAX));
  image.close?.();
  verifierTaille(octets);
  return { octets, extension: telleQuelle ? extension : 'jpg', vignette };
}

const lireOctets = async contenu => new Uint8Array(await contenu.arrayBuffer());

export const estEntiere = ({ cadre, tours }) => !tours && cadre.l > 0.995 && cadre.h > 0.995;

function verifierTaille({ length }) {
  if (length > TAILLE_RANGEE_MAX)
    throw new Error(
      `ce fichier pèse ${decrireTaille(length)}, le maximum est ${decrireTaille(TAILLE_RANGEE_MAX)}`,
    );
}

/** Une grande photo peut manquer de mémoire par la première voie ; la balise <img> sait souvent l'ouvrir quand même. */
async function decoder(contenu, extension) {
  try {
    return await auPlus(PATIENCE, createImageBitmap(contenu));
  } catch {
    try {
      return await auPlus(PATIENCE, parUneBalise(contenu));
    } catch {
      throw new Error(
        extension === 'heic'
          ? 'ce navigateur ne lit pas les photos au format de l’iPhone (HEIC). Envoyez-la depuis l’iPhone, ' +
              'ou enregistrez-la d’abord en JPEG'
          : 'cette image est abîmée, ou trop grande pour cet appareil',
      );
    }
  }
}

async function parUneBalise(contenu) {
  const image = new Image();
  const adresse = URL.createObjectURL(contenu);
  try {
    image.src = adresse;
    await image.decode();
    return image;
  } finally {
    setTimeout(() => URL.revokeObjectURL(adresse), 60_000); // le temps de la dessiner
  }
}

/** La même promesse, qui échoue si rien n'est venu à temps. */
function auPlus(delai, promesse) {
  return new Promise((reussi, echoue) => {
    const minuterie = setTimeout(() => echoue(new Error('trop long')), delai);
    promesse.then(reussi, echoue).finally(() => clearTimeout(minuterie));
  });
}

/** Dessine la partie gardée d'une image, tournée de `tours` quarts de tour. Rend une toile. */
export function dessiner(image, { cadre, tours }, coteMax) {
  const couchee = tours % 2 === 1;
  const largeur = couchee ? image.height : image.width; // de l'image une fois tournée
  const hauteur = couchee ? image.width : image.height;
  const echelle = Math.min(1, coteMax / Math.max(cadre.l * largeur, cadre.h * hauteur));
  const toile = element('canvas', {
    width: Math.max(1, Math.round(cadre.l * largeur * echelle)),
    height: Math.max(1, Math.round(cadre.h * hauteur * echelle)),
  });
  const dessin = toile.getContext('2d');
  dessin.fillStyle = '#fff'; // sous les images transparentes
  dessin.fillRect(0, 0, toile.width, toile.height);
  dessin.imageSmoothingQuality = 'high';
  dessin.scale(echelle, echelle);
  dessin.translate((0.5 - cadre.x) * largeur, (0.5 - cadre.y) * hauteur);
  dessin.rotate((tours * Math.PI) / 2);
  dessin.drawImage(image, -image.width / 2, -image.height / 2, image.width, image.height);
  return toile;
}

/** Baisse la qualité juste ce qu'il faut. Rend les octets d'un JPEG. */
async function alleger(toile) {
  let photo = null;
  for (const qualite of QUALITES) {
    photo = await enJpeg(toile, qualite);
    if (photo.size <= POIDS_VISE) break;
  }
  return lireOctets(photo);
}

function enJpeg(toile, qualite) {
  return new Promise((reussi, echoue) => {
    toile.toBlob(
      b => (b ? reussi(b) : echoue(new Error('cette image est trop grande pour cet appareil'))),
      'image/jpeg',
      qualite,
    );
  });
}

function decrireTaille(octets) {
  return octets > 1e6
    ? `${(octets / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`
    : `${Math.max(1, Math.round(octets / 1e3))} Ko`;
}
