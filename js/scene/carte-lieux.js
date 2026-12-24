// Les lieux de la famille sur la carte : regroupement des événements, braises et leur lueur sur le relief,
// arcs des migrations, noms des villes et des pays pour s'orienter.
import * as THREE from 'three';
import { cle } from '../genealogie/lieux.js';
import { Etats, alea } from './scene.js';
import { maillageLibre, poserAttribut, poserAttributParExemplaire } from './chene-commun.js';
import { CERCLE, DEVANT, SUR_TABLE } from './carte-table.js';

// --- Réglages
export const ANNEAU = 7.35; // rayon où se posent les lieux trop lointains pour la carte
const COTE_FOYERS = 512; // côté de l'image des lueurs, en pixels
// Arcs : finesse ; en pixels de la page, épaisseur du trait, surplus quand il est tout frais, lisière sombre qui
// le détache du relief, longueur de la flèche ; distance entre deux étincelles sur la table
const ARC = { etapes: 40, epaisseur: 1.8, frais: 1.6, lisiere: 1.1, fleche: 9, entreEtincelles: 7 };
const PLACE_FLECHE = 0.56; // un peu après le milieu du trajet

// --- Programmes de la carte graphique
// Chaque lieu et chaque arc a une case dans une texture d'états (classe Etats de scene.js) :
// x = présence, y = éclat (1 = normal, plus = mis en valeur), puis, pour un lieu, z = survol, w = battement qui
// s'éteint ; pour un arc, z = place du voyageur (0 = personne en route), w = fraîcheur du trajet.
const LIRE_LIEU = `
  ${SUR_TABLE}
  uniform float uLointains; // visibilite des lieux poses sur l'anneau
  // place : est, nord, altitude (m) ; pour un lieu lointain (w = 1), sa position sur la table
  vec3 lireLieu(vec4 place, out float visible) {
    if (place.w > .5) {
      visible = uLointains;
      return vec3(place.x, SOL, place.y);
    }
    vec3 p = surTable(place.xy, place.z);
    visible = 1. - smoothstep(CERCLE - .40, CERCLE - .20, length(p.xz));
    return p;
  }
`;

const LIEU_SOMMETS = `
  ${LIRE_LIEU}
  attribute vec4 aPlace;
  attribute vec2 aLieu; // numero du lieu, force de sa lueur
  uniform sampler2D uLieux;
  uniform float uTemps;
  varying vec2 vCoin;
  varying vec4 vEtat;
  varying float vForce;
  float eclatDe(vec4 etat) {
    return etat.y < 1. ? etat.y * etat.y : 1. + (etat.y - 1.) * .8;
  }
  void main() {
    float visible;
    vec3 p = lireLieu(aPlace, visible);
    vEtat = texelFetch(uLieux, ivec2(int(aLieu.x + .5), 0), 0);
    vEtat.x *= visible;
    vCoin = position.xy;
    #ifdef LUEUR
      // vue de dessus, dans une image qui couvre le disque
      float rayon = (.24 + .13 * aLieu.y) * (1. + .5 * vEtat.w + .15 * vEtat.z) / CERCLE;
      vForce = vEtat.x * eclatDe(vEtat) * (.34 + .14 * aLieu.y) * (1. + 1.4 * vEtat.w);
      gl_Position = vec4(p.xz / CERCLE + position.xy * rayon, 0., 1.);
    #else
      float souffle = .92 + .08 * sin(uTemps * 1.7 + aLieu.x * 2.4) * sin(uTemps * .9 + aLieu.x);
      float rayon = (.15 + .045 * aLieu.y) * (1. + .5 * vEtat.z + 1.5 * vEtat.w) * min(1., vEtat.x * 1.5);
      vForce = vEtat.x * eclatDe(vEtat) * souffle;
      vec4 vue = viewMatrix * vec4(p + vec3(0., .018, 0.), 1.);
      vue.xy += position.xy * rayon;
      vue.z += .05;
      gl_Position = projectionMatrix * vue;
    #endif
  }
`;

