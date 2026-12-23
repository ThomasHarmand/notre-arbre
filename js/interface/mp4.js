// Fabrique un film image par image avec l'encodeur H.264 du navigateur, puis écrit le fichier MP4.

const PROFILS_H264 = ['avc1.64002a', 'avc1.4d402a', 'avc1.42002a']; // du meilleur au plus compatible
const FILE_ENCODEUR = 6; // images en attente dans l'encodeur avant de le laisser souffler
const RELAIS_PAGE = 6; // images entre deux relais à la page, pour qu'elle reste vivante

/**
 * Appelle dessiner(numero, avance) pour chaque image, « avance » allant de 0 à 1, puis encode la toile.
 * Rend un Blob MP4, ou null si le navigateur ne sait pas encoder en H.264.
 */
export async function filmer({ toile, ips = 60, duree = 9, debit = 18e6, dessiner, progres }) {
  const reglages = await choisirReglages(toile, ips, debit);
  if (!reglages) return null;
  const images = [];
  let avcC = null;
  let panne = null;
  const encodeur = new VideoEncoder({
    output: (morceau, infos) => {
      const description = infos?.decoderConfig?.description;
      if (description) avcC = octetsDe(description);
      const donnees = new Uint8Array(morceau.byteLength);
      morceau.copyTo(donnees);
      images.push({ donnees, cle: morceau.type === 'key' });
    },
    error: erreur => {
      panne = erreur;
    },
  });
  encodeur.configure(reglages);
  const total = Math.round(ips * duree);
  try {
    for (let numero = 0; numero < total && !panne; numero++) {
      dessiner(numero, numero / (total - 1));
      encoderImage(encodeur, toile, numero, ips);
      while (encodeur.encodeQueueSize > FILE_ENCODEUR && !panne) await pause(4);
      if (numero % RELAIS_PAGE === 0) {
        progres?.(numero / total);
        await pause(0);
      }
    }
    if (!panne) await encodeur.flush();
  } finally {
    if (encodeur.state !== 'closed') encodeur.close();
  }
  if (panne) throw panne;
  if (!avcC || !images.length) throw new Error('l’encodeur vidéo n’a rien produit');
  return ecrireMP4({ images, avcC, largeur: toile.width, hauteur: toile.height, ips });
}

const pause = ms => new Promise(suite => setTimeout(suite, ms));

async function choisirReglages(toile, ips, debit) {
  if (!('VideoEncoder' in window)) return null;
  for (const codec of PROFILS_H264) {
    const reglages = {
      codec,
      width: toile.width,
      height: toile.height,
      bitrate: debit,
      framerate: ips,
      avc: { format: 'avc' },
      latencyMode: 'realtime',
    };
    const reponse = await VideoEncoder.isConfigSupported(reglages).catch(() => null);
    if (reponse?.supported) return reglages;
  }
  return null;
}

function encoderImage(encodeur, toile, numero, ips) {
  const image = new VideoFrame(toile, {
    timestamp: Math.round((numero * 1e6) / ips), // en microsecondes
    duration: Math.round(1e6 / ips),
  });
  const complete = numero % (ips * 2) === 0; // une image entière toutes les 2 s, pour avancer dans le film
  encodeur.encode(image, { keyFrame: complete });
  image.close();
}

/** Copie des octets, que le navigateur donne un tampon entier ou une vue sur un tampon. */
function octetsDe(source) {
  if (!ArrayBuffer.isView(source)) return new Uint8Array(source.slice(0));
  return new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice();
}

// --- Écriture du fichier. Un MP4 est un emboîtement de « boîtes » : taille, type sur 4 lettres, contenu.

