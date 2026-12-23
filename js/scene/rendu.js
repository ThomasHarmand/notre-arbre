// Fabrication de l'image : la scène, un halo autour des hautes lumières, puis une passe finale
// (tons, vignette, grain, fondu). Contient aussi le réglage automatique de la finesse.
import * as THREE from 'three';

// --- Aspect de l'image
const ETAGES_HALO = 6; // réductions successives de l'image : plus il y en a, plus le halo s'étale
const HALO_MAXIMUM = 24; // éclat maximal pris en compte, pour qu'un point très vif ne scintille pas
const VIGNETTE = 0.62; // assombrissement des coins : 0 = aucun, 1 = coins noirs
const GRAIN = 0.018; // grain de pellicule : il évite les bandes visibles dans les fonds sombres

// --- Fluidité
// Crans de finesse, du plus beau au plus léger : part de la résolution pleine, échantillons d'anticrénelage.
// Sur ordinateur, l'anticrénelage coûte cher ; sur téléphone il est presque gratuit : on réduit la taille.
const CRANS_ORDINATEUR = [
  { part: 1, echantillons: 4 },
  { part: 1, echantillons: 2 },
  { part: 1, echantillons: 0 },
  { part: 0.8, echantillons: 0 },
  { part: 0.64, echantillons: 0 },
  { part: 0.5, echantillons: 0 },
];
const CRANS_TACTILE = [
  { part: 1, echantillons: 4 },
  { part: 0.8, echantillons: 4 },
  { part: 0.64, echantillons: 4 },
  { part: 0.5, echantillons: 4 },
  { part: 0.4, echantillons: 2 },
];
const FINESSE_ORDINATEUR = [1.3, 1.75]; // points calculés par pixel de la page, au moins et au plus
const FINESSE_TACTILE = [1.25, 2];
const FINESSE_DEPART_TACTILE = 1.3; // un téléphone commence en douceur, puis monte s'il suit
const FINESSE_PLANCHER = 0.8; // en dessous, l'image devient franchement floue
const POINTS_MAX = 8.3e6; // jamais plus de points qu'un écran 4K
const POINTS_MAX_TACTILE = 4.2e6; // la mémoire d'une tablette est plus vite pleine

const IMAGE_EN_MOUVEMENT = 1000 / 60; // durée visée d'une image quand la caméra bouge, en ms
const IMAGE_AU_REPOS = 1000 / 30; // et quand elle est immobile
const FENETRE = 20; // nombre d'images mesurées avant chaque décision
const ACCROCS = 2; // images les plus longues ignorées dans chaque fenêtre
const CHARGEMENT = 1000; // au-delà, en ms, ce n'est plus une image lente mais une pause
const TROP_LENT = 1.1; // 10 % de retard dans deux fenêtres de suite : on allège
const TRES_LENT = 1.5; // 50 % de retard : on allège sans attendre la seconde
const ASSEZ_VITE = 1.05; // moins de 5 % de retard : l'image est fluide
const BRIDAGE = 2.1; // jusqu'à 2 fois trop lent, l'appareil est peut-être bridé exprès
const CARTE_EN_RETARD = 0.3; // part d'images finies trop tard : la carte graphique peine
const CARTE_A_L_HEURE = 0.1; // en dessous, elle n'est pour rien dans la lenteur
const PATIENCE = 3; // fenêtres fluides de suite avant d'affiner ; double après un échec
const PATIENCE_MAX = 64;
const ALLEGEMENTS = [1, 2, 3]; // niveaux de détail à retirer une fois la finesse au plus bas

const CLE_MEMOIRE = 'arbre-finesse'; // dans le navigateur : derniers crans tenus par cet appareil
const DUREE_MEMOIRE = 30; // jours ; ensuite on repart des crans de départ

const { clamp, lerp } = THREE.MathUtils;

// --- Finesse de l'image

/** Vrai si l'écran se commande au doigt : téléphone ou tablette. */
export const estTactile = () => matchMedia('(pointer: coarse)').matches;

/** Finesse demandée dans l'adresse (« ?qualite=1.5 »), qui coupe le réglage automatique ; 0 si absente. */
export function finesseImposee() {
  const demande = Number(new URLSearchParams(location.search).get('qualite'));
  return demande ? clamp(demande, 0.5, 3) : 0;
}

