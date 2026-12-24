// L'histoire racontée sur la carte : les trajets de la famille, où en est chacun à une année donnée, et ce que
// la vue doit contenir. Tout dépend de l'année seule : on peut donc avancer, reculer, s'arrêter n'importe où.
import { borne } from './scene.js';
import { contenir, contient } from './carte-niveaux.js';

// --- Réglages
export const DUREE_TRAJET = 12; // années que met un trait à se tracer : il touche son but l'année exacte
const FRAICHEUR = 30; // années pendant lesquelles un trait reste vif après l'arrivée
const RAYON_MINI = 4000; // m, du premier cercle regardé : on y voit un trajet d'un village à l'autre
const AIR = 1.5; // place laissée autour des lieux, pour les noms et pour le bord de la carte
const PREPARATION = 70; // années d'avance avec lesquelles la vue s'élargit vers le lieu suivant
const VISIBLE = 0.15; // part du rayon ; un trajet plus court se verrait à peine et n'élargit pas la vue
const SOUPLESSE = 3; // par seconde : plus grand = la vue suit de plus près

// --- Trajets

/**
 * Tous les déplacements connus : d'un lieu au suivant dans une vie, et du lieu de naissance d'un parent à celui
 * de son enfant. nom : famille de la personne qui s'est déplacée.
 */
export function listerTrajets(parPersonne, personnes) {
  const trajets = [];
  const naissanceDe = id => parPersonne.get(id)?.find(x => x.type === 'naissance');
  const noter = (avant, apres, qui, sorte, nom) => {
    if (avant.ou.cle !== apres.ou.cle || avant.ou.sous !== apres.ou.sous)
      trajets.push({ avant, apres, annee: apres.annee, qui, sorte, nom });
  };
  for (const [id, etapes] of parPersonne) {
    const { pere, mere, nom } = personnes.get(id);
    for (let i = 1; i < etapes.length; i++) noter(etapes[i - 1], etapes[i], id, 'vie', nom);
    const naissance = naissanceDe(id);
    if (!naissance) continue;
    for (const parent of [pere, mere]) {
      const origine = naissanceDe(parent);
      if (origine) noter(origine, naissance, id, 'filiation', personnes.get(parent).nom);
    }
  }
  return trajets.sort((a, b) => a.annee - b.annee);
}

/** Familles qui ont des trajets, pour la légende : { nom, couleur }. Celles sans couleur à elles vont ensemble. */
export function famillesEnRoute({ trajets, nommees, couleurDe }) {
  const nomsDesTrajets = new Set(trajets.map(({ nom }) => (nommees.includes(nom) ? nom : '')));
  const presentes = [...nommees, ''].filter(nom => nomsDesTrajets.has(nom));
  return presentes.map(nom => ({ nom, couleur: couleurDe(nom) }));
}

/**
 * Où en est un trait à une année donnée ; ses trajets sont dans l'ordre. annee : null si tout est arrivé.
 * trace : part dessinée ; tete : place du voyageur, ou 0 s'il n'y en a pas ; vif : 1 = tout frais, 0 = ancien.
 */
export function avancerTrajet(trajets, annee) {
  if (annee === null) return { trace: trajets.length ? 1 : 0, tete: 0, vif: 0 };
  const partis = trajets.filter(x => annee > x.annee - DUREE_TRAJET);
  if (!partis.length) return { trace: 0, tete: 0, vif: 0 };
  const avance = arrivee => borne((annee - arrivee) / DUREE_TRAJET + 1, 0, 1);
  const { annee: dernier } = partis.at(-1);
  const tete = avance(dernier);
  return {
    trace: avance(partis[0].annee),
    tete: tete < 1 ? tete : 0,
    vif: borne(1 - (annee - dernier) / FRAICHEUR, 0, 1),
  };
}

// --- La vue

/** Ouvre l'histoire à une année. Après une pause, la vue n'est reprise que si l'on a bougé la carte. */
export async function ouvrirRecit(carte, annee) {
  if (carte.recit?.posee && carte.recit.posee === carte.monde.fenetre) return;
  carte.recit = new Recit(carte);
  await carte.recit.ouvrir(annee);
}

export function fermerRecit(carte) {
  if (!carte.recit) return;
  carte.recit = null;
  carte.monde.enChemin = false;
  carte.isoler(null);
  carte.suivreLeMonde();
}

/**
 * Ce que la carte montre au fil des années : des cercles emboîtés, chacun contenant le précédent et un lieu de
 * plus. La vue ne fait donc que s'élargir, lentement, sans jamais revenir en arrière ni perdre un trajet.
 */
class Recit {
  constructor(carte) {
    this.carte = carte;
    this.posee = null; // dernière fenêtre posée ici ; une autre : quelqu'un a bougé la carte
    this.annee = null; // de l'image précédente
    this.rayon = 0; // du cercle que l'on montre, en logarithme
    this.elan = 0;
  }

  /** Descend vers les lieux d'une année, puis la vue suit la frise : voir suivre. */
  async ouvrir(annee) {
    const { carte } = this;
    const { monde, socle, annees } = carte;
    await monde.ouvrir();
    const { europe } = monde;
    this.cercles = emboiter(etapesDe(carte), europe);
    this.debut = annees[0];
    this.rayons = []; // logarithme du rayon à chaque année, adouci
    for (let an = annees[0]; an <= annees[1]; an++) this.rayons.push(this.preparer(an));
    // en mouvement réduit, une seule vue, qui contient toute l'histoire
    this.rayon = this.rayonVoulu(socle.calme ? annees[1] : annee);
    const cadre = contenir(this.cadre(), europe);
    // si l'on part d'un berceau, sa carte fine se charge pendant la descente
    const fin = monde.niveaux
      .contenant([cadre])
      .find(({ niveau, demi }) => niveau === 'berceau' && cadre.demi < 2 * demi);
    await carte.voyager({ ...cadre, niveau: fin ?? europe, zone: 'histoire' }, []);
    const { fenetre } = monde;
    const arrive = Math.abs(Math.log(fenetre.demi / cadre.demi)) < 0.01; // sinon, un geste a repris la main
    if (arrive && !socle.calme) this.posee = fenetre;
  }

