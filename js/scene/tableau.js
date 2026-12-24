// L'arbre classique, à plat : ce qui est montré, où l'on regarde et ce qui bouge. Le dessin est dans
// tableau-dessin.js, la place de chacun dans genealogie/tableau.js, les gestes dans interface/tableau.js.
import { CASE, disposerTableau, idAttente } from '../genealogie/tableau.js';
import {
  autourDe,
  chaineVers,
  foyersAuDepart,
  foyersDe,
  foyersJusqua,
  poserPastilles,
  trouverVisibles,
} from '../genealogie/tableau-plis.js';
import { couleursDesNoms, grandsNoms, suitesDePeres } from '../genealogie/noms.js';
import {
  PASTILLES_VISIBLES,
  centrePastille,
  cheminEnfantParent,
  peindre,
  preparerAttente,
  preparerCase,
  rayonPastille,
} from './tableau-dessin.js';

const DUREE = { pli: 0.7, vol: 0.85, trajet: 0.55, trajetParPas: 0.09, onde: 1.5, pousse: 1.5 }; // s
const ZOOM = { maxi: 2.4, lisible: 0.9, confort: 1, foyer: 0.46 };
const MARGE = 18; // px autour de ce que l'on cadre
const RANGS_A_L_OUVERTURE = 2; // la racine, ses parents et ses grands-parents tiennent dans la largeur
const POINTS_MAX = 9e6; // points de l'image : au-delà, un téléphone manquerait de mémoire
const FROTTEMENT = 4.2; // plus grand : l'élan du doigt s'arrête plus tôt
const VITESSE_ECLAT = 7;
const PAS_MAX = 0.12; // s entre deux images : au-delà, un appareil lent verrait des sauts

const borne = (valeur, mini, maxi) => Math.min(maxi, Math.max(mini, valeur));
const melanger = (a, b, t) => a + (b - a) * t;
const adoucir = t => t * t * t * (t * (t * 6 - 15) + 10);
const doux = t => adoucir(borne(t, 0, 1)); // part et arrive en douceur
const lancer = t => 1 - (1 - borne(t, 0, 1)) ** 3; // part vite, arrive en douceur

export class Tableau {
  nom = 'arbre';

  /** « placeLibre » rend le rectangle que l'interface laisse voir : { haut, bas, gauche, droite }. */
  constructor(toile, placeLibre) {
    this.toile = toile;
    this.crayon = toile.getContext('2d');
    this.placeLibre = placeLibre;
    this.calme = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.vue = { x: 0, y: 0, z: 1, l: 1, h: 1, finesse: 1, place: { haut: 0, bas: 1, gauche: 0, droite: 1 } };
    this.deplies = new Set();
    this.filtre = {};
    this.cases = new Map();
    this.foyerDe = new Map();
    this.visible = false;
    this.dejaVu = false;
    this.elan = null;
    addEventListener('resize', () => this.visible && this.dimensionner());
  }

  // --- La famille

  /** Un nouvel arbre, ou le même après un ajout : ce qui était déplié le reste. */
  recevoir(famille) {
    const memeRacine = this.famille?.racine.id === famille.racine.id;
    this.famille = famille;
    if (!memeRacine) {
      this.deplies = foyersAuDepart(famille);
      this.dejaVu = false;
    }
    this.pliable = trouverVisibles(famille, foyersAuDepart(famille)).size < famille.P.size;
    for (const cle of this.deplies) if (!famille.F.has(cle)) this.deplies.delete(cle);
    const couleurDe = couleursDesNoms(famille);
    this.contenus = new Map();
    for (const p of famille.P.values()) {
      const reglages = { couleur: couleurDe(p.nom), racine: p === famille.racine };
      this.contenus.set(p.id, preparerCase(this.crayon, p, reglages));
    }
    for (const lignee of famille.lignees.filter(({ attente }) => attente))
      this.contenus.set(idAttente(lignee), preparerAttente(this.crayon, lignee));
    this.grandsNoms = suitesDePeres(famille, grandsNoms(famille));
    this.filtre = {};
    this.disposer(true);
  }

  /** Vrai quand toute la famille est dépliée. */
  get tout() {
    return this.famille.F.size > 0 && this.deplies.size >= this.famille.F.size;
  }