/** Points calculés par pixel de la page quand l'image est au plus beau. */
export function finessePleine(largeur, hauteur) {
  const [mini, maxi] = estTactile() ? FINESSE_TACTILE : FINESSE_ORDINATEUR;
  const souhaitee = finesseImposee() || clamp(devicePixelRatio, mini, maxi);
  const points = estTactile() ? POINTS_MAX_TACTILE : POINTS_MAX;
  return Math.min(souhaitee, Math.sqrt(points / (largeur * hauteur)));
}

/** Niveau de détail des univers (feuilles du chêne, grille du relief), lu quand ils se construisent. */
export function detailDesUnivers(regulateur) {
  if (regulateur.allegement) return FINESSE_PLANCHER;
  if (finesseImposee()) return finesseImposee();
  return estTactile() ? FINESSE_TACTILE[0] : clamp(devicePixelRatio, ...FINESSE_ORDINATEUR);
}

/** Les deux réglages automatiques : l'un pour les mouvements de caméra, l'autre pour l'image immobile. */
export function creerRegulateurs(pleine) {
  const tactile = estTactile();
  const crans = (tactile ? CRANS_TACTILE : CRANS_ORDINATEUR).filter(
    (cran, rang) => rang === 0 || cran.part * pleine >= FINESSE_PLANCHER,
  );
  if (finesseImposee()) crans.length = 1;
  const allegements = ALLEGEMENTS.map(allegement => ({ ...crans.at(-1), allegement }));
  const cransEnMouvement = finesseImposee() ? crans : [...crans, ...allegements];
  const depart = tactile ? crans.findIndex(cran => cran.part * pleine <= FINESSE_DEPART_TACTILE) : 0;
  return {
    mouvement: new Regulateur('mouvement', cransEnMouvement, Math.max(0, depart), IMAGE_EN_MOUVEMENT),
    repos: new Regulateur('repos', crans, 0, IMAGE_AU_REPOS),
  };
}

/** Crans tenus à la visite précédente : { mouvement, repos, date }, ou un objet vide. */
function lireMemoire() {
  try {
    const memoire = JSON.parse(localStorage.getItem(CLE_MEMOIRE)) ?? {};
    const jours = (Date.now() - Date.parse(memoire.date)) / 86_400_000;
    return jours < DUREE_MEMOIRE ? memoire : {};
  } catch {
    return {}; // navigation privée, ou mémoire illisible
  }
}

function ecrireMemoire(nom, rang) {
  const date = new Date().toISOString().slice(0, 10);
  try {
    localStorage.setItem(CLE_MEMOIRE, JSON.stringify({ ...lireMemoire(), [nom]: rang, date }));
  } catch {
    // navigation privée : on repartira des crans de départ
  }
}

/**
 * Choisit un cran de finesse d'après le temps réel entre deux images : on allège vite quand la carte
 * graphique peine, on affine quand elle suit, et de plus en plus rarement si l'essai échoue.
 */
class Regulateur {
  constructor(nom, crans, depart, dureeVisee) {
    this.nom = nom;
    this.crans = crans;
    this.dureeVisee = dureeVisee;
    const retenu = lireMemoire()[nom];
    this.rang = clamp(Number.isInteger(retenu) ? retenu : depart, 0, crans.length - 1);
    this.rangRetenu = null;
    this.durees = [];
    this.imagesTardives = 0;
    this.fenetresFluides = 0;
    this.fenetresLentes = 0;
    this.patience = PATIENCE;
    this.essaiEnCours = false;
  }

  get cran() {
    return this.crans[this.rang];
  }

  /** 0, ou le niveau de détail à retirer (1 à 3) quand la finesse la plus basse ne suffit pas. */
  get allegement() {
    return this.cran.allegement ?? 0;
  }

  /**
   * Note le temps écoulé entre deux images, en ms, et change de cran si besoin. « enRetard » : la carte
   * graphique n'avait pas fini la première quand la seconde a commencé. Si elle est à l'heure, la lenteur
   * vient d'ailleurs, par exemple d'un téléphone en économie d'énergie, limité à 30 images par seconde :
   * baisser la finesse n'y changerait rien.
   */
  noter(duree, enRetard) {
    if (duree > CHARGEMENT || this.crans.length === 1) return;
    this.durees.push(duree);
    if (enRetard) this.imagesTardives++;
    if (this.durees.length < FENETRE) return;
    const retard = moyenneSansAccrocs(this.durees) / this.dureeVisee;
    const partTardive = this.imagesTardives / FENETRE;
    this.durees = [];
    this.imagesTardives = 0;
    const bride = retard < BRIDAGE && partTardive < CARTE_A_L_HEURE;
    const lente = retard > TROP_LENT && (partTardive > CARTE_EN_RETARD || retard > BRIDAGE);
    this.fenetresFluides = retard < ASSEZ_VITE || bride ? this.fenetresFluides + 1 : 0;
    this.fenetresLentes = lente ? this.fenetresLentes + 1 : 0;
    if (this.fenetresLentes === 2 || (lente && retard > TRES_LENT)) this.alleger(retard);
    else if (this.fenetresFluides === this.patience) this.affiner();
  }

