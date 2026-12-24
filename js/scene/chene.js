// Le chêne : chaque ancêtre est une branche, chaque parent un rameau, chaque personne un bourgeon de lumière.
// Ce fichier assemble l'arbre et le fait vivre : sélection, filtres, pousse, saisons, étiquettes.
import * as THREE from 'three';
import { Etats, borne } from './scene.js';
import { brancheDe, couleurDuBourgeon, creerBruit, estAuPied, etirer } from './chene-commun.js';
import { peupler } from './chene-cotes.js';
import { disposer, estAllie } from './chene-disposition.js';
import { creerBois } from './chene-bois.js';
import { creerBourgeons, creerGlands } from './chene-bourgeons.js';
import { creerFeuilles } from './chene-feuilles.js';
import { creerCiel, creerEtoiles } from './chene-ciel.js';
import { creerNeige, creerPollen, creerPoussiere } from './chene-decor.js';
import { creerLampes, creerPlateau } from './chene-plateau.js';
import { RECUL_EXTREME, portPour, vueEnsemble, vueSurLignee, vueSurPersonne } from './chene-cadrage.js';
import { garderLArbre, reprendreLaRoute } from './chene-garde.js';
import { nommer } from './chene-noms.js';
import { NIVEAU_INITIAL } from './chene-ecriture.js';
import { creerTraits, tracer } from './chene-traits.js';
import { creerAnneaux, creerLienDuCouple, poserLesAnneaux } from './chene-unions.js';
import { Saisons } from './chene-saisons.js';
import { Seve } from './chene-seve.js';

export { SIECLES, couleurLignee, couleurSiecle } from './chene-commun.js';

// Éclat d'une personne : 1 au repos, jusqu'à 2 allumée
const ALLUME = 2;
const ALLUME_PAR_SIECLE = 1.75; // sous 1.8, le bourgeon s'allume mais pas le bois
const TRONC_ALLUME = 1.9; // en retrait, pour que le chemin choisi domine
const PROCHE = 1; // conjoint, parents et enfants de la personne choisie, hors de son chemin
const ESTOMPE = 0.13; // tout ce qui n'est pas concerné par la sélection ou le filtre
const EN_ATTENTE = 0.35; // sur le chemin choisi, avant le passage de la sève

const GROSSI = 1; // bourgeon de la personne choisie
const GROSSI_AU_SURVOL = 0.55;

const LUMIERE_DU_COEUR = 2.9; // force de la lanterne

// L'aube, quand l'arbre pousse : instants entre 0 et 1. Les branches et les feuilles partent du tronc et
// gagnent la cime. Le nom de la racine est là dès le début, ceux de ses parents quand le tronc arrive à eux ;
// chacun des autres vient quand son bourgeon s'ouvre.
const AUBE = {
  tronc: [0.05, 0.36],
  ciel: [0.15, 0.85],
  branches: 0.27, // départ de la première ; la dernière part « etalement » plus tard
  etalementBranches: 0.4,
  dureeBranche: 0.15,
  feuilles: 0.55,
  etalementFeuilles: 0.29,
  dureeFeuilles: 0.09,
  nomsDesParents: 0.26,
};
const BOURGEON_OUVERT = 0.85; // présence à partir de laquelle un nom peut paraître
const BOIS_FORME = 0.8; // présence à partir de laquelle la branche est entière ; au-delà, elle bourgeonne

// Allègement (voir alleger) : part des feuilles dessinées à chaque niveau
const PART_DES_FEUILLES = [1, 0.62, 0.4, 0.26];

// En dessous de cette qualité (téléphones), l'arbre est construit d'emblée plus léger : il s'ouvre plus vite
const QUALITE_SOBRE = 1.3;

const { lerp, smoothstep } = THREE.MathUtils;

