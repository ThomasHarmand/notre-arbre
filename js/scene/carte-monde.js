// Le monde sous l'anneau : quelle part de l'Europe on voit, quels niveaux de relief sont chargés, et la
// plongée de l'un à l'autre. L'anneau ne bouge pas : c'est la carte qui glisse et grandit dessous,
// comme sous la loupe d'un cartographe.
import * as THREE from 'three';
import { borne, doux } from './scene.js';
import {
  Calculs,
  ETAGES,
  NET_JUSQU_A,
  Niveaux,
  contenir,
  entier,
  estDisponible,
  lireNiveau,
} from './carte-niveaux.js';
import { Relief, accent } from './carte-relief.js';
import {
  CERCLE,
  PAVES,
  creerGrille,
  distanceCarree,
  estLeger,
  profondeur,
  tracerChemin,
} from './carte-table.js';

const { lerp, smoothstep } = THREE.MathUtils;
const pause = ms => new Promise(suite => setTimeout(suite, ms));

// --- Réglages
// Un relief par place, du plus large au plus fin, jamais plus : la mémoire est bornée.
const PLACES = ['ensemble', ...Array(PAVES).fill('contree'), ...Array(PAVES).fill('region'), 'berceau'];

// Berceaux
const VISE_DE = 500000; // m, demi-largeur affichée à partir de laquelle le zoom descend vers un berceau
const OUVRE_A = 3; // un berceau s'ouvre quand il couvre le tiers du disque, et que sa région devient floue…
const FERME_A = 1.2; // …se referme un peu plus loin, pour ne pas hésiter…
const CHARGE_A = 1.8; // …et se télécharge un peu avant

const FONDU = { etage: 0.55, berceau: 0.4 }; // part de leur demi-largeur où ils se fondent dans leur voisin
const DUREE_OUVERTURE = 0.9; // s

const ATTENTE = 2; // réseau lent : la plongée attend à tant de fois la vue la plus proche encore nette
const DUREE_PLONGEE = { base: 1.1, parUnite: 0.42, mini: 2, maxi: 3.5 }; // s

const PRES = 6.5; // distance de la caméra en dessous de laquelle le monde grandit à sa place
const LOUPE = 13; // distance où l'anneau entier tient à l'écran
const PASSAGE = 4; // agrandissement pendant lequel l'anneau revient se placer autour de la vue
const PROCHE = 2.4; // distances extrêmes de la caméra
const LOIN = 40;
const ATTRAIT = 1.5; // en zoomant, force avec laquelle la vue glisse vers un berceau tout proche
const PORTEE = 0.25; // part de la demi-largeur affichée où cet attrait se fait sentir
const PROMENADE = 4; // rayon où le centre de la vue se déplace librement ; au-delà le monde glisse

// --- Le monde

export class Monde {
  /** communs : valeurs partagées par les programmes de la carte graphique. */
  constructor(socle, communs) {
    this.socle = socle;
    this.leger = estLeger();
    this.communs = communs;
    this.niveaux = new Niveaux();
    this.lecture = null; // de leur liste, en cours ou finie
    this.lignes = null; // côtes, pays et villes de l'Europe
    this.fenetre = { x: 0, y: 0, demi: 1 }; // ce que montre le disque, en mètres (projection de l'Europe)
    this.version = 0; // augmente quand la fenêtre ou un niveau change
    this.recul = 1; // écran étroit : tout se regarde de plus loin
    this.groupe = new THREE.Group();
    this.plongee = null;
    this.ferme = false;
    this.derniereVue = { distance: 0, x: 0, z: 0 };
    this.utiles = []; // identifiants des niveaux dont la vue a besoin
    this.enChemin = false; // vrai pendant que l'histoire avance : rien de neuf ne se charge
    this.poserReliefs();
  }