const u8 = (...valeurs) => Uint8Array.from(valeurs);
const u16 = v => u8((v >>> 8) & 255, v & 255);
const u32 = v => u8((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
const zeros = nombre => new Uint8Array(nombre);
const lettres = texte => Uint8Array.from(texte, lettre => lettre.charCodeAt(0));

function coller(morceaux) {
  const colle = new Uint8Array(morceaux.reduce((somme, morceau) => somme + morceau.length, 0));
  let position = 0;
  for (const morceau of morceaux) {
    colle.set(morceau, position);
    position += morceau.length;
  }
  return colle;
}

function boite(type, ...contenu) {
  const corps = coller(contenu);
  return coller([u32(corps.length + 8), lettres(type), corps]);
}

/** Boîte qui commence par un numéro de version et des options, comme la norme le demande pour certaines. */
const boiteVersionnee = (type, options, ...contenu) => boite(type, u32(options), ...contenu);

const SANS_ROTATION = coller([0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32));
const POINTS_PAR_POUCE = u32(0x480000); // 72, valeur convenue
const LANGUE_INCONNUE = u16(0x55c4);
const DUREE_IMAGE = 256; // durée d'une image, dans l'unité de temps de la piste

/** images : [{ donnees: Uint8Array, cle: booléen }] ; avcC : description du flux fournie par l'encodeur. */
export function ecrireMP4({ images, avcC, largeur, hauteur, ips }) {
  const film = { images, avcC, largeur, hauteur, ips, dureeMs: Math.round((images.length / ips) * 1000) };
  const entete = boite('ftyp', lettres('isom'), u32(0x200), lettres('isomiso2avc1mp41'));
  // la table des matières donne la position des images, qui dépend de sa propre taille : on l'écrit deux fois
  const debut = entete.length + tableDesMatieres(film, 0).length + 8;
  const taille = images.reduce((somme, image) => somme + image.donnees.length, 0);
  const donnees = images.map(image => image.donnees);
  const morceaux = [entete, tableDesMatieres(film, debut), u32(taille + 8), lettres('mdat'), ...donnees];
  return new Blob(morceaux, { type: 'video/mp4' });
}

function tableDesMatieres(film, debut) {
  const { largeur, hauteur, dureeMs, images, ips } = film;
  return boite(
    'moov',
    boiteVersionnee(
      'mvhd',
      0,
      u32(0),
      u32(0),
      u32(1000),
      u32(dureeMs),
      u32(0x10000),
      u16(0x100),
      zeros(10),
      SANS_ROTATION,
      zeros(24),
      u32(2),
    ),
    boite(
      'trak',
      boiteVersionnee(
        'tkhd',
        3,
        u32(0),
        u32(0),
        u32(1),
        u32(0),
        u32(dureeMs),
        zeros(16),
        SANS_ROTATION,
        u32(largeur << 16),
        u32(hauteur << 16),
      ),
      boite(
        'mdia',
        boiteVersionnee(
          'mdhd',
          0,
          u32(0),
          u32(0),
          u32(ips * DUREE_IMAGE),
          u32(images.length * DUREE_IMAGE),
          LANGUE_INCONNUE,
          u16(0),
        ),
        boiteVersionnee('hdlr', 0, u32(0), lettres('vide'), zeros(12), lettres('Video\0')),
        boite(
          'minf',
          boiteVersionnee('vmhd', 1, zeros(8)),
          boite('dinf', boiteVersionnee('dref', 0, u32(1), boiteVersionnee('url ', 1))),
          tableDesImages(film, debut),
        ),
      ),
    ),
  );
}

/** Format, durée, taille et position des images, et celles, complètes, d'où la lecture peut partir. */
function tableDesImages({ images, avcC, largeur, hauteur }, debut) {
  const nombre = u32(images.length);
  const completes = images.flatMap((image, rang) => (image.cle ? [u32(rang + 1)] : []));
  const format = boite(
    'avc1',
    zeros(6),
    u16(1),
    zeros(16),
    u16(largeur),
    u16(hauteur),
    POINTS_PAR_POUCE,
    POINTS_PAR_POUCE,
    u32(0),
    u16(1),
    zeros(32),
    u16(24),
    u16(0xffff),
    boite('avcC', avcC),
  );
  return boite(
    'stbl',
    boiteVersionnee('stsd', 0, u32(1), format),
    boiteVersionnee('stts', 0, u32(1), nombre, u32(DUREE_IMAGE)),
    boiteVersionnee('stss', 0, u32(completes.length), ...completes),
    boiteVersionnee('stsc', 0, u32(1), u32(1), nombre, u32(1)),
    boiteVersionnee('stsz', 0, u32(0), nombre, ...images.map(image => u32(image.donnees.length))),
    boiteVersionnee('stco', 0, u32(1), u32(debut)),
  );
}
