// Socle 3D commun au chêne et à la carte : caméra, vols, choix au pointeur, rythme des images.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Etiquettes } from './etiquettes.js';
import { Peintre, creerRegulateurs, detailDesUnivers, estTactile, finessePleine } from './rendu.js';

// --- Caméra
const CHAMP = 38; // ouverture de l'objectif, en degrés
const EXPOSITION = 1.05; // luminosité générale : plus grand = plus clair
const FOND = 0x050605;
const INERTIE = 0.06; // part du mouvement absorbée chaque 1/60 s : plus petit = glisse plus
const ROTATION_CINEMA = 0.75; // vitesse du tour automatique, en mode cinéma seulement
const DUREE_VOL = 1.6; // s, trajet de la caméra d'une vue à l'autre
const FONDU_SORTIE = 380; // ms, passage au noir en changeant d'univers
const FONDU_ENTREE = 700;
const RAYON_POINTEUR = 24; // px, distance maximale entre le pointeur et ce qu'il désigne

// --- Rythme des images
const REPOS_CAMERA = 300; // ms, caméra immobile depuis ce temps : l'image retrouve sa finesse
const REPOS_IMAGE = 1500; // ms sans rien de neuf : 30 images par seconde suffisent
const ECART_REPOS = 25; // ms au moins entre deux images : donne 30 images/s sur un écran à 60 Hz
const ATTENTE_POSE = 20000; // ms sans rien de neuf : le vent retombe, puis l'image se pose
const DUREE_APAISEMENT = 3; // s, le vent retombe
const DUREE_REPRISE = 1; // s, le vent se relève au premier geste
const BOUGE = 0.0003; // déplacement visible de la caméra, en part de sa distance au sujet
export const PAS_MAX = 0.3; // s, plus long pas de temps d'une animation, même après une pause

const REVEILS = [
  // ce qui relance les images quand elles se sont arrêtées
  'pointerdown',
  'pointermove',
  'pointerup',
  'click',
  'wheel',
  'keydown',
  'input',
  'visibilitychange',
];
const HAUTEUR_BARRE = 130; // px, la plus haute barre d'adresse d'un téléphone

export { Etiquettes };

const { lerp } = THREE.MathUtils;
const pause = ms => new Promise(suite => setTimeout(suite, ms));

/** Hasard reproductible : la même graine (un texte) donne toujours la même suite, donc le même arbre. */
export function alea(graine) {
  const texte = String(graine);
  let etat = 1779033703 ^ texte.length;
  for (const caractere of texte) {
    etat = Math.imul(etat ^ caractere.charCodeAt(0), 3432918353);
    etat = (etat << 13) | (etat >>> 19);
  }
  return () => {
    etat = ((etat | 0) + 0x6d2b79f5) | 0;
    let melange = Math.imul(etat ^ (etat >>> 15), 1 | etat);
    melange = (melange + Math.imul(melange ^ (melange >>> 7), 61 | melange)) ^ melange;
    return ((melange ^ (melange >>> 14)) >>> 0) / 4294967296;
  };
}

