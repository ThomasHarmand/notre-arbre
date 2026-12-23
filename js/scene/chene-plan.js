// Le plan des noms : qui est nommé, à quel endroit et en quelle taille. Il y en a deux. Celui de l'arbre
// entier est fait pour la vue de face, et sert encore quand on tourne autour. L'autre, quand on choisit une
// personne ou une grande branche, est fait pour la vue où la caméra arrive.
import { vec } from './chene-commun.js';
import { niveauxPossibles, resserrer } from './chene-ecriture.js';
import { choisirLesPlaces } from './chene-places.js';
import { cleDuChoix, nomsDuChoix, taireLesLointains } from './chene-plan-choisi.js';
import { DE_PART_ET_D_AUTRE, nomsDeLEnsemble } from './chene-plan-ensemble.js';
import { regarder } from './chene-regard.js';

// Images à attendre avant de refaire le plan
const PATIENCE = 20; // qu'un panneau ait fini de glisser
const REPOS_DE_LA_VUE = 10; // que la main ait fini de tourner autour de la personne choisie
const VUE_CHANGEE = 0.12; // déplacement de la caméra qui le justifie, en part de sa distance

/** Rend, par clé, { dx, dy } en pixels, ou null si ce nom n'a pas sa place ; règle aussi chene.niveau. */
export function placesDesNoms(chene) {
  const pris = chene.socle.etiquettes.obstacles.map(({ left, right, top, bottom }) => ({
    gauche: left,
    droite: right,
    haut: top,
    bas: bottom,
    marge: 0,
  }));
  const plans = (chene.plans ??= { ensemble: {}, choix: {} });
  const plan = chene.allumes ? plans.choix : plans.ensemble;
  if (aRefaire(chene, plan, pris)) Object.assign(plan, calculer(chene, pris));
  chene.plan = plan;
  chene.niveau = plan.niveau;
  return plan.places;
}

/** Vrai si l'écran, un panneau, les réglages ou, pour un choix, la vue ont changé depuis ce plan. */
function aRefaire(chene, plan, pris) {
  const {
    socle: { l, h, etiquettes },
    aplatCible,
    visibles,
    allumes,
    famille: { racine },
  } = chene;
  // la police, quand elle arrive après l'arbre, change la largeur des noms
  const largeurTemoin = etiquettes.largeurDe({ texte: racine.nomComplet, classe: 'racine' });
  const choix = allumes ? cleDuChoix(chene) : '';
  const cle = [l, h, aplatCible, visibles.size, largeurTemoin, choix].join(' ');
  const encombrement = pris.map(({ gauche, haut }) => `${Math.round(gauche)} ${Math.round(haut)}`).join(' ');
  plan.depuis = plan.encombrement === encombrement ? plan.depuis + 1 : 0;
  plan.encombrement = encombrement;
  const panneauPose = plan.fait !== encombrement && plan.depuis >= PATIENCE;
  const change = plan.cle !== cle || panneauPose || (Boolean(allumes) && vueChangee(chene, plan));
  if (change) Object.assign(plan, { cle, fait: encombrement });
  return change;
}

/** La caméra part vers une autre vue, ou s'est posée loin de celle pour laquelle le plan est fait. */
function vueChangee({ socle: { camera, controles, vol } }, plan) {
  if (vol) return vol !== plan.vol;
  plan.repos = plan.derniere?.equals(camera.position) ? plan.repos + 1 : 0;
  plan.derniere = camera.position.clone();
  const seuil = VUE_CHANGEE * camera.position.distanceTo(controles.target);
  return plan.repos === REPOS_DE_LA_VUE && camera.position.distanceTo(plan.oeil) > seuil;
}

/** Le premier niveau d'écriture où tout le monde tient, sinon celui où il manque le moins de place. */
function calculer(chene, pris) {
  const {
    allumes,
    niveau: actuel,
    socle: { vol },
  } = chene;
  const vue = allumes ? vueDArrivee(chene) : chene.vueInitiale();
  const scene = regarder(chene, vue, pris);
  const decrire = allumes ? nomsDuChoix : nomsDeLEnsemble;
  let meilleur = null;
  for (const niveau of allumes ? [actuel, resserrer(actuel)] : niveauxPossibles(chene)) {
    const { places, manque } = choisirLesPlaces(decrire(chene, scene, niveau));
    if (!meilleur || manque < meilleur.manque) meilleur = { places, manque, niveau };
    if (manque < DE_PART_ET_D_AUTRE) break;
  }
  if (allumes) taireLesLointains(chene, meilleur.places);
  return { ...meilleur, vol, oeil: vue.position.clone() };
}

/** La vue vers laquelle la caméra vole, ou celle où elle est. */
function vueDArrivee({ socle: { camera, controles, vol } }) {
  if (!vol) return { position: camera.position, cible: controles.target };
  const cible = vol.cibleArrivee;
  return { position: vec().setFromSpherical(vol.arrivee).add(cible), cible };
}
