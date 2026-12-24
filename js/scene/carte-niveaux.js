// Les niveaux de la carte : l'Europe, ses contrées, ses régions, les berceaux de la famille. Leur lecture,
// la préparation de leurs images, et le choix de ceux qu'il faut pour montrer un endroit.
import * as THREE from 'three';
import { source } from '../partage/depots.js';
import { borne } from './scene.js';
import { PAVES, creerGeometrie, dessinerLacs, distanceCarree } from './carte-table.js';
import { maillageLibre } from './chene-commun.js';

const { lerp } = THREE.MathUtils;

// --- Réglages
const AIR = 1.7; // place laissée autour des lieux que l'on vient voir
// m, demi-largeur affichée en dessous de laquelle le relief d'une carte serait flou
export const NET_JUSQU_A = { ensemble: 150000, contree: 120000, region: 50000, berceau: 5000 };
// Selon la demi-largeur affichée, en m : les cartes d'un étage se téléchargent, paraissent, puis cachent les
// plus larges. melange : bande où deux voisines passent de l'une à l'autre. utile : nombre de points de la
// vue, sur 19, en dessous duquel une carte de plus ne vaut pas son poids (voir semerPoints).
export const ETAGES = {
  contree: { charge: 580000, parait: 520000, entier: 440000, melange: 60000, utile: 4 },
  region: { charge: 230000, parait: 200000, entier: 150000, melange: 20000, utile: 1 },
};
const FIDELITE = 1.2; // avantage à une carte déjà chargée : plus grand = on en change moins souvent
const BORD_DE_ZONE = 0.955; // part de la demi-largeur où un lieu tient dans le disque
export const ALTITUDE_MAX = 5000; // m, bornes des altitudes et des fonds rangés dans les images
export const FOND_MAX = 6000;
const FOND_DES_LACS = 90; // m, le même partout : donne seulement leur teinte
const NOUVEL_ESSAI = 20000; // ms avant de redemander une carte qui n'est pas arrivée

// --- Lecture des fichiers

// Les fichiers donnent la racine de l'altitude, comptée en pas. Voir outils/cartes/ajouter-une-carte.py.
const PAS_DE_TERRE = 0.08; // si index.json ne le précise pas
const PAS_DE_MER = 0.32;

/** Contenu d'un fichier compressé (gzip). */
async function decompresser(chemin) {
  const reponse = await source.lire(chemin);
  return new Response(reponse.body.pipeThrough(new DecompressionStream('gzip')));
}

/**
 * Altitudes d'une grille carrée, en mètres. Pour chaque point, le fichier donne l'écart avec la valeur que
 * ses trois voisins déjà lus laissent deviner : tous les octets de poids faible, puis ceux de poids fort.
 */
async function lireAltitudes(chemin, pasDeTerre) {
  const reponse = await decompresser(chemin);
  const octets = new Uint8Array(await reponse.arrayBuffer());
  const nombre = octets.length / 2;
  const cote = Math.sqrt(nombre);
  if (!Number.isInteger(cote)) throw new Error(`${chemin} est incomplet`);
  const valeurs = new Int16Array(nombre);
  const metres = new Float32Array(nombre);
  for (let k = 0; k < nombre; k++) {
    const auBord = k % cote === 0;
    const gauche = auBord ? 0 : valeurs[k - 1];
    const dessus = k < cote ? 0 : valeurs[k - cote];
    const coin = auBord || k < cote ? 0 : valeurs[k - cote - 1];
    const code = octets[k] | (octets[k + nombre] << 8); // 0, 1, 2, 3, 4… pour 0, -1, 1, -2, 2…
    const valeur = gauche + dessus - coin + ((code >> 1) ^ -(code & 1));
    const racine = valeur * (valeur > 0 ? pasDeTerre : PAS_DE_MER);
    valeurs[k] = valeur;
    metres[k] = racine * Math.abs(racine);
  }
  return { cote, metres, pas: pasDeTerre };
}

/** Côtes, rivières et villes. Sans elles, la carte reste belle : on s'en passe. */
async function lireLignes(chemin) {
  try {
    const reponse = await decompresser(chemin);
    return await reponse.json();
  } catch (erreur) {
    console.warn(erreur.message);
    return {};
  }
}

