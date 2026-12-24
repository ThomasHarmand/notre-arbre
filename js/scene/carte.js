// La carte en relief : l'Europe sous un anneau de laiton, les lieux de la famille et ses migrations.
// Fichiers voisins : carte-monde.js (ce que l'on voit, la plongée), carte-niveaux.js (lecture des cartes),
// carte-relief.js (terrain et mers), carte-lieux.js (braises, arcs, noms), carte-recit.js (histoire), carte-table.js.
import * as THREE from 'three';
import { siecleDe } from '../genealogie/famille.js';
import { projeter } from '../genealogie/lieux.js';
import { couleursDesNoms, grandsNoms } from '../genealogie/noms.js';
import { Etats, borne, doux } from './scene.js';
import {
  Lueurs,
  brancheDe,
  compterZone,
  creerArcs,
  creerBraises,
  creerLieux,
  etiqueterLieu,
  etiqueterNom,
  formeDesArcs,
  formeDesBraises,
  generationVoisine,
  rangerParPersonne,
  regrouper,
  relierLieux,
  remplacerEtats,
  situerNoms,
} from './carte-lieux.js';
import { Monde } from './carte-monde.js';
import { contient } from './carte-niveaux.js';
import { avancerTrajet, listerTrajets } from './carte-recit.js';
import { accent } from './carte-relief.js';
import {
  CERCLE,
  SOL,
  Table,
  cadrerDans,
  changerForme,
  dessinerSituation,
  poserSoleil,
  vueDeDessus,
  vueDesPoints,
  vueEntiere,
} from './carte-table.js';

// --- Réglages
const DUREE_LEVEE = 2.4; // secondes pour que le relief monte, la première fois
const FONDU_CALME = { sortie: 260, entree: 600 }; // ms, à la place de la plongée en mouvement réduit
const LEVEE_A_PLAT = 0.12; // relief restant en vue à plat
const EVENEMENTS_PAR_ZONE = 3; // en dessous, un berceau n'est pas proposé
const NOMS_DE_PAYS = 700000; // m, demi-largeur affichée à partir de laquelle les pays sont nommés
const LOINTAINS = [600000, 1100000]; // m, les lieux posés sur l'anneau apparaissent entre ces deux vues

const VITESSES_LIEUX = [3, 5, 7, 2.4]; // présence, éclat, survol, battement : plus = plus rapide
const VITESSES_ARCS = [1.6, 4, 4, 4];
const ARRIVEE_RECENTE = 14; // années pendant lesquelles, dans l'histoire, le nom d'un lieu passe devant les autres
const ECLAT_LIEU = { normal: 1, siecle: 1.6, vise: 1.9, efface: 0.2, horsSiecle: 0.16 };
const ECLAT_ARC = { normal: 1, siecle: 1, vise: 1.5, efface: 0.12, horsSiecle: 0.12 };

const SANS_FILTRE = {
  selection: null, // personne choisie
  chemin: 'racine', // « ascendance » ou « descendance » : éclaire aussi toute sa branche
  generations: Infinity,
  siecle: 0, // 0 = tous
  elargie: true, // avec les frères, cousins et conjoints
  lignee: null, // numéro d'une lignée, ou nom de famille
  annee: null, // rien après cette année
};

const idDe = lieu => `lieu:${lieu.cle}`;
const nommer = niveaux => niveaux.map(({ id }) => id).join();