  poserReliefs() {
    // voir LOUPES
    this.etages = Object.entries(ETAGES).map(([sorte, reglages]) => {
      const loupes = Array.from({ length: PAVES }, () => new THREE.Vector3());
      return { sorte, reglages, loupes, detail: new THREE.Vector3() };
    });
    this.berceau = new THREE.Vector4();
    const paves = this.etages.flatMap(({ loupes }) => loupes);
    const communs = {
      ...this.communs,
      uPaves: { value: paves },
      uEtages: { value: this.etages.map(({ detail }) => detail) },
      uBerceau: { value: this.berceau },
    };
    const grille = creerGrille(this.leger);
    const calculs = new Calculs();
    const loupes = [new THREE.Vector3(), ...paves, this.berceau];
    this.places = PLACES.map((sorte, rang) => {
      const relief = new Relief(rang, { grille, loupe: loupes[rang], communs, calculs });
      this.groupe.add(relief.groupe);
      return { sorte, relief, voulu: null, chargement: null };
    });
    this.fond = this.places[0].relief; // l'Europe
  }

  reliefs() {
    return this.places.map(({ relief }) => relief);
  }

  // --- Chargement

  get europe() {
    return this.niveaux.europe;
  }

  /** Prépare l'Europe entière. Plusieurs appels en même temps partagent la même lecture. */
  async ouvrir() {
    this.lecture ??= this.niveaux
      .lire()
      .then(() => this.regarder(entier(this.europe)))
      .catch(erreur => {
        this.lecture = null; // on pourra réessayer
        throw erreur;
      });
    await this.lecture;
    if (!this.ferme) await this.charger(this.europe);
  }

  /** Charge un niveau. Rend une promesse, sans rien relancer s'il est déjà là ou en route. */
  charger(niveau) {
    if (this.estDemande(niveau)) return this.places.find(({ voulu }) => voulu === niveau.id).chargement;
    const place = this.placePour(niveau.niveau);
    place.voulu = niveau.id;
    place.chargement = this.remplir(place, niveau);
    place.chargement.catch(() => {
      niveau.refuseLe = performance.now();
      if (place.voulu === niveau.id) place.voulu = null; // on pourra réessayer
    });
    return place.chargement;
  }

  /** Place à remplir : une libre, sinon celle d'un niveau dont la vue n'a plus besoin. */
  placePour(sorte) {
    const places = this.places.filter(place => place.sorte === sorte);
    return (
      places.find(({ voulu }) => !voulu) ??
      places.find(({ voulu }) => !this.utiles.includes(voulu)) ??
      places[0]
    );
  }

  async remplir(place, niveau) {
    const donnees = await lireNiveau(niveau, this.leger);
    // un autre relief à l'écran se referme d'abord
    const remplace = place.relief.niveau !== niveau;
    const aLEcran = () => this.socle.univers?.monde === this && place.relief.groupe.visible;
    for (let attente = 0; remplace && attente < 40 && aLEcran(); attente++) await pause(30);
    if (place.voulu !== niveau.id) {
      donnees.image.close();
      return;
    }
    place.relief.remplir(this.socle.rendu, niveau, donnees);
    if (niveau === this.europe) {
      this.lignes = donnees.lignes;
      place.relief.ouverture = 1;
    }
    niveau.villes = donnees.lignes.villes ?? [];
    this.raccorder(place);
    this.placer();
  }

  /** Raccorde un relief à ceux qui sont dessous, et les plus fins à lui. */
  raccorder({ sorte, relief }) {
    const rang = this.reliefs().indexOf(relief);
    for (const place of this.places.slice(rang)) {
      const autre = place.sorte !== sorte;
      if (place.relief.niveau && (autre || place.relief === relief))
        place.relief.raccorder(this.dessous(place));
    }
  }

