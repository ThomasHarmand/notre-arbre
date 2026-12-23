// Les documents d'une personne : photographier ou choisir, vérifier et alléger, envoyer, puis montrer.
import { app } from '../app.js';
import { NATURES, nouvelIdentifiant } from '../genealogie/apports.js';
import { avecDe } from '../genealogie/gedcom.js';
import { nettoyer } from '../genealogie/saisie.js';
import { journal, preparer, ranger, auteurDe, peutEcrire } from '../partage/journal.js';
import {
  element,
  bouton,
  boutonIcone,
  icone,
  message,
  cacherMessage,
  ouvrirDialogue,
  dateLongue,
  pluriel,
} from './page.js';
import { champ, choix, caseACocher } from './champs.js';
import { ouvrirFormulaire, actualiser, confirmerRetrait } from './formulaires.js';

const IMAGES = 'image/jpeg,image/png,image/webp,image/gif'; // ainsi, l'iPhone convertit lui-même ses photos en JPEG
const TYPES_ACCEPTES = `${IMAGES},application/pdf`;

const TAILLE_LUE_MAX = 80e6; // octets, avant allègement
const TAILLE_RANGEE_MAX = 20e6;
const COTE_MAX = 2000; // px : assez pour relire un acte
const POIDS_VISE = 500e3; // octets, pour une photo : le site reste léger
const QUALITES = [0.86, 0.78, 0.7, 0.6]; // essayées dans l'ordre, jusqu'au poids visé
const PHOTOS_SITUEES = ['jpg', 'heic', 'webp']; // redessinées même petites : la position GPS du téléphone disparaît
const COTE_VIGNETTE = 320;
const FICHIERS_ENSEMBLE = 20;

const MIME = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
};
const extensionDe = nom => nom.split('.').pop();

/** Documents choisis mais pas encore envoyés, par personne : on les retrouve si la fenêtre se ferme trop tôt. */
const enAttente = new Map();

// --- Sur la fiche

/** Ce que la fiche montre : { nombre, enAttente, contenu }, ou null si l'on ne peut que lire et qu'il n'y a rien. */
export function sectionDocuments(p) {
  const liste = journal.suivi.get(p.id)?.documents ?? [];
  if (!liste.length && !peutEcrire()) return null;
  const vignettes = liste.map(d =>
    element(
      'button',
      {
        type: 'button',
        className: 'doc',
        title: `${d.nature}, ajout ${avecDe(auteurDe(d))}`,
        onclick: () => voirDocument(d),
      },
      d.vignette
        ? element('img', { src: d.vignette, alt: '' })
        : element('span', { className: 'pdf' }, 'PDF'),
      element('small', {}, d.titre),
    ),
  );
  const contenu = [
    vignettes.length ? element('div', { className: 'docs' }, vignettes) : '',
    peutEcrire() ? rappelAttente(p.id) : '',
    peutEcrire() ? sources(p.id) : '',
  ];
  return { nombre: liste.length, enAttente: enAttente.has(p.id), contenu };
}

function rappelAttente(id) {
  const saisies = enAttente.get(id);
  if (!saisies) return '';
  const reste = saisies.filter(s => !s.range).length;
  return element(
    'div',
    { className: 'reprise' },
    element('span', {}, `${pluriel(reste, 'document')} pas encore ${reste > 1 ? 'envoyés' : 'envoyé'}`),
    bouton('Reprendre', () => proposerEnvoi(id, saisies), 'bouton'),
  );
}

/** Trois entrées au doigt ; une seule à la souris, où l'on peut aussi glisser le fichier sur la page. */
function sources(id) {
  const choisir = proprietes => () => {
    const entree = element('input', { type: 'file', ...proprietes });
    if (proprietes.appareil) entree.setAttribute('capture', 'environment');
    entree.onchange = () => joindreDocuments(id, entree.files);
    entree.click();
  };
  return element(
    'div',
    { className: 'sources' },
    boutonIcone('appareil', 'Photographier', choisir({ accept: IMAGES, appareil: true }), 'au-doigt'),
    boutonIcone('image', 'Mes photos', choisir({ accept: IMAGES, multiple: true }), 'au-doigt'),
    boutonIcone('fichier', 'Un fichier', choisir({ accept: TYPES_ACCEPTES, multiple: true })),
  );
}