export class Carte {
  /** atlas : communes et villes connues (toutes), berceaux de la famille (zones, dans corrections.json). */
  constructor(famille, socle, atlas) {
    this.nom = 'carte';
    this.famille = famille;
    this.socle = socle;
    this.atlas = atlas;
    this.lueur = { strength: 0.42, radius: 0.55, threshold: 0.95 };
    this.exposition = 1.12;
    this.vignette = 0.9;
    this.tourne = true; // rotation lente quand personne ne touche à rien
    this.aplatCible = false;
    this.levee = 0; // avancement de la montée du relief, de 0 à 1
    this.aspect = 1.6;
    this.recul = 1;
    this.reglages = SANS_FILTRE;
    this.vises = null; // personnes mises en valeur, ou null
    this.isolee = null; // seule famille dont les trajets restent vifs ; '' : toutes celles sans couleur à elles
    this.recit = null; // l'histoire ouverte
    this.survole = null;
    // donnés par l'interface : décale une vue pour laisser place à la fiche ; partie libre de l'écran, en px
    this.decaler = vue => vue;
    this.placeLibre = null; // () => ({ gauche, droite, haut, bas }) ; sans elle, on se contente de decaler

    this.communs = {
      // valeurs partagées par tous les programmes de la carte graphique
      uTemps: { value: 0 },
      uLevee: { value: 0 },
      uEcran: { value: new THREE.Vector3(1, 1, 1) },
      uEchelle: { value: 1 }, // taille des grains de poussière : voir echelleDesPoints dans scene.js
      uDemiVue: { value: 1 },
      uSoleil: { value: new THREE.Vector3(0, 1, 0) },
      uCiel: { value: new THREE.Vector4() },
      uFoyers: { value: null },
    };
    this.scene = new THREE.Scene();
    this.scene.environment = socle.environnement;
    this.scene.environmentIntensity = 0.42;
    this.table = new Table(this.scene, this.communs);
    poserSoleil(this.communs, this.table.ciel);
    this.monde = new Monde(socle, this.communs);
    this.scene.add(this.monde.groupe);
    this.poserUniformesDesLieux();

    this.zone = null; // niveau ou berceau regardé ; rempli au chargement, comme tout ce qui suit
    this.cadre = null; // ce qu'on en montre : { niveau, x, y, demi }
    this.versionVue = 0; // dernier état du monde pris en compte
    this.niveauxDesLieux = ''; // niveaux d'après lesquels les lieux sont regroupés
    this.lieux = [];
    this.reperes = [];
    this.pays = [];
    this.arcs = [];
    this.lieuDe = new Map(); // événement → lieu
    this.etats = new Etats(0);
    this.etatsArcs = new Etats(0);

    // un téléphone sorti de veille peut avoir perdu les images calculées par la carte graphique
    this.auRetour = () => this.monde.restaurer();
    socle.toile.addEventListener('webglcontextrestored', this.auRetour);
    this.rassemblerEvenements();
    this.rassemblerZones();
  }

  /** Les lieux sont repérés depuis le centre de l'Europe : ils suivent la place de ce relief. */
  poserUniformesDesLieux() {
    const { uPlace, uHausse } = this.monde.fond.uniformes;
    this.uniformesLieux = {
      ...this.communs,
      uPlace,
      uHausse,
      uLointains: { value: 1 },
      uLieux: { value: null },
      uArcs: { value: null },
    };
    this.lueurs = new Lueurs(this.uniformesLieux);
    this.communs.uFoyers.value = this.lueurs.image.texture;
    this.braises = creerBraises(this.uniformesLieux);
    this.traces = creerArcs(this.uniformesLieux);
    this.scene.add(this.braises, this.traces);
  }

  /** Événements situés. Ceux à la date douteuse ne comptent ni pour la frise ni pour les migrations. */
  rassemblerEvenements() {
    this.situes = this.famille.evenements.filter(x => x.ou?.situe);
    this.evenements = this.situes.filter(x => !x.suspect);
    this.nbSitues = new Set(this.situes.flatMap(x => x.qui)).size;
    const annees = this.evenements.filter(x => !x.estime).map(x => x.annee); // la frise suit les dates notées
    this.annees = annees.length ? [annees[0], Math.max(...annees)] : [1900, new Date().getFullYear()];
    this.parPersonne = rangerParPersonne(this.evenements);
    this.trajets = listerTrajets(this.parPersonne, this.famille.P);
    this.nommees = grandsNoms(this.famille).map(({ nom }) => nom); // familles qui ont leur couleur
    this.couleurDe = couleursDesNoms(this.famille);
  }

