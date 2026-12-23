// L'assistant « Mettre en ligne » guide la première publication, puis les mises à jour. Sur l'ordinateur seulement.
import { dejaPrepare, publier, mettreAJour, montrerDossier, proposerMotDePasse } from '../partage/publier.js';
import { element, bouton, ouvrirDialogue, pluriel } from './page.js';
import { champ } from './champs.js';

const NOUVEAU_DEPOT = 'https://github.com/new';
const NOUVELLE_CLE = 'https://github.com/settings/personal-access-tokens/new';
const EXEMPLE_CLE = 'github_pat_…';

export async function ouvrirAssistant() {
  if (await dejaPrepare()) proposerMiseAJour();
  else proposerPublication();
}

// --- Première publication

function proposerPublication() {
  const motDePasse = champMotDePassePropose();
  const site = champ('Dépôt public du site', '', { exemple: 'compte/arbre', majuscules: 'none' });
  const rangement = champ('Dépôt privé du rangement', '', {
    exemple: 'compte/arbre-rangement',
    majuscules: 'none',
  });
  const jeton = champ('Clé d’accès au rangement', '', {
    exemple: EXEMPLE_CLE,
    longueur: 300,
    type: 'password',
  });
  const etapes = [
    etape(
      '1. Noter le mot de passe',
      'Le même pour toute la famille. Les accents et les majuscules ne comptent pas.',
      motDePasse.bloc,
    ),
    etape(
      '2. Créer deux dépôts sur GitHub',
      'Dans votre compte GitHub : son nom et celui du dépôt public se voient dans l’adresse du site. Si ce ' +
        'compte porte des sites faits par d’autres, prenez plutôt une organisation gratuite, réservée à l’arbre : ' +
        'ils pourraient lire la mémoire de celui-ci. Un public pour le site : cochez la case nommée « Add README », ' +
        'sans quoi sa protection ne peut pas être vérifiée. Un privé pour ranger l’arbre et ses ajouts : ' +
        'laissez-le vide.',
      lien('Créer un dépôt', NOUVEAU_DEPOT),
      element('div', { className: 'duo' }, site.bloc, rangement.bloc),
    ),
    etape(
      '3. Créer la clé d’accès',
      'Dans « Resource owner », le compte des deux dépôts ; puis « Only select repositories » avec le seul ' +
        'dépôt privé, et la seule permission « Contents : Read and write » : toute la famille utilisera cette ' +
        'clé. Prenez la durée la plus longue et notez sa date de fin : il faudra alors la remplacer.',
      lien('Créer la clé', NOUVELLE_CLE),
      jeton.bloc,
    ),
  ];
  const formulaire = formulaireEnvoi('Préparer le site', etapes, async dire => {
    exiger([site, rangement, jeton].map(saisie => [saisie, saisie.valeur ? '' : 'À remplir.']));
    const demande = { site: site.valeur, rangement: rangement.valeur, jeton: jeton.valeur };
    return publier({ ...demande, motDePasse: motDePasse.zone.value }, dire);
  });
  const promesse =
    'Tout part chiffré : sans le mot de passe de la famille, le site ne montre rien, pas même un nom.';
  ouvrirDialogue('Mettre l’arbre en ligne', [element('p', {}, promesse), formulaire]);
}

function etape(titre, explication, ...contenu) {
  const legende = element('legend', {}, titre);
  return element('fieldset', { className: 'etape' }, legende, element('p', {}, explication), ...contenu);
}

function lien(texte, href) {
  return element('a', { href, target: '_blank', rel: 'noopener noreferrer' }, texte);
}

/** Le mot de passe est toujours tiré au sort par le site : une phrase choisie soi-même se devine. */
function champMotDePassePropose() {
  const zone = element('textarea', {
    id: 'mot-propose',
    rows: 2,
    readOnly: true,
    value: proposerMotDePasse(),
  });
  zone.setAttribute('aria-describedby', 'mot-propose-aide');
  const changer = () => {
    zone.value = proposerMotDePasse();
  };
  const conseil = 'Notez-le avant de continuer : personne ne pourra vous le redonner.';
  const bloc = element(
    'div',
    { className: 'champ' },
    element('label', { htmlFor: zone.id }, 'Mot de passe de la famille'),
    zone,
    element('small', { id: 'mot-propose-aide' }, conseil),
    bouton('En proposer un autre', changer, 'discret'),
  );
  return { bloc, zone };
}

// --- Mise à jour

function proposerMiseAJour() {
  const motDePasse = champMotDePasse('Mot de passe de la famille', 'current-password');
  const jeton = champ('Nouvelle clé d’accès', '', {
    aide: 'Seulement si l’ancienne a expiré.',
    exemple: EXEMPLE_CLE,
    longueur: 300,
    type: 'password',
  });
  const formulaire = formulaireEnvoi(
    'Mettre à jour',
    [motDePasse.bloc, jeton.bloc, autreMotDePasse()],
    dire => {
      const vide = !motDePasse.entree.value.trim();
      exiger([[motDePasse, vide ? 'Indiquez le mot de passe de la famille.' : '']]);
      return mettreAJour({ motDePasse: motDePasse.entree.value, jeton: jeton.valeur }, dire);
    },
  );
  const promesse =
    'Les ajouts faits en ligne arrivent ici, ceux d’ici partent en ligne, et le site est refait.';
  ouvrirDialogue('Mettre le site à jour', [element('p', {}, promesse), formulaire]);
}