/** Ouvre directement l'appareil photo ou le choix d'une image, depuis le haut de la fiche. */
export function choisirPhoto(id) {
  const entree = element('input', { type: 'file', accept: IMAGES, multiple: true });
  entree.onchange = () => joindreDocuments(id, entree.files);
  entree.click();
}

// --- Préparer

/** Vraie nature d'un fichier, lue dans ses premiers octets : l'extension peut mentir. */
function reconnaitreType(octets) {
  const debut = String.fromCharCode(...octets.subarray(0, 12));
  if (debut.startsWith('\xff\xd8\xff')) return 'jpg';
  if (debut.startsWith('\x89PNG')) return 'png';
  if (debut.startsWith('GIF8')) return 'gif';
  if (debut.startsWith('%PDF-')) return 'pdf';
  if (debut.startsWith('RIFF') && debut.endsWith('WEBP')) return 'webp';
  if (/^....ftyp(hei|hev|mif|msf)/s.test(debut)) return 'heic'; // photo d'iPhone
  return null;
}

/** Rend { octets, extension, vignette } prêts à ranger, ou lève une erreur qui dit pourquoi c'est refusé. */
export async function preparerDocument(fichier) {
  if (!fichier.size) throw new Error('ce fichier est vide');
  if (fichier.size > TAILLE_LUE_MAX) throw new Error(`ce fichier dépasse ${decrireTaille(TAILLE_LUE_MAX)}`);
  const octets = new Uint8Array(await fichier.arrayBuffer());
  const extension = reconnaitreType(octets);
  if (!extension) throw new Error('seuls les photos (JPEG, PNG, WebP) et les PDF sont acceptés');
  const pret =
    extension === 'pdf' ? { octets, extension, vignette: '' } : await preparerPhoto(octets, extension);
  if (pret.octets.length > TAILLE_RANGEE_MAX)
    throw new Error(
      `ce fichier pèse ${decrireTaille(pret.octets.length)}, le maximum est ${decrireTaille(TAILLE_RANGEE_MAX)}`,
    );
  return pret;
}

async function preparerPhoto(octets, extension) {
  const image = await ouvrirImage(octets, extension);
  const vignette = redessiner(image, COTE_VIGNETTE).toDataURL('image/jpeg', 0.74);
  const lourde = octets.length > POIDS_VISE || Math.max(image.width, image.height) > COTE_MAX;
  const aRefaire = PHOTOS_SITUEES.includes(extension) || (lourde && extension !== 'gif');
  const pret = aRefaire ? { octets: await alleger(image), extension: 'jpg' } : { octets, extension };
  image.close();
  return { ...pret, vignette };
}

/** Réduit une photo, puis baisse la qualité juste ce qu'il faut. Rend les octets d'un JPEG. */
async function alleger(image) {
  const toile = redessiner(image, COTE_MAX);
  let photo = null;
  for (const qualite of QUALITES) {
    photo = await enJpeg(toile, qualite);
    if (photo.size <= POIDS_VISE) break;
  }
  return new Uint8Array(await photo.arrayBuffer());
}

async function ouvrirImage(octets, extension) {
  try {
    return await createImageBitmap(new Blob([octets]));
  } catch {
    if (extension === 'heic')
      throw new Error(
        'ce navigateur ne lit pas les photos au format de l’iPhone (HEIC). Envoyez-la depuis l’iPhone, ' +
          'ou enregistrez-la d’abord en JPEG',
      );
    throw new Error('cette image est abîmée');
  }
}

function redessiner(image, coteMax) {
  const echelle = Math.min(1, coteMax / Math.max(image.width, image.height));
  const toile = element('canvas', {
    width: Math.max(1, Math.round(image.width * echelle)),
    height: Math.max(1, Math.round(image.height * echelle)),
  });
  const dessin = toile.getContext('2d');
  dessin.fillStyle = '#fff'; // sous les images transparentes
  dessin.fillRect(0, 0, toile.width, toile.height);
  dessin.imageSmoothingQuality = 'high';
  dessin.drawImage(image, 0, 0, toile.width, toile.height);
  return toile;
}

