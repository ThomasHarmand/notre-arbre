// Relecture de la famille terminée : chronologie des événements, et incohérences à signaler sur les fiches
// (elles ne sont jamais corrigées).
import { anneeDe, avecDe } from './gedcom.js';
import { accorder, de, majuscule } from './parente.js';

// Seuils au-delà desquels une date paraît douteuse (en années).
const AGE_MAX = 110;
const AGE_PARENT_MIN = 14;
const AGE_MERE_MAX = 52;
const AGE_PERE_MAX = 80;
const AGE_MARIAGE_MIN = 14;
const AGE_EVENEMENT_MAX = 100;

// Âge probable lors d'un événement situé mais non daté, pour le placer dans la chronologie.
const AGE_PROBABLE_NOCES = 27;
const AGE_PROBABLE_DECES = 60;
const AGE_PROBABLE_AUTRE = 30;

const ISOLES_DETAILLES = 6; // au-delà, une seule alerte pour toutes les personnes sans lien

// --- Chronologie

/** Tous les événements datés ou situés, du plus ancien au plus récent. */
export function dresserChronologie(personnes, familles) {
  const chronologie = [];
  const ajouter = (evenement, gens, texte, anneeProbable) => {
    const ligne = evenement && composerLigne(evenement, gens, texte, anneeProbable);
    if (ligne) chronologie.push(ligne);
  };
  for (const personne of personnes.values()) {
    const { annee } = personne;
    ajouter(personne.naissance, [personne], `Naissance ${de(personne)}`, annee);
    ajouter(personne.deces, [personne], `Décès ${de(personne)}`, annee + AGE_PROBABLE_DECES);
    for (const evenement of personne.evenements) {
      const texte = `${nomEvenement(evenement)} ${de(personne)}`;
      ajouter(evenement, [personne], texte, annee + AGE_PROBABLE_AUTRE);
    }
  }
  for (const famille of familles.values()) {
    const couple = [famille.mari, famille.femme].filter(Boolean).map(id => personnes.get(id));
    if (!couple.length) continue;
    const [premier, second] = couple;
    const noms = de(premier) + (second ? ` et ${second.nomComplet}` : '');
    for (const evenement of famille.evenements) {
      ajouter(evenement, couple, `${nomEvenement(evenement)} ${noms}`, premier.annee + AGE_PROBABLE_NOCES);
    }
  }
  return chronologie.sort((a, b) => a.tri - b.tri);
}

function nomEvenement({ type }) {
  return type === 'deces' ? 'Décès' : majuscule(type);
}

/** Une ligne de la chronologie, ou null si l'événement n'a ni date ni lieu connu. */
function composerLigne(evenement, gens, texte, anneeProbable) {
  const { type, ou = null } = evenement;
  const anneeConnue = anneeDe(evenement);
  const estime = anneeConnue === null;
  // Un lieu connu sans date figure quand même sur la carte, à l'époque probable.
  if (estime && !ou?.situe) return null;
  const annee = estime ? Math.min(anneeProbable, new Date().getFullYear()) : anneeConnue;
  const date = estime ? { texte: evenement.date?.texte || 'date inconnue' } : evenement.date;
  const verifiable = type !== 'naissance' && type !== 'deces';
  return {
    annee,
    tri: date.tri ?? annee,
    type,
    qui: gens.map(personne => personne.id),
    texte,
    ou,
    date,
    estime,
    suspect: verifiable && gens.some(personne => horsDeVie(annee, personne)),
  };
}

/** Vrai si l'année tombe après la mort de la personne, ou plus de cent ans après sa naissance. */
function horsDeVie(annee, personne) {
  const naissance = anneeDe(personne.naissance);
  const deces = anneeDe(personne.deces);
  if (deces && annee > deces) return true;
  return Boolean(naissance) && annee - naissance > AGE_EVENEMENT_MAX;
}

// --- Points à vérifier

/**
 * Rend la liste des alertes { qui: [ids], texte } et les recopie sur chaque personne concernée.
 * « doublons » : mariages notés dans deux couples ; « isoles » : personnes sans lien avec la racine.
 */
export function controler({ personnes, familles, racine, isoles, doublons }) {
  const alertes = [
    ...[...personnes.values()].flatMap(personne => controlerVie(personne, personnes)),
    ...[...familles.values()].flatMap(famille => controlerUnion(famille, personnes)),
    ...doublons.map(doublon => decrireDoublon(doublon, personnes)),
    ...controlerIsoles(isoles, racine),
    ...controlerLieux(personnes, familles),
  ];
  for (const { qui, texte } of alertes) {
    for (const id of qui) {
      const personne = personnes.get(id);
      personne.alertes ??= [];
      personne.alertes.push(texte);
    }
  }
  return alertes;
}

function ecrireAge(annees) {
  return `${annees} an${annees > 1 ? 's' : ''}`;
}

function controlerVie(personne, personnes) {
  const alertes = [];
  const naissance = anneeDe(personne.naissance);
  const deces = anneeDe(personne.deces);
  if (!naissance) return alertes;
  if (deces && deces < naissance) {
    alertes.push({ qui: [personne.id], texte: `Décès (${deces}) avant la naissance (${naissance}).` });
  }
  if (deces && deces - naissance > AGE_MAX) {
    alertes.push({ qui: [personne.id], texte: `Âge au décès de ${ecrireAge(deces - naissance)}.` });
  }
  for (const id of [personne.pere, personne.mere]) {
    if (!id) continue;
    const parent = personnes.get(id);
    for (const texte of controlerParent(parent, personne, naissance)) {
      alertes.push({ qui: [parent.id, personne.id], texte });
    }
  }
  return alertes;
}