const LUEUR_COULEUR = `
  varying vec2 vCoin;
  varying float vForce;
  void main() {
    float d = dot(vCoin, vCoin);
    float tache = max(0., 1. - d);
    tache = .30 * tache * tache + .70 * exp(-d * 9.) * tache;
    gl_FragColor = vec4(vec3(1., .50, .17) * tache * vForce, 1.);
  }
`;

const BRAISE_COULEUR = `
  varying vec2 vCoin;
  varying vec4 vEtat;
  varying float vForce;
  void main() {
    float d = length(vCoin);
    float coeur = exp(-d * d * 60.);
    float halo = pow(max(0., 1. - d), 3.);
    float ecart = (d - (1. - vEtat.w)) * 9.; // distance a l'onde qui s'ecarte du lieu quand il bat
    float onde = vEtat.w * exp(-ecart * ecart) * .8;
    vec3 couleur = vec3(1., .84, .58) * coeur * 2.6 + vec3(1., .50, .16) * (halo * .55 + onde);
    gl_FragColor = vec4(couleur * vForce * step(d, 1.), 1.);
  }
`;

// Un arc est un ruban d'épaisseur constante à l'écran, avec une flèche vers l'arrivée.
// position.x : avancement, position.y : -1 ou 1, position.z : 0 pour le ruban, 1 et 2 pour la flèche.
const ARC_SOMMETS = `
  ${LIRE_LIEU}
  ${DEVANT}
  attribute vec4 aDepart;
  attribute vec4 aArrivee;
  attribute vec3 aArc; // numero, courbure de cote, epaisseur
  attribute vec3 aCouleur;
  uniform sampler2D uArcs;
  uniform vec3 uEcran;
  varying float vDemi; // demi-epaisseur du trait, en pixels ; 0 pour la fleche
  varying float vNumero;
  varying float vTrajet;
  varying float vCourse; // comme vTrajet, mais compte plusieurs etincelles sur un arc tres long
  varying float vTravers;
  varying float vVisible;
  varying vec3 vCouleur;
  varying vec4 vEtat;
  varying vec2 vTable;
  vec3 surLArc(vec3 a, vec3 b, float t) {
    float distance = length(b.xz - a.xz);
    float arche = 4. * t * (1. - t); // 0 aux deux bouts, 1 au milieu
    vec3 p = mix(a, b, t);
    p.xz += vec2(b.z - a.z, a.x - b.x) * aArc.y * arche;
    // vers un lieu hors du disque, l'arc redescend pour passer sous l'anneau et non dans le ciel
    float bord = smoothstep(CERCLE * .4, CERCLE * .95, length(p.xz)) * step(aDepart.w + aArrivee.w, .5);
    p.y += .012 + (.06 + min(1.5, .24 * distance)) * arche * (1. - bord);
    return p;
  }
  /** Part du trajet qui passe au-dessus du disque : lui seul est dessine, avec toute sa finesse. */
  vec2 surLeDisque(vec2 a, vec2 b) {
    vec2 trajet = b - a;
    float carre = max(dot(trajet, trajet), 1e-6);
    float milieu = -dot(a, trajet) / carre;
    float ecart = dot(a, a) - carre * milieu * milieu; // carre de la distance au centre
    float demi = sqrt(max(CERCLE * CERCLE * 1.3 - ecart, 0.) / carre);
    return clamp(vec2(milieu - demi, milieu + demi), 0., 1.);
  }
  void main() {
    float departVisible;
    float arriveeVisible;
    vec3 a = lireLieu(aDepart, departVisible);
    vec3 b = lireLieu(aArrivee, arriveeVisible);
    vEtat = texelFetch(uArcs, ivec2(int(aArc.x + .5), 0), 0);
    vNumero = aArc.x;
    vCouleur = aCouleur;
    bool lointain = aDepart.w + aArrivee.w > .5;
    vec2 part = lointain ? vec2(0., 1.) : surLeDisque(a.xz, b.xz);
    float t = mix(part.x, part.y, position.x);
    float fleche = ${ARC.fleche.toFixed(1)} * uEcran.z * (1. + .35 * vEtat.w);
    if (position.z > .5) {
      // la fleche garde sa taille a l'ecran ; sur un trait trop court, elle s'efface
      vec4 debut = projectionMatrix * viewMatrix * vec4(surLArc(a, b, t), 1.);
      vec4 suite = projectionMatrix * viewMatrix * vec4(surLArc(a, b, t + .02), 1.);
      float pixels = length((suite.xy / suite.w - debut.xy / debut.w) * uEcran.xy * .5) / .02;
      if (fleche > .3 * pixels || debut.w < .1) {
        gl_Position = vec4(2., 2., 2., 1.);
        return;
      }
      if (position.z > 1.5) t += fleche / pixels;
    }
    vTrajet = t;
    vCourse = t * max(1., length(b.xz - a.xz) / ${ARC.entreEtincelles.toFixed(1)});
    vec3 p = surLArc(a, b, t);
    vTable = lointain ? vec2(0.) : p.xz;
    // sans aucun bout sous les yeux, un arc ne raconte rien
    vVisible = lointain ? departVisible * arriveeVisible : max(departVisible, arriveeVisible);
    vec4 ici = projectionMatrix * viewMatrix * vec4(p, 1.);
    vec4 plusLoin = projectionMatrix * viewMatrix * vec4(surLArc(a, b, t + .01 * (part.y - part.x)), 1.);
    if (vEtat.x < .002 || vVisible < .002 || ici.w < .1) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    vec2 sens = (plusLoin.xy / plusLoin.w - ici.xy / ici.w) * uEcran.xy;
    sens /= max(length(sens), 1e-4);
    float trait = ${ARC.epaisseur.toFixed(1)} + aArc.z + ${ARC.frais.toFixed(1)} * vEtat.w;
    vDemi = max(trait * (.55 + .45 * min(vEtat.y, 1.6)) * uEcran.z, 1.) * .5;
    vTravers = position.y * (vDemi + ${ARC.lisiere.toFixed(1)} * uEcran.z);
    if (position.z > .5) {
      vTravers = position.y * fleche * .46;
      vDemi = 0.;
    }
    ici.xy += vec2(-sens.y, sens.x) * vTravers * 2. / uEcran.xy * ici.w;
    ici.z = devant(ici, .15 + .01 * step(.5, position.z));
    gl_Position = ici;
  }
`;