export class Chene {
  /** `socle` est la Scene3D qui affiche l'arbre. */
  constructor(famille, socle) {
    this.famille = famille;
    this.socle = socle;
    this.nom = 'chene';
    this.lueur = { strength: 0.42, radius: 0.72, threshold: 0.95 };
    this.exposition = 1.08;
    this.vignette = 0.75;
    this.tourne = true; // la caméra peut tourner seule autour de l'arbre
    this.aplatCible = 0; // 1 pour la vue à plat
    this.saisonCible = null; // 0 printemps, 1 été, 2 automne, 3 hiver
    this.survole = null; // identifiant de la personne sous le pointeur
    this.libre = () => 0; // part de l'écran que la fiche laisse libre (téléphone) ; l'interface la donne
    this.place = () => null; // de même, { bas, gauche, droite } en pixels : ce que laisse le panneau ouvert
    this.niveau = NIVEAU_INITIAL; // taille des noms, réglée par chene-plan.js
    this.progression = null; // de 0 à 1 pendant que l'arbre pousse
    this.aube = 1; // 0 en pleine nuit, 1 quand le jour est levé
    this.dessine = false; // faux jusqu'à la première image : rien à animer avant
    this.cadrer(1.6);

    this.gens = peupler(famille); // les personnes, puis les branches en attente
    this.gens.forEach((p, i) => {
      p.index = i;
    });
    this.tronc = this.gens.length; // le tronc et les racines ont leur propre état, après ceux des personnes
    this.etats = new Etats(this.gens.length + 1);
    this.saisons = new Saisons(Boolean(socle.calme));
    this.seve = new Seve(this.etats, p => this.eclairerBourgeon(p));
    this.uni = {
      uTemps: { value: 0 },
      uEchelle: { value: 1 }, // taille des grains de lumière : voir echelleDesPoints dans scene.js
      uAplat: { value: 0 },
      uEtat: { value: this.etats.texture },
      uPort: { value: this.portCible.clone() },
      uBruit: { value: creerBruit() },
      uCoeur: { value: LUMIERE_DU_COEUR },
      uDetail: { value: 1 },
      ...this.saisons.uni,
    };
    this.planter();
    this.appliquer();
    this.alleger(0); // le moteur de rendu demandera moins si l'appareil peine
  }

  planter() {
    const { famille, gens, uni } = this;
    this.cotes = disposer(famille, gens);
    this.scene = new THREE.Scene();
    this.scene.environment = this.socle.environnement;
    this.lampes = creerLampes();
    const sobre = this.socle.qualite < QUALITE_SOBRE;
    this.bois = creerBois(famille, this.tronc, uni, sobre);
    this.sobre = sobre;
    this.feuilles = null; // l'arbre s'ouvre sans feuilles, pour que chacun se voie : voir feuiller
    this.niveauDuDetail = 0;
    this.poussiere = creerPoussiere(uni);
    this.neige = creerNeige(uni);
    this.pollen = creerPollen(uni);
    this.couple = gens.filter(p => p.gen === 1 && !p.attente);
    this.lienDuCouple = creerLienDuCouple(this.couple);
    this.anneaux = creerAnneaux(); // mariages de la personne choisie
    this.traits = creerTraits(); // d'un nom à son bourgeon
    this.scene.add(
      ...Object.values(this.lampes),
      creerCiel(uni),
      creerEtoiles(uni),
      creerPlateau(famille, famille.P.size, uni),
      this.bois.maillage,
      ...creerBourgeons(gens, famille.racine, uni),
      this.poussiere,
      this.neige,
      this.pollen.points,
      this.lienDuCouple,
      this.anneaux,
      this.traits,
    );
  }

  /** Met ou retire les feuilles et les glands. Ils ne sont fabriqués que la première fois qu'on les demande. */
  feuiller(voulu) {
    if (voulu && !this.feuilles) {
      const { famille, gens, uni, sobre } = this;
      this.feuilles = creerFeuilles(famille, gens, this.bois.branches, uni, sobre);
      this.feuilles.alleger(PART_DES_FEUILLES[this.niveauDuDetail]);
      this.glands = creerGlands(gens, uni);
      this.scene.add(this.feuilles.maillage, this.glands);
    }
    if (!this.feuilles) return;
    this.feuilles.maillage.visible = voulu;
    this.glands.visible = voulu;
  }

  get feuillu() {
    return Boolean(this.feuilles?.maillage.visible);
  }

  /** Allège l'image sans rien reconstruire. niveau : 0 complet, puis 1, 2, 3 si l'appareil peine. */
  alleger(niveau) {
    this.bois.alleger(niveau > 0);
    this.niveauDuDetail = niveau;
    this.feuilles?.alleger(PART_DES_FEUILLES[niveau]);
    this.uni.uDetail.value = niveau < 2 ? 1 : 0;
    this.poussiere.visible = niveau < 2;
  }

  // --- Sélection et filtres

