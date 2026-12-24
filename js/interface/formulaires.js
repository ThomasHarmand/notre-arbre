// Les formulaires qui complètent l'arbre : fiche, nouveau proche, retrait d'un ajout. Voir aussi greffe.js.
import { app, filtre } from '../app.js';
import { LIENS } from '../genealogie/apports.js';
import { avecDe } from '../genealogie/gedcom.js';
import {
  journal,
  preparer,
  ranger,
  recomposer,
  retraitsDe,
  auteurDe,
  monProfil,
} from '../partage/journal.js';
import {
  element,
  bouton,
  ouvrirDialogue,
  fermerDialogue,
  message,
  dateLongue,
  ecranTactile,
  enumerer,
} from './page.js';
import { champ, choix, choixVisible, caseACocher } from './champs.js';
import { champEvenement, attendreLesCommunes } from './dates-et-lieux.js';
import { suivreFormulaire, oublierBrouillon } from './brouillons.js';
import { replanterSurPlace, selectionner } from './affichage.js';
import { signer } from './profils.js';
import { cacherFiche, montrerDansFiche } from './fiche.js';
import { remplirAtelier } from './atelier.js';
import { trouverDoute } from './vraisemblance.js';

const SEXES = [
  ['F', 'Femme'],
  ['M', 'Homme'],
  ['', 'Je ne sais pas'],
];
const NOMS_CHAMPS = {
  prenoms: 'prénoms',
  nom: 'nom',
  surnom: 'surnom',
  sexe: 'sexe',
  naissance: 'naissance',
  bapteme: 'baptême',
  deces: 'décès',
  inhumation: 'inhumation',
  metiers: 'métier',
};

const PARENTS = { pere: 'Le père', mere: 'La mère' };
const SEXE_DU_LIEN = { pere: 'M', mere: 'F' };
const PRENOMS_EXEMPLES = { F: 'Marie Louise', M: 'Jean Louis' };
const ENFANTS_NOMMES = 3; // au-delà : « de ses 5 enfants »

const personne = id => app.famille.P.get(id);

/**
 * Montre un formulaire. `enregistrer` range les ajouts et rend la phrase de remerciement ;
 * s'il lève une erreur, elle s'affiche et rien de ce qui est tapé n'est perdu.
 * @param options.verifier rend une question à confirmer avant d'enregistrer, ou une chaîne vide
 * @param options.brouillon clé sous laquelle retenir ce qui est tapé, si la fenêtre se ferme avant l'envoi
 * @param options.petite pour une simple question ; `renoncer` est alors le texte du bouton qui ne fait rien
 * @param options.surFermeture appelée quand le formulaire quitte l'écran
 * @param options.garder rend vrai si toucher à côté de la fenêtre ne doit pas la fermer ; d'habitude, dès que l'on a écrit
 */
export async function ouvrirFormulaire({
  titre,
  intro = '',
  blocs,
  action = 'Enregistrer',
  verifier = () => '',
  enregistrer,
  brouillon = null,
  petite = false,
  renoncer = '',
  surFermeture = null,
  garder = null,
}) {
  if (!(await signer(titre))) return;
  const etat = element('p', { className: 'etat-envoi', role: 'status' });
  const valider = element('button', { type: 'submit', className: 'or' }, action);
  const formulaire = element(
    'form',
    { className: 'saisie', noValidate: true },
    blocs,
    composerPied({ etat, valider, petite, renoncer }),
  );
  const finir = () => {
    if (brouillon) oublierBrouillon(brouillon);
    if (formulaire.isConnected) fermerDialogue();
  };
  let touche = false; // on a commencé à écrire
  formulaire.addEventListener('input', () => (touche = true));
  formulaire.addEventListener('keydown', passerAuSuivant);
  brancherEnvoi({ titre, formulaire, etat, valider, action, verifier, enregistrer, finir });
  const recommencer = brouillon && suivreFormulaire(formulaire, brouillon);
  const annonce = intro && element('p', {}, intro);
  const rappel = recommencer && rappelBrouillon(recommencer);
  ouvrirDialogue(titre, [annonce, rappel, formulaire], {
    petite,
    surFermeture,
    garder: garder ?? (() => touche || valider.disabled),
  });
}