  /** Altitude, en un point du monde, dans le relief le plus fin parmi les plus larges qu'une place. */
  dessous({ sorte }) {
    const premier = PLACES.indexOf(sorte);
    const cartes = this.reliefs()
      .slice(0, premier)
      .filter(({ niveau }) => niveau);
    cartes.reverse();
    return (x, y) => {
      const autour = cartes.find(
        ({ niveau: { cx, cy, demi } }) => Math.max(Math.abs(x - cx), Math.abs(y - cy)) < demi,
      );
      return (autour ?? this.fond).altitude(x, y);
    };
  }

  /** Refait les images des reliefs, après une perte de la carte graphique. */
  restaurer() {
    for (const place of this.places) place.voulu = null;
    for (const { niveau } of this.reliefs()) if (niveau) this.charger(niveau);
  }

  /** Vrai si un niveau est chargé, ou en route. */
  estDemande({ id }) {
    return this.places.some(({ voulu }) => voulu === id);
  }

  /** Vrai si un niveau est prêt à être montré. */
  estPret(niveau) {
    return this.reliefs().some(relief => relief.niveau === niveau);
  }

  /** Niveaux à charger pour montrer un cadre, en plus de l'Europe. */
  etapesVers(cadre) {
    return this.niveaux.pour(cadre, niveau => this.estDemande(niveau));
  }

  // --- Fenêtre

  /** Montre aussitôt un cadre { niveau, x, y, demi }. */
  regarder({ x, y, demi }) {
    if (this.plongee) this.arreter();
    this.fenetre = { x, y, demi };
    this.derniereVue.distance = 0;
    for (const place of this.places) place.relief.ouverture = this.estOuvert(place) ? 1 : 0;
    this.placer();
  }

  /** Point du monde → point de la table [x, z]. */
  surTable(x, y, fenetre = this.fenetre) {
    const echelle = CERCLE / fenetre.demi;
    return [(x - fenetre.x) * echelle, (fenetre.y - y) * echelle];
  }

  /** Hauteur du terrain au-dessus de la mer, en unités de table, en un point de la table. Voir LOUPES. */
  hauteur(x, z) {
    const { berceau, fenetre } = this;
    const metres = fenetre.demi / CERCLE;
    const altitudeDe = relief => relief.altitude(fenetre.x + x * metres, fenetre.y - z * metres);
    let altitude = altitudeDe(this.fond);
    for (const { loupes, detail } of this.etages) {
      const cartes = this.reliefs()
        .filter(relief => relief.groupe.visible && loupes.includes(relief.loupe))
        .map(relief => ({ relief, bord: Math.max(0, profondeur(x, z, relief.loupe)) }));
      const maxi = Math.max(0, ...cartes.map(({ bord }) => bord));
      if (maxi === 0) continue;
      const poids = cartes.map(({ bord }) => Math.min(bord, Math.max(0, bord - maxi + detail.z)));
      const total = somme(cartes.map(({ bord }) => bord));
      const moyenne = somme(cartes.map(({ relief }, i) => poids[i] * altitudeDe(relief))) / somme(poids);
      altitude = lerp(altitude, moyenne, montee(total, detail.x) * smoothstep(detail.y, 0.5, 1));
    }
    const bord = profondeur(x, z, berceau);
    if (bord > 0) altitude = lerp(altitude, altitudeDe(this.places.at(-1).relief), montee(bord, berceau.w));
    return altitude * this.hausse;
  }

  /** Reliefs bien visibles, du plus large au plus fin. */
  reliefsVus() {
    const tropHaut = this.etages.filter(({ detail }) => detail.y < 0.5).map(({ sorte }) => sorte);
    return this.places
      .filter(({ sorte }) => !tropHaut.includes(sorte))
      .map(({ relief }) => relief)
      .filter(({ groupe, ouverture }) => groupe.visible && ouverture > 0.4);
  }

  /** Altitude en mètres d'un point du monde, lue dans le relief visible le plus fin. */
  altitude(x, y) {
    const place = this.surTable(x, y);
    const relief = this.reliefsVus().findLast(({ loupe }) => profondeur(...place, loupe) > 0);
    return (relief ?? this.fond).altitude(x, y);
  }

