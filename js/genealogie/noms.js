// Les grands noms de la famille, chacun avec sa couleur : la même dans l'arbre classique et sur la carte.

const COULEURS = ['#62cdc6', '#f39c7c', '#8fb6ff', '#e6cd62', '#a0d67c', '#d3a0f0', '#f294b8', '#f2b25c'];
const EFFECTIF_MINIMAL = 4; // un nom porté par moins de monde n'a pas sa couleur, sauf au pied de l'arbre
export const COULEUR_AUTRES = '#b9a98c';

/**
 * Rend { nom, effectif, couleur }, le nom de la racine d'abord, puis du plus porté au moins porté.
 * Seule la famille par le sang compte : les noms des conjoints ne sont pas des branches de l'arbre.
 */
export function grandsNoms({ P, racine, lignees }) {
  const effectifs = new Map();
  for (const { nom, lignee, gen } of P.values()) {
    if (nom && (lignee !== null || gen !== null)) effectifs.set(nom, (effectifs.get(nom) ?? 0) + 1);
  }
  const auPied = new Set([racine.nom, ...lignees.map(({ tete }) => P.get(tete)?.nom)].filter(Boolean));
  const directs = new Set([...P.values()].filter(({ gen }) => gen !== null).map(({ nom }) => nom));
  const tries = [...effectifs]
    .filter(([nom, effectif]) => directs.has(nom) && (auPied.has(nom) || effectif >= EFFECTIF_MINIMAL))
    .sort((a, b) => (b[0] === racine.nom) - (a[0] === racine.nom) || b[1] - a[1]);
  const assures = tries.filter(([nom]) => auPied.has(nom));
  const autres = tries.filter(([nom]) => !auPied.has(nom)).slice(0, COULEURS.length - assures.length);
  return tries
    .filter(entree => assures.includes(entree) || autres.includes(entree))
    .slice(0, COULEURS.length)
    .map(([nom, effectif], i) => ({ nom, effectif, couleur: COULEURS[i] }));
}

/** Nom → couleur. Les noms moins portés ont tous la même couleur neutre. */
export function couleursDesNoms(famille) {
  const couleurs = new Map(grandsNoms(famille).map(({ nom, couleur }) => [nom, couleur]));
  return nom => couleurs.get(nom) ?? COULEUR_AUTRES;
}

/** Pour chaque grand nom, la plus longue suite de pères en fils qui le porte : c'est là qu'on l'écrira. */
export function suitesDePeres({ P, ancetres }, noms) {
  return noms
    .map(({ nom, couleur }) => {
      const suites = ancetres
        .filter(p => p.nom === nom)
        .map(p => {
          const ids = [];
          for (let q = p; q && q.nom === nom; q = P.get(q.pere)) ids.push(q.id);
          return ids;
        });
      return { nom, couleur, ids: suites.sort((a, b) => b.length - a.length)[0] ?? [] };
    })
    .sort((a, b) => b.ids.length - a.ids.length);
}