function autreMotDePasse() {
  const conseil =
    'Si vous connaissez l’ancien, mettez d’abord le site à jour. Sinon, continuez : seuls les ajouts faits en ' +
    'ligne et pas encore reçus ici seront perdus.';
  const menage =
    'Il faudra un nouveau dépôt public, un nouveau rangement et une nouvelle clé. Supprimez les anciens sur ' +
    'GitHub : l’ancien mot de passe ouvre encore tout ce qu’ils gardent, même dans leur historique. Pour garder ' +
    'la même adresse, supprimez d’abord l’ancien dépôt public, puis recréez-le sous le même nom.';
  return element(
    'fieldset',
    { className: 'etape' },
    element('legend', {}, 'Changer de mot de passe'),
    element('p', {}, conseil),
    element('p', {}, menage),
    bouton('Prendre un nouveau mot de passe', proposerPublication, 'discret'),
  );
}

// --- Commun

function champMotDePasse(titre, remplissage) {
  const saisie = champ(titre, '', { remplissage, longueur: 300, type: 'password' });
  const basculer = () => {
    const cache = saisie.entree.type === 'password';
    saisie.entree.type = cache ? 'text' : 'password';
    montrer.textContent = cache ? 'Cacher' : 'Montrer';
  };
  const montrer = bouton('Montrer', basculer, 'discret');
  saisie.bloc.append(montrer);
  return saisie;
}

/** Arrête l'envoi s'il y a un souci, et l'écrit sous son champ. constats = [[champ, souci ou ''], …] */
function exiger(constats) {
  const soucis = constats.filter(([, souci]) => souci);
  if (!soucis.length) return;
  for (const [saisie, souci] of soucis) {
    saisie.dire(souci, true);
    saisie.entree.addEventListener('input', () => saisie.dire(''), { once: true });
  }
  const [premier] = soucis[0];
  premier.entree.focus({ preventScroll: true });
  premier.bloc.scrollIntoView({ block: 'center' });
  throw new Error('Un point est à revoir plus haut.');
}

/** Un formulaire qui raconte ce qu'il fait. `agir(dire)` rend le bilan { recus, envoyes, illisibles, repares }. */
function formulaireEnvoi(titre, contenu, agir) {
  const etat = element('p', { className: 'etat-envoi', role: 'status' });
  const envoyer = element('button', { type: 'submit', className: 'or' }, titre);
  const pied = element('div', { className: 'pied' }, etat, envoyer);
  const formulaire = element('form', { className: 'saisie', noValidate: true }, contenu, pied);
  const dire = (texte, souci = false) => {
    etat.textContent = texte;
    etat.classList.toggle('mal', souci);
  };
  formulaire.onsubmit = async evenement => {
    evenement.preventDefault();
    envoyer.disabled = true;
    try {
      montrerBilan(await agir(dire));
    } catch (erreur) {
      console.error(erreur);
      dire(erreur.message, true);
      envoyer.disabled = false;
    }
  };
  return formulaire;
}

function montrerBilan({ recus, envoyes, illisibles, repares = 0 }) {
  const accord = illisibles > 1 ? 's' : '';
  const perdus = `${pluriel(illisibles, 'fichier')} illisible${accord}, laissé${accord} de côté.`;
  const suite =
    'Il reste à publier le dossier « site-en-ligne » dans le dépôt public, ' +
    'avec GitHub Desktop par exemple : bouton « Commit », puis bouton « Push origin ».';
  const adresse =
    'Le dépôt public montre le nom et l’adresse de la personne qui envoie : dans GitHub Desktop, ' +
    'choisissez l’adresse « noreply » avant le premier envoi.';
  const actions = [
    bouton('Ouvrir le dossier', montrerDossier, 'or'),
    recus > 0 ? bouton('Recharger la page', () => location.reload(), 'discret') : null,
  ];
  ouvrirDialogue('Le site est prêt', [
    element('p', {}, `Fichiers mis en commun : ${pluriel(recus, 'reçu')}, ${pluriel(envoyes, 'envoyé')}.`),
    illisibles > 0 ? element('p', {}, perdus) : null,
    repares > 0 ? element('p', {}, decrireReparations(repares)) : null,
    element('p', {}, suite),
    element('p', {}, adresse),
    recus > 0 ? element('p', {}, 'Rechargez la page pour voir les ajouts arrivés du site.') : null,
    element('div', { className: 'actions' }, actions),
  ]);
}

/** Des fichiers ont été modifiés en ligne sans passer par le site. */
function decrireReparations(nombre) {
  if (nombre === 1) return '1 fichier modifié en ligne a été remis en état depuis cet ordinateur.';
  return `${nombre} fichiers modifiés en ligne ont été remis en état depuis cet ordinateur.`;
}