  /** Montre toute la famille, ou seulement les ancêtres directs. L'ancêtre que l'on regarde reste en place. */
  deplierTout(oui) {
    const { id, x, y } = this.auCentre();
    this.deplies = oui ? new Set(this.famille.F.keys()) : foyersAuDepart(this.famille);
    this.disposer();
    const { vers } = this.cases.get(id);
    const { vue } = this;
    if (vue.z < ZOOM.foyer) this.volerVers(this.centrer(vers.x, vers.y, ZOOM.foyer));
    else this.volerVers({ x: vue.x + vers.x - x, y: vue.y + vers.y - y, z: vue.z }, DUREE.pli);
  }

  /** L'ancêtre direct le plus proche du milieu de l'écran. */
  auCentre() {
    const { x, y } = this.vue;
    const ecart = place => Math.hypot(place.x - x, place.y - y);
    const directs = [...this.cases.values()].filter(place => place.contenu.sosa);
    const { id, vers } = directs.reduce((a, b) => (ecart(b) < ecart(a) ? b : a));
    return { id, x: vers.x, y: vers.y };
  }

  /** Déplie ou replie un foyer, puis cadre ce qui vient de changer. */
  basculerFoyer(cle) {
    if (!this.deplies.delete(cle)) this.deplies.add(cle);
    this.disposer();
    const { mari, femme, enfants } = this.famille.F.get(cle);
    this.volerVers(this.cadrer([mari, femme, ...enfants], { maxi: this.vue.z, mini: ZOOM.foyer }));
  }

  // --- Les filtres, les mêmes que sur le chêne

  appliquer(filtre) {
    const avant = this.filtre;
    this.filtre = { ...filtre };
    const { selection, chemin } = filtre;
    if (selection && (selection !== avant.selection || chemin !== avant.chemin)) this.deplierPour(filtre);
    if (this.aRefaire(avant)) this.disposer(!this.cases.size);
    this.allumes = this.trouverAllumes();
    this.tracerTrajet(selection !== avant.selection || chemin !== avant.chemin);
    this.reveiller();
  }

  aRefaire(avant) {
    const { generations, selection } = this.filtre;
    const isole = id => Boolean(id) && this.famille.isoles.some(p => p.id === id);
    return (
      generations !== avant.generations || isole(selection) !== isole(avant.selection) || this.plisChanges
    );
  }

  /** La personne choisie, son ascendance ou sa descendance doivent être dépliées pour se voir. */
  deplierPour({ selection, chemin }) {
    const cles = foyersJusqua(this.famille, selection);
    for (const p of chemin === 'racine' ? [] : autourDe(this.famille, selection, chemin)) {
      const { fratrie, unions } = p;
      cles.push(...(chemin === 'ascendance' ? [p.gen === null && fratrie] : unions.map(u => u.famille)));
    }
    for (const cle of cles.filter(Boolean)) {
      if (this.deplies.has(cle)) continue;
      this.deplies.add(cle);
      this.plisChanges = true;
    }
  }

  /** Identifiants mis en lumière, ou null si rien n'est choisi. */
  trouverAllumes() {
    const { selection, lignee, siecle, chemin } = this.filtre;
    const { P, racine } = this.famille;
    if (selection && P.has(selection)) {
      const ids = chaineVers(this.famille, selection).map(p => p.id);
      if (chemin !== 'racine') ids.push(...autourDe(this.famille, selection, chemin).map(p => p.id));
      return new Set(ids);
    }
    if (lignee == null && !siecle) return null;
    const dedans = p =>
      (lignee == null || (typeof lignee === 'number' ? p.lignee : p.nom) === lignee) &&
      (!siecle || (p.siecle === siecle && !p.estimee));
    const ids = [...P.values()].filter(dedans).map(p => p.id);
    const attente = typeof lignee === 'number' && this.famille.lignees[lignee]?.attente;
    if (attente) ids.push(idAttente(this.famille.lignees[lignee]), attente.enfant);
    if (siecle) ids.push(racine.id);
    return new Set(ids);
  }

  // --- Les places

