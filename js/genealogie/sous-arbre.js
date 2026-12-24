// Le sous-arbre d'une personne : elle, ses ancêtres, tous leurs descendants, et les conjoints de chacun.

/** Ne garde que la famille de la racine, telle qu'on la dessine quand on met quelqu'un à la base de l'arbre. */
export function garderSaFamille(personnes, familles, racine) {
  neGarderQue(personnes, familles, trouverSaFamille(personnes, racine));
  for (const { id, mari, femme, enfants } of familles.values()) {
    const membres = enfants.filter(enfant => personnes.has(enfant));
    // Du foyer où un conjoint est né, il ne reste que lui : il n'y a plus rien à dessiner.
    if (membres.length < 2 && !personnes.has(mari) && !personnes.has(femme)) familles.delete(id);
  }
  for (const personne of personnes.values()) {
    if (!familles.has(personne.fratrie)) personne.fratrie = null;
  }
}

/** Identifiants de sa famille par le sang, conjoints compris. */
export function trouverSaFamille(personnes, racine) {
  const ancetres = suivre(new Set([racine.id]), id => [personnes.get(id).pere, personnes.get(id).mere]);
  const parLeSang = suivre(new Set(ancetres), id => personnes.get(id).enfants);
  const conjoints = [...parLeSang].flatMap(id => personnes.get(id).unions.map(union => union.conjoint));
  return new Set([...parLeSang, ...conjoints.filter(Boolean)]);
}

/** Ajoute de proche en proche : la boucle parcourt aussi les identifiants ajoutés en cours de route. */
function suivre(ids, proches) {
  for (const id of ids) for (const proche of proches(id)) if (proche) ids.add(proche);
  return ids;
}

/** Retire toutes les autres personnes, et les familles qui n'ont plus aucun membre. */
export function neGarderQue(personnes, familles, gardees) {
  for (const id of personnes.keys()) {
    if (!gardees.has(id)) personnes.delete(id);
  }
  for (const { id, mari, femme, enfants } of familles.values()) {
    const vide = ![mari, femme, ...enfants].some(membre => personnes.has(membre));
    if (vide) familles.delete(id);
  }
}