  /**
   * Présence et éclat de chacun selon la sélection et les filtres.
   * selection : identifiant ; chemin : 'racine', 'ascendance' ou 'descendance' de la personne choisie ;
   * generations : dernière affichée ; elargie : avec les frères, cousins, conjoints ;
   * lignee : numéro de lignée ou nom de famille à allumer ; siecle : 0 pour tous.
   */
  appliquer({
    selection = null,
    generations = Infinity,
    siecle = 0,
    elargie = true,
    lignee = null,
    chemin = 'racine',
  } = {}) {
    this.reglages = { selection, generations, siecle, elargie, lignee, chemin };
    this.visibles = this.trouverVisibles();
    this.allumes = this.trouverAllumes();
    this.liens = this.trouverLiens();
    this.proches = this.trouverProches();
    this.cheminMontre = Boolean(selection) && chemin === 'racine';
    this.faireMonterLaSeve();
    for (const p of this.gens) {
      const presence = this.visibles.has(p.id) ? 1 : 0;
      this.etats.fixer(p.index, presence, this.eclatDe(p), this.grossissementDe(p), this.seve.partDe(p));
    }
    this.etats.fixer(this.tronc, 1, this.eclatDuTronc());
  }

  /** Une branche cachée cache tout ce qu'elle porte. */
  trouverVisibles() {
    const { generations, elargie } = this.reglages;
    const visibles = new Set();
    const montrer = p => {
      const visible = p.ancetre ? p.gen <= generations : elargie;
      if (!visible) return;
      visibles.add(p.id);
      p.portes.forEach(montrer);
    };
    montrer(this.famille.racine);
    if (elargie) this.gens.filter(p => p.tombee).forEach(p => visibles.add(p.id));
    return visibles;
  }

  /** La famille du conjoint choisi, ou celle dont fait partie la personne choisie ; vide pour les autres. */
  belleFamille() {
    const conjointQuiPorte = p => (p && estAllie(p) ? conjointQuiPorte(this.famille.P.get(p.support)) : p);
    const conjoint = conjointQuiPorte(this.famille.P.get(this.reglages.selection));
    return this.gens.filter(p => estAllie(p) && this.visibles.has(p.id) && conjointQuiPorte(p) === conjoint);
  }

  /** Personnes mises en lumière, ou null si rien n'est choisi. */
  trouverAllumes() {
    const { selection, lignee } = this.reglages;
    const { P } = this.famille;
    if (selection && P.has(selection)) {
      const chemin = this.cheminVersLeTronc(P.get(selection));
      return new Set([...chemin, ...this.generationsAutour().flat()].map(p => p.id));
    }
    if (lignee == null) return null;
    const choisis = this.gens.filter(p => (typeof lignee === 'number' ? brancheDe(p) : p.nom) === lignee);
    return new Set(choisis.map(p => p.id));
  }

  /** Ascendance ou descendance de la personne choisie, une liste par génération en s'éloignant d'elle. */
  generationsAutour() {
    const { selection, chemin } = this.reglages;
    const { P } = this.famille;
    if (chemin === 'ascendance') return parGenerations(P, selection, p => [p.pere, p.mere]);
    if (chemin === 'descendance') return parGenerations(P, selection, p => p.enfants);
    return [];
  }

  /** Quand une lignée est allumée, le chemin qui la relie au tronc reste visible. */
  trouverLiens() {
    const { allumes } = this;
    if (!allumes || this.reglages.selection) return new Set();
    const gens = this.gens.filter(p => allumes.has(p.id));
    const pied = gens.filter(p => p.ancetre).sort((a, b) => a.gen - b.gen)[0] ?? gens[0];
    const chemin = this.cheminVersLeTronc(pied).map(p => p.id);
    return new Set(chemin.filter(id => !allumes.has(id)));
  }

  /**
   * Autour de la personne choisie : conjoints, puis parents, enfants, et la famille d'un conjoint avec lui.
   * Rend, par identifiant, le rang de chacun, 0 pour le plus proche.
   */
  trouverProches() {
    const choisie = this.famille.P.get(this.reglages.selection);
    if (!choisie) return new Map();
    const conjoints = choisie.unions.map(({ conjoint }) => conjoint);
    const belleFamille = this.belleFamille().map(p => p.id);
    const cercles = [conjoints, [choisie.pere, choisie.mere], choisie.enfants, belleFamille];
    const rangs = new Map();
    cercles.forEach((cercle, rang) => {
      const nouveaux = cercle.filter(id => id !== choisie.id && this.visibles.has(id) && !rangs.has(id));
      nouveaux.forEach(id => rangs.set(id, rang));
    });
    return rangs;
  }