function enJpeg(toile, qualite) {
  return new Promise((reussi, echoue) => {
    toile.toBlob(
      b => (b ? reussi(b) : echoue(new Error('cette image est trop grande pour cet appareil'))),
      'image/jpeg',
      qualite,
    );
  });
}

function decrireTaille(octets) {
  return octets > 1e6
    ? `${(octets / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`
    : `${Math.max(1, Math.round(octets / 1e3))} Ko`;
}

// --- Ranger

/** Prépare un ou plusieurs fichiers, puis propose de les ranger sur la fiche d'une personne. */
export async function joindreDocuments(id, fichiers) {
  if (!fichiers.length) return;
  message('Préparation…', 0);
  const prets = [];
  const refuses = [];
  for (const fichier of [...fichiers].slice(0, FICHIERS_ENSEMBLE)) {
    try {
      prets.push({ nom: fichier.name, ...(await preparerDocument(fichier)) });
    } catch (erreur) {
      refuses.push(`${fichier.name} : ${erreur.message}.`);
    }
  }
  if (fichiers.length > FICHIERS_ENSEMBLE)
    refuses.push(`Seuls les ${FICHIERS_ENSEMBLE} premiers sont là : ajoutez les autres ensuite.`);
  cacherMessage();
  if (!prets.length) {
    message(refuses.join(' '), 8000);
    return;
  }
  const dejaLa = (enAttente.get(id) ?? []).filter(s => !s.range);
  const saisies = [...dejaLa, ...prets.map(saisieDocument)];
  enAttente.set(id, saisies);
  proposerEnvoi(id, saisies, refuses.join(' '));
}

function proposerEnvoi(id, saisies, intro = '') {
  const p = app.famille.P.get(id);
  const reste = saisies.filter(s => !s.range);
  ouvrirFormulaire({
    titre:
      reste.length > 1
        ? `${reste.length} documents ${app.famille.de(p)}`
        : `Un document ${app.famille.de(p)}`,
    intro,
    blocs: reste.map(s => s.bloc),
    action: 'Ranger sur sa fiche',
    async enregistrer() {
      for (const saisie of reste) {
        if (!saisie.range) await envoyer(id, saisie); // ce qui est parti avant une coupure ne repart pas
      }
      enAttente.delete(id);
      await actualiser({ arbre: false, choisir: id, montrer: '.doc:last-child' });
      return reste.length > 1 ? 'Merci, les documents sont rangés.' : 'Merci, le document est rangé.';
    },
    surFermeture() {
      if (enAttente.has(id)) actualiser({ arbre: false, choisir: id }); // la fiche rappelle ce qui attend
    },
  });
}

async function envoyer(id, saisie) {
  const { avancement } = saisie;
  avancement.className = 'avancement';
  avancement.replaceChildren('Envoi…');
  const trait = element('div', { className: 'envoi-en-cours' });
  avancement.before(trait);
  try {
    await rangerDocument(id, saisie);
    saisie.range = true;
    avancement.classList.add('range');
    avancement.replaceChildren(icone('coche'), 'Rangé');
  } catch (erreur) {
    avancement.classList.add('mal');
    avancement.replaceChildren(icone('alerte'), 'Pas encore envoyé');
    throw new Error(`${erreur.message} Rien n’est perdu : touchez le bouton pour réessayer.`);
  } finally {
    trait.remove();
  }
}

function saisieDocument(document) {
  const nom = nettoyer(document.nom.replace(/\.[^.]+$/, '').replaceAll('_', ' '), 120);
  const parlant =
    /[a-zà-ÿ]{3,}/i.test(nom) && !/^(img|image|dsc|dcim|pxl|photo|scan|screenshot|whatsapp)\b/i.test(nom);
  const titre = champ('Titre', parlant ? nom : '', {
    longueur: 140,
    exemple: 'Devant la maison, 1932',
    aide: decrireTaille(document.octets.length),
  });
  const nature = choix(
    'Quel document ?',
    NATURES.map(n => [n, n]),
    devinerNature(document),
  );
  const portrait = caseACocher('Montrer cette photo en tête de sa fiche');
  portrait.bloc.hidden = document.extension === 'pdf';
  const apercu = document.vignette
    ? element('img', { src: document.vignette, alt: 'Aperçu' })
    : element('span', { className: 'pdf' }, 'PDF');
  const avancement = element('p', { className: 'avancement', role: 'status' });
  const bloc = element(
    'div',
    { className: 'doc-saisie' },
    apercu,
    titre.bloc,
    nature.bloc,
    portrait.bloc,
    avancement,
  );
  return { document, titre, nature, portrait, avancement, bloc, range: false };
}