/** Le bouton d'envoi : relire s'il y a un doute, enregistrer, puis toujours dire comment cela s'est terminé. */
function brancherEnvoi({ titre, formulaire, etat, valider, action, verifier, enregistrer, finir }) {
  const dire = (texte, erreur = false) => {
    etat.textContent = texte;
    etat.classList.toggle('mal', erreur);
  };
  let confirme = false; // on a relu une date surprenante, et on la garde
  const faireConfirmer = question => {
    confirme = !!question;
    valider.textContent = question ? 'Oui, c’est bien cela' : action;
    dire(question, confirme);
  };
  formulaire.addEventListener('input', () => faireConfirmer('')); // on corrige : le reproche s'efface
  formulaire.onsubmit = async evenement => {
    evenement.preventDefault();
    if (valider.disabled) return;
    valider.disabled = true;
    dire('Enregistrement…');
    try {
      await attendreLesCommunes(); // un lieu tapé très vite a besoin d'elles pour être compris
      const question = confirme ? '' : verifier();
      if (question) return faireConfirmer(question);
      const merci = await enregistrer(dire);
      finir();
      message(merci, 5000);
    } catch (erreur) {
      console.error(erreur);
      if (erreur.range) finir();
      dire(erreur.message, true);
      if (!formulaire.isConnected || erreur.range) message(`${titre} : ${erreur.message}`, 9000); // fenêtre déjà fermée
    } finally {
      valider.disabled = false;
    }
  };
}

/** Ce qui se passe, qui signe, et les boutons. */
function composerPied({ etat, valider, petite, renoncer }) {
  const signature = element('p', { className: 'signature' }, `Vous signez ${monProfil()?.nom ?? 'sans nom'}`);
  const refus = bouton(renoncer, fermerDialogue, 'bouton');
  return element(
    'div',
    { className: 'pied' },
    etat,
    petite ? null : signature,
    renoncer ? element('div', { className: 'reponses' }, refus, valider) : valider,
  );
}

function rappelBrouillon(recommencer) {
  const rappel = element(
    'div',
    { className: 'brouillon' },
    element('span', {}, 'Votre saisie précédente a été gardée.'),
    bouton(
      'Repartir de zéro',
      () => {
        recommencer();
        rappel.remove();
      },
      'discret',
    ),
  );
  return rappel;
}

/** Sur un téléphone, la touche « suivant » du clavier passe au champ d'après au lieu d'envoyer. */
function passerAuSuivant(evenement) {
  if (evenement.key !== 'Enter' || !ecranTactile() || !evenement.target.matches('input')) return;
  const champs = [...evenement.currentTarget.elements].filter(
    c => c.matches('input:not([type=radio]), select, textarea') && c.offsetParent,
  );
  const suivant = champs[champs.indexOf(evenement.target) + 1];
  if (!suivant) return;
  evenement.preventDefault();
  suivant.focus();
}

/**
 * Met l'écran à jour après un ajout.
 * @param options.arbre faux pour les notes et les documents : rien ne repousse
 * @param options.montrer sélecteur de l'ajout, pour que la fiche défile jusqu'à lui
 */
export async function actualiser(options = {}) {
  const { arbre = true, choisir = filtre.selection, voler = false, montrer = '' } = options;
  const chemin = choisir === filtre.selection ? filtre.chemin : 'racine';
  try {
    recomposer();
    if (arbre) await replanterSurPlace(journal.gedcom);
    const viser = voler || (arbre && app.univers === app.carte); // sur la carte, un lieu a pu s'ajouter
    if (choisir && personne(choisir)) await selectionner(choisir, { voler: viser, chemin });
    else cacherFiche();
    if (montrer) montrerDansFiche(montrer);
    remplirAtelier();
  } catch (erreur) {
    console.error(erreur);
    throw new AffichageEnRetard();
  }
}

/** L'ajout est parti, seul le dessin a échoué : surtout ne pas inviter à l'envoyer une deuxième fois. */
class AffichageEnRetard extends Error {
  range = true;

  constructor() {
    super('C’est bien enregistré, mais l’affichage n’a pas suivi. Rechargez la page pour le voir.');
  }
}

// --- Fiche