  /** Niveaux qui occupent la vue, le plus parlant d'abord : les lieux se regroupent à son échelle. */
  niveauxVus() {
    const centre = this.centreDeLaVue();
    const vus = this.reliefsVus();
    const berceau = vus.find(
      ({ loupe, niveau }) =>
        loupe === this.berceau && profondeur(...centre, loupe) > 0 && this.fenetre.demi < 2.2 * niveau.demi,
    );
    if (berceau) return [berceau.niveau];
    const autres = vus.map(({ niveau }) => niveau).filter(({ niveau }) => niveau !== 'berceau');
    const memes = autres.filter(({ niveau }) => niveau === autres.at(-1)?.niveau);
    return [...new Set([...memes, this.europe])];
  }

  /** Transmet la fenêtre aux reliefs, règle leurs fondus et décide lesquels sont dessinés. */
  placer() {
    const { fenetre, berceau } = this;
    const accentVu = accent(fenetre.demi) * this.communs.uLevee.value;
    this.hausse = (accentVu * CERCLE) / fenetre.demi;
    this.communs.uDemiVue.value = fenetre.demi;
    for (const relief of this.reliefs()) {
      if (relief.niveau) relief.placer(fenetre, this.hausse, accentVu);
    }
    const autour = decouvert([berceau]);
    berceau.w = Math.min(autour, FONDU.berceau * berceau.z);

    // du plus fin au plus large : un relief entièrement caché n'est pas dessiné
    const dessine = { berceau: true };
    let cache = autour === 0;
    for (const { sorte, reglages, loupes, detail } of [...this.etages].reverse()) {
      const bord = decouvert(loupes);
      detail.x = Math.min(bord, FONDU.etage * Math.max(...loupes.map(({ z }) => z)));
      detail.y = borne((reglages.parait - fenetre.demi) / (reglages.parait - reglages.entier), 0, 1);
      detail.z = (reglages.melange * CERCLE) / fenetre.demi;
      dessine[sorte] = !cache && detail.y > 0;
      cache ||= bord === 0 && detail.y === 1;
    }
    dessine.ensemble = !cache;
    let premier = true;
    for (const { sorte, relief } of this.places) {
      relief.groupe.visible = dessine[sorte] && relief.niveau !== null && touche(relief.loupe);
      relief.terrain.material.transparent = !premier; // opaque, il cache le fond : moins de calculs
      if (relief.groupe.visible) premier = false;
    }
    this.version++;
  }

  // --- Vie de la carte

  /** À chaque image, après le mouvement de la caméra. Rend vrai si quelque chose a bougé. */
  maj(dt) {
    const avant = this.version;
    if (!this.fond.niveau) return false;
    if (this.plongee) this.avancerPlongee(dt);
    else if (!this.socle.vol) this.suivreGestes();
    this.chargerAlentour();
    if (this.ouvrirNiveaux(dt)) this.placer();
    this.retenirVue();
    return this.version !== avant;
  }

  /** Ouvre ou referme peu à peu les loupes. */
  ouvrirNiveaux(dt) {
    let change = false;
    for (const place of this.places) {
      const { relief } = place;
      const sens = this.estOuvert(place) ? dt : -1.6 * dt;
      const ouverture = borne(relief.ouverture + sens / DUREE_OUVERTURE, 0, 1);
      if (ouverture === relief.ouverture) continue;
      relief.ouverture = ouverture;
      change = true;
    }
    return change;
  }

  /** Vrai si un relief doit être ouvert. Une région l'est dès qu'elle est là : la hauteur décide. */
  estOuvert({ sorte, relief, voulu }) {
    if (!relief.niveau || (sorte !== 'ensemble' && relief.niveau.id !== voulu)) return false;
    if (sorte !== 'berceau') return true;
    return this.fenetre.demi < seuilDe(relief.niveau) * (relief.ouverture > 0 ? FERME_A : 1);
  }