const ARC_COULEUR = `
  uniform float uTemps;
  uniform vec3 uEcran;
  const float CERCLE = ${CERCLE.toFixed(3)};
  varying float vDemi;
  varying float vNumero;
  varying float vTrajet;
  varying float vCourse; // comme vTrajet, mais compte plusieurs etincelles sur un arc tres long
  varying float vTravers;
  varying float vVisible;
  varying vec3 vCouleur;
  varying vec4 vEtat;
  varying vec2 vTable;
  void main() {
    if (vTrajet > vEtat.x) discard; // l'arc se dessine du depart vers l'arrivee
    // une etincelle parcourt chaque arc, decalee d'un arc a l'autre
    float phase = fract(vCourse - uTemps * .13 + fract(vNumero * .618));
    float etincelle = smoothstep(.84, 1., phase) * smoothstep(0., .04, 1. - phase);
    // le voyageur : une tete claire, et sa trainee derriere elle
    float retard = vEtat.z - vTrajet;
    float tete = vEtat.z > 0. ? smoothstep(-.015, 0., retard) * (1. - smoothstep(0., .07, retard)) : 0.;
    float bord = vDemi - abs(vTravers);
    float coeur = vDemi > 0. ? clamp(bord + .5, 0., 1.) : 1.;
    float lisiere = vDemi > 0. ? clamp(1. + bord / (${ARC.lisiere.toFixed(1)} * uEcran.z), 0., 1.) : 0.;
    float eclat = vEtat.y;
    float enValeur = max(0., eclat - 1.);
    vec3 couleur = vCouleur * (.9 + .18 * vEtat.w + .2 * enValeur);
    couleur = mix(couleur, vec3(1.7, 1.6, 1.4), max(tete, etincelle * .4 * min(eclat, 1.)));
    float opacite = max(coeur, .55 * lisiere) * clamp(.7 * eclat + .3 * vEtat.w, 0., 1.) * vVisible;
    opacite *= 1. - smoothstep(CERCLE * .80, CERCLE * .98, length(vTable)); // il s'efface avant le bord
    gl_FragColor = vec4(couleur * coeur, opacite);
  }
`;

