// L'arbre classique se déplie : il s'ouvre sur les ancêtres directs, et chaque foyer peut montrer le reste des
// siens, frères, sœurs, conjoints et enfants. Un foyer est « déplié » quand son identifiant est dans « deplies ».

/**
 * Identifiants des personnes à montrer : les ancêtres directs, puis de proche en proche les membres des foyers
 * dépliés. Replier un foyer cache donc aussi tout ce qui n'était montré que par lui.
 * @param options.generations nombre de générations d'ancêtres à montrer
 * @param options.enPlus personnes à montrer même si aucun foyer ne les relie à l'arbre
 */
export function trouverVisibles(famille, deplies, { generations = Infinity, enPlus = [] } = {}) {
  const { P, F } = famille;
  const cachee = id => P.get(id).gen > generations; // null, pour un collatéral, n'est supérieur à rien
  const visibles = new Set();
  const file = [...P.values()].filter(p => p.gen !== null).map(p => p.id);
  file.push(...enPlus);
  for (const id of file) {
    if (!id || !P.has(id) || visibles.has(id) || cachee(id)) continue;
    visibles.add(id);
    for (const cle of foyersDe(P.get(id))) if (deplies.has(cle)) file.push(...membresDe(F.get(cle)));
  }
  return visibles;
}

/** Les foyers d'une personne : celui où elle est née, puis ceux qu'elle a fondés. */
export function foyersDe({ fratrie, unions }) {
  return [fratrie, ...unions.map(union => union.famille)].filter(Boolean);
}

export const membresDe = ({ mari, femme, enfants }) => [mari, femme, ...enfants].filter(Boolean);

/**
 * Les pastilles à poser : { foyer, nombre, ouvert, ancre, place }.
 * - nombre : personnes que la pastille montrerait, ou qu'elle cacherait si elle est ouverte ;
 * - place : 'trait' si le foyer est dessiné, sinon 'dessous' ou 'dessus' de la personne « ancre ».
 */
export function poserPastilles(famille, visibles, deplies, { dessines, generations = Infinity } = {}) {
  const { P, F } = famille;
  const pastilles = [];
  for (const foyer of F.values()) {
    const membres = membresDe(foyer).filter(id => !(P.get(id).gen > generations));
    const presents = membres.filter(id => visibles.has(id));
    if (!presents.length) continue;
    const ouvert = deplies.has(foyer.id);
    const concernes = membres.filter(id => (ouvert ? P.get(id).gen === null : !visibles.has(id)));
    if (!concernes.length) continue;
    const parent = presents.find(id => id === foyer.mari || id === foyer.femme);
    const cote = parent ? 'dessous' : 'dessus';
    const place = dessines.has(foyer.id) ? 'trait' : cote;
    pastilles.push({
      foyer: foyer.id,
      nombre: concernes.length,
      ouvert,
      ancre: parent ?? presents[0],
      place,
    });
  }
  return pastilles;
}

/** Les foyers à déplier pour que cette personne apparaisse, en suivant son lien avec la racine. */
export function foyersJusqua({ P, F }, id) {
  const chemin = [];
  for (let p = P.get(id); p?.support; p = P.get(p.support)) {
    const support = P.get(p.support);
    const commun = foyersDe(p).find(cle => membresDe(F.get(cle)).includes(support.id));
    if (commun && (p.gen === null || support.gen === null)) chemin.push(commun);
  }
  return chemin;
}