  /** Pendant une promenade libre, prépare les régions affichées et le berceau vers lequel on s'approche. */
  chargerAlentour() {
    if (this.plongee || this.enChemin) return;
    const berceau = this.berceauVise(this.regard());
    const cache = decouvert([this.berceau]) === 0; // le berceau couvre tout le disque
    const niveaux = cache ? [] : this.etapesVers({ ...this.fenetre, niveau: this.europe });
    if (berceau && estDisponible(berceau) && this.fenetre.demi < CHARGE_A * seuilDe(berceau))
      niveaux.push(berceau);
    if (niveaux.every(niveau => this.estDemande(niveau))) return;
    this.utiles = niveaux.map(({ id }) => id);
    for (const niveau of niveaux) this.charger(niveau).catch(erreur => console.warn(erreur.message));
  }

  /** Berceau que l'on regarde, ou tout près duquel on passe : c'est vers lui que l'on descend. */
  berceauVise(point) {
    if (this.fenetre.demi > VISE_DE) return null;
    return this.niveaux.autour('berceau', point, undefined, PORTEE * this.fenetre.demi);
  }

  // --- Regard : le point que vise la caméra et la largeur de monde qu'elle embrasse

  regard({ position, cible } = this.vueActuelle(), fenetre = this.fenetre) {
    const metres = fenetre.demi / CERCLE;
    return {
      x: fenetre.x + cible.x * metres,
      y: fenetre.y - cible.z * metres,
      largeur: position.distanceTo(cible) * metres,
    };
  }

  vueActuelle() {
    return { position: this.socle.camera.position, cible: this.socle.controles.target };
  }

  retenirVue() {
    const { position, cible } = this.vueActuelle();
    this.derniereVue = { distance: position.distanceTo(cible), x: cible.x, z: cible.z };
  }

  /** Plus petite demi-largeur que les reliefs déjà chargés montrent sans flou autour du regard. */
  plancher(etapes) {
    const centre = this.centreDeLaVue();
    const prets = etapes
      ? etapes.filter(niveau => this.estPret(niveau))
      : this.reliefs()
          .filter(({ ouverture, loupe }) => ouverture > 0 && profondeur(...centre, loupe) > 0)
          .map(({ niveau }) => niveau);
    return Math.min(...prets.map(niveau => NET_JUSQU_A[niveau.niveau]), NET_JUSQU_A.ensemble);
  }

  /** En zoomant à la main, on peut descendre jusqu'où s'ouvre le berceau visé ; on n'est jamais repoussé. */
  plancherDesGestes(point) {
    const berceau = this.berceauVise(point);
    const ouverture = berceau && estDisponible(berceau) ? 0.9 * seuilDe(berceau) : Infinity;
    return Math.min(this.plancher(), ouverture, this.fenetre.demi);
  }

  /** Rapproche un regard du berceau voisin, pour qu'un zoom à peu près visé arrive au bon endroit. */
  attirer(regard, zoom) {
    const berceau = this.berceauVise(regard);
    if (!berceau || this.fenetre.demi < 2 * berceau.demi) return;
    const part = 1 - Math.exp(-ATTRAIT * zoom);
    regard.x = lerp(regard.x, berceau.cx, part);
    regard.y = lerp(regard.y, berceau.cy, part);
  }

  centreDeLaVue() {
    const { cible } = this.vueActuelle();
    return [cible.x, cible.z];
  }