/** Lit un niveau : altitudes, images d'ombrage, lignes et villes à dessiner. */
export async function lireNiveau({ id, pas }, leger) {
  const suffixe = leger ? '-mobile' : '';
  const [altitudes, image, lignes] = await Promise.all([
    lireAltitudes(`carte/${id}${suffixe}.alt`, pas),
    source.lire(`carte/${id}${suffixe}.webp`).then(reponse => reponse.blob()),
    lireLignes(`carte/${id}.json.gz`),
  ]);
  const bitmap = await createImageBitmap(image, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  return { altitudes, image: bitmap, lignes };
}

// --- Préparation des images

// Rangement des données d'un niveau dans deux images, une fois pour toutes, par la carte graphique.
const PLEIN_CADRE = `
  void main() {
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

const FORMES = `
  uniform highp sampler2D uAltitudes; // en metres
  uniform sampler2D uLacs; // blanc sur les lacs
  uniform vec3 uMesures; // ecart entre deux points (m), accent, pas des altitudes (voir lireAltitudes)
  float lire(ivec2 p) {
    ivec2 bord = textureSize(uAltitudes, 0) - 1;
    return texelFetch(uAltitudes, clamp(p, ivec2(0), bord), 0).r;
  }
  /** Altitude d'un voisin, ramenee au niveau de la mer de l'autre cote d'une cote. */
  float voisin(ivec2 p, bool terre) {
    float h = lire(p);
    return terre ? max(h, 0.) : min(h, 0.);
  }
  /** Pente en metres par point. Un sol presque plat se mesure de plus loin, sinon on verrait ses marches. */
  vec2 mesurerPente(ivec2 p, float h) {
    bool terre = h > 0.;
    vec2 large = vec2(0.);
    vec2 bornes = vec2(h);
    for (int j = -2; j <= 2; j++) {
      for (int i = -2; i <= 2; i++) {
        float v = voisin(p + ivec2(i, j), terre);
        large += v * vec2(i, -j) / 50.;
        bornes = vec2(min(bornes.x, v), max(bornes.y, v));
      }
    }
    float est = voisin(p + ivec2(1, 0), terre) - voisin(p - ivec2(1, 0), terre);
    float nord = voisin(p - ivec2(0, 1), terre) - voisin(p + ivec2(0, 1), terre);
    float marche = 2. * sqrt(max(h, 1.)) * uMesures.z; // en metres, a cette altitude
    return mix(large, vec2(est, nord) * .5, smoothstep(3., 9., (bornes.y - bornes.x) / marche));
  }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    float h = lire(p);
    bool terre = h > 0.;
    vec2 pente = mesurerPente(p, h) / uMesures.x * uMesures.y;
    vec2 code = sign(pente) * sqrt(abs(pente) / (1. + abs(pente))); // fin pres de zero, sans limite au-dela
    float profondeur = terre ? ${FOND_DES_LACS.toFixed(1)} : -h;
    float fond = .25 + .75 * sqrt(min(profondeur / ${FOND_MAX.toFixed(1)}, 1.));
    if (terre) fond *= texelFetch(uLacs, p, 0).r;
    gl_FragColor = vec4(code * .5 + .5, sqrt(clamp(h / ${ALTITUDE_MAX.toFixed(1)}, 0., 1.)), fond);
  }
`;

const ABRI = `
  uniform sampler2D uVignettes; // quatre images grises cote a cote : est, ouest, ciel, distance a la cote
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    ivec2 cote = textureSize(uVignettes, 0) / 2;
    gl_FragColor = vec4(
      texelFetch(uVignettes, p, 0).r,
      texelFetch(uVignettes, p + ivec2(cote.x, 0), 0).r,
      texelFetch(uVignettes, p + ivec2(0, cote.y), 0).r,
      texelFetch(uVignettes, p + cote, 0).r
    );
  }