  /** L'Europe, puis les berceaux de la famille, du plus riche au plus modeste. */
  rassemblerZones() {
    this.berceaux = (this.atlas.zones ?? []).map(zone => {
      const [cx, cy] = projeter(zone.lon, zone.lat);
      return { ...zone, cx, cy };
    });
    this.tousLieux = regrouper(
      this.situes,
      ou => ou.cle,
      ou => ou.court,
      ou => this.zoneDe(ou),
    );

    const retenues = this.berceaux
      .map(zone => compterZone(zone, this.tousLieux))
      .filter(zone => zone.n >= EVENEMENTS_PAR_ZONE);
    retenues.sort((a, b) => b.n - a.n);
    const [debut, fin] = this.annees;
    const nombre = this.tousLieux.length;
    const detail = `${nombre} ${nombre > 1 ? 'lieux' : 'lieu'}, de ${debut} à ${fin}`;
    this.zones = [{ id: 'europe', nom: 'L’Europe', article: 'l’Europe', detail }, ...retenues];
  }

  /** Identifiant du berceau qui contient un lieu, ou null. */
  zoneDe(ou) {
    return this.berceaux.find(zone => contient(zone, ou))?.id ?? null;
  }

  /** Une famille qui a sa couleur, ou '' pour toutes les autres. */
  familleDe(nom) {
    return this.nommees.includes(nom) ? nom : '';
  }

  /** Événements situés d'une personne. */
  lieuxDe(id) {
    return this.parPersonne.get(id) ?? [];
  }

  /** Accent du relief à l'échelle affichée. */
  get accent() {
    return Math.round(accent(this.monde.fenetre.demi) * 10) / 10;
  }

  // --- Chargement

  /** Montre un niveau ou un berceau sans trajet ; inconnu, il donne l'Europe. Le dernier appel l'emporte. */
  async charger(id) {
    this.table.graver();
    this.socle.preparer(this).catch(erreur => console.warn(erreur.message)); // pendant le téléchargement
    await this.monde.ouvrir();
    if (!this.monde.ferme) await this.montrer(this.monde.niveaux.cadreDe(id, this.berceaux));
  }

  async montrer(cadre) {
    this.demande = cadre;
    const { monde } = this;
    const possible = await monde.chargerCadre(cadre);
    if (this.demande !== cadre) return;
    this.zone = cadre.zone;
    this.cadre = possible;
    monde.regarder(possible);
    this.pays = situerNoms(monde.lignes?.pays ?? [], monde.europe);
    this.poserLieux(monde.niveauxVus());
    this.etats.finir();
    this.etatsArcs.finir();
    this.lueurs.dessiner(this.socle.rendu);
  }

  /** Regroupe et pose les lieux à l'échelle des niveaux affichés. Ceux déjà là gardent leur éclat. */
  poserLieux(niveaux) {
    this.niveauxDesLieux = nommer(niveaux);
    const { monde, famille } = this;
    const avant = new Map(this.lieux.map(lieu => [lieu.cle, lieu.index]));
    const cleNid = famille.racine.naissance?.ou?.cle;
    this.lieux = creerLieux(this.situes, {
      niveau: niveaux[0],
      europe: monde.europe,
      zoneDe: ou => this.zoneDe(ou),
      cleNid,
    });
    this.lieuDe = new Map();
    for (const lieu of this.lieux) {
      for (const evenement of lieu.evenements) this.lieuDe.set(evenement, lieu);
    }
    const anciens = this.lieux.map(lieu => avant.get(lieu.cle));
    this.etats = remplacerEtats(this.etats, anciens, VITESSES_LIEUX);
    const contexte = { europe: monde.europe, altitudeDe: lieu => monde.altitude(lieu.x, lieu.y) };
    this.poserBraises(contexte);
    this.poserArcs(contexte);
    const villes = niveaux.flatMap(niveau => situerNoms(niveau.villes ?? [], niveau, this.lieux));
    this.reperes = [...new Map(villes.reverse().map(ville => [ville.nom, ville])).values()];
    this.appliquer(this.reglages);
  }

  poserBraises(contexte) {
    this.uniformesLieux.uLieux.value = this.etats.texture;
    changerForme(this.braises, formeDesBraises(this.lieux, contexte));
    this.lueurs.suivre(this.braises);
  }