  alleger(retard) {
    if (this.essaiEnCours) this.patience = Math.min(PATIENCE_MAX, this.patience * 2);
    this.essaiEnCours = false;
    this.changer(retard > 2 ? 2 : 1);
    this.retenir();
  }

  affiner() {
    this.retenir(); // ce cran-ci a tenu ; le suivant n'est encore qu'un essai
    this.essaiEnCours = this.rang > 0; // à la prochaine série fluide, l'essai aura tenu
    this.changer(-1);
  }

  changer(crans) {
    this.rang = clamp(this.rang + crans, 0, this.crans.length - 1);
    this.fenetresFluides = 0;
    this.fenetresLentes = 0;
  }

  retenir() {
    if (this.rang === this.rangRetenu) return;
    this.rangRetenu = this.rang;
    ecrireMemoire(this.nom, this.rang);
  }
}

function moyenneSansAccrocs(durees) {
  const gardees = [...durees].sort((a, b) => a - b).slice(0, -ACCROCS);
  return gardees.reduce((somme, duree) => somme + duree, 0) / gardees.length;
}

// --- Peinture

/**
 * Format des images intermédiaires. Le halo a besoin de couleurs plus vives que le blanc : on prend le
 * premier format que la carte graphique sait dessiner, à défaut des couleurs ordinaires (halo plus discret).
 */
function choisirFormat(rendu) {
  const gl = rendu.getContext();
  const formats = [
    { interne: gl.R11F_G11F_B10F, type: THREE.UnsignedInt101111Type, format: THREE.RGBFormat },
    { interne: gl.RGBA16F, type: THREE.HalfFloatType, format: THREE.RGBAFormat },
    { interne: gl.RGBA8, type: THREE.UnsignedByteType, format: THREE.RGBAFormat },
  ];
  for (const { interne, type, format } of formats) {
    // la réponse est vide si ce format ne peut pas servir de support de dessin
    const possibles = gl.getInternalformatParameter(gl.RENDERBUFFER, interne, gl.SAMPLES);
    if (possibles) return { type, format, echantillonsMax: Math.max(0, ...possibles) };
  }
  return { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, echantillonsMax: 0 };
}