  /** La personne, celle qui la porte, et ainsi de suite jusqu'à la racine. */
  cheminVersLeTronc(p) {
    const chemin = [];
    for (let q = p; q; q = this.famille.P.get(q.support)) chemin.push(q);
    return chemin;
  }

  faireMonterLaSeve() {
    const choisie = this.famille.P.get(this.reglages.selection);
    if (!choisie || this.reglages.siecle) {
      this.seve.lancer([], []);
      return;
    }
    const chemin = this.cheminVersLeTronc(choisie).reverse();
    this.seve.lancer(chemin, this.generationsAutour(), this.socle.calme || !this.dessine);
  }

  /** La sève atteint cette personne : son bourgeon s'allume ; celui de la personne choisie s'ouvre. */
  eclairerBourgeon(p) {
    const { cible } = this.etats;
    cible[p.index * 4 + 1] = this.eclatDe(p);
    cible[p.index * 4 + 2] = this.grossissementDe(p);
    if (p.id === this.reglages.selection && !this.socle.calme && this.dessine) {
      this.pollen.lacher(this.position(p), couleurDuBourgeon(p));
    }
  }

  eclatDe(p) {
    const { siecle } = this.reglages;
    let eclat = 1;
    if (this.allumes && !this.liens.has(p.id)) eclat = this.eclatChoisi(p);
    if (this.seve.attend(p)) eclat = EN_ATTENTE;
    if (!siecle) return eclat;
    if (this.estDuSiecle(p)) return this.allumes ? eclat : ALLUME_PAR_SIECLE;
    return p === this.famille.racine ? 1 : ESTOMPE;
  }

  eclatChoisi({ id }) {
    if (this.allumes.has(id)) return ALLUME;
    return this.proches.has(id) ? PROCHE : ESTOMPE;
  }

  /** Vrai si cette personne est du siècle demandé. Une naissance seulement estimée ne compte pour aucun. */
  estDuSiecle({ siecle, estimee, attente }) {
    return siecle === this.reglages.siecle && !estimee && !attente;
  }

  /** Le tronc porte tout le monde : il s'allume avec chaque chemin, et ne s'efface jamais tout à fait. */
  eclatDuTronc() {
    if (this.reglages.siecle) return 0.6;
    return this.reglages.selection && this.allumes ? TRONC_ALLUME : 1;
  }

  grossissementDe(p) {
    if (p.id === this.reglages.selection && !this.seve.attend(p)) return GROSSI;
    return p.id === this.survole ? GROSSI_AU_SURVOL : 0;
  }

  survoler(id) {
    if (this.survole === id) return;
    this.survole = id;
    for (const p of this.gens) this.etats.cible[p.index * 4 + 2] = this.grossissementDe(p);
  }

  // --- Mouvement

  /**
   * Fait pousser l'arbre, de l'étincelle au feuillage, pendant que le jour se lève (voir AUBE).
   * progression : 0 à 1 ; null pour finir aussitôt, en douceur.
   */
  croitre(progression) {
    if (progression == null && this.progression != null) this.aRecadrer = true;
    this.progression = progression;
    if (progression == null) {
      this.appliquer(this.reglages);
      return;
    }
    const poser = (index, presence) => {
      // sans délai : la pousse a déjà son propre rythme
      this.etats.actuel[index * 4] = presence;
      this.etats.cible[index * 4] = presence;
    };
    for (const p of this.gens) poser(p.index, this.visibles.has(p.id) ? this.presencePendantLaPousse(p) : 0);
    poser(this.famille.racine.index, lerp(0.9, 1, borne(progression * 5, 0, 1))); // l'étincelle est déjà là
    poser(this.tronc, BOIS_FORME * smoothstep(progression, ...AUBE.tronc));
    this.etats.texture.needsUpdate = true;
  }

  /** 0 : pas encore née ; 0.8 : la branche est formée ; 1 : bourgeon ouvert et feuilles sorties. */
  presencePendantLaPousse(p) {
    const k = this.progression;
    const rang = Math.min(1, p.etage / (this.famille.generations + 1));
    const bois = (k - AUBE.branches - AUBE.etalementBranches * rang) / AUBE.dureeBranche;
    const feuilles = (k - AUBE.feuilles - AUBE.etalementFeuilles * rang) / AUBE.dureeFeuilles;
    return BOIS_FORME * borne(bois, 0, 1) + (1 - BOIS_FORME) * borne(feuilles, 0, 1);
  }