  /** Recalcule les places. Chacun glisse vers la sienne, sauf si « immediat ». */
  disposer(immediat = false) {
    this.plisChanges = false;
    const { famille, deplies, tout } = this;
    const { generations = Infinity, selection } = this.filtre;
    const isoles = famille.isoles.map(p => p.id);
    const enPlus = tout ? isoles : isoles.filter(id => id === selection);
    const visibles = trouverVisibles(famille, deplies, { generations, enPlus });
    const plan = disposerTableau(famille, visibles);
    this.bornes = plan.bornes;
    this.lointains = plan.lointains;
    const anciennes = this.cases;
    const depart = this.departs(plan, anciennes);
    this.cases = new Map();
    for (const place of plan.cases.values()) this.cases.set(place.id, this.accueillir(place, depart(place)));
    const anciensFoyers = this.foyerDe;
    this.foyers = plan.foyers.map(foyer => {
      const avant = anciensFoyers.get(foyer.id);
      const depuis = avant ? { x: avant.x, presence: avant.presence } : { x: foyer.x, presence: 0 };
      const connu = famille.F.get(foyer.id);
      const reperes = { annee: anneeDuMariage(connu), divorce: estDivorce(connu) };
      return { ...foyer, ...reperes, ...depuis, vers: foyer.x, depuis };
    });
    this.foyerDe = new Map(this.foyers.map(foyer => [foyer.id, foyer]));
    this.rangs = plan.rangs.map(rang => ({ ...rang, annees: this.anneesDuRang(rang.ids) }));
    const dessines = new Set(this.foyers.filter(foyer => foyer.enfants.length).map(foyer => foyer.id));
    this.pastilles = poserPastilles(famille, visibles, deplies, { dessines, generations });
    this.pli = { temps: immediat || this.calme ? DUREE.pli : 0 };
    this.glisser(0);
    this.allumes = this.trouverAllumes();
    this.tracerTrajet(false);
    this.reveiller();
  }

  /** D'où part chaque case : de sa place d'avant ou, si elle vient d'apparaître, du proche qui l'amène. */
  departs(plan, anciennes) {
    const { P } = this.famille;
    return place => {
      const avant = anciennes.get(place.id);
      if (avant) return { x: avant.x, y: avant.y, presence: avant.presence, eclat: avant.eclat };
      let proche = P.get(P.get(place.id)?.support);
      while (proche && !anciennes.has(proche.id)) proche = P.get(proche.support);
      const appui = proche && plan.cases.has(proche.id) ? anciennes.get(proche.id) : place;
      return { x: appui.x, y: appui.y, presence: 0, eclat: 1 };
    };
  }

  accueillir(place, depuis) {
    return { ...place, ...depuis, contenu: this.contenus.get(place.id), depuis, vers: place };
  }

  /** « 1839 – 1852 » : les naissances connues d'une génération d'ancêtres. */
  anneesDuRang(ids) {
    const annees = ids
      .map(id => this.famille.P.get(id))
      .filter(p => p && p.gen !== null)
      .map(p => p.naissance?.date?.annee)
      .filter(Boolean);
    if (!annees.length) return '';
    const [debut, fin] = [Math.min(...annees), Math.max(...annees)];
    return debut === fin ? `${debut}` : `${debut} – ${fin}`;
  }

  // --- Le trajet jusqu'à la personne choisie

  tracerTrajet(nouveau) {
    const { selection, chemin } = this.filtre;
    this.surLeTrajet = new Set();
    if (!selection || chemin !== 'racine' || !this.cases.has(selection)) {
      this.trajet = null;
      return;
    }
    const chaine = chaineVers(this.famille, selection).reverse();
    if (chaine[0] !== this.famille.racine) this.trajet = null;
    else {
      this.surLeTrajet = new Set(chaine.map(p => p.id));
      const depart = nouveau && !this.calme ? 0 : (this.trajet?.temps ?? Infinity);
      this.trajet = { chaine, temps: depart, duree: DUREE.trajet + DUREE.trajetParPas * chaine.length };
    }
    if (nouveau) this.onde = this.calme ? DUREE.onde : 0;
  }

  pointsDuTrajet() {
    const { chaine } = this.trajet;
    const points = [];
    for (let i = 1; i < chaine.length; i++) points.push(...this.pasEntre(chaine[i - 1], chaine[i]));
    return points;
  }

  /** Le morceau de trait entre deux proches, dans le sens de la marche. */
  pasEntre(a, b) {
    const [de, vers] = [this.cases.get(a.id), this.cases.get(b.id)];
    const direct = [
      [de.x, de.y],
      [vers.x, vers.y],
    ];
    if (b.lien === 'conjoint') return direct;
    const [enfant, parent] = b.lien === 'parent' ? [a, b] : [b, a];
    const foyer = foyersDe(enfant)
      .map(cle => this.foyerDe.get(cle))
      .find(f => f?.enfants.includes(enfant.id) && f.parents.includes(parent.id));
    if (!foyer) return direct;
    const points = cheminEnfantParent(this.cases.get(enfant.id), foyer, this.cases.get(parent.id));
    return b.lien === 'parent' ? points : points.reverse();
  }