  /**
   * Molette, pincement et glissement : quand la caméra s'approche, c'est le monde qui grandit à sa place ;
   * quand elle s'écarte du centre, c'est le monde qui glisse. À l'écran, rien ne permet de le deviner.
   */
  suivreGestes() {
    const { position, cible } = this.vueActuelle();
    const distance = position.distanceTo(cible);
    const avant = this.derniereVue;
    if (!avant.distance) return; // la vue vient d'être placée
    const zoom = Math.abs(Math.log(distance / avant.distance));
    const pas = Math.hypot(cible.x - avant.x, cible.z - avant.z);
    if (zoom < 1e-5 && pas < 1e-5) return;
    const regard = this.regard();
    if (distance < avant.distance) this.attirer(regard, zoom);
    const plancher = this.plancherDesGestes(regard);
    const echelle = CERCLE / this.europe.demi;
    regard.largeur = borne(regard.largeur, (plancher * PROCHE) / CERCLE, (LOIN * this.recul) / echelle);

    const voulue = this.distanceVoulue(regard.largeur * echelle);
    const suivie = Math.exp(lerp(Math.log(distance), Math.log(voulue), 1 - Math.exp(-2 * zoom)));
    const demi = borne((regard.largeur * CERCLE) / suivie, plancher, this.europe.demi);
    this.repartir(regard, demi, (regard.largeur * CERCLE) / demi, zoom);
  }

  /** Distance idéale de la caméra, d'après celle qu'elle aurait si toute l'Europe tenait dans le disque. */
  distanceVoulue(auLoin) {
    const pres = PRES * this.recul;
    if (auLoin > pres) return auLoin;
    return lerp(pres, LOUPE * this.recul, Math.min(1, Math.log(pres / auLoin) / Math.log(PASSAGE)));
  }

  /** Partage un regard entre la fenêtre et la caméra, sans que l'image du monde ne change. */
  repartir(regard, demi, distance, zoom) {
    const { position, cible } = this.vueActuelle();
    const direction = position.clone().sub(cible).normalize();
    const metres = demi / CERCLE;
    const ecart = new THREE.Vector2(cible.x, cible.z)
      .multiplyScalar(Math.exp(-1.2 * zoom))
      .clampLength(0, PROMENADE);
    const voulue = { x: regard.x - ecart.x * metres, y: regard.y + ecart.y * metres, demi };
    this.fenetre = contenir(voulue, this.europe);
    const vise = new THREE.Vector2(regard.x - this.fenetre.x, this.fenetre.y - regard.y);
    vise.divideScalar(metres).clampLength(0, CERCLE);
    cible.set(vise.x, cible.y, vise.y);
    position.copy(cible).addScaledVector(direction, distance);
    this.placer();
  }

  // --- Plongée

  /**
   * Emmène d'un trait la caméra et le monde vers un cadre { niveau, x, y, demi } et une vue de la table.
   * Le socle fait voler la caméra ; ici, le monde grandit sous elle au même rythme. Un geste arrête tout.
   * Rend le cadre atteint : plus large que prévu si une carte n'a pas pu être lue.
   */
  plonger(cadre, vue) {
    if (this.plongee) this.arreter();
    const chemin = tracerChemin(this.regard(), this.regard(vue, cadre));
    const { base, parUnite, mini, maxi } = DUREE_PLONGEE;
    const duree = borne(base + parUnite * chemin.longueur, mini, maxi);
    this.socle.volerVers(vue, duree);
    return new Promise(fini => {
      const etapes = this.etapesVers(cadre);
      const plongee = { vol: this.socle.vol, chemin, arrivee: cadre, etapes, elan: 1, largeur: 0, fini };
      this.plongee = plongee;
      this.chargerCadre(cadre).then(possible => {
        if (possible === cadre || this.socle.vol !== plongee.vol) return;
        this.plongee = null; // même endroit, sur la dernière carte arrivée
        this.plonger(possible, vue).then(fini);
      });
    });
  }