  aplatir(oui) {
    this.aplatCible = oui ? 1 : 0;
    this.tourne = !oui;
  }

  /**
   * Avance d'une image. dt : secondes écoulées ; t : temps de la scène.
   * Rend vrai tant qu'un mouvement est en cours : le moteur ne doit pas encore se mettre au repos.
   */
  maj(dt, t) {
    const { uni, saisons, socle } = this;
    garderLArbre(this);
    reprendreLaRoute(this);
    uni.uTemps.value = t;
    uni.uEchelle.value = socle.echelleDesPoints ?? 1;
    this.changerDeSaison();
    const leJourBouge = this.leverLeJour(dt);
    const laFormeBouge = this.changerDeForme(dt);
    this.seve.maj(dt);
    this.etats.maj(dt);
    saisons.maj(dt, socle.camera, socle.controles.target, this.aube);

    const flamme = 1 + 0.1 * Math.sin(t * 1.6) + 0.04 * Math.sin(t * 4.1);
    const eveil = this.progression == null ? 1 : smoothstep(this.progression, -0.05, 0.35);
    uni.uCoeur.value = LUMIERE_DU_COEUR * flamme * eveil;
    this.neige.visible = saisons.neige;
    this.placerLeLien();
    const lesAnneauxEclosent = poserLesAnneaux(this.anneaux, this, dt);
    this.lampes.soleil.position.copy(uni.uSoleil.value);
    this.lampes.soleil.color.copy(uni.uLumiereSoleil.value);
    this.lampes.coeur.intensity = 9 * flamme * eveil;
    this.scene.environmentIntensity = 0.15 + 0.5 * this.aube;
    this.dessine = true;
    return (
      leJourBouge ||
      laFormeBouge ||
      lesAnneauxEclosent ||
      saisons.enVague ||
      this.seve.enRoute ||
      this.pollen.enVol()
    );
  }

  changerDeSaison() {
    if (this.saisonCible == null) return;
    if (this.dessine) this.saisons.viser(this.saisonCible, this.socle.camera);
    else this.saisons.fixer(this.saisonCible);
  }

  leverLeJour(dt) {
    const cible = this.progression == null ? 1 : smoothstep(this.progression, ...AUBE.ciel);
    this.aube = this.dessine ? lerp(this.aube, cible, Math.min(1, dt * 4)) : cible;
    if (Math.abs(cible - this.aube) < 0.002) this.aube = cible;
    return this.aube !== cible;
  }

  /** Passage à plat, et forme de la ramure quand on tourne le téléphone. */
  changerDeForme(dt) {
    const { uAplat, uPort } = this.uni;
    const ecart = this.aplatCible - uAplat.value;
    if (Math.abs(ecart) > 0.0005) {
      // vitesse plafonnée au départ, puis arrivée en douceur
      uAplat.value += borne(ecart * 3.2, -1.1, 1.1) * Math.min(dt, 0.05);
      uAplat.value += ecart * Math.min(1, dt * 1.6);
    } else {
      uAplat.value = this.aplatCible;
    }
    const immediat = !this.dessine || uPort.value.distanceTo(this.portCible) < 0.001;
    if (immediat) uPort.value.copy(this.portCible);
    else uPort.value.lerp(this.portCible, Math.min(1, dt * 3.5));
    return !immediat || uAplat.value !== this.aplatCible;
  }

  /** Le cordon d'or reste entre les deux parents, et paraît quand leurs branches sont formées. */
  placerLeLien() {
    if (this.couple.length < 2) return;
    const [a, b] = this.couple.map(p => this.position(p));
    this.lienDuCouple.position.lerpVectors(a, b, 0.5);
    const presence = Math.min(...this.couple.map(p => this.etats.actuel[p.index * 4]));
    this.lienDuCouple.scale.setScalar(Math.max(0.001, smoothstep(presence, BOIS_FORME, 1)));
  }

  /** Place actuelle d'une personne, entre le volume et la vue à plat. */
  position(p) {
    return etirer(p.pos.clone().lerp(p.plat, this.uni.uAplat.value), this.uni.uPort.value);
  }

  /** Place qu'elle aura une fois les mouvements de l'arbre terminés. */
  placeFinale(p) {
    return etirer((this.aplatCible ? p.plat : p.pos).clone(), this.portCible);
  }

  // --- Pointage et étiquettes

