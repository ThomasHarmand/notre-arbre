// L'or des unions : le cordon qui relie les parents de la racine, et deux anneaux entrelacés près de la
// personne choisie pour chaque mariage noté, s'il n'a pas été dissous.
import * as THREE from 'three';
import { vec } from './chene-commun.js';

const creerOr = () =>
  new THREE.MeshStandardMaterial({
    color: 0xf0b45a,
    metalness: 0.9,
    roughness: 0.25,
    emissive: 0xa8661c,
  });

// --- Le cordon

// Torsion en radians par demi-longueur : une corde serrée, car un seul tour aurait l'air d'une bague
const LIEN = { epaisseur: 0.015, creux: 0.13, brins: 2, torsion: 26, ecart: 0.016, points: 129 };

/** Un cordon de deux fils d'or, d'un bourgeon à l'autre. `couple` : les deux parents, s'ils sont connus. */
export function creerLienDuCouple(couple) {
  const lien = new THREE.Group();
  if (couple.length < 2) return lien;
  const matiere = creerOr();
  const demi = couple[0].pos.distanceTo(couple[1].pos) / 2;
  for (let brin = 0; brin < LIEN.brins; brin++) {
    const points = Array.from({ length: LIEN.points }, (_, i) => {
      const t = (2 * i) / (LIEN.points - 1) - 1;
      const angle = t * LIEN.torsion + brin * Math.PI;
      const y = LIEN.creux * (t * t - 1) + LIEN.ecart * Math.cos(angle);
      return vec(t * demi, y, LIEN.ecart * Math.sin(angle));
    });
    const courbe = new THREE.CatmullRomCurve3(points);
    lien.add(new THREE.Mesh(new THREE.TubeGeometry(courbe, LIEN.points - 1, LIEN.epaisseur, 6), matiere));
  }
  return lien;
}

// --- Les anneaux

const PAIRES_AU_PLUS = 3; // une par mariage
const RAYON = 10; // pixels : leur taille à l'écran ne dépend pas de la distance
const ENTRE_DEUX_PAIRES = 42; // pixels, côte à côte
const AU_DESSUS = { unites: 0.32, pixels: 30 }; // du bourgeon choisi : le plus grand des deux
const PLAFOND = 0.78; // hauteur d'écran à ne pas dépasser, de -1 en bas à 1 en haut : la barre est au-dessus
const DEVANT_LA_FLEUR = 2; // unités vers le regard : plus que DEVANT_LE_BOIS (chene-bourgeons.js)
// En rayons d'anneau, sauf bascule, en radians. contour : un liseré sombre, pour les lire sur le bois doré
const ANNEAU = { epaisseur: 0.16, contour: 0.13, ecart: 0.66, bascule: 0.7 };
const OMBRE = 0x140a04;
const ECLOSION = 0.7; // secondes

export function creerAnneaux() {
  const forme = new THREE.TorusGeometry(1, ANNEAU.epaisseur, 12, 48);
  const formeDuContour = new THREE.TorusGeometry(1, ANNEAU.epaisseur + ANNEAU.contour, 12, 48);
  const or = creerOr();
  const ombre = new THREE.MeshBasicMaterial({ color: OMBRE, side: THREE.BackSide }); // vu autour, pas devant
  const groupe = new THREE.Group();
  for (let i = 0; i < PAIRES_AU_PLUS; i++) {
    const paire = new THREE.Group();
    for (const cote of [-1, 1]) {
      const anneau = new THREE.Mesh(forme, or);
      anneau.add(new THREE.Mesh(formeDuContour, ombre));
      anneau.position.x = cote * ANNEAU.ecart;
      anneau.rotation.set(0.25, cote * ANNEAU.bascule, 0); // penchés l'un vers l'autre, ils se traversent
      paire.add(anneau);
    }
    groupe.add(paire);
  }
  groupe.visible = false;
  groupe.userData.age = 0;
  return groupe;
}

/** Pose les anneaux de la personne choisie, une fois son bourgeon éclairé. Rend vrai pendant l'éclosion. */
export function poserLesAnneaux(groupe, chene, dt) {
  const {
    famille,
    reglages: { selection },
    seve,
    socle,
  } = chene;
  const p = famille.P.get(selection);
  const nombre = p && !seve.attend(p) ? Math.min(PAIRES_AU_PLUS, nombreDeMariages(famille, p)) : 0;
  if (groupe.userData.de !== selection || !nombre) groupe.userData.age = 0;
  groupe.userData.de = selection;
  groupe.visible = nombre > 0;
  if (!groupe.visible) return false;
  const enCours = groupe.userData.age < 1;
  groupe.userData.age = socle.calme ? 1 : Math.min(1, groupe.userData.age + dt / ECLOSION);
  const eclosion = Math.max(0.001, THREE.MathUtils.smoothstep(groupe.userData.age, 0, 1));
  groupe.children.forEach((paire, rang) => {
    paire.visible = rang < nombre;
    if (!paire.visible) return;
    const aDroite = (rang - (nombre - 1) / 2) * ENTRE_DEUX_PAIRES;
    paire.quaternion.copy(socle.camera.quaternion); // toujours de face
    paire.scale.setScalar(eclosion * placerLaPaire(paire, chene.position(p), aDroite, socle));
  });
  return enCours;
}

/** Combien d'unions de cette personne ont un mariage noté et pas de divorce. */
export function nombreDeMariages({ F }, { unions }) {
  return unions.filter(({ famille }) => {
    const types = F.get(famille).evenements.map(({ type }) => type);
    return types.includes('mariage') && !types.includes('divorce');
  }).length;
}

/** Au-dessus du bourgeon, mais avancée devant le bois et la fleur. Rend la taille d'un rayon, en unités. */
function placerLaPaire(paire, bourgeon, aDroite, { camera, l, h }) {
  const haut = bourgeon
    .clone()
    .add(vec(0, AU_DESSUS.unites, 0))
    .project(camera).y;
  const place = bourgeon.project(camera);
  place.x += (aDroite * 2) / l;
  place.y = Math.min(PLAFOND, Math.max(haut, place.y + (AU_DESSUS.pixels * 2) / h));
  place.unproject(camera);
  const versLeRegard = camera.position.clone().sub(place);
  const distance = versLeRegard.length();
  const avance = Math.min(DEVANT_LA_FLEUR, distance / 2); // sur le rayon du regard, elle paraît immobile
  paire.position.copy(place).add(versLeRegard.setLength(avance));
  return (RAYON * 2 * (distance - avance) * Math.tan((camera.fov * Math.PI) / 360)) / h;
}
