// Garde l'arbre dans l'image quand une main déplace la caméra : ni trop loin, ni trop près, ni à côté, ni
// dans le bois. Les vues choisies par le site ne sont jamais corrigées ; ensuite, la main ne peut faire pire.
import { borne } from './scene.js';
import { FOURCHE, etirer, vec } from './chene-commun.js';

const PLUS_LOIN = 1.25; // recul permis, par rapport à la vue de l'arbre entier
const RAPPEL = 0.97; // si l'on était déjà plus loin, chaque image d'un geste en rapproche d'autant
const PLUS_PRES = 2.4; // unités, à multiplier par « recul » : sur un écran étroit, on s'approche moins
// L'arbre ne s'éloigne pas plus du milieu de l'image, en part de la demi-image
const A_COTE = 0.3;
const LOIN_DU_BOIS = 0.6; // unités entre la caméra et l'écorce
const AU_DESSUS_DU_SOL = 0.6; // unités
const TRONC = { rayon: 0.9, pas: 0.3 }; // unités : sa grosseur, et la distance entre deux points de son axe

// Quand l'arbre a fini de pousser
const RETOUR = 2; // s, pour revenir à l'arbre entier
const DEJA_LA = 0.02; // écart à cette vue qui ne vaut pas un trajet, en part de la distance

/** À appeler à chaque image, quand la caméra a bougé et avant de dessiner. */
export function garderLArbre(chene) {
  const { camera, controles, vol, fige } = chene.socle;
  if (vol || fige) {
    chene.garde = null;
    return;
  }
  const oeil = camera.position;
  const cible = controles.target;
  const avant = chene.garde;
  if (avant?.oeil.equals(oeil) && avant.cible.equals(cible)) return;
  if (avant) {
    limiterLeRecul(chene, avant.recul);
    ramenerVersLArbre(chene, avant.ecart);
    sortirDuBois(chene, avant);
    camera.lookAt(cible);
  }
  chene.garde = {
    oeil: oeil.clone(),
    cible: cible.clone(),
    recul: oeil.distanceTo(cible),
    ecart: lePlusProche(chene).ecart,
    enfonce: leBoisLePlusPres(chene).enfonce,
  };
}

function limiterLeRecul(chene, avant) {
  const {
    camera: { position: oeil },
    controles: { target: cible },
  } = chene.socle;
  const recul = oeil.distanceTo(cible);
  const entier = chene.vueInitiale();
  const auPlusPres = Math.min(avant, PLUS_PRES * chene.recul);
  const auPlusLoin = Math.max(avant * RAPPEL, PLUS_LOIN * entier.position.distanceTo(entier.cible));
  const permis = borne(recul, auPlusPres, auPlusLoin);
  if (permis !== recul)
    oeil
      .sub(cible)
      .multiplyScalar(permis / recul)
      .add(cible);
}

/** Déplace ensemble la caméra et ce qu'elle regarde. */
function ramenerVersLArbre(chene, avant) {
  const { camera, controles } = chene.socle;
  const { ecart, trajet } = lePlusProche(chene);
  const permis = Math.max(A_COTE, avant);
  if (ecart <= permis) return;
  trajet.multiplyScalar(1 - permis / ecart);
  camera.position.add(trajet);
  controles.target.add(trajet);
}

/**
 * Le point de l'arbre le plus proche de ce que l'on regarde. ecart : sa distance, en demi-images, en largeur,
 * en hauteur et en profondeur ; trajet : le chemin jusqu'à lui, en unités.
 */