export function ouvrirFiche(id) {
  const p = personne(id);
  const champs = champsPersonne(p);
  const unions = p.unions.map(({ famille, conjoint }) => ({
    famille,
    saisie: champsCouple(personne(conjoint), app.famille.F.get(famille).evenements),
  }));
  const lire = () => {
    const change = champs.lire();
    const ajouts = unions
      .map(({ famille, saisie }) => ({ famille, ...saisie.lire() }))
      .filter(({ mariage, divorce }) => mariage || divorce)
      .map(union => preparer('union', { personne: id, ...union }));
    if (Object.keys(change).length) ajouts.unshift(preparer('fiche', { personne: id, champs: change }));
    if (!ajouts.length) throw new Error('Vous n’avez rien changé.');
    return ajouts;
  };
  ouvrirFormulaire({
    titre: p.nomLong,
    intro: 'Complétez ce que vous savez, laissez le reste. Tout peut être annulé plus tard.',
    brouillon: `fiche-${id}`,
    blocs: [...champs.blocs, ...unions.flatMap(({ saisie }) => saisie.blocs)],
    verifier: () => trouverDoute(lire()),
    async enregistrer() {
      const ajouts = lire();
      for (const ajout of ajouts) await ranger(ajout);
      await actualiser({ choisir: id, montrer: trouverLignes(ajouts) });
      return 'Merci, la fiche est à jour.';
    },
  });
}

/** Sélecteur des lignes de la fiche que ces ajouts ont changées. */
function trouverLignes(ajouts) {
  const champs = ajouts.flatMap(ajout =>
    ajout.champs ? Object.keys(ajout.champs) : evenementsDuCouple(ajout),
  );
  return champs.map(nom => `[data-fait=${nom}]`).join();
}

/** Ce qu'un ajout dit d'un couple : 'mariage', 'divorce', ou les deux. */
const evenementsDuCouple = ajout => ['mariage', 'divorce'].filter(type => ajout[type]);

/**
 * Le mariage d'un couple et son divorce, s'ils ont eu lieu. `lire` ne rend que ce qui a changé.
 * Un couple n'est pas forcément marié : tant que le fichier ne le dit pas, le titre non plus.
 */
function champsCouple(conjoint, evenements = []) {
  const [marie, separe] = ['mariage', 'divorce'].map(type => evenements.find(e => e.type === type));
  const avec = conjoint ? ` avec ${app.famille.nomPrecis(conjoint)}` : '';
  const mariage = champEvenement(`Mariage${avec}${marie ? '' : ', s’il a eu lieu'}`, marie);
  const divorce = champAuBesoin('Ce couple a divorcé', `Divorce${avec.replace(' avec', ' d’avec')}`, separe);
  return {
    blocs: [mariage.bloc, ...divorce.blocs],
    lire() {
      const change = Object.entries({ mariage: mariage.lire(), divorce: divorce.lire() });
      return Object.fromEntries(change.filter(([, evenement]) => evenement));
    },
  };
}

/** Une case à cocher qui ouvre une date et un lieu, tous deux facultatifs : un décès, un divorce. */
function champAuBesoin(question, titre, connu) {
  const coche = caseACocher(question, !!connu);
  const champs = champEvenement(titre, connu);
  const suivre = () => {
    champs.bloc.hidden = !coche.valeur;
  };
  coche.entree.onchange = suivre;
  suivre();
  return {
    blocs: [coche.bloc, champs.bloc],
    lire() {
      if (!coche.valeur) return connu ? { fait: false } : null; // noté par erreur
      const change = champs.lire();
      return change || !connu ? { ...change, fait: true } : null;
    },
  };
}

/**
 * Les champs d'une personne, déjà remplis si on la connaît. `lire` ne rend que ce qui a changé.
 * Pour une nouvelle personne, le décès et le métier attendent sous « En dire plus ».
 */