  // --- Ce que l'on regarde

  dimensionner() {
    const [l, h] = [this.toile.clientWidth || innerWidth, this.toile.clientHeight || innerHeight];
    const finesse = Math.min(devicePixelRatio || 1, 3, Math.sqrt(POINTS_MAX / (l * h)));
    Object.assign(this.vue, { l, h, finesse });
    this.toile.width = Math.round(l * finesse);
    this.toile.height = Math.round(h * finesse);
    this.reveiller();
  }

  /** La vue qui fait tenir ces personnes dans la place libre. */
  cadrer(ids, { mini = 0, maxi = ZOOM.confort, dessus = 0 } = {}) {
    const places = ids.map(id => this.cases.get(id)?.vers).filter(Boolean);
    if (!places.length) return { ...this.vue };
    const demi = CASE.hauteur / 2;
    return this.cadrerBornes(
      {
        gauche: Math.min(...places.map(p => p.x - p.largeur / 2)),
        droite: Math.max(...places.map(p => p.x + p.largeur / 2)),
        haut: Math.min(...places.map(p => p.y - demi)) - dessus,
        bas: Math.max(...places.map(p => p.y + demi)),
      },
      { mini, maxi },
    );
  }

  cadrerBornes({ gauche, droite, haut, bas }, { mini = 0, maxi = ZOOM.confort } = {}) {
    const place = this.placeLibre();
    const largeur = place.droite - place.gauche - 2 * MARGE;
    const hauteur = place.bas - place.haut - 2 * MARGE;
    const z = borne(Math.min(largeur / (droite - gauche), hauteur / (bas - haut)), mini, maxi);
    return this.centrer((gauche + droite) / 2, (haut + bas) / 2, z);
  }

  /** La vue où ce point de l'arbre est au milieu de la place libre. */
  centrer(x, y, z) {
    const { gauche, droite, haut, bas } = this.placeLibre();
    const { l, h } = this.vue;
    return { x: x - ((gauche + droite) / 2 - l / 2) / z, y: y - ((haut + bas) / 2 - h / 2) / z, z };
  }

  /** Tout ce qui est déplié, avec la place des grands noms au-dessus. */
  vueEnsemble() {
    return this.cadrerBornes({ ...this.bornes, haut: this.bornes.haut - CASE.hauteur });
  }

  /** À l'ouverture : la racine en bas, ses parents et grands-parents en entier, et la suite au-dessus. */
  vueOuverture() {
    if (foyersAuDepart(this.famille).size) return this.vueDesDescendants();
    const place = this.placeLibre();
    const proches = [...this.cases.values()].filter(
      ({ id, vers }) => vers.rang <= RANGS_A_L_OUVERTURE && this.contenus.get(id).p?.gen !== null,
    );
    const { x, z } = this.cadrer(
      proches.map(p => p.id),
      { mini: ZOOM.foyer },
    );
    const racine = this.cases.get(this.famille.racine.id).vers;
    const bas = Math.max(...proches.map(p => p.vers.y), racine.y) + CASE.hauteur / 2;
    return { x, y: bas - (place.bas - MARGE - this.vue.h / 2) / z, z };
  }

  /** Un arbre qui descend : tout s'il reste lisible, sinon la racine, ses conjoints et leurs enfants. */
  vueDesDescendants() {
    const entiere = this.vueEnsemble();
    if (entiere.z >= ZOOM.foyer) return entiere;
    const { id, unions, enfants } = this.famille.racine;
    return this.cadrer([id, ...unions.map(union => union.conjoint), ...enfants], { mini: ZOOM.foyer });
  }

  /** La lignée, le nom ou le siècle éclairé ; tout l'arbre si rien ne l'est. */
  vueDuChoix() {
    const { selection } = this.filtre;
    const ids = [...(this.allumes ?? [])].filter(id => this.cases.has(id));
    if (selection || !ids.length) return this.vueEnsemble();
    return this.cadrer(ids, { dessus: CASE.hauteur }); // la place du grand nom
  }

  vueSur(id) {
    const place = this.cases.get(id)?.vers;
    if (!place) return { ...this.vue };
    return this.centrer(place.x, place.y, borne(this.vue.z, ZOOM.lisible, 1.3));
  }

