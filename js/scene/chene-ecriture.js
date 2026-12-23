// Ce qui s'écrit sur le chêne pour chacun : son nom, une seconde ligne s'il en faut une, et les classes CSS
// (css/ecran.css) qui en donnent la taille et la couleur.

/**
 * Du plus confortable au plus serré : lettres plus petites, puis titres des branches sur une seule ligne.
 * auDepart : le titre est au départ de sa branche, contre le grand-parent ; sinon au-dessus de sa cime.
 */
const NIVEAUX = [
  { serre: false, surUneLigne: false, auDepart: true },
  { serre: true, surUneLigne: false, auDepart: true },
  { serre: true, surUneLigne: true, auDepart: true },
  { serre: false, surUneLigne: false, auDepart: false },
  { serre: true, surUneLigne: false, auDepart: false },
  { serre: true, surUneLigne: true, auDepart: false },
];

export const NIVEAU_INITIAL = NIVEAUX[0];

/** Le même niveau, avec l'écriture la plus serrée. */
export const resserrer = niveau => ({ ...niveau, serre: true, surUneLigne: true });

// À partir de ce nombre de branches fournies, un petit écran n'a pas la place des titres au départ
const BRANCHES_FOURNIES = 3;
const PETIT_ECRAN = { largeur: 700, hauteur: 500 }; // pixels

/** Les niveaux à essayer pour cet arbre et cet écran, dans l'ordre. */
export function niveauxPossibles({ cotes, socle: { l, h } }) {
  const petit = l < PETIT_ECRAN.largeur || h < PETIT_ECRAN.hauteur;
  const fournies = cotes.filter(({ titre }) => !titre.seul).length;
  return petit && fournies >= BRANCHES_FOURNIES ? NIVEAUX.filter(({ auDepart }) => !auDepart) : NIVEAUX;
}

/** Vrai pour la personne choisie ou survolée. */
export function estEnAvant({ reglages: { selection }, survole }, { id }) {
  return id === selection || id === survole;
}

/** Vrai pour la tête d'une grande branche qui ne porte qu'elle : le titre de la branche est son nom. */
export function estTeteSeule({ cotes }, p) {
  return cotes.some(({ tete, titre }) => tete === p && titre.seul);
}

/** Le nom d'une personne ; ses dates disent laquelle, quand deux personnes ont le même. */
export function nomDe(chene, p, niveau = chene.niveau) {
  const sous = p.homonyme || estEnAvant(chene, p) ? p.vie : '';
  return { texte: p.nomComplet, sous, classe: classeDe(chene, p, niveau) };
}

function classeDe(chene, p, { serre }) {
  const classes = [];
  if (p === chene.famille.racine) classes.push('racine');
  else if (p.ancetre && p.gen === 1) classes.push('couple');
  else if (!p.ancetre) classes.push('petite');
  if (serre) classes.push('serre');
  if (p.id === chene.reglages.selection) classes.push('choisie');
  if (p.id === chene.survole) classes.push('survolee');
  return classes.join(' ');
}

/** Un titre par grande branche visible ; « titre » : le point de l'arbre où il s'attache. */
export function titres(chene, { serre, surUneLigne } = chene.niveau) {
  const {
    cotes,
    visibles,
    famille: { lignees },
  } = chene;
  return cotes
    .filter(({ tete }) => visibles.has(tete.id))
    .map(({ tete, titre }) => {
      const { index, titre: nomDeLaBranche, precision } = lignees[tete.lignee];
      const attente = tete.attente ? ' attente' : '';
      return {
        cle: `branche-${index}`,
        id: tete.id,
        tete,
        titre,
        texte: titre.seul && !tete.attente ? tete.nomComplet : nomDeLaBranche,
        sous: surUneLigne ? '' : precision,
        classe: `branche cote-${index}${attente}${serre ? ' serre' : ''}`,
      };
    });
}