function lePlusProche(chene) {
  const {
    camera,
    controles: { target: cible },
  } = chene.socle;
  const demiHauteur = camera.position.distanceTo(cible) * Math.tan((camera.fov * Math.PI) / 360);
  const droite = vec(1, 0, 0).applyQuaternion(camera.quaternion);
  const haut = vec(0, 1, 0).applyQuaternion(camera.quaternion);
  const avant = vec(0, 0, 1).applyQuaternion(camera.quaternion);
  const trajet = vec();
  let proche = null;
  let ecart = Infinity;
  for (const { point } of pointsDuBois(chene)) {
    trajet.subVectors(point, cible);
    const enLargeur = trajet.dot(droite) / camera.aspect;
    const distance = Math.hypot(enLargeur, trajet.dot(haut), trajet.dot(avant)) / demiHauteur;
    if (distance >= ecart) continue;
    ecart = distance;
    proche = point;
  }
  return { ecart, trajet: trajet.subVectors(proche, cible) };
}

/** Écarte la caméra de l'écorce, et la garde au-dessus du sol. À plat, elle est toujours devant l'arbre. */
function sortirDuBois(chene, avant) {
  if (chene.aplatCible) return;
  const oeil = chene.socle.camera.position;
  const { enfonce, point } = leBoisLePlusPres(chene);
  const enTrop = enfonce - Math.max(0, avant.enfonce);
  if (enTrop > 0) oeil.addScaledVector(oeil.clone().sub(point).normalize(), enTrop);
  oeil.y = Math.max(oeil.y, Math.min(AU_DESSUS_DU_SOL, avant.oeil.y));
}

/** enfonce : de combien la caméra est trop près de ce point du bois, en unités ; négatif si elle est loin. */
function leBoisLePlusPres(chene) {
  const oeil = chene.socle.camera.position;
  let pire = { enfonce: -Infinity, point: null };
  for (const { point, rayon } of pointsDuBois(chene)) {
    const enfonce = rayon + LOIN_DU_BOIS - oeil.distanceTo(point);
    if (enfonce > pire.enfonce) pire = { enfonce, point };
  }
  return pire;
}

/** Points du tronc, des branches visibles et de ceux posés au sol, une fois en place : { point, rayon }. */
function pointsDuBois(chene) {
  const { aplatCible, bois, portCible, reperes, visibles } = chene;
  const aJour = reperes?.visibles === visibles && reperes.port === portCible && reperes.aplat === aplatCible;
  if (aJour) return reperes.liste;
  const liste = [];
  const { pas, rayon } = TRONC;
  for (let y = pas; y < FOURCHE; y += pas) liste.push({ point: vec(0, y, 0), rayon });
  for (const { p, points, pointsPlat, rayons } of bois.branches.values()) {
    if (!visibles.has(p.id)) continue;
    (aplatCible ? pointsPlat : points).forEach((point, i) => {
      liste.push({ point: etirer(point.clone(), portCible), rayon: rayons[i] });
    });
  }
  for (const { pos, plat } of chene.gens.filter(p => p.tombee && visibles.has(p.id))) {
    liste.push({ point: etirer((aplatCible ? plat : pos).clone(), portCible), rayon: 0 });
  }
  chene.reperes = { visibles, port: portCible, aplat: aplatCible, liste };
  return liste;
}

/**
 * Toucher l'image arrête la caméra. Pendant que l'arbre pousse, elle repart dès que la main se lève ; et
 * quand il a fini, on revient à l'arbre entier, sauf si quelqu'un est choisi.
 */
export function reprendreLaRoute(chene) {
  const { socle, trajet, progression } = chene;
  const coupe = trajet && !socle.vol && trajet.temps < trajet.duree;
  if (coupe && progression != null) chene.aRecadrer = true;
  chene.trajet = socle.vol;
  const mainPosee = socle.controles.state !== -1;
  if (!chene.aRecadrer || socle.vol || socle.fige || mainPosee) return;
  chene.aRecadrer = false;
  if (chene.reglages.selection) return;
  const vue = chene.vueInitiale();
  const ecart = socle.camera.position.distanceTo(vue.position);
  if (ecart > DEJA_LA * vue.position.distanceTo(vue.cible)) socle.volerVers(vue, RETOUR);
}