const SOMMETS_PLEIN_ECRAN = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * .5 + .5;
    gl_Position = vec4(position.xy, 0., 1.);
  }`;

/** Réduit l'image de moitié, par une moyenne de 13 points. seuil > 0 : ne garde que le très clair. */
const REDUCTION = `
  varying vec2 vUv;
  uniform sampler2D image;
  uniform vec2 pas;
  uniform float seuil;
  vec3 lire(float x, float y) { return texture2D(image, vUv + pas * vec2(x, y)).rgb; }
  void main() {
    vec3 couleur = lire(0., 0.) * .125
      + (lire(-1., -1.) + lire(1., -1.) + lire(-1., 1.) + lire(1., 1.)) * .125
      + (lire(-2., 0.) + lire(2., 0.) + lire(0., -2.) + lire(0., 2.)) * .0625
      + (lire(-2., -2.) + lire(2., -2.) + lire(-2., 2.) + lire(2., 2.)) * .03125;
    if (seuil > 0.) {
      couleur = min(couleur, vec3(${HALO_MAXIMUM.toFixed(1)}));
      float clarte = dot(couleur, vec3(.2126, .7152, .0722));
      couleur *= smoothstep(seuil * .92, seuil * 1.12, clarte);
    }
    gl_FragColor = vec4(couleur, 1.);
  }`;

/** Agrandit l'étage du dessous en l'adoucissant, et l'ajoute à l'étage courant. */
const REMONTEE = `
  varying vec2 vUv;
  uniform sampler2D etage, dessous;
  uniform vec2 pas;
  uniform float poidsEtage, poidsDessous;
  vec3 lire(float x, float y) { return texture2D(dessous, vUv + pas * vec2(x, y)).rgb; }
  void main() {
    vec3 couleur = lire(0., 0.) * .25
      + (lire(-1., 0.) + lire(1., 0.) + lire(0., -1.) + lire(0., 1.)) * .125
      + (lire(-1., -1.) + lire(1., -1.) + lire(-1., 1.) + lire(1., 1.)) * .0625;
    gl_FragColor = vec4(texture2D(etage, vUv).rgb * poidsEtage + couleur * poidsDessous, 1.);
  }`;

const FINITION = `
  varying vec2 vUv;
  uniform sampler2D image, halo;
  uniform float uLueur, uTemps, uFondu, uVignette;
  float hasard(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    gl_FragColor = vec4(texture2D(image, vUv).rgb + texture2D(halo, vUv).rgb * uLueur, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    vec2 centre = vUv - .5;
    float bords = smoothstep(.78, .12, dot(centre, centre));
    vec3 couleur = gl_FragColor.rgb * mix(1., bords, ${VIGNETTE.toFixed(3)} * uVignette);
    couleur += (hasard(vUv * 917. + fract(uTemps)) - .5) * ${GRAIN.toFixed(3)};
    gl_FragColor = vec4(couleur * uFondu, 1.);
  }`;

const effet = (fragmentShader, uniforms, toneMapped = false) =>
  new THREE.ShaderMaterial({
    vertexShader: SOMMETS_PLEIN_ECRAN,
    fragmentShader,
    uniforms,
    toneMapped,
    depthTest: false,
    depthWrite: false,
  });

export class Peintre {
  constructor(rendu, camera) {
    this.rendu = rendu;
    this.gl = rendu.getContext();
    this.repere = null; // voir carteEnRetard
    this.camera = camera;
    this.scene = new THREE.Scene();
    this.lueur = { strength: 0.5, radius: 0.7, threshold: 0.9 }; // force, étalement et seuil du halo
    this.creerImages();
    this.creerEffets();
    this.compiler();
  }

  creerImages() {
    const { type, format, echantillonsMax } = choisirFormat(this.rendu);
    this.echantillonsMax = echantillonsMax;
    const image = () => new THREE.WebGLRenderTarget(4, 4, { type, format, resolveDepthBuffer: false });
    this.reserve = [image(), image()]; // une finesse pour les mouvements, une pour l'image immobile
    this.cible = this.reserve[0];
    const etage = () => new THREE.WebGLRenderTarget(4, 4, { type, format, depthBuffer: false });
    this.descente = Array.from({ length: ETAGES_HALO }, etage);
    this.montee = Array.from({ length: ETAGES_HALO - 1 }, etage);
  }

  creerEffets() {
    this.reduction = effet(REDUCTION, {
      image: { value: null },
      pas: { value: new THREE.Vector2() },
      seuil: { value: 0 },
    });
    this.remontee = effet(REMONTEE, {
      etage: { value: null },
      dessous: { value: null },
      pas: { value: new THREE.Vector2() },
      poidsEtage: { value: 1 },
      poidsDessous: { value: 1 },
    });
    this.finition = effet(
      FINITION,
      {
        image: { value: this.cible.texture },
        halo: { value: this.montee[0].texture },
        uLueur: { value: 1 },
        uTemps: { value: 0 },
        uFondu: { value: 1 },
        uVignette: { value: 1 },
      },
      true,
    );
    this.uniforms = this.finition.uniforms;
    // un seul grand triangle couvre l'écran : pas de couture au milieu, contrairement à un rectangle
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.ecran = new THREE.Mesh(triangle, this.finition);
    this.ecran.frustumCulled = false;
    this.scenePlate = new THREE.Scene();
    this.scenePlate.add(this.ecran);
    this.cameraPlate = new THREE.Camera();
  }

  /** Lance la compilation des trois effets dès l'ouverture : elle avance pendant que l'arbre se construit. */
  compiler() {
    const passes = [
      [this.reduction, this.descente[0]],
      [this.remontee, this.montee[0]],
      [this.finition, null],
    ];
    for (const [materiau, cible] of passes) {
      this.ecran.material = materiau;
      this.rendu.setRenderTarget(cible); // un effet se compile pour le format de l'image où il dessine
      this.rendu.compile(this.scenePlate, this.cameraPlate);
    }
  }

  /** Taille de l'image finale et du halo, en points. */
  dimensionner(largeur, hauteur) {
    this.largeur = largeur;
    this.hauteur = hauteur;
    this.reserve.forEach(image => image.dispose()); // rend tout de suite la mémoire de l'ancienne taille
    let [l, h] = [largeur, hauteur];
    for (let i = 0; i < ETAGES_HALO; i++) {
      l = Math.max(2, l >> 1);
      h = Math.max(2, h >> 1);
      this.descente[i].setSize(l, h);
      this.montee[i]?.setSize(l, h);
    }
    this.regler({ part: 1, echantillons: 4 });
  }

  /**
   * Change la finesse de la scène seule : la toile et le halo gardent leur taille. Les deux dernières
   * finesses restent prêtes, sinon l'image marquerait un arrêt à chaque départ de la caméra.
   */
  regler(cran) {
    if (this.convient(this.cible, cran)) return;
    this.reserve.reverse(); // l'autre image de la réserve passe devant
    this.cible = this.reserve[0];
    this.uniforms.image.value = this.cible.texture;
    if (!this.convient(this.cible, cran)) this.refaire(this.cible, cran);
  }

  /** Prépare d'avance l'autre image de la réserve, pendant que rien ne bouge. */
  tenirPret(cran) {
    const autre = this.reserve[1];
    if (this.convient(this.cible, cran) || this.convient(autre, cran)) return;
    this.refaire(autre, cran);
    this.rendu.initRenderTarget(autre);
  }

  convient(image, cran) {
    const { largeur, hauteur, echantillons } = this.mesurer(cran);
    return image.width === largeur && image.height === hauteur && image.samples === echantillons;
  }

  refaire(image, cran) {
    const { largeur, hauteur, echantillons } = this.mesurer(cran);
    image.dispose(); // recréée à la bonne taille au prochain dessin
    image.samples = echantillons;
    image.setSize(largeur, hauteur);
  }

  mesurer({ part, echantillons }) {
    return {
      largeur: Math.max(2, Math.floor(this.largeur * part)),
      hauteur: Math.max(2, Math.floor(this.hauteur * part)),
      echantillons: Math.min(echantillons, this.echantillonsMax),
    };
  }

  /** Dessine une image. Rend vrai si la carte graphique n'avait pas encore fini la précédente. */
  peindre() {
    const enRetard = this.carteEnRetard();
    this.rendu.setRenderTarget(this.cible);
    this.rendu.render(this.scene, this.camera);
    this.peindreHalo();
    this.uniforms.uLueur.value = this.lueur.strength;
    this.passe(this.finition, null);
    this.repere = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    return enRetard;
  }

  /** Relit le repère posé à la suite des ordres de dessin de l'image précédente. */
  carteEnRetard() {
    const { gl, repere } = this;
    if (!gl.isSync(repere)) return false; // première image, ou carte graphique perdue entre-temps
    const enRetard = gl.getSyncParameter(repere, gl.SYNC_STATUS) === gl.UNSIGNALED;
    gl.deleteSync(repere);
    return enRetard;
  }

  /** L'image est réduite six fois de suite, puis chaque étage est ajouté au suivant en remontant. */
  peindreHalo() {
    const poids = etage => lerp(1 - etage * 0.18, 0.2 + etage * 0.18, this.lueur.radius);
    let source = this.cible;
    this.descente.forEach((etage, i) => {
      const reglages = this.reduction.uniforms;
      reglages.image.value = source.texture;
      reglages.pas.value.set(1 / source.width, 1 / source.height);
      reglages.seuil.value = i === 0 ? this.lueur.threshold : 0;
      this.passe(this.reduction, etage);
      source = etage;
    });
    for (let i = ETAGES_HALO - 2; i >= 0; i--) {
      const premier = i === ETAGES_HALO - 2;
      const dessous = premier ? this.descente[i + 1] : this.montee[i + 1];
      const reglages = this.remontee.uniforms;
      reglages.etage.value = this.descente[i].texture;
      reglages.dessous.value = dessous.texture;
      reglages.pas.value.set(1 / dessous.width, 1 / dessous.height);
      reglages.poidsEtage.value = poids(i);
      reglages.poidsDessous.value = premier ? poids(i + 1) : 1;
      this.passe(this.remontee, this.montee[i]);
    }
  }

  passe(materiau, cible) {
    this.ecran.material = materiau;
    this.rendu.setRenderTarget(cible);
    this.rendu.render(this.scenePlate, this.cameraPlate);
  }
}