// --- Personnes

/** La personne seule, ou avec toute son ascendance ou sa descendance. */
export function brancheDe(personnes, id, chemin) {
  const trouvees = new Set([id]);
  if (chemin === 'racine') return trouvees;
  const suivants = p => (chemin === 'ascendance' ? [p.pere, p.mere] : p.enfants);
  for (const deja of trouvees) {
    // l'ensemble grandit pendant qu'on le parcourt
    for (const suivant of suivants(personnes.get(deja))) {
      if (suivant) trouvees.add(suivant);
    }
  }
  return trouvees;
}

/** Génération de l'ancêtre auquel une personne est rattachée dans l'arbre. */
export function generationVoisine(personnes, personne) {
  let proche = personne;
  while (proche && proche.gen == null) proche = personnes.get(proche.support);
  return proche ? proche.gen : 0;
}

// --- Regroupement des événements

/** Un lieu par clé, avec tous ses événements. zoneDe donne la zone détaillée qui contient un lieu. */
export function regrouper(evenements, cleDe, nomDe, zoneDe) {
  const lieux = new Map();
  for (const evenement of evenements) {
    const { ou } = evenement;
    const cleLieu = cleDe(ou);
    if (!lieux.has(cleLieu)) {
      lieux.set(cleLieu, {
        cle: cleLieu,
        nom: nomDe(ou),
        ville: ou.ville,
        ou,
        x: ou.x, // mètres, dans la projection de l'Europe
        y: ou.y,
        evenements: [],
        communes: [ou.ville],
        note: ou.approx,
        zone: zoneDe(ou),
      });
    }
    lieux.get(cleLieu).evenements.push(evenement);
  }
  return [...lieux.values()];
}

/** Un berceau, avec le nombre d'événements qui s'y sont passés et ses trois premiers lieux. */
export function compterZone(zone, tousLieux) {
  const lieux = tousLieux.filter(lieu => lieu.zone === zone.id);
  lieux.sort((a, b) => b.evenements.length - a.evenements.length);
  const n = lieux.reduce((total, lieu) => total + lieu.evenements.length, 0);
  const premiers = lieux.slice(0, 3).map(lieu => lieu.ville);
  return { ...zone, n, detail: premiers.join(', ') };
}

/** Événements de chaque personne, dans l'ordre où ils sont donnés. */
export function rangerParPersonne(evenements) {
  const parPersonne = new Map();
  for (const evenement of evenements) {
    for (const id of evenement.qui) {
      if (!parPersonne.has(id)) parPersonne.set(id, []);
      parPersonne.get(id).push(evenement);
    }
  }
  return parPersonne;
}

/**
 * Lieux à montrer à un niveau, du plus riche au plus modeste.
 * europe, niveau : descriptions lues dans index.json ; cleNid : lieu de naissance de la racine.
 */
export function creerLieux(evenements, { niveau, europe, zoneDe, cleNid }) {
  // de près, les arrondissements d'une grande ville sont séparés
  const separes = niveau.niveau === 'berceau';
  const cleDe = ou => (separes && ou.sous ? `${ou.cle}|${ou.sous}` : ou.cle);
  const nomDe = ou => (separes && ou.sous ? `${ou.ville} ${ou.sous.replace(' arr.', '')}` : ou.ville);
  const lieux = regrouper(evenements, cleDe, nomDe, zoneDe);
  lieux.sort((a, b) => b.evenements.length - a.evenements.length);
  for (const lieu of lieux) {
    lieu.nid = lieu.ou.cle === cleNid;
    lieu.loin = Math.hypot(lieu.x - europe.cx, lieu.y - europe.cy) > europe.demi * 0.985;
    if (lieu.loin) lieu.anneau = surAnneau(europe, lieu.ou);
  }
  const gardes = reunirVoisins(lieux, niveau.regroupement ?? 0);
  gardes.forEach((lieu, index) => decrireLieu(lieu, index));
  return gardes;
}