  /** Personnes que l'on peut viser. bonus : préférence en cas d'hésitation ; rayon : tolérance en pixels. */
  cibles() {
    const presentes = this.gens.filter(p => this.etats.actuel[p.index * 4] > 0.6);
    return presentes.map(p => ({
      id: p.id,
      type: 'personne',
      attente: p.attente, // branche à compléter : { enfant, lien }
      pos: this.position(p),
      bonus: (p.ancetre ? 7 : 0) + (this.allumes?.has(p.id) ? 6 : 0),
      rayon: p === this.famille.racine ? 46 : 20,
    }));
  }

  /** Noms à afficher pour cette caméra, avec leur priorité (calculs dans chene-noms.js). */
  etiquettes(camera) {
    const noms = nommer(this, camera);
    tracer(this.traits, noms, camera, this.socle);
    return noms;
  }

  /** Vrai si le nom de cette personne peut paraître : elle est visible, et son bourgeon est ouvert. */
  nomEstVenu(p) {
    const pousse = this.progression != null;
    if (pousse && estAuPied(p)) return p === this.famille.racine || this.progression >= AUBE.nomsDesParents;
    return this.etats.actuel[p.index * 4] >= BOURGEON_OUVERT;
  }

  /** Vrai quand plus aucun nom n'est à l'écran, caméra arrêtée : on peut proposer de revoir tout l'arbre. */
  perdu() {
    const { etiquettes, vol } = this.socle;
    if (vol || !etiquettes.actif || this.progression != null) return false;
    return [...etiquettes.vues.values()].every(({ effaceDepuis }) => effaceDepuis);
  }

  // --- Caméra (calculs dans chene-cadrage.js, limites dans chene-garde.js)

  /** À plat, un doigt ou le bouton gauche déplace l'arbre au lieu de le faire tourner. */
  reglerControles(controles) {
    controles.minDistance = 1.6;
    controles.maxDistance = RECUL_EXTREME;
    controles.minPolarAngle = 0.35;
    controles.maxPolarAngle = Math.PI * 0.545; // pas sous le plateau
    controles.enableRotate = !this.aplatCible;
    controles.enablePan = true;
    controles.screenSpacePanning = true;
    controles.touches.ONE = this.aplatCible ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
    controles.mouseButtons.LEFT = this.aplatCible ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
  }

  /** aspect : largeur / hauteur de l'écran. S'il est étroit, la caméra recule et la ramure s'élance. */
  cadrer(aspect) {
    this.aspect = aspect;
    this.recul = aspect < 1.45 ? Math.min(2.75, 1.45 / aspect) : 1;
    this.portCible = portPour(aspect, this.socle.h);
  }

  /** Vue d'ensemble de ce qui est affiché. `nue` (film, photo) : sans la place des barres de l'interface. */
  vueInitiale(nue = false) {
    return vueEnsemble(this, nue);
  }

  /** La lignée éclairée, ou l'arbre entier. */
  vueDuChoix() {
    const { lignee } = this.reglages;
    const siens = typeof lignee === 'number' ? this.gens.filter(p => brancheDe(p) === lignee) : [];
    return vueSurLignee(this, siens) ?? this.vueInitiale();
  }

  /** Vue rapprochée sur une personne. */
  vueSur(id) {
    const p = this.famille.P.get(id);
    return p ? vueSurPersonne(this, p) : this.vueInitiale();
  }

  /** Libère la mémoire de la carte graphique. */
  detruire() {
    this.libererFormes();
    this.libererEffets();
  }

  libererFormes() {
    this.scene.traverse(objet => {
      objet.geometry?.dispose();
      for (const { value } of Object.values(objet.material?.uniforms ?? {})) {
        if (value?.isTexture) value.dispose();
      }
    });
  }

  /** À part et en dernier : tant qu'un chêne garde ses effets, le suivant les reprend sans figer l'image. */
  libererEffets() {
    this.scene.traverse(objet => objet.material?.dispose());
  }
}

/** Ceux que l'on rejoint de proche en proche, parents ou enfants selon `suivants`, une liste par pas. */
function parGenerations(P, depart, suivants) {
  const vus = new Set([depart]);
  const generations = [];
  let generation = [P.get(depart)];
  while (generation.length) {
    const suivante = [];
    for (const id of generation.flatMap(suivants)) {
      if (!id || vus.has(id)) continue;
      vus.add(id);
      suivante.push(P.get(id));
    }
    if (suivante.length) generations.push(suivante);
    generation = suivante;
  }
  return generations;
}