  poserArcs(contexte) {
    const avant = new Map(this.arcs.map(({ cle }, numero) => [cle, numero]));
    this.arcs = relierLieux(this.trajets, this.lieuDe, nom => this.familleDe(nom));
    const numeros = this.arcs.map(({ cle }) => avant.get(cle));
    this.etatsArcs = remplacerEtats(this.etatsArcs, numeros, VITESSES_ARCS);
    this.uniformesLieux.uArcs.value = this.etatsArcs.texture;
    changerForme(this.traces, formeDesArcs(this.arcs, { ...contexte, couleurDe: this.couleurDe }));
  }

  detruire() {
    this.demande = null; // un chargement en cours sera ignoré
    this.socle.toile.removeEventListener('webglcontextrestored', this.auRetour);
    this.monde.liberer();
    this.lueurs.liberer();
    this.table.liberer();
    this.etats.texture.dispose();
    this.etatsArcs.texture.dispose();
  }

  // --- Filtres

  /** Règle l'éclat des lieux et des arcs. Les filtres absents reprennent leur valeur de SANS_FILTRE. */
  appliquer(filtres) {
    this.reglages = { ...SANS_FILTRE, ...filtres };
    this.vises = this.personnesVisees();
    for (const lieu of this.lieux) this.eclairerLieu(lieu);
    this.arcs.forEach((arc, numero) => this.eclairerArc(arc, numero));
  }

  /** Ne garde vifs que les trajets d'une famille ; null les rend tous. */
  isoler(famille) {
    this.isolee = famille;
    this.appliquer(this.reglages);
  }

  /** Année où en est la frise, ou null si elle est au bout : tout est alors arrivé. */
  get enCours() {
    const { annee } = this.reglages;
    return annee === null || annee >= this.annees[1] ? null : annee;
  }

  /** Personnes à mettre en valeur, ou null si tout le monde l'est. */
  personnesVisees() {
    const { selection, chemin, lignee } = this.reglages;
    const aMontrer = selection && (chemin !== 'racine' || this.lieuxDe(selection).length);
    if (aMontrer) return brancheDe(this.famille.P, selection, chemin);
    if (lignee == null && this.isolee === null) return null;
    const estVoulue = p => {
      if (lignee == null) return this.familleDe(p.nom) === this.isolee;
      return (typeof lignee === 'number' ? p.lignee : p.nom) === lignee;
    };
    const retenues = [...this.famille.P.values()].filter(estVoulue);
    return new Set(retenues.map(p => p.id));
  }

  eclairerLieu(lieu) {
    const visibles = lieu.evenements.filter(x => this.dejaArrive(x) && x.qui.some(id => this.estCompte(id)));
    const duSiecle = visibles.filter(x => this.estDuSiecle(x));
    lieu.actifs = this.vises ? duSiecle.filter(x => x.qui.some(id => this.vises.has(id))) : duSiecle;
    lieu.frais = this.enCours !== null && visibles.at(-1)?.annee > this.enCours - ARRIVEE_RECENTE;
    const eclat = this.eclat(ECLAT_LIEU, duSiecle.length, lieu.actifs.length);
    this.etats.fixer(lieu.index, visibles.length ? 1 : 0, eclat, this.estSurvole(lieu) ? 1 : 0);
  }

  eclairerArc(arc, numero) {
    const { chemin, lignee, selection } = this.reglages;
    const comptes = arc.trajets.filter(x => this.estCompte(x.qui));
    const duSiecle = comptes.filter(x => this.estDuSiecle(x));
    // pour une personne seule, on montre sa vie et sa propre filiation, pas celle de ses enfants
    const enBranche = chemin !== 'racine' || lignee != null;
    const estVise = x => {
      if (!selection && lignee == null) return arc.famille === this.isolee;
      return this.vises.has(x.qui) && (enBranche || x.sorte === 'vie' || x.qui === selection);
    };
    const actifs = this.vises ? duSiecle.filter(estVise) : duSiecle;
    const eclat = this.eclat(ECLAT_ARC, duSiecle.length, actifs.length);
    const { trace, tete, vif } = avancerTrajet(comptes, this.enCours);
    this.etatsArcs.fixer(numero, trace, eclat, tete, vif * Math.min(1, eclat));
    this.etatsArcs.actuel[numero * 4 + 2] = tete; // sans glissement : le voyageur ne revient pas en arrière
    if (this.enCours !== null) this.etatsArcs.actuel[numero * 4] = trace; // le trait suit la frise de tout près
    this.etatsArcs.texture.needsUpdate = true;
  }