/** Point de l'anneau [x, z] dans la vraie direction d'un lieu lointain, vu du centre de l'Europe. */
function surAnneau(centre, { lon, lat }) {
  const radians = Math.PI / 180;
  const ecart = (lon - centre.lon) * radians;
  const depart = centre.lat * radians;
  const arrivee = lat * radians;
  const cap = Math.atan2(
    Math.sin(ecart) * Math.cos(arrivee),
    Math.cos(depart) * Math.sin(arrivee) - Math.sin(depart) * Math.cos(arrivee) * Math.cos(ecart),
  );
  return [Math.sin(cap) * ANNEAU, -Math.cos(cap) * ANNEAU];
}

/** Réunit les lieux trop proches (distance en mètres) autour du plus riche. Le nid reste seul. */
function reunirVoisins(lieux, distance) {
  const gardes = [];
  const seul = lieu => lieu.nid || lieu.loin;
  for (const lieu of lieux) {
    const hote = seul(lieu)
      ? null
      : gardes.find(
          garde =>
            !seul(garde) &&
            garde.ou.pays === lieu.ou.pays &&
            Math.hypot(lieu.x - garde.x, lieu.y - garde.y) < distance,
        );
    if (hote) {
      hote.evenements.push(...lieu.evenements);
      hote.communes.push(...lieu.communes);
    } else {
      gardes.push(lieu);
    }
  }
  return gardes;
}

/** Ce qui dépend du nombre final d'événements. */
function decrireLieu(lieu, index) {
  const { ou, evenements } = lieu;
  evenements.sort((a, b) => a.tri - b.tri);
  lieu.index = index;
  lieu.force = Math.min(3, Math.log2(1 + evenements.length) * 0.6);
  lieu.libelle = ou.etranger ? `${lieu.nom}, ${ou.pays}` : lieu.nom;
}

/**
 * Un arc par couple de lieux et par famille : deux familles qui font la même route ont chacune leur trait.
 * trajets : voir listerTrajets ; lieuDe : événement → lieu ; familleDe : nom → famille qui a sa couleur, ou ''.
 */
export function relierLieux(trajets, lieuDe, familleDe) {
  const arcs = new Map();
  for (const trajet of trajets) {
    const depart = lieuDe.get(trajet.avant);
    const arrivee = lieuDe.get(trajet.apres);
    if (!depart || !arrivee || depart === arrivee) continue;
    const famille = familleDe(trajet.nom);
    const cleArc = `${depart.cle}>${arrivee.cle}>${famille}`;
    if (!arcs.has(cleArc)) arcs.set(cleArc, { cle: cleArc, depart, arrivee, famille, trajets: [] });
    arcs.get(cleArc).trajets.push(trajet);
  }
  return [...arcs.values()];
}

/** Nouveaux états, où chaque case reprend l'éclat d'une ancienne (son numéro) ou part de zéro. */
export function remplacerEtats(anciens, numeros, vitesses) {
  const etats = new Etats(numeros.length);
  etats.vitesse.set(vitesses);
  numeros.forEach((ancien, i) => {
    if (ancien === undefined) return;
    etats.actuel.set(anciens.actuel.subarray(ancien * 4, ancien * 4 + 4), i * 4);
  });
  anciens.texture.dispose();
  return etats;
}

// --- Noms

/**
 * Étiquette d'un lieu de la famille. choisi : il compte pour les personnes mises en valeur ; raconte : on dit
 * ce qui s'y est passé pour la personne choisie ; naissance : texte du lieu où est née la racine, ou vide.
 */