  /** Élargit la vue au fil des années. Un geste sur la carte la rend libre jusqu'à la lecture suivante. */
  suivre(annee, dt) {
    const { monde, cadre: vu } = this.carte;
    const libre = monde.fenetre !== this.posee;
    // un relief plus fin se verrait un instant et ferait hésiter l'image : on attend une pause pour le charger
    monde.enChemin = !libre && annee !== this.annee;
    this.annee = annee;
    if (libre) return;
    this.rapprocher(this.rayonVoulu(annee), dt);
    const voulue = contenir(this.cadre(), monde.europe);
    if (Math.abs(Math.log(voulue.demi / monde.fenetre.demi)) < 1e-4) return;
    Object.assign(vu, voulue);
    this.posee = voulue;
    monde.fenetre = voulue;
    monde.placer();
  }

  /** Comme au bout d'un ressort : ni à-coup, ni rebond, même si l'on tire la frise d'un bout à l'autre. */
  rapprocher(voulu, dt) {
    const ecart = this.rayon - voulu;
    const pousse = this.elan + SOUPLESSE * ecart;
    const reste = Math.exp(-SOUPLESSE * dt);
    this.rayon = voulu + (ecart + pousse * dt) * reste;
    this.elan = (this.elan - SOUPLESSE * pousse * dt) * reste;
  }

  rayonVoulu(annee) {
    const rang = borne(annee - this.debut, 0, this.rayons.length - 1);
    const avant = this.rayons[Math.floor(rang)];
    const apres = this.rayons[Math.ceil(rang)];
    return avant + (apres - avant) * (rang % 1);
  }

  /** Moyenne des rayons des années qui viennent, les plus proches et les plus lointaines comptant moins. */
  preparer(annee) {
    let [total, poids] = [0, 0];
    for (let pas = 1; pas < PREPARATION; pas++) {
      const cercle = this.cercles.findLast(c => c.annee <= annee + pas) ?? this.cercles[0];
      const p = 1 - Math.cos((2 * Math.PI * pas) / PREPARATION);
      total += p * Math.log(cercle.rayon);
      poids += p;
    }
    return total / poids;
  }

  /** Entre deux cercles emboîtés, le centre glisse au même pas que le rayon : rien ne sort de la vue. */
  cadre() {
    const { cercles } = this;
    const rayon = borne(Math.exp(this.rayon), cercles[0].rayon, cercles.at(-1).rayon);
    const rang = cercles.findIndex(cercle => cercle.rayon >= rayon);
    const [avant, apres] = [cercles[Math.max(0, rang - 1)], cercles[rang]];
    const part = rang ? (rayon - avant.rayon) / (apres.rayon - avant.rayon) : 0;
    return {
      x: avant.x + (apres.x - avant.x) * part,
      y: avant.y + (apres.y - avant.y) * part,
      demi: AIR * rayon,
    };
  }
}

/** Où l'histoire commence, puis les deux bouts de chaque trajet, à l'année où il se met en route. */
function etapesDe({ evenements, trajets, monde }) {
  const connus = evenements.filter(x => !x.estime).slice(0, 1);
  const surs = trajets.filter(({ avant, apres }) => !avant.estime && !apres.estime);
  const etapes = [
    ...connus.map(({ annee, ou }) => ({ annee, ou, longueur: 0 })),
    ...surs.flatMap(({ avant, apres, annee }) => {
      const longueur = Math.hypot(apres.ou.x - avant.ou.x, apres.ou.y - avant.ou.y);
      return [avant.ou, apres.ou].map(ou => ({ annee: annee - DUREE_TRAJET, ou, longueur }));
    }),
  ];
  return etapes.filter(({ ou }) => contient(monde.europe, ou));
}

/**
 * Plus petit cercle contenant le précédent et le lieu suivant, chaque fois qu'un lieu en sort. Un trajet trop
 * court pour se voir dans la vue élargie attend la fin : d'ici là, un plus long l'y a presque toujours amené.
 */
function emboiter(etapes, europe) {
  if (!etapes.length) return [{ annee: 0, x: europe.cx, y: europe.cy, rayon: europe.demi / AIR }];
  const [{ annee: debut, ou: berceau }] = etapes;
  const cercles = [{ annee: debut, x: berceau.x, y: berceau.y, rayon: RAYON_MINI }];
  const remis = etapes.filter(etape => !agrandir(cercles, etape, VISIBLE));
  for (const etape of remis) agrandir(cercles, { ...etape, annee: etapes.at(-1).annee }, 0);
  return cercles;
}

/** Ajoute un cercle si le lieu sort du dernier. Rend faux si le trajet est trop court pour cela. */
function agrandir(cercles, { annee, ou, longueur }, visible) {
  const { x, y, rayon } = cercles.at(-1);
  const distance = Math.hypot(ou.x - x, ou.y - y);
  if (distance <= rayon) return true;
  const agrandi = (distance + rayon) / 2;
  if (longueur < visible * agrandi) return false;
  const part = (agrandi - rayon) / distance;
  cercles.push({ annee, x: x + (ou.x - x) * part, y: y + (ou.y - y) * part, rayon: agrandi });
  return true;
}