  eclat(eclats, nbDuSiecle, nbVises) {
    if (!nbDuSiecle) return eclats.horsSiecle;
    if (this.vises) return nbVises ? eclats.vise : eclats.efface;
    return this.reglages.siecle ? eclats.siecle : eclats.normal;
  }

  dejaArrive({ annee }) {
    return annee <= (this.reglages.annee ?? Infinity);
  }

  estDuSiecle({ annee }) {
    const { siecle } = this.reglages;
    return !siecle || siecleDe(annee) === siecle;
  }

  /** Vrai si la personne fait partie des générations affichées. */
  estCompte(id) {
    const personne = this.famille.P.get(id);
    const { generations, elargie } = this.reglages;
    if (personne.gen != null) return personne.gen <= generations;
    return elargie && generationVoisine(this.famille.P, personne) <= generations + 0.5;
  }

  // --- Interactions

  /** Fait battre les lieux de ces événements (lecture de l'histoire). */
  battre(evenements) {
    for (const evenement of evenements) {
      const lieu = this.lieuDe.get(evenement);
      if (lieu) this.etats.actuel[lieu.index * 4 + 3] = 1;
    }
    this.etats.texture.needsUpdate = true;
  }

  /** id : identifiant d'une cible (« lieu:… ») ou null. */
  survoler(id) {
    if (this.survole === id) return;
    this.survole = id;
    for (const lieu of this.lieux) this.etats.cible[lieu.index * 4 + 2] = this.estSurvole(lieu) ? 1 : 0;
  }

  estSurvole(lieu) {
    return this.survole === idDe(lieu);
  }

  /** Vrai si un lieu est affiché : présent selon les filtres, et sous l'anneau. */
  estPresent(lieu) {
    if (this.etats.cible[lieu.index * 4] < 0.5) return false;
    if (lieu.loin) return this.uniformesLieux.uLointains.value > 0.5;
    return this.estSurLaTable(lieu, 0.1);
  }

  estSurLaTable({ x, y }, marge) {
    return Math.hypot(...this.monde.surTable(x, y)) < CERCLE - marge;
  }

  /** Endroit de la table où brille un lieu, ou un point du monde { x, y }. */
  pied(lieu) {
    if (lieu.loin) return new THREE.Vector3(lieu.anneau[0], SOL, lieu.anneau[1]);
    const [x, z] = this.monde.surTable(lieu.x, lieu.y);
    return new THREE.Vector3(x, SOL + this.monde.hauteur(x, z), z);
  }

  /** Points que l'on peut toucher ou survoler. */
  cibles() {
    return this.lieux
      .filter(lieu => this.estPresent(lieu))
      .map(lieu => {
        const bonus = Math.min(8, lieu.evenements.length * 0.3); // avantage aux lieux les plus riches
        return { id: idDe(lieu), type: 'lieu', lieu, pos: this.pied(lieu), rayon: 26, bonus };
      });
  }

  /** Dessine le croquis de situation dans une toile 2D. Rend faux s'il n'a pas lieu d'être. */
  situer(toile) {
    const { europe, lignes } = this.monde;
    if (!lignes || !this.cadre || this.cadre.niveau === europe) return false;
    const { x, y, demi } = this.cadre;
    dessinerSituation(toile, europe, lignes.cotes, { cx: x, cy: y, demi });
    return true;
  }

  // --- Plongée

  /** Descend ou remonte d'un trait vers un niveau, un berceau (son identifiant) ou un lieu. */
  async plonger(cible) {
    await this.monde.ouvrir();
    const lieux = typeof cible === 'string' ? [] : [cible.ou ?? cible];
    const { niveaux } = this.monde;
    const cadre = lieux.length ? niveaux.cadrePour(lieux) : niveaux.cadreDe(cible, this.berceaux);
    await this.voyager(cadre, lieux);
  }