function champsPersonne(p) {
  const avant = {
    prenoms: p?.prenoms.join(' ') ?? '',
    nom: p?.nom ?? '',
    sexe: 'FM'.includes(p?.sexe ?? '?') ? p.sexe : '',
    metiers: p?.metiers.join(', ') ?? '',
  };
  const prenoms = champ('Prénoms', avant.prenoms, {
    exemple: PRENOMS_EXEMPLES.F,
    aide: 'Le prénom d’usage en premier.',
    majuscules: 'words',
  });
  const nom = champ('Nom de naissance', avant.nom, { exemple: 'Durand', majuscules: 'words' });
  const donnerExemple = sexe => {
    prenoms.entree.placeholder = PRENOMS_EXEMPLES[sexe] ?? PRENOMS_EXEMPLES.F;
  };
  donnerExemple(avant.sexe);
  const sexe = choixVisible('Sexe', avant.sexe ? SEXES.slice(0, 2) : SEXES, avant.sexe, donnerExemple);
  const naissance = champEvenement('Naissance', p?.naissance);
  const deces = champAuBesoin('Cette personne est décédée', 'Décès', p?.deces);
  const metiers = champ('Métier', avant.metiers, { exemple: 'Menuisier, cabaretier' });
  const suite = [...deces.blocs, metiers.bloc];
  return {
    nom,
    sexe,
    donnerExemple,
    blocs: [
      element('div', { className: 'duo' }, prenoms.bloc, nom.bloc),
      sexe.bloc,
      naissance.bloc,
      ...(p ? suite : [element('details', {}, element('summary', {}, 'En dire plus'), suite)]),
    ],
    lire() {
      const change = {};
      if (prenoms.valeur !== avant.prenoms) change.prenoms = prenoms.valeur;
      if (nom.valeur !== avant.nom) change.nom = nom.valeur;
      if (sexe.valeur && sexe.valeur !== avant.sexe) change.sexe = sexe.valeur;
      if (metiers.valeur !== avant.metiers) change.metiers = metiers.valeur.split(/[,;]/);
      const quand = naissance.lire();
      if (quand) change.naissance = quand;
      const fin = deces.lire();
      if (fin) change.deces = fin;
      return change;
    },
  };
}

// --- Nouveau proche

/** `lienChoisi` : 'pere', 'mere', 'conjoint', 'enfant' ou 'fratrie', si on le connaît déjà. */
export function ajouterProche(id, lienChoisi = null) {
  const p = personne(id);
  const liens = [
    p.pere ? null : ['pere', 'Son père'],
    p.mere ? null : ['mere', 'Sa mère'],
    ['enfant', 'Son enfant'],
    ['conjoint', 'Son conjoint ou sa conjointe'],
    ['fratrie', 'Son frère ou sa sœur'],
  ].filter(Boolean);
  const champs = champsPersonne(null);
  const lien = choixVisible(`Pour ${p.nomComplet}, c’est`, liens, lienChoisi ?? liens[0][0], () =>
    suivreLien(),
  );
  const unions = p.unions.map(u => [u.famille, nommerConjoint(u)]);
  const avec = choix('Avec', [...unions, ['', 'une autre personne']]);
  const autreParent = questionAutreParent(p);
  const couple = champsCouple(null);
  const blocCouple = element('div', {}, couple.blocs);
  const memeNom = boutonMemeNom(p.nom, champs.nom.entree);
  champs.nom.bloc.append(memeNom);
  const estParent = () => ['pere', 'mere'].includes(lien.valeur);
  const suivreLien = () => {
    avec.bloc.hidden = lien.valeur !== 'enfant' || !p.unions.length;
    if (autreParent) autreParent.bloc.hidden = lien.valeur !== 'conjoint';
    blocCouple.hidden = lien.valeur !== 'conjoint';
    memeNom.hidden = !p.nom || !partageLeNom(p, lien.valeur);
    champs.sexe.bloc.hidden = estParent(); // le lien le dit déjà
    champs.donnerExemple(SEXE_DU_LIEN[lien.valeur] ?? champs.sexe.valeur);
  };
  suivreLien();
  const parentChoisi = PARENTS[lienChoisi];
  lien.bloc.hidden = !!parentChoisi; // le titre le dit
  const lire = () => {
    const change = champs.lire();
    if (!change.prenoms && !change.nom) throw new Error('Indiquez au moins un prénom ou un nom.');
    if (estParent()) delete change.sexe;
    const famille = { enfant: () => avec.valeur || null, conjoint: () => lireAutreParent(autreParent) };
    return preparer('personne', {
      personne: id,
      lien: lien.valeur,
      famille: famille[lien.valeur]?.() ?? null,
      champs: change,
      ...(lien.valeur === 'conjoint' ? couple.lire() : {}),
    });
  };
  ouvrirFormulaire({
    titre: parentChoisi ? `${parentChoisi} ${avecDe(p.nomComplet)}` : 'Ajouter un proche',
    brouillon: `proche-${id}-${lienChoisi ?? ''}`,
    blocs: [lien.bloc, avec.bloc, autreParent?.bloc, ...champs.blocs, blocCouple],
    action: 'Ajouter à l’arbre',
    verifier: () => trouverDoute([lire()]),
    async enregistrer() {
      const apport = lire();
      const { prenoms, nom } = apport.champs;
      await ranger(apport);
      await actualiser({ choisir: `@N${apport.id}@`, voler: true });
      return `Bienvenue à ${[prenoms, nom].filter(Boolean).join(' ')} dans l’arbre.`;
    },
  });
}