/** Accélère puis ralentit en douceur : t va de 0 à 1, le résultat aussi. */
export function doux(t) {
  if (t < 0) return 0;
  if (t > 1) return 1;
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export const borne = (valeur, mini, maxi) => Math.min(maxi, Math.max(mini, valeur));

/**
 * États des personnes ou des lieux, lus par la carte graphique dans une petite image d'une ligne.
 * Quatre valeurs chacun : présence, éclat, sélection, et une libre. Elles rejoignent leur cible en douceur.
 */
export class Etats {
  constructor(nombre) {
    this.n = Math.max(1, nombre);
    this.actuel = new Float32Array(this.n * 4);
    this.cible = new Float32Array(this.n * 4).fill(1);
    this.vitesse = new Float32Array(4).fill(5);
    for (let i = 0; i < this.n; i++) {
      this.cible[i * 4 + 2] = 0;
      this.actuel[i * 4 + 1] = 1;
    }
    this.texture = new THREE.DataTexture(this.actuel, this.n, 1, THREE.RGBAFormat, THREE.FloatType);
    this.texture.needsUpdate = true;
  }

  fixer(i, presence, eclat, selection = 0, libre = 0) {
    this.cible.set([presence, eclat, selection, libre], i * 4);
  }

  /** Avance vers les cibles. Rend vrai si quelque chose a changé. */
  maj(dt) {
    let bouge = false;
    for (let k = 0; k < this.actuel.length; k++) {
      const reste = this.cible[k] - this.actuel[k];
      if (reste === 0) continue;
      if (Math.abs(reste) > 0.0015) this.actuel[k] += reste * Math.min(1, dt * this.vitesse[k & 3]);
      else this.actuel[k] = this.cible[k];
      bouge = true;
    }
    if (bouge) this.texture.needsUpdate = true;
    return bouge;
  }

  finir() {
    this.actuel.set(this.cible);
    this.texture.needsUpdate = true;
  }
}

export class Scene3D {
  constructor(toile, zoneEtiquettes) {
    this.toile = toile;
    this.camera = new THREE.PerspectiveCamera(CHAMP, 1, 0.05, 260);
    const mesurer = new URLSearchParams(location.search).has('mesure');
    this.rendu = creerRendu(toile);
    this.rendu.debug.checkShaderErrors = mesurer; // chaque contrôle fait attendre la carte graphique
    this.controles = creerControles(this.camera, toile);
    this.peintre = new Peintre(this.rendu, this.camera);
    this.etiquettes = new Etiquettes(zoneEtiquettes);
    this.environnement = studio(this.rendu);
    this.calme = matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.univers = null; // le chêne ou la carte
    this.vol = null; // trajet de caméra en cours
    this.cinema = false; // tour continu, interface cachée
    this.enPause = false; // vrai quand l'arbre classique cache la 3D : elle ne dessine plus
    this.fige = false; // vrai pendant un export, qui dessine alors lui-même ses images
    this.enPanne = false; // vrai tant que la carte graphique n'est pas revenue après une perte
    this.pincement = false; // vrai tant que deux doigts touchent l'image

    this.temps = 0; // s, horloge des animations
    this.souffle = 1; // vitesse de cette horloge : 0 quand le vent est retombé
    this.posee = false; // vrai quand plus rien ne bouge : l'image à l'écran suffit
    this.horloge = performance.now();
    this.dernierReveil = this.horloge; // geste ou changement quelque part : redonne le plein rythme
    this.dernierVoyage = this.horloge; // mouvement de caméra : allège l'image si l'appareil peine
    this.positionVue = new THREE.Vector3();

    this.regulateurs = creerRegulateurs(finessePleine(innerWidth, innerHeight));
    this.regulateur = this.regulateurs.mouvement;
    this.releve = mesurer ? creerReleve(this) : null;
    this.dimensionner();
    this.ecouter();
  }

  /** Niveau de détail lu par chene.js et carte.js quand ils se construisent. */
  get qualite() {
    return detailDesUnivers(this.regulateurs.mouvement);
  }

  /**
   * Finesse de l'image en cours par rapport à la plus belle image de cet écran. Les univers y accordent leurs
   * grains de lumière (étoiles, neige, poussière), mesurés en points : ils gardent leur taille sur une photo.
   */
  get echelleDesPoints() {
    return this.peintre.cible.height / this.hauteurPleine;
  }

  ecouter() {
    const { toile } = this;
    const discret = { passive: true };
    for (const geste of ['pointerdown', 'wheel']) {
      toile.addEventListener(
        geste,
        () => {
          this.vol = null; // la main reprend la caméra
        },
        discret,
      );
    }
    for (const geste of ['touchstart', 'touchend', 'touchcancel']) {
      toile.addEventListener(
        geste,
        evenement => {
          this.pincement = evenement.targetTouches.length > 1;
        },
        discret,
      );
    }
    for (const signe of REVEILS) {
      addEventListener(signe, () => this.reveiller(), { ...discret, capture: true });
    }
    addEventListener('resize', () => this.suivreFenetre());
    toile.addEventListener('webglcontextlost', () => {
      this.enPanne = true;
    });
    toile.addEventListener('webglcontextrestored', () => this.reprendre());
  }

  /**
   * Sur un écran tactile, la barre d'adresse et le clavier prennent un peu de hauteur puis la rendent :
   * l'image garde alors sa taille, sinon elle serait refaite à chaque fois.
   */
  suivreFenetre() {
    if (this.fige) return;
    const hauteurPerdue = this.h - innerHeight;
    const clavier = document.activeElement?.matches('input, textarea');
    const passager =
      estTactile() &&
      innerWidth === this.l &&
      hauteurPerdue >= 0 &&
      (clavier || hauteurPerdue < HAUTEUR_BARRE);
    if (!passager) this.dimensionner();
  }

  /** Adapte l'image à la fenêtre, ou à une taille et une finesse imposées (photo, film). */
  dimensionner(largeur = innerWidth, hauteur = innerHeight, finesse = null) {
    this.l = Math.max(2, largeur);
    this.h = Math.max(2, hauteur);
    this.camera.aspect = this.l / this.h;
    // une seule fois pour les deux réglages : chaque changement de taille coûte cher à un téléphone
    this.rendu.setDrawingBufferSize(this.l, this.h, finesse ?? finessePleine(this.l, this.h));
    if (finesse === null) {
      this.hauteurPleine = this.toile.height; // en points, sur cet écran
      this.fixerTaille();
    }
    this.peintre.dimensionner(this.toile.width, this.toile.height);
    if (finesse === null) this.peintre.regler(this.regulateur.cran);
    this.univers?.alleger?.(finesse === null ? this.regulateurs.mouvement.allegement : 0); // photo : tout
    this.univers?.cadrer?.(this.camera.aspect);
    this.camera.updateProjectionMatrix();
    this.reveiller();
  }

  /** Au doigt, la taille à l'écran est fixée en px : elle ne suit pas la barre d'adresse. */
  fixerTaille() {
    const { style } = this.toile;
    style.width = estTactile() ? `${this.l}px` : ''; // sinon, la feuille de style remplit la fenêtre
    style.height = estTactile() ? `${this.h}px` : '';
  }

  // --- Univers affiché

  /** Compile les effets d'un univers et envoie ses images à la carte graphique, sans figer la page. */
  async preparer(univers) {
    const { rendu } = this;
    const avant = rendu.getRenderTarget();
    rendu.setRenderTarget(this.peintre.cible); // un effet se compile pour le format de l'image où il dessine
    const compilation = rendu.compileAsync(univers.scene, this.camera);
    rendu.setRenderTarget(avant);
    await compilation;
    for (const texture of texturesDe(univers.scene)) {
      rendu.initTexture(texture);
      await pause(16);
    }
  }

  /** Change d'univers, avec un passage au noir sauf si « immediat ». */
  async montrer(univers, immediat = false) {
    if (this.univers && !immediat) await this.fondre(0, FONDU_SORTIE);
    this.univers = univers;
    univers.scene.environment = this.environnement;
    this.peintre.scene = univers.scene;
    Object.assign(this.peintre.lueur, univers.lueur);
    this.peintre.uniforms.uVignette.value = univers.vignette ?? 1;
    this.rendu.toneMappingExposure = univers.exposition ?? EXPOSITION;
    this.etiquettes.vider();
    univers.reglerControles(this.controles);
    univers.cadrer?.(this.camera.aspect);
    univers.alleger?.(this.regulateurs.mouvement.allegement);
    this.placer(univers.vueInitiale());
    this.camera.updateProjectionMatrix();
    this.fondre(1, immediat ? 0 : FONDU_ENTREE);
  }

  /** Éclaire (1) ou éteint (0) l'image peu à peu. Un nouveau fondu remplace celui en cours. */
  async fondre(vers, duree) {
    const fondu = this.peintre.uniforms.uFondu;
    const jeton = (this.fonduEnCours = {});
    const depart = fondu.value;
    const debut = performance.now();
    for (let avance = 0; avance < 1;) {
      avance = duree ? Math.min(1, (performance.now() - debut) / duree) : 1;
      fondu.value = lerp(depart, vers, avance);
      this.reveiller();
      if (avance < 1) await pause(16);
      if (this.fonduEnCours !== jeton) return;
    }
  }

  /**
   * La carte graphique revient après une perte (téléphone sorti de veille, mémoire saturée). three.js lui
   * renvoie formes et images ; seuls les reflets du studio, calculés sur place, sont à refaire.
   */
  async reprendre() {
    this.environnement = studio(this.rendu);
    if (this.univers) {
      this.univers.scene.environment = this.environnement;
      await this.preparer(this.univers).catch(erreur => console.error(erreur));
    }
    this.enPanne = false;
    this.peintre.uniforms.uFondu.value = 0;
    this.fondre(1, FONDU_ENTREE);
  }

  // --- Caméra

  placer({ position, cible }) {
    this.vol = null;
    this.arreterGlisse();
    this.camera.position.copy(position);
    this.controles.target.copy(cible);
    this.controles.update();
    this.reveiller();
  }

  /** Oublie l'élan du dernier geste. OrbitControls ne le fait que si sa glisse est coupée. */
  arreterGlisse() {
    const { enableDamping } = this.controles;
    this.controles.enableDamping = false;
    this.controles.update();
    this.controles.enableDamping = enableDamping;
  }

  /** Emmène la caméra vers une vue, en tournant autour du sujet plutôt qu'en ligne droite. */
  volerVers({ position, cible }, duree = DUREE_VOL) {
    if (this.calme) {
      this.placer({ position, cible });
      return;
    }
    const recul = (oeil, sujet) => new THREE.Spherical().setFromVector3(oeil.clone().sub(sujet));
    const cibleDepart = this.controles.target.clone();
    this.vol = {
      temps: 0,
      duree,
      cibleDepart,
      cibleArrivee: cible.clone(),
      depart: recul(this.camera.position, cibleDepart),
      arrivee: recul(position, cible),
    };
    this.reveiller();
  }

  avancerVol(dt) {
    const { vol } = this;
    vol.temps += dt;
    const avance = doux(vol.temps / vol.duree);
    const { depart, arrivee } = vol;
    const ecart = arrivee.theta - depart.theta;
    const tour = Math.atan2(Math.sin(ecart), Math.cos(ecart)); // par le côté le plus court
    const recul = new THREE.Spherical(
      lerp(depart.radius, arrivee.radius, avance),
      lerp(depart.phi, arrivee.phi, avance),
      depart.theta + tour * avance,
    );
    this.controles.target.lerpVectors(vol.cibleDepart, vol.cibleArrivee, avance);
    this.camera.position.setFromSpherical(recul).add(this.controles.target);
    if (vol.temps >= vol.duree) this.vol = null;
  }

  bougerCamera(dt) {
    if (this.vol) this.avancerVol(dt);
    const { controles } = this;
    controles.autoRotate = this.cinema && !this.calme && !this.vol && Boolean(this.univers?.tourne);
    controles.dampingFactor = 1 - (1 - INERTIE) ** (dt * 60); // même glisse à 30, 60 ou 120 images/s
    controles.update(dt);
  }

  // --- Images

  /**
   * Dessine la première image, puis lance la boucle. « avantImage » est appelée avant chaque image : récit,
   * arbre qui pousse.
   */
  demarrer(avantImage) {
    this.avantImage = avantImage;
    this.tourner();
  }

  /**
   * À appeler dès que quelque chose va changer à l'écran : redonne le plein rythme, et relance la boucle si
   * l'image s'était posée. Les gestes, le clavier et les mouvements de caméra le font déjà.
   */
  reveiller() {
    this.dernierReveil = performance.now();
    if (this.posee) this.horloge = this.dernierReveil; // le temps passé à l'arrêt ne compte pas
    this.posee = false;
    if (this.avantImage && !this.prochainTour && !this.enPause) this.prevoirTour();
  }

  prevoirTour() {
    this.prochainTour = requestAnimationFrame(() => this.tourner());
  }

  /** Un tour de boucle par rafraîchissement de l'écran, sauf si l'image est posée ou pendant un export. */
  tourner() {
    this.prochainTour = 0;
    if (this.posee || this.fige || this.enPause) return;
    this.prevoirTour(); // d'abord : une erreur dans une image n'arrête pas les suivantes
    this.avantImage();
    this.image();
  }

  /**
   * Dessine une image, ou passe son tour si rien ne presse. Avec un pas de temps imposé, en secondes (photo,
   * film), elle est toujours dessinée.
   */
  image(pasImpose = null) {
    const maintenant = performance.now();
    const ecart = maintenant - this.horloge;
    const libre = pasImpose === null;
    const inutile = this.posee || this.enPanne || document.hidden || ecart < this.ecartMinimal(maintenant);
    if (libre && inutile) return;
    this.horloge = maintenant;
    const dt = pasImpose ?? Math.min(PAS_MAX, ecart / 1000);
    if (libre) this.reglerSouffle(dt, maintenant);
    this.temps += libre ? dt * this.souffle : dt;
    this.peintre.uniforms.uTemps.value = this.temps;
    this.bougerCamera(dt);
    if (!this.univers) return;
    const bouge = this.univers.maj(dt, this.temps, this.camera);
    const enRetard = this.peintre.peindre();
    this.etiquettes.maj(this.univers.etiquettes(this.camera), this.camera, this.l, this.h);
    if (!libre) return;
    this.guetter(maintenant, bouge);
    if (this.posee) this.peintre.tenirPret(this.regulateurs.mouvement.cran);
    else this.reglerFinesse(maintenant, ecart, enRetard);
    this.releve?.(ecart);
  }

  /** Temps depuis le dernier geste, changement ou mouvement de caméra, en ms. */
  inactivite(maintenant) {
    return maintenant - Math.max(this.dernierReveil, this.dernierVoyage);
  }

  /** Temps à laisser entre deux images : aucun pendant l'action, puis un peu plus, pour la batterie. */
  ecartMinimal(maintenant) {
    return this.inactivite(maintenant) < REPOS_IMAGE ? 0 : ECART_REPOS;
  }

  /**
   * Après un long calme, le vent retombe peu à peu. Quand tout est immobile, l'image se pose : celle-ci, la
   * plus fine possible, est la dernière avant le prochain réveil.
   */
  reglerSouffle(dt, maintenant) {
    const calme = this.inactivite(maintenant) > ATTENTE_POSE;
    const variation = calme ? -dt / DUREE_APAISEMENT : dt / DUREE_REPRISE;
    this.souffle = borne(this.souffle + variation, 0, 1);
    this.posee = this.souffle === 0;
    if (this.posee) this.peintre.regler(this.regulateurs.repos.crans[0]);
  }

  /** Note ce qui a bougé depuis l'image précédente. « bouge » : l'univers dit qu'il n'a pas fini. */
  guetter(maintenant, bouge) {
    const { position } = this.camera;
    const seuil = BOUGE * position.distanceTo(this.controles.target);
    const deplacee = position.distanceTo(this.positionVue) > seuil;
    if (this.vol || deplacee) this.dernierVoyage = maintenant;
    this.positionVue.copy(position);
    const version = this.univers.etats?.texture.version; // change dès que quelqu'un apparaît ou s'éclaire
    if (bouge || version !== this.versionEtats) this.reveiller();
    this.versionEtats = version;
  }

  /** Finesse de l'image suivante : réglée sur les mouvements de caméra, ou sur l'image immobile. */
  reglerFinesse(maintenant, ecart, enRetard) {
    const { mouvement, repos } = this.regulateurs;
    const regulateur = maintenant - this.dernierVoyage < REPOS_CAMERA ? mouvement : repos;
    const { allegement } = mouvement;
    // pendant un pincement, on garde les deux finesses déjà prêtes : en refaire une marquerait un arrêt
    if (regulateur === this.regulateur && !this.pincement) regulateur.noter(ecart, enRetard);
    this.regulateur = regulateur;
    this.peintre.regler(regulateur.cran);
    if (mouvement.allegement !== allegement) this.univers.alleger?.(mouvement.allegement);
  }

  // --- Pointeur

  /** Personne ou lieu désigné par le pointeur (en px), ou null. Son nom affiché compte autant que lui. */
  viser(x, y, rayon = RAYON_POINTEUR) {
    const cibles = this.univers?.cibles() ?? [];
    const nom = this.etiquettes.sous(x, y);
    const nommee = nom && cibles.find(cible => cible.id === nom);
    if (nommee) return nommee;
    let meilleure = null;
    let meilleurEcart = Infinity;
    for (const cible of cibles) {
      const ecart = this.ecartAuPointeur(cible, x, y, rayon);
      if (ecart >= meilleurEcart) continue;
      meilleure = cible;
      meilleurEcart = ecart;
    }
    return meilleure;
  }

  /** Distance en px, corrigée : à distance égale on préfère ce qui est devant et ce qui est important. */
  ecartAuPointeur(cible, x, y, rayon) {
    const vue = new THREE.Vector3().copy(cible.pos).project(this.camera);
    if (vue.z > 1) return Infinity; // derrière la caméra
    const distance = Math.hypot(((vue.x + 1) / 2) * this.l - x, ((1 - vue.y) / 2) * this.h - y);
    if (distance > Math.max(rayon, cible.rayon ?? 0)) return Infinity;
    return distance + (vue.z - 0.9) * 60 - (cible.bonus ?? 0) * Math.min(1, distance / 12);
  }
}

function creerRendu(toile) {
  // la scène est dessinée à part (voir rendu.js) : la toile n'a besoin ni d'anticrénelage ni de profondeur
  const rendu = new THREE.WebGLRenderer({
    canvas: toile,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
  });
  rendu.toneMapping = THREE.ACESFilmicToneMapping;
  rendu.toneMappingExposure = EXPOSITION;
  rendu.setClearColor(FOND, 1);
  return rendu;
}

function creerControles(camera, toile) {
  const controles = new OrbitControls(camera, toile);
  controles.enableDamping = true;
  controles.rotateSpeed = 0.55;
  controles.zoomSpeed = 0.8;
  controles.panSpeed = 0.7;
  controles.autoRotateSpeed = ROTATION_CINEMA;
  return controles;
}

function texturesDe(scene) {
  const textures = new Set();
  scene.traverse(objet => {
    for (const matiere of [objet.material].flat()) {
      if (matiere?.map) textures.add(matiere.map);
      if (matiere?.emissiveMap) textures.add(matiere.emissiveMap);
    }
  });
  return textures;
}

/** Petit studio photo qui se reflète dans le bois et le métal : panneaux chauds devant, froids derrière. */
function studio(rendu) {
  const panneaux = [
    // couleur, intensité, position, largeur et hauteur
    [0xffc27a, 9, [5, 5, 6], 4, 4],
    [0xffe2b0, 5, [-6, 3, 5], 3, 6],
    [0x5f8f9a, 2.8, [0, 4, -8], 9, 5],
    [0xff9a55, 3, [-7, -1, -3], 3, 5],
    [0xfff0d0, 6, [0, 9, 0], 5, 5],
    [0x402a18, 2, [0, -8, 0], 14, 14],
  ];
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07090a);
  for (const [couleur, intensite, position, largeur, hauteur] of panneaux) {
    const color = new THREE.Color(couleur).multiplyScalar(intensite);
    const panneau = new THREE.Mesh(
      new THREE.PlaneGeometry(largeur, hauteur),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    panneau.position.set(...position);
    panneau.lookAt(0, 0, 0);
    scene.add(panneau);
  }
  const generateur = new THREE.PMREMGenerator(rendu);
  const { texture } = generateur.fromScene(scene, 0.03);
  generateur.dispose();
  return texture;
}

/** Relevé affiché avec « ?mesure=1 » dans l'adresse : de quoi juger la fluidité sur un vrai téléphone. */
function creerReleve(scene) {
  const cadre = document.createElement('pre');
  cadre.style.cssText =
    'position:fixed;left:10px;bottom:120px;z-index:99;max-width:70vw;margin:0;' +
    'padding:6px 9px;background:#000b;color:#fff;font:13px/1.45 monospace;white-space:pre-wrap;' +
    'pointer-events:none';
  document.body.append(cadre);
  const gl = scene.rendu.getContext();
  const nomComplet = gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL;
  const carte = gl.getParameter(nomComplet ?? gl.RENDERER);
  let ouverture = 0;
  let ecarts = [];
  return ecart => {
    ouverture ||= performance.now() / 1000;
    ecarts.push(ecart);
    const total = ecarts.reduce((somme, duree) => somme + duree, 0);
    if (total < 1000 && !scene.posee) return;
    const {
      peintre: { cible },
      regulateur,
    } = scene;
    const rythme = Math.round((ecarts.length * 1000) / total);
    cadre.textContent = [
      scene.posee ? 'image posée' : `${rythme} images/s, pire ${Math.round(Math.max(...ecarts))} ms`,
      `finesse ${(cible.width / scene.l).toFixed(2)}, lissage ×${cible.samples}`,
      `${cible.width} × ${cible.height} points`,
      `cran ${regulateur.rang + 1} sur ${regulateur.crans.length} (${regulateur.nom})`,
      `ouvert en ${ouverture.toFixed(1)} s`,
      carte,
    ].join('\n');
    ecarts = [];
  };
}