export function etiqueterLieu(lieu, { id, pos, survole, choisi, raconte, naissance }) {
  let priorite = lieu.evenements.length;
  if (survole) priorite += 100;
  if (lieu.frais) priorite += 60; // l'histoire vient d'y passer
  if (choisi) priorite += 50;
  if (lieu.nid) priorite += 45;
  if (lieu.loin) priorite += 3;
  let sous = naissance;
  if (raconte) sous = resumer(lieu.actifs);
  else if (survole && !naissance) sous = compter(lieu);
  return {
    cle: `l${lieu.cle}`,
    id,
    pos,
    texte: raconte && lieu.communes.length > 1 ? communesDe(lieu.actifs) : lieu.libelle,
    sous,
    classe: `ville${naissance ? ' nid' : ''}${choisi ? ' choisie' : ''}`,
    priorite,
    dy: 9,
    force: survole,
    tenace: lieu.nid || lieu.loin || lieu.frais || choisi,
  };
}

const communesDe = evenements => [...new Set(evenements.map(x => x.ou.ville))].slice(0, 2).join(' et ');

function compter({ evenements, communes }) {
  const nombre = evenements.length;
  const autour = communes.length > 1 ? `, ${communes.length} communes` : '';
  return `${nombre} événement${nombre > 1 ? 's' : ''}${autour}`;
}

/** « naissance 1850, mariage 1875, décès 1910, et 2 de plus » */
function resumer(evenements) {
  const noms = { deces: 'décès' };
  const textes = evenements.slice(0, 3).map(({ type, annee, estime }) => {
    const nom = noms[type] ?? type;
    return estime ? nom : `${nom} ${annee}`;
  });
  const reste = evenements.length - 3;
  if (reste > 0) textes.push(`et ${reste} de plus`);
  return textes.join(', ');
}

/** Étiquette d'une ville ou d'un pays, pour s'orienter ; les plus grands passent d'abord. */
export function etiqueterNom({ nom, rang }, pos, classe, priorite) {
  return { cle: `${classe} ${nom}`, pos, texte: nom, classe, priorite: priorite - rang * 0.1, dy: -9 };
}

/** Villes ou pays rangés avec un niveau ([nom, est, nord] depuis son centre), du plus grand au plus petit. */
export function situerNoms(noms, { cx, cy }, lieux = []) {
  const dejaNommes = new Set(lieux.flatMap(lieu => lieu.communes).map(cle));
  return noms
    .filter(([nom]) => !dejaNommes.has(cle(nom)))
    .map(([nom, est, nord], rang) => ({ nom, x: cx + est, y: cy + nord, rang }));
}

// --- Objets 3D

/** Lieu → est, nord et altitude en mètres depuis le centre de l'Europe, ou sa place sur l'anneau. */
function placeDe(lieu, europe, altitudeDe) {
  if (lieu.loin) return [...lieu.anneau, 0, 1];
  return [lieu.x - europe.cx, lieu.y - europe.cy, altitudeDe(lieu), 0];
}

/** Braises des lieux ; la carte graphique les dessine toutes en une fois. */
export function creerBraises(uniformes) {
  const materiau = materiauLumineux({
    uniforms: uniformes,
    vertexShader: LIEU_SOMMETS,
    fragmentShader: BRAISE_COULEUR,
    depthTest: false, // une braise se voit même derrière une crête
  });
  const braises = maillageLibre(new THREE.InstancedBufferGeometry(), materiau);
  braises.renderOrder = 7;
  return braises;
}