`;

/** Programme exécuté sur toute une image. On le garde d'un niveau à l'autre : le préparer prend du temps. */
class Calcul {
  constructor(fragmentShader, noms) {
    this.uniforms = Object.fromEntries(noms.map(nom => [nom, { value: null }]));
    const materiau = new THREE.ShaderMaterial({
      vertexShader: PLEIN_CADRE,
      fragmentShader,
      uniforms: this.uniforms,
      precision: 'highp',
      depthTest: false,
      depthWrite: false,
    });
    const triangle = creerGeometrie({ position: [[-1, -1, 0, 3, -1, 0, -1, 3, 0], 3] });
    this.ecran = maillageLibre(triangle, materiau);
    this.camera = new THREE.Camera();
  }

  /** valeurs : par nom d'uniforme ; les images ne servent qu'une fois, leur mémoire est rendue aussitôt. */
  faire(rendu, cible, valeurs) {
    for (const nom of Object.keys(valeurs)) this.uniforms[nom].value = valeurs[nom];
    const avant = rendu.getRenderTarget();
    rendu.setRenderTarget(cible);
    rendu.render(this.ecran, this.camera);
    rendu.setRenderTarget(avant);
    for (const uniforme of Object.values(this.uniforms)) {
      if (uniforme.value.isTexture) uniforme.value.dispose();
      uniforme.value = null;
    }
  }
}

/** Image dont on ne lit que le rouge, point par point. */
function imageGrise(image) {
  return Object.assign(new THREE.Texture(image), {
    format: THREE.RedFormat,
    flipY: false,
    generateMipmaps: false,
    unpackAlignment: 1,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    needsUpdate: true,
  });
}

/** Les deux calculs qui préparent les images d'un relief. */
export class Calculs {
  constructor() {
    this.formes = new Calcul(FORMES, ['uAltitudes', 'uLacs', 'uMesures']);
    this.abri = new Calcul(ABRI, ['uVignettes']);
  }

  /** Pentes, altitudes et fonds. niveau : sa description ; accent : celui du relief à cette échelle. */
  calculerFormes(rendu, cible, { cote, metres, pas }, lacs, { niveau, accent }) {
    const uAltitudes = new THREE.DataTexture(metres, cote, cote, THREE.RedFormat, THREE.FloatType);
    uAltitudes.needsUpdate = true;
    const uLacs = imageGrise(dessinerLacs(lacs, niveau.demi, cote));
    const uMesures = new THREE.Vector3((2 * niveau.demi) / cote, accent, pas);
    cible.setSize(cote, cote);
    this.formes.faire(rendu, cible, { uAltitudes, uLacs, uMesures });
  }

  /** Horizons, ciel visible et distance à la côte. */
  calculerAbri(rendu, cible, image) {
    cible.setSize(image.width / 2, image.height / 2);
    this.abri.faire(rendu, cible, { uVignettes: imageGrise(image) });
    image.close();
  }
}

// --- Choix

export class Niveaux {
  constructor() {
    this.liste = [];
    this.europe = null;
  }

  async lire() {
    const reponse = await source.lire('carte/index.json');
    const { niveaux, pas } = await reponse.json();
    this.liste = niveaux.filter(({ niveau }) => niveau in NET_JUSQU_A);
    for (const niveau of this.liste) niveau.pas ??= pas ?? PAS_DE_TERRE;
    this.europe = this.liste.find(({ niveau }) => niveau === 'ensemble');
  }

  /** Niveau d'une sorte dont le centre est le plus proche d'un point, à une marge près. Peut être null. */
  autour(sorte, point, convient = () => true, marge = 0) {
    let meilleur = null;
    let meilleurEcart = 1;
    for (const niveau of this.liste) {
      const ecart = eloignement(niveau, point) / Math.max(niveau.demi, marge);
      if (niveau.niveau !== sorte || ecart >= meilleurEcart || !convient(niveau)) continue;
      meilleur = niveau;
      meilleurEcart = ecart;
    }
    return meilleur;
  }

  /** Niveaux où regarder des points, du plus fin au plus large. milieu : centre de la vue voulue. */
  contenant(points, milieu = points[0]) {
    const berceaux = this.liste.filter(
      niveau => niveau.niveau === 'berceau' && points.every(ou => contient(niveau, ou)),
    );
    const region = this.autour('region', milieu);
    return [...berceaux, region, this.europe].filter(Boolean);
  }

  /**
   * Cartes d'un étage qui couvrent ensemble une fenêtre { x, y, demi }, la plus utile d'abord. Aucune si la
   * vue est trop large. reste : points de la fenêtre qui n'en ont pas.
   */
  paver(sorte, fenetre, estDemande) {
    const cartes = [];
    let reste = semerPoints(fenetre);
    if (fenetre.demi > ETAGES[sorte].charge) return { cartes, reste };
    while (reste.length && cartes.length < PAVES) {
      let [meilleure, meilleureNote] = [null, 0];
      for (const niveau of this.liste) {
        if (niveau.niveau !== sorte || !estDisponible(niveau)) continue;
        const ecarts = reste
          .map(point => eloignement(niveau, point) / niveau.demi)
          .filter(ecart => ecart < 1);
        if (ecarts.length < ETAGES[sorte].utile) continue;
        const note = ecarts.reduce((somme, ecart) => somme + 1.5 - ecart, 0);
        const avantage = estDemande(niveau) ? FIDELITE : 1;
        if (note * avantage > meilleureNote) [meilleure, meilleureNote] = [niveau, note * avantage];
      }
      if (!meilleure) break;
      cartes.push(meilleure);
      reste = reste.filter(point => eloignement(meilleure, point) >= meilleure.demi);
    }
    return { cartes, reste };
  }

  /** Niveaux à charger pour montrer un cadre, en plus de l'Europe. Un berceau se contente d'une région. */
  pour({ niveau, x, y, demi }, estDemande) {
    if (niveau.niveau === 'berceau') {
      const centre = { x: niveau.cx, y: niveau.cy, demi: 0 };
      return [...this.paver('region', centre, estDemande).cartes, niveau];
    }
    const regions = this.paver('region', { x, y, demi }, estDemande);
    if (demi < ETAGES.region.entier && !regions.reste.length) return regions.cartes;
    return [...this.paver('contree', { x, y, demi }, estDemande).cartes, ...regions.cartes];
  }

  /** Cadre centré sur un point, d'aussi près que la carte reste nette, sans sortir de ce qu'elle couvre. */
  cadreAutour(niveau, { x, y, demi }) {
    const cadre = { x, y, demi: borne(demi, NET_JUSQU_A[niveau.niveau], niveau.demi) };
    const regions = this.liste.filter(candidat => candidat.niveau === 'region');
    const couvert =
      niveau.niveau === 'region' &&
      semerPoints(cadre).every(point => regions.some(region => eloignement(region, point) < region.demi));
    return { niveau, ...contenir(cadre, couvert ? this.europe : niveau) };
  }

  /** Cadre d'un niveau ou d'un berceau. Un berceau encore sans carte se regarde dans sa région. */
  cadreDe(id, berceaux) {
    const berceau = berceaux.find(zone => zone.id === id);
    const niveau = this.liste.find(candidat => candidat.id === id) ?? (berceau ? null : this.europe);
    if (niveau) return { ...entier(niveau), zone: niveau.id };
    const { cx: x, cy: y, demi } = berceau;
    const [autour] = this.contenant([{ x, y }]);
    return { ...this.cadreAutour(autour, { x, y, demi }), zone: id };
  }

  /** Cadre qui montre tous ces lieux au plus près. */
  cadrePour(lieux) {
    const boite = new THREE.Box2().setFromPoints(lieux.map(({ x, y }) => new THREE.Vector2(x, y)));
    const { x, y } = boite.getCenter(new THREE.Vector2());
    const demi = AIR * Math.hypot(boite.max.x - x, boite.max.y - y);
    const cadres = this.contenant(lieux, { x, y }).flatMap(niveau => [
      this.cadreAutour(niveau, { x, y, demi }),
      entier(niveau),
    ]);
    const cadre = cadres.find(vue => lieux.every(ou => estDansLeCadre(vue, ou))) ?? cadres.at(-1);
    return { ...cadre, zone: cadre.niveau.id };
  }
}

// --- Outils

/** Faux pendant quelque temps si les fichiers d'un niveau n'ont pas pu être lus. */
export function estDisponible({ refuseLe }) {
  return !refuseLe || performance.now() - refuseLe > NOUVEL_ESSAI;
}

/** Points répartis dans une fenêtre { x, y, demi } : le centre, puis deux cercles. */
function semerPoints({ x, y, demi }) {
  const points = [{ x, y }];
  for (let i = 0; i < 18; i++) {
    const angle = (i / 6) * Math.PI;
    const rayon = demi * (i < 12 ? 0.93 : 0.5);
    points.push({ x: x + Math.cos(angle) * rayon, y: y + Math.sin(angle) * rayon });
  }
  return points;
}

/** Distance d'un point au centre d'un niveau. L'Europe et les zones de l'interface sont des disques. */
function eloignement({ niveau, cx, cy }, { x, y }) {
  const distance = niveau && niveau !== 'ensemble' ? distanceCarree : Math.hypot;
  return distance(x - cx, y - cy);
}

/** Vrai si un point est dans un niveau, sans en toucher le bord. */
export function contient(niveau, point) {
  return eloignement(niveau, point) < niveau.demi * BORD_DE_ZONE;
}

/** Vrai si un cadre montre un point, sans qu'il touche l'anneau. */
function estDansLeCadre(cadre, { x, y }) {
  return Math.hypot(x - cadre.x, y - cadre.y) < cadre.demi * BORD_DE_ZONE;
}

/** Cadre qui montre tout un niveau. */
export function entier(niveau) {
  return { niveau, x: niveau.cx, y: niveau.cy, demi: niveau.demi };
}

/** Déplace une vue { x, y, demi } juste ce qu'il faut pour qu'elle ne déborde pas d'un niveau. */
export function contenir({ x, y, demi }, niveau) {
  const ecart = eloignement(niveau, { x, y });
  const permis = Math.max(0, niveau.demi - demi);
  const part = ecart > permis ? permis / ecart : 1;
  return { x: lerp(niveau.cx, x, part), y: lerp(niveau.cy, y, part), demi };
}