  /** Montre les lieux d'une personne, au plus près de ce qui les contient tous. */
  async viserPersonne(id) {
    const lieux = this.lieuxDe(id).map(x => x.ou);
    if (!lieux.length) return;
    await this.monde.ouvrir();
    await this.voyager(this.monde.niveaux.cadrePour(lieux), lieux);
  }

  /** Vue d'un cadre et de certains lieux, dans la partie de l'écran que l'interface laisse libre. */
  vueDegagee(cadre, lieux) {
    const vue = this.vueDe(cadre);
    if (!lieux.length && !this.reglages.selection && !this.recit) return vue;
    if (!this.placeLibre) return this.decaler(vue);
    const proches = lieux.filter(ou => contient(this.monde.europe, ou));
    const points = proches.map(({ x, y }) => this.monde.surTable(x, y, cadre));
    if (!points.length) points.push(this.recit ? [0, 0] : [vue.cible.x, vue.cible.z]);
    return cadrerDans(this.placeLibre(), points, vue, this.socle);
  }

  /** Va vers un cadre ; lieux : ceux que l'on vient voir, s'il y en a. */
  async voyager(cadre, lieux) {
    const vue = this.vueDegagee(cadre, lieux);
    if (!this.socle.calme && this.socle.univers === this) {
      this.demande = null; // un chargement en cours ne doit plus changer la vue
      this.zone = cadre.zone;
      this.cadre = cadre;
      Object.assign(cadre, await this.monde.plonger(cadre, vue)); // s'il manque une carte, on reste plus haut
      return;
    }
    await this.socle.fondre(0, FONDU_CALME.sortie);
    try {
      await this.montrer(cadre);
      if (this.socle.univers === this) this.socle.placer(vue);
    } finally {
      this.socle.fondre(1, FONDU_CALME.entree);
    }
  }

  // --- Étiquettes

  /** Noms à afficher, avec leur priorité : le socle 3D place d'abord les plus importants. */
  etiquettes(camera) {
    const distance = camera.position.distanceTo(this.socle.controles.target) / this.recul;
    this.socle.etiquettes.max = Math.round(borne(20 + (18 - distance) * 1.8, 16, 40)); // plus de noms de près
    const filtre = this.vises || this.reglages.siecle;
    const lieux = this.lieux.filter(
      lieu => this.estPresent(lieu) && (!filtre || lieu.actifs.length || this.estSurvole(lieu)),
    );
    const surLaTable = nom => this.estSurLaTable(nom, 0.3);
    const reperes = this.reperes.filter(surLaTable);
    const pays = this.monde.fenetre.demi > NOMS_DE_PAYS ? this.pays.filter(surLaTable) : [];
    return [
      ...lieux.map(lieu => this.etiquetteLieu(lieu)),
      ...reperes.map(repere => etiqueterNom(repere, this.pied(repere), 'repere', -5)),
      ...pays.map(unPays => etiqueterNom(unPays, this.pied(unPays), 'pays', -20)),
    ];
  }

  etiquetteLieu(lieu) {
    const { selection, chemin } = this.reglages;
    const { racine } = this.famille;
    const choisi = this.vises !== null && lieu.actifs.length > 0;
    const prenom = { nomComplet: racine.usuel || racine.nomComplet };
    return etiqueterLieu(lieu, {
      id: idDe(lieu),
      pos: this.pied(lieu),
      survole: this.estSurvole(lieu),
      choisi,
      raconte: choisi && selection !== null && chemin === 'racine',
      naissance: lieu.nid && !this.vises ? `naissance ${this.famille.de(prenom)}` : '',
    });
  }

  // --- Animation