  volerVers({ x, y, z }, duree = DUREE.vol) {
    this.elan = null;
    if (this.calme || !duree) {
      Object.assign(this.vue, { x, y, z });
      this.vol = null;
    } else {
      const { x: x0, y: y0, z: z0, l } = this.vue;
      const chemin = (Math.hypot(x - x0, y - y0) * Math.min(z, z0)) / l; // en largeurs d'écran
      const recul = Math.min(0.55, Math.max(0, chemin - 0.8) * 0.18); // un long trajet prend de la hauteur
      this.vol = { depart: { x: x0, y: y0, z: z0 }, arrivee: { x, y, z }, temps: 0, duree, recul };
    }
    this.reveiller();
  }

  viser(id) {
    this.volerVers(this.vueSur(id));
  }

  voirEnsemble(duree) {
    this.volerVers(this.vueDuChoix(), duree);
  }

  // --- Les gestes

  /** Glisse de « dx, dy » pixels. */
  deplacer(dx, dy) {
    this.vol = null;
    this.vue.x -= dx / this.vue.z;
    this.vue.y -= dy / this.vue.z;
    this.retenir();
    this.reveiller();
  }

  /** Multiplie le zoom sans que le point de l'écran « px, py » ne bouge. */
  zoomer(facteur, px, py) {
    const { vue } = this;
    this.vol = null;
    const z = borne(vue.z * facteur, this.zoomMinimal(), ZOOM.maxi);
    const [ex, ey] = [px - vue.l / 2, py - vue.h / 2];
    vue.x += ex / vue.z - ex / z;
    vue.y += ey / vue.z - ey / z;
    vue.z = z;
    this.retenir();
    this.reveiller();
  }

  zoomMinimal() {
    return Math.min(ZOOM.foyer, this.vueEnsemble().z * 0.75);
  }

  /** L'arbre ne sort jamais tout entier de l'écran. */
  retenir() {
    const { gauche, droite, haut, bas } = this.bornes;
    this.vue.x = borne(this.vue.x, gauche, droite);
    this.vue.y = borne(this.vue.y, haut, bas);
  }

  /** Laisse filer l'arbre après un geste vif, en pixels par seconde. */
  lancer(vx, vy) {
    if (this.calme) return;
    this.elan = { vx, vy };
    this.reveiller();
  }

  arreter() {
    this.vol = null;
    this.elan = null;
  }

  /** Ce qui est sous ce point : { pastille }, { attente }, { id } ou null. « portee » élargit la visée, en px. */
  trouver(px, py, portee = 0) {
    const { x, y, z, l, h } = this.vue;
    const [ax, ay] = [(px - l / 2) / z + x, (py - h / 2) / z + y];
    const marge = portee / z;
    if (z >= PASTILLES_VISIBLES) {
      const rayon = rayonPastille(z) + marge * 0.6;
      const pastille = this.pastilles.find(candidate => {
        const centre = centrePastille(candidate, this);
        return centre && Math.hypot(centre.x - ax, centre.y - ay) < rayon;
      });
      if (pastille) return { pastille: pastille.foyer };
    }
    let proche = null;
    let meilleur = marge + 0.01;
    for (const place of this.cases.values()) {
      const dehors = Math.hypot(
        Math.max(0, Math.abs(place.x - ax) - place.largeur / 2),
        Math.max(0, Math.abs(place.y - ay) - CASE.hauteur / 2),
      );
      if (dehors < meilleur) [proche, meilleur] = [place, dehors];
    }
    if (!proche) return null;
    const { attente } = proche.contenu;
    return attente ? { attente: attente.attente } : { id: proche.id };
  }

  survoler(id, pastille = null) {
    if (this.survol === id && this.pastilleSurvolee === pastille) return;
    this.survol = id;
    this.pastilleSurvolee = pastille;
    this.reveiller();
  }

  // --- Les images : une seule si rien ne bouge, sinon autant que l'écran en montre

  montrer() {
    this.visible = true;
    this.dimensionner();
    if (this.dejaVu) return;
    this.dejaVu = true;
    Object.assign(this.vue, this.vueOuverture());
    if (!this.calme && !this.filtre.selection) this.pousse = 0;
  }

  cacher() {
    this.visible = false;
    this.arreter();
  }

  reveiller() {
    if (!this.visible || this.prochaine) return;
    this.horloge = performance.now();
    this.prochaine = requestAnimationFrame(() => this.image());
  }

  image() {
    this.prochaine = 0;
    if (!this.visible) return;
    const maintenant = performance.now();
    const dt = Math.min(PAS_MAX, Math.max(0.001, (maintenant - this.horloge) / 1000));
    const bouge = this.avancer(dt);
    this.vue.place = this.placeLibre();
    peindre(this.crayon, this.vue, this.etat());
    if (!bouge) return;
    this.horloge = maintenant;
    this.prochaine = requestAnimationFrame(() => this.image());
  }

