// Un fichier GEDCOM est un arbre de lignes : { tag, val, id, enfants }. Ici, de quoi le modifier et le réécrire.

const LIGNE_MAX = 230; // au-delà, la norme GEDCOM demande de couper la ligne

/** Un ajout valable, mais impossible à placer dans l'arbre actuel. */
export class Refus extends Error {}

export function noeud(tag, val = '', ...enfants) {
  return { tag, val, id: null, enfants };
}

/** Premier enfant portant ce tag. */
export function fils(parent, tag) {
  return parent?.enfants.find(n => n.tag === tag);
}

export function valeur(parent, tag) {
  return fils(parent, tag)?.val.trim() ?? '';
}

/** Valeurs de tous les enfants portant ce tag. */
export function valeurs(parent, tag) {
  return parent.enfants.filter(n => n.tag === tag).map(n => n.val.trim());
}

export function oter(parent, ...tags) {
  parent.enfants = parent.enfants.filter(n => !tags.includes(n.tag));
}

/** Remplace la valeur d'un tag ; une valeur vide le supprime. */
export function poser(parent, tag, val) {
  oter(parent, tag);
  if (val) parent.enfants.push(noeud(tag, val));
}

/** Ajoute un lien vers une personne ou une famille, sans doublon. */
export function lier(parent, tag, id) {
  if (!valeurs(parent, tag).includes(id)) parent.enfants.push(noeud(tag, id));
}

/** Certains logiciels n'écrivent un lien que d'un côté, sur la famille ou sur la personne : on complète l'autre. */
export function completerLiens(personnes, familles) {
  for (const famille of familles.values()) {
    for (const [tag, retour] of [
      ['HUSB', 'FAMS'],
      ['WIFE', 'FAMS'],
      ['CHIL', 'FAMC'],
    ]) {
      for (const id of valeurs(famille, tag)) {
        if (personnes.has(id)) lier(personnes.get(id), retour, famille.id);
      }
    }
  }
}

/** Réécrit l'arbre de lignes en texte GEDCOM. */
export function ecrireGedcom(racine) {
  const lignes = [];
  for (const n of racine.enfants) ecrireNoeud(n, 0, lignes);
  return lignes.join('\n') + '\n';
}

function ecrireNoeud(n, niveau, lignes) {
  const [premiere, ...suivantes] = n.val.split('\n');
  const id = n.id ? n.id + ' ' : '';
  ecrireTexte(`${niveau} ${id}${n.tag}`, premiere, niveau + 1, lignes);
  for (const texte of suivantes) ecrireTexte(`${niveau + 1} CONT`, texte, niveau + 1, lignes);
  for (const enfant of n.enfants) ecrireNoeud(enfant, niveau + 1, lignes);
}

function ecrireTexte(debut, texte, niveauSuite, lignes) {
  lignes.push(texte ? `${debut} ${texte.slice(0, LIGNE_MAX)}` : debut);
  for (let i = LIGNE_MAX; i < texte.length; i += LIGNE_MAX) {
    lignes.push(`${niveauSuite} CONC ${texte.slice(i, i + LIGNE_MAX)}`);
  }
}