const nommerConjoint = ({ conjoint }) =>
  conjoint ? app.famille.nomPrecis(personne(conjoint)) : 'parent non précisé';

function boutonMemeNom(nom, entree) {
  const recopier = () => {
    entree.value = nom;
    entree.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return bouton(`Même nom : ${nom}`, recopier, 'discret');
}

/** Un conjoint n'est pas toujours l'autre parent des enfants déjà connus : on le demande. */
function questionAutreParent(p) {
  const incompletes = p.unions.filter(u => !u.conjoint && enfantsDe(u).length);
  if (!incompletes.length) return null;
  const seule = incompletes.length === 1;
  const titre = `Est-ce aussi l’autre parent ${seule ? nommerEnfants(incompletes[0]) : 'de certains enfants'} ?`;
  const reponses = incompletes.map(u => [u.famille, seule ? 'Oui' : `Oui, ${nommerEnfants(u)}`]);
  return choixVisible(titre, [...reponses, ['non', 'Non']], null);
}

const enfantsDe = union => app.famille.F.get(union.famille).enfants.map(personne);

/** « de Paul et Marie », « d’Anne », « de ses 5 enfants » */
function nommerEnfants(union) {
  const enfants = enfantsDe(union);
  if (enfants.length > ENFANTS_NOMMES) return `de ses ${enfants.length} enfants`;
  return avecDe(enumerer(enfants.map(enfant => enfant.usuel || enfant.nomComplet)));
}

/** L'union que ce conjoint complète, ou null. Sans réponse, on redemande : deviner donnerait un faux parent. */
function lireAutreParent(question) {
  if (!question || question.valeur === 'non') return null;
  if (question.valeur) return question.valeur;
  question.bloc.scrollIntoView({ block: 'center' });
  throw new Error('Dites si c’est aussi l’autre parent.');
}

/** Le nom passe d'habitude du père aux enfants ; il n'est que proposé, jamais écrit d'office. */
function partageLeNom(p, lien) {
  if (lien === 'enfant') return p.sexe !== 'F';
  return lien === 'pere' || lien === 'fratrie';
}

// --- Retirer ou rétablir

export function confirmerRetrait(apport) {
  const retire = journal.retires.has(apport.id);
  const consequence = retire
    ? 'Il réapparaîtra pour toute la famille.'
    : 'Il disparaîtra pour toute la famille, mais restera dans « Compléter » pour être rétabli.';
  ouvrirFormulaire({
    titre: retire ? 'Rétablir cet ajout ?' : 'Retirer cet ajout ?',
    petite: true,
    intro: `${decrireApport(apport)}, par ${auteurDe(apport)} le ${dateLongue(apport.date)}. ${consequence}`,
    blocs: [],
    action: retire ? 'Rétablir' : 'Retirer',
    renoncer: retire ? 'Laisser ainsi' : 'Garder',
    async enregistrer() {
      const cibles = retire ? retraitsDe(apport.id).map(r => r.id) : [apport.id];
      for (const cible of cibles) await ranger(preparer('retrait', { cible }));
      await actualiser({ arbre: !['note', 'document'].includes(apport.type) });
      return retire ? 'Ajout rétabli.' : 'Ajout retiré.';
    },
  });
}

/** « Marie Durand : naissance, métier » */
export function decrireApport(apport) {
  const connue = personne(apport.personne);
  const qui = connue ? app.famille.nomPrecis(connue) : 'une personne retirée';
  const decrire = {
    fiche: () =>
      `${qui} : ${Object.keys(apport.champs)
        .map(c => NOMS_CHAMPS[c])
        .join(', ')}`,
    union: () => `${qui} : ${evenementsDuCouple(apport).join(', ')}`,
    note: () => `${qui} : « ${raccourcir(apport.texte)} »`,
    document: () => `${qui} : ${apport.nature.toLowerCase()}, « ${apport.titre} »`,
    personne: () =>
      `${[apport.champs.prenoms, apport.champs.nom].filter(Boolean).join(' ')}, ${LIENS[apport.lien]} ${avecDe(qui)}`,
    branche: () => `Branche « ${apport.titre} »`,
    profil: () => `Profil ${avecDe(apport.nom)}`,
  };
  return decrire[apport.type]();
}

function raccourcir(texte) {
  return texte.length > 60 ? texte.slice(0, 58).trimEnd() + '…' : texte;
}