  etat() {
    const { cases, foyers, foyerDe, pastilles, rangs, lointains, surLeTrajet, survol, pastilleSurvolee } =
      this;
    const { trajet } = this;
    const avance = trajet ? doux(trajet.temps / trajet.duree) : 0;
    return {
      cases,
      foyers,
      foyerDe,
      pastilles,
      rangs,
      lointains,
      surLeTrajet,
      survol,
      pastilleSurvolee,
      grandsNoms: this.grandsNoms,
      selection: this.filtre.selection,
      trajet: trajet && { points: this.pointsDuTrajet(), avance },
      battement: Math.min(1, (this.onde ?? DUREE.onde) / DUREE.onde),
      ouverture: 1,
      eclairer: place => place?.eclat ?? 1,
    };
  }

  /** Fait avancer tout ce qui bouge de « dt » secondes. Rend faux quand tout est posé. */
  avancer(dt) {
    let bouge = this.glisser(dt);
    if (this.vol) bouge = this.avancerVol(dt) || bouge;
    if (this.elan) bouge = this.avancerElan(dt) || bouge;
    if (this.trajet && this.trajet.temps < this.trajet.duree) {
      this.trajet.temps += dt;
      bouge = true;
    }
    if (this.onde < DUREE.onde) {
      this.onde += dt;
      bouge = true;
    }
    for (const place of this.cases.values()) {
      const but = !this.allumes || this.allumes.has(place.id) ? 1 : 0;
      const reste = but - place.eclat;
      if (!reste) continue;
      place.eclat =
        Math.abs(reste) < 0.01 || this.calme ? but : place.eclat + reste * Math.min(1, dt * VITESSE_ECLAT);
      bouge = true;
    }
    return bouge;
  }

  /** Les cases rejoignent leur place ; à la première visite, elles apparaissent génération après génération. */
  glisser(dt) {
    const enPousse = this.pousse !== undefined;
    if (enPousse) this.pousse += dt;
    const fini = this.pli.temps >= DUREE.pli;
    if (fini && dt && !enPousse) return false;
    this.pli.temps += dt;
    const t = fini ? 1 : lancer(this.pli.temps / DUREE.pli);
    const { rang: sommet = 1 } = this.rangs[0] ?? {};
    const presenceDe = (rang, avant) => {
      if (!enPousse) return melanger(avant, 1, t);
      const depart = (Math.max(0, rang) / Math.max(1, sommet)) * (DUREE.pousse - 0.45);
      return lancer((this.pousse - depart) / 0.45);
    };
    for (const place of this.cases.values()) {
      const { vers, depuis } = place;
      place.x = melanger(depuis.x, vers.x, t);
      place.y = melanger(depuis.y, vers.y, t);
      place.presence = presenceDe(vers.rang, depuis.presence);
    }
    for (const foyer of this.foyers) {
      foyer.x = melanger(foyer.depuis.x, foyer.vers, t);
      foyer.presence = presenceDe(foyer.rang, foyer.depuis.presence);
    }
    if (enPousse && this.pousse >= DUREE.pousse) this.pousse = undefined;
    return true;
  }

  avancerVol(dt) {
    const { vol, vue } = this;
    vol.temps += dt;
    const t = doux(vol.temps / vol.duree);
    const { depart, arrivee, recul } = vol;
    vue.z = Math.exp(melanger(Math.log(depart.z), Math.log(arrivee.z), t) - recul * Math.sin(Math.PI * t));
    vue.x = melanger(depart.x, arrivee.x, t);
    vue.y = melanger(depart.y, arrivee.y, t);
    if (vol.temps >= vol.duree) this.vol = null;
    return true;
  }

  avancerElan(dt) {
    const { elan } = this;
    this.vue.x -= (elan.vx * dt) / this.vue.z;
    this.vue.y -= (elan.vy * dt) / this.vue.z;
    this.retenir();
    const reste = Math.exp(-FROTTEMENT * dt);
    elan.vx *= reste;
    elan.vy *= reste;
    if (Math.hypot(elan.vx, elan.vy) < 12) this.elan = null;
    return true;
  }
}

const estDivorce = foyer => Boolean(foyer?.evenements.some(e => e.type === 'divorce'));
const anneeDuMariage = foyer =>
  foyer?.evenements.find(e => e.type === 'mariage' && e.date?.annee)?.date.annee ?? null;
