// L'état de l'application, partagé par tous les fichiers de l'interface.

export const app = {
  corrections: null, // donnees/corrections.json : racine de l'arbre, positions de lieux, zones de la carte
  atlas: null, // communes de France (genealogie/lieux.js)
  famille: null, // personnes, unions, parenté (genealogie/famille.js)
  dessinee: null, // ce qui est dessiné : toute la famille, ou seulement celle de la personne mise à la base
  depart: null, // identifiant de la personne à la base de l'arbre à l'ouverture du site
  scene: null, // moteur 3D (scene/scene.js)
  chene: null,
  carte: null,
  tableau: null, // l'arbre classique, à plat
  univers: null, // ce qui est à l'écran : app.chene, app.carte ou app.tableau
};

/** Ce qui est mis en valeur dans l'arbre et sur la carte. */
export const filtre = {
  selection: null, // identifiant d'une personne
  chemin: 'racine', // 'racine', 'ascendance' ou 'descendance' de la personne choisie
  generations: Infinity,
  siecle: 0, // 0 : tous
  lignee: null,
  elargie: true, // montrer frères, sœurs, cousins et conjoints
  annee: null, // frise chronologique de la carte
};

export function reinitialiserFiltre() {
  Object.assign(filtre, {
    selection: null,
    chemin: 'racine',
    generations: app.famille.generations,
    siecle: 0,
    lignee: null,
    annee: null,
  });
}