/** Compare l'année de naissance d'un enfant à la vie d'un de ses parents. */
function controlerParent(parent, enfant, naissance) {
  const textes = [];
  const naissanceParent = anneeDe(parent.naissance);
  const decesParent = anneeDe(parent.deces);
  const age = naissance - naissanceParent;
  const ne = accorder(parent, 'né', 'née');
  const estMere = parent.sexe === 'F';
  if (naissanceParent && age < 0) {
    textes.push(
      `${parent.nomComplet} (${ne} en ${naissanceParent}) serait ${ne} après son enfant ` +
        `${enfant.nomComplet} (${naissance}).`,
    );
  } else if (naissanceParent && age < AGE_PARENT_MIN) {
    textes.push(
      `${parent.nomComplet} (${ne} en ${naissanceParent}) aurait eu ${ecrireAge(age)} ` +
        `à la naissance ${de(enfant)} (${naissance}).`,
    );
  }
  if (naissanceParent && age > (estMere ? AGE_MERE_MAX : AGE_PERE_MAX)) {
    textes.push(`${parent.nomComplet} aurait eu ${ecrireAge(age)} à la naissance ${de(enfant)}.`);
  }
  // Un enfant peut naître dans l'année qui suit la mort de son père.
  if (decesParent && naissance > decesParent + (estMere ? 0 : 1)) {
    textes.push(`${enfant.nomComplet} (${naissance}) naît après le décès ${de(parent)} (${decesParent}).`);
  }
  return textes;
}

function estTropJeune(annee, personne) {
  const naissance = anneeDe(personne.naissance);
  return Boolean(naissance) && annee - naissance < AGE_MARIAGE_MIN;
}

/** Mariages et divorces impossibles : marqués « suspect », avec une seule alerte par type et par couple. */
function controlerUnion(famille, personnes) {
  const alertes = [];
  const couple = [famille.mari, famille.femme].filter(Boolean);
  for (const evenement of famille.evenements) {
    const { type, date } = evenement;
    const annee = anneeDe(evenement);
    if (!annee) continue;
    const personne = couple
      .map(id => personnes.get(id))
      .find(conjoint => horsDeVie(annee, conjoint) || estTropJeune(annee, conjoint));
    if (!personne) continue;
    evenement.suspect = true;
    if (alertes.some(alerte => alerte.type === type)) continue;
    const texte =
      `${majuscule(type)} daté ${ecrireQuand(date)}, ` +
      `incompatible avec la vie ${de(personne)} (${personne.vie}).`;
    alertes.push({ qui: couple, texte, famille: famille.id, type });
  }
  return alertes;
}

/** « du 8 mai 1890 », « d’octobre 1890 », « de 1890 » ; une date approchée reste telle quelle. */
function ecrireQuand(date) {
  if (date.approx) return date.texte;
  return date.jour ? `du ${date.texte}` : avecDe(date.texte);
}

/** Le même mariage, noté chez deux personnes qui ne forment pas un couple. */
function decrireDoublon({ personne, evenement, aine, autre }, personnes) {
  const { date, ou } = evenement;
  const quand = (date.approx ? 'daté ' : '') + ecrireQuand(date);
  const lieu = ou ? ` (${ou.texte})` : '';
  const conjoint = personnes.get(autre.unions[0]?.conjoint);
  const suite = conjoint ? ` et ${conjoint.nomComplet} (${conjoint.vie})` : '';
  return {
    qui: [personne.id, autre.id],
    texte:
      `Le mariage ${quand}${lieu} est noté chez ${personne.nomComplet} (${personne.vie}) ` +
      `et chez ${autre.nomComplet}, qui ne forment pas un couple. L’arbre le retient pour ` +
      `${autre.nomComplet}${suite}, car ${personne.nomComplet} avait déjà un enfant né en ${aine}.`,
  };
}

function controlerIsoles(isoles, racine) {
  if (isoles.length > ISOLES_DETAILLES) {
    const texte = `${isoles.length} personnes du fichier n’ont aucun lien connu avec ${racine.nomComplet}.`;
    return [{ qui: [], texte }];
  }
  return isoles.map(personne => ({
    qui: [personne.id],
    texte: `${personne.nomComplet} n’a aucun lien connu avec ${racine.nomComplet} dans le fichier.`,
  }));
}

/** Lieux introuvables ou mal placés, chacun signalé une seule fois. */
function controlerLieux(personnes, familles) {
  const alertes = [];
  const dejaDits = new Set();
  const signaler = (personne, sujet, texte) => {
    if (dejaDits.has(sujet)) return;
    dejaDits.add(sujet);
    alertes.push({ qui: [personne.id], texte });
  };
  for (const personne of personnes.values()) {
    const unions = personne.unions.flatMap(union => familles.get(union.famille).evenements);
    for (const evenement of [personne.naissance, personne.deces, ...personne.evenements, ...unions]) {
      const lieu = evenement?.ou;
      if (!lieu) continue;
      if (!lieu.situe) signaler(personne, lieu.brut, `Lieu non reconnu : ${lieu.texte || lieu.brut}.`);
      for (const texte of lieu.alertes) signaler(personne, texte, texte);
    }
  }
  return alertes;
}
