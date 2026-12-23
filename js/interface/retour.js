// Le bouton « retour » du téléphone ferme ce qui est ouvert, au lieu de quitter le site.
//
// Chaque panneau ouvert correspond à un cran dans l'historique du navigateur. `pile` dit ce qui est ouvert,
// `crans` ce que l'historique contient ; `accorder` remet les deux d'accord.

const DELAI_ACCORD = 60; // ms : un panneau qui en remplace un autre réutilise son cran

const pile = []; // { nom, fermer }, du plus ancien au plus récent
let crans = 0;
let recule = false; // vrai entre notre propre retour en arrière et la réponse du navigateur
let minuterie = 0;

/** Signale l'ouverture d'un panneau. `fermer` sera appelée si l'on revient en arrière. */
export function empiler(nom, fermer) {
  retirer(nom);
  pile.push({ nom, fermer });
  prevoirAccord();
}

/** Signale qu'un panneau s'est refermé autrement que par le bouton retour. */
export function depiler(nom) {
  if (retirer(nom)) prevoirAccord();
}

function retirer(nom) {
  const rang = pile.findIndex(panneau => panneau.nom === nom);
  if (rang < 0) return false;
  pile.splice(rang, 1);
  return true;
}

function prevoirAccord() {
  clearTimeout(minuterie);
  minuterie = setTimeout(accorder, DELAI_ACCORD);
}

function accorder() {
  if (recule) return;
  while (crans < pile.length) {
    crans++;
    history.pushState({ crans }, '');
  }
  if (crans > pile.length) {
    recule = true;
    history.go(pile.length - crans);
  }
}

/** À appeler une fois au démarrage. */
export function surveillerRetour() {
  history.replaceState({ crans: 0 }, '');
  addEventListener('popstate', evenement => {
    crans = evenement.state?.crans ?? 0;
    if (!recule) {
      while (pile.length > crans) pile.pop().fermer();
    }
    recule = false;
    prevoirAccord();
  });
}