export function formeDesBraises(lieux, { europe, altitudeDe }) {
  const places = lieux.flatMap(lieu => placeDe(lieu, europe, altitudeDe));
  const infos = lieux.flatMap(lieu => [lieu.index, lieu.force]);
  const geometrie = new THREE.InstancedBufferGeometry();
  poserAttribut(geometrie, 'position', [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3);
  poserAttributParExemplaire(geometrie, 'aPlace', places, 4);
  poserAttributParExemplaire(geometrie, 'aLieu', infos, 2);
  geometrie.setIndex([0, 1, 2, 0, 2, 3]);
  geometrie.instanceCount = lieux.length;
  return geometrie;
}

function materiauLumineux(reglages) {
  return new THREE.ShaderMaterial({
    precision: 'highp',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...reglages,
  });
}

/** Image de la lueur des lieux vus de dessus : le relief la lit pour s'éclairer. */
export class Lueurs {
  constructor(uniformes) {
    this.image = new THREE.WebGLRenderTarget(COTE_FOYERS, COTE_FOYERS, { depthBuffer: false });
    this.scene = new THREE.Scene();
    this.camera = new THREE.Camera();
    this.materiau = materiauLumineux({
      uniforms: uniformes,
      defines: { LUEUR: 1 },
      depthTest: false,
      side: THREE.DoubleSide,
      vertexShader: LIEU_SOMMETS,
      fragmentShader: LUEUR_COULEUR,
    });
  }

  /** Emprunte la forme des braises : mêmes lieux, mêmes états. */
  suivre(braises) {
    this.scene.clear();
    this.scene.add(maillageLibre(braises.geometry, this.materiau));
  }

  dessiner(rendu) {
    const avant = rendu.getRenderTarget();
    const opacite = rendu.getClearAlpha();
    const fond = rendu.getClearColor(new THREE.Color());
    rendu.setClearColor(0x000000, 1);
    rendu.setRenderTarget(this.image);
    rendu.render(this.scene, this.camera);
    rendu.setRenderTarget(avant);
    rendu.setClearColor(fond, opacite);
  }

  liberer() {
    this.image.dispose();
    this.materiau.dispose();
  }
}

/** Tous les arcs de migration en un seul objet. Un trait opaque garde sa couleur, même sur un relief clair. */
export function creerArcs(uniformes) {
  const materiau = materiauLumineux({
    uniforms: uniformes,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexShader: ARC_SOMMETS,
    fragmentShader: ARC_COULEUR,
  });
  const arcs = maillageLibre(new THREE.InstancedBufferGeometry(), materiau);
  arcs.renderOrder = 5;
  return arcs;
}

/** couleurDe : famille d'un arc → sa couleur. */
export function formeDesArcs(arcs, { europe, altitudeDe, couleurDe }) {
  const departs = [];
  const arrivees = [];
  const infos = [];
  const couleurs = [];
  arcs.forEach(({ cle: cleArc, depart, arrivee, famille, trajets }, numero) => {
    const hasard = alea(cleArc);
    departs.push(...placeDe(depart, europe, altitudeDe));
    arrivees.push(...placeDe(arrivee, europe, altitudeDe));
    const enRetrait = famille ? 0 : -0.7; // les familles sans couleur à elles passent au second plan
    infos.push(numero, 0.26 * (hasard() - 0.35), 0.2 * Math.min(4, trajets.length) + enRetrait);
    couleurs.push(...new THREE.Color(couleurDe(famille)).toArray());
  });
  const geometrie = rubanEnArche();
  poserAttributParExemplaire(geometrie, 'aDepart', departs, 4);
  poserAttributParExemplaire(geometrie, 'aArrivee', arrivees, 4);
  poserAttributParExemplaire(geometrie, 'aArc', infos, 3);
  poserAttributParExemplaire(geometrie, 'aCouleur', couleurs, 3);
  geometrie.instanceCount = arcs.length;
  return geometrie;
}

/** Bande de deux points par étape, que chaque arc étire entre ses deux lieux, puis les trois points de la flèche. */
function rubanEnArche() {
  const positions = [];
  const index = [];
  for (let i = 0; i <= ARC.etapes; i++) {
    positions.push(i / ARC.etapes, -1, 0, i / ARC.etapes, 1, 0);
    if (i > 0) index.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
  }
  const pointe = positions.length / 3;
  positions.push(PLACE_FLECHE, -1, 1, PLACE_FLECHE, 1, 1, PLACE_FLECHE, 0, 2);
  index.push(pointe, pointe + 1, pointe + 2);
  const geometrie = new THREE.InstancedBufferGeometry();
  poserAttribut(geometrie, 'position', positions, 3);
  geometrie.setIndex(index);
  return geometrie;
}