  /** À chaque image : dt = secondes écoulées, temps = horloge du décor. Rend vrai tant que ça bouge. */
  maj(dt, temps) {
    if (!this.cadre) return false;
    const { monde, communs } = this;
    communs.uTemps.value = temps;
    const { width, height } = this.socle.peintre.cible;
    communs.uEcran.value.set(width, height, height / this.socle.h);
    communs.uEchelle.value = this.socle.echelleDesPoints ?? 1;
    if (this.lever(dt)) monde.placer();
    this.recit?.suivre(this.reglages.annee ?? this.annees[1], dt);
    monde.maj(dt);
    const glisse = monde.version !== this.versionVue;
    this.versionVue = monde.version;
    const niveaux = monde.niveauxVus();
    if (nommer(niveaux) !== this.niveauxDesLieux) this.poserLieux(niveaux);
    if (glisse) this.suivreLeMonde();

    const eclats = this.etats.maj(dt);
    const arcs = this.etatsArcs.maj(dt);
    if (eclats || glisse) this.lueurs.dessiner(this.socle.rendu);
    return glisse || eclats || arcs || monde.plongee !== null;
  }

  /** Fait monter ou descendre le relief. Rend vrai s'il bouge encore. */
  lever(dt) {
    const { uLevee } = this.communs;
    this.levee = this.socle.calme ? 1 : Math.min(1, this.levee + dt / DUREE_LEVEE);
    const cible = (this.aplatCible ? LEVEE_A_PLAT : 1) * doux(this.levee);
    const reste = cible - uLevee.value;
    if (Math.abs(reste) < 1e-4) return false;
    uLevee.value += this.levee < 1 ? reste : reste * Math.min(1, dt * 3);
    return true;
  }

  /** Ce qui dépend de la fenêtre : bord coupé du relief, lieux posés sur l'anneau. */
  suivreLeMonde() {
    const { monde } = this;
    this.table.tailler((x, z) => monde.hauteur(x, z));
    const [debut, fin] = LOINTAINS;
    const deLoin = borne((monde.fenetre.demi - debut) / (fin - debut), 0, 1);
    this.uniformesLieux.uLointains.value = this.recit ? 1 : deLoin; // l'histoire va aussi outre-mer
  }

  aplatir(aPlat) {
    this.aplatCible = aPlat;
    this.tourne = !aPlat;
  }

  /** Allège l'image quand l'appareil peine : 0 = au plus beau, 3 = au plus léger. */
  alleger(niveau) {
    this.monde.alleger(Math.min(2, niveau));
    this.table.poussiere.visible = niveau < 2;
    this.table.ciel.uDetail.value = niveau < 2 ? 1 : 0;
  }

  // --- Vues

  reglerControles(controles) {
    controles.minDistance = 1; // les vraies limites sont tenues par le monde, qui grandit sous la caméra
    controles.maxDistance = 90;
    controles.minPolarAngle = 0;
    controles.maxPolarAngle = this.aplatCible ? 0.02 : 1.3; // sans jamais passer sous la table
    controles.enableRotate = true;
    controles.enablePan = true;
    controles.screenSpacePanning = false; // on glisse le long de la table
    controles.touches.ONE = THREE.TOUCH.ROTATE; // la vue à plat du chêne les a peut-être changés
    controles.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
  }

  /** Adapte le recul à la forme de l'écran : plus il est étroit, plus on s'éloigne. */
  cadrer(aspect) {
    this.aspect = aspect;
    this.recul = aspect < 1.45 ? Math.min(2.1, 1.45 / aspect) : 1;
    this.monde.recul = this.recul;
  }

  /** Vue de la zone regardée ; nue : sans interface autour (film). */
  vueInitiale(nue = false) {
    const { monde, socle } = this;
    const enVol = monde.plongee !== null && monde.plongee.vol === socle.vol;
    if (!enVol) monde.regarder(this.cadre);
    return this.vueDe(this.cadre, nue);
  }

  /** Vue de tout le disque ; l'Europe entière, elle, est cadrée sur les lieux de la famille. */
  vueDe(cadre, nue = false) {
    const { aplatCible, aspect, recul, socle, monde } = this;
    if (aplatCible) return vueDeDessus({ hauteur: socle.h || 800, champ: socle.camera.fov, aspect, nue });
    if (cadre.niveau !== monde.europe || cadre.demi < monde.europe.demi) return vueEntiere(aspect, recul);
    const proches = this.situes.map(x => x.ou).filter(ou => contient(monde.europe, ou));
    const points = proches.map(({ x, y }) => monde.surTable(x, y, cadre));
    return vueDesPoints(points, aspect, recul);
  }
}