  /** Charge tout ce que montre un cadre. Rend ce cadre, ou un plus large s'il manque une carte. */
  async chargerCadre(cadre) {
    const etapes = this.etapesVers(cadre);
    this.utiles = etapes.map(({ id }) => id);
    const lire = async niveau => {
      try {
        await this.charger(niveau);
        return niveau;
      } catch (erreur) {
        console.warn(erreur.message);
        return null;
      }
    };
    await lire(this.europe); // les autres se raccordent à elle
    const arrives = (await Promise.all(etapes.map(lire))).filter(Boolean);
    const sorte = cadre.niveau.niveau;
    if (sorte === 'ensemble' || arrives.some(({ niveau }) => niveau === sorte)) return cadre;
    return { ...cadre, ...this.niveaux.cadreAutour(arrives[0] ?? this.europe, cadre) };
  }

  avancerPlongee(dt) {
    const { plongee } = this;
    const { vol, chemin, arrivee } = plongee;
    const arrive = vol.temps >= vol.duree;
    if (!arrive && this.socle.vol !== vol) {
      // un geste a repris la main
      this.arreter();
      return;
    }
    const { x, y, largeur } = chemin.en(doux(vol.temps / vol.duree));
    const { position, cible } = this.vueActuelle();
    const demi = Math.min((largeur * CERCLE) / position.distanceTo(cible), this.europe.demi);
    const metres = demi / CERCLE;
    this.fenetre = contenir({ x: x - cible.x * metres, y: y + cible.z * metres, demi }, this.europe);
    if (arrive) this.fenetre = { x: arrivee.x, y: arrivee.y, demi: arrivee.demi };
    this.placer();
    if (arrive) this.arreter();
    else this.attendreLeReseau(plongee, largeur, dt);
  }

  /** Ralentit la descente, jusqu'à l'arrêt, tant que le niveau suivant n'est pas arrivé. */
  attendreLeReseau(plongee, largeur, dt) {
    const { etapes } = plongee;
    const manque = etapes.some(etape => !this.estPret(etape));
    const marge = this.fenetre.demi / (ATTENTE * this.plancher(etapes)) - 1;
    const descend = largeur <= plongee.largeur;
    const elan = manque && descend ? borne(marge, 0, 1) : 1;
    plongee.largeur = largeur;
    plongee.elan += (elan - plongee.elan) * Math.min(1, dt * 12);
    plongee.vol.temps -= dt * (1 - plongee.elan);
  }

  arreter() {
    const { fini, arrivee } = this.plongee;
    this.plongee = null;
    this.retenirVue();
    fini(arrivee);
  }

  // --- Appareils à la peine

  alleger(finesse) {
    for (const relief of this.reliefs()) relief.alleger(finesse);
    this.placer();
  }

  liberer() {
    this.ferme = true;
    for (const place of this.places) {
      place.voulu = null; // un chargement en cours sera ignoré
      place.relief.liberer();
    }
  }
}

/** Demi-largeur affichée où un berceau s'ouvre. */
const seuilDe = ({ demi }) => Math.min(OUVRE_A * demi, 0.96 * NET_JUSQU_A.region);

const somme = nombres => nombres.reduce((total, nombre) => total + nombre, 0);

/** Part d'un relief dans la hauteur du terrain, à une distance de son bord : voir « fondre » dans LOUPES. */
function montee(bord, fondu) {
  const net = 1 - Math.min(1, fondu * 2);
  return Math.max(net, smoothstep(bord / Math.max(fondu, 0.0001), 0.5, 1));
}

/** Plus grande distance, sur la table, d'un point de l'anneau à des loupes. Nulle si elles couvrent tout. */
function decouvert(loupes) {
  let distance = 0;
  for (let i = 0; i < 48; i++) {
    const angle = (i / 24) * Math.PI;
    const [x, z] = [Math.cos(angle) * CERCLE, Math.sin(angle) * CERCLE];
    distance = Math.max(distance, -Math.max(...loupes.map(loupe => profondeur(x, z, loupe))));
  }
  return distance < 0.001 ? 0 : distance;
}

/** Vrai si une loupe (x, z, rayon) dépasse un peu dans le disque de la table. */
function touche({ x, y, z }) {
  return z > 0 && distanceCarree(x, y) < CERCLE + z;
}