function devinerNature({ nom, extension }) {
  if (/mari/i.test(nom)) return 'Acte de mariage';
  if (/d[ée]c[èe]s/i.test(nom)) return 'Acte de décès';
  if (/nais/i.test(nom)) return 'Acte de naissance';
  if (/bapt/i.test(nom)) return 'Acte de baptême';
  if (/livret/i.test(nom)) return 'Livret de famille';
  return extension === 'pdf' ? 'Autre document' : 'Photo';
}

async function rangerDocument(personne, { document, titre, nature, portrait }) {
  const id = nouvelIdentifiant();
  const apport = preparer(
    'document',
    {
      personne,
      fichier: `${id}.${document.extension}`,
      titre: titre.valeur || nature.valeur,
      nature: nature.valeur,
      portrait: portrait.valeur,
      vignette: document.vignette,
    },
    id,
  );
  await ranger(apport, document.octets);
}

// --- Montrer

export async function voirDocument(document) {
  message('Ouverture du document…', 0);
  try {
    const extension = extensionDe(document.fichier);
    const octets = await journal.rangement.lire(document.fichier);
    if (reconnaitreType(octets) !== extension) throw new Error('le contenu ne correspond pas à son type');
    cacherMessage();
    montrer(document, new Blob([octets], { type: MIME[extension] }), extension);
  } catch (erreur) {
    console.error(erreur);
    message(`Document illisible : ${erreur.message}`, 6000);
  }
}

function montrer(document, contenu, extension) {
  const adresse = URL.createObjectURL(contenu);
  const personne = app.famille.P.get(document.personne);
  const qui = personne ? app.famille.nomPrecis(personne) : '';
  const nomFichier = `${document.titre.replace(/[\\/:*?"<>|]/g, ' ')}.${extension}`;
  const pdf = extension === 'pdf';
  const suites = element(
    'div',
    { className: 'suites' },
    element(
      'a',
      { href: adresse, target: '_blank', rel: 'noopener', className: 'bouton' },
      pdf ? 'Ouvrir le PDF' : 'Ouvrir en grand',
    ),
    element('a', { href: adresse, download: nomFichier, className: 'bouton' }, 'Enregistrer'),
    peutEcrire() ? bouton('Retirer de la fiche', () => confirmerRetrait(document), 'discret') : null,
  );
  ouvrirDialogue(
    document.titre,
    [
      element(
        'p',
        {},
        `${document.nature}, pour ${qui}. Ajout ${avecDe(auteurDe(document))} le ${dateLongue(document.date)}.`,
      ),
      // jamais dans la page : un lien caché dans un PDF pourrait la remplacer par une fausse
      pdf
        ? element('p', {}, 'Ce document est un PDF : il s’ouvre dans un autre onglet.')
        : grandePhoto(adresse, document.titre),
      suites,
    ],
    { large: !pdf, surFermeture: () => setTimeout(() => URL.revokeObjectURL(adresse), 60_000) },
  );
}

/** Un toucher agrandit la photo pour lire l'écriture ; un autre la remet entière. */
function grandePhoto(adresse, titre) {
  const cadre = element('div', { className: 'cadre-image' });
  const photo = element('img', { src: adresse, alt: titre, className: 'vue-image' });
  const agrandir = element(
    'button',
    { type: 'button', className: 'agrandir', 'aria-label': 'Agrandir ou réduire la photo' },
    photo,
  );
  agrandir.onclick = evenement => {
    const { left, top, width, height } = photo.getBoundingClientRect();
    // le point touché reste au milieu
    const x = (evenement.clientX - left) / width;
    const y = (evenement.clientY - top) / height;
    if (!cadre.classList.toggle('grand')) return;
    cadre.scrollLeft = x * cadre.scrollWidth - cadre.clientWidth / 2;
    cadre.scrollTop = y * cadre.scrollHeight - cadre.clientHeight / 2;
  };
  cadre.append(agrandir);
  return cadre;
}
