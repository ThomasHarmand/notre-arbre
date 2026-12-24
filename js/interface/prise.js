// Demander une photo ou un fichier. La fenêtre reste ouverte pendant la prise de vue : on sait toujours où l'on en est.
//
// Le champ « fichier » vit dans cette fenêtre. Détaché de la page, Safari peut l'effacer de la mémoire pendant que
// l'appareil photo est ouvert, et la photo n'arrive alors nulle part, sans un mot.
import { element, boutonIcone, ouvrirDialogue, fermerDialogue, ecranTactile } from './page.js';

const IMAGES = 'image/jpeg,image/png,image/webp,image/gif'; // ainsi, l'iPhone convertit lui-même ses photos en JPEG
const SOURCES = {
  appareil: {
    icone: 'appareil',
    texte: 'Prendre une photo',
    accept: IMAGES,
    attente: 'En attente de votre photo…',
  },
  photos: { icone: 'image', texte: 'Choisir dans mes photos', accept: IMAGES, multiple: true },
  fichier: {
    icone: 'fichier',
    texte: 'Choisir un fichier',
    accept: `${IMAGES},application/pdf`,
    multiple: true,
  },
};
const ATTENTE = 'En attente de votre choix…';
const RIEN = 'Aucune photo reçue. Vous pouvez recommencer.';

/**
 * Ouvre la fenêtre. Avec une `source`, lance tout de suite l'appareil photo ou le choix : il faut alors être dans
 * le geste même de la personne, sans quoi le navigateur refuse.
 * @param recevoir appelée avec la liste des fichiers ; `renoncer`, si la fenêtre se ferme sans rien
 */
export function ouvrirPrise({ titre, annonce = '', source = null, demarrer, recevoir, renoncer }) {
  const etat = element('p', { className: 'prise-etat', role: 'status' }, annonce);
  const boutons = element('div', { className: 'prise-choix' });
  const champs = {};
  let recu = false;
  const lancer = nom => {
    etat.textContent = SOURCES[nom].attente ?? ATTENTE;
    demarrer();
    champs[nom].value = ''; // la même photo peut être choisie deux fois de suite
    champs[nom].click();
  };
  for (const [nom, { icone, texte, accept, multiple = false }] of Object.entries(SOURCES)) {
    if (nom !== 'fichier' && !ecranTactile()) continue; // à la souris, un seul choix suffit
    const champ = element('input', { type: 'file', accept, multiple, className: 'invisible', tabIndex: -1 });
    champ.setAttribute('aria-hidden', 'true');
    if (nom === 'appareil') champ.setAttribute('capture', 'environment');
    champ.onchange = () => {
      if (!champ.files.length) return;
      recu = true;
      recevoir([...champ.files]);
    };
    champ.addEventListener('cancel', () => {
      if (source && !ecranTactile()) fermerDialogue();
      else etat.textContent = RIEN;
    });
    champs[nom] = champ;
    boutons.append(
      boutonIcone(icone, texte, () => lancer(nom), nom === 'appareil' ? 'or' : 'bouton'),
      champ,
    );
  }
  ouvrirDialogue(titre, [etat, boutons], {
    petite: true,
    garder: () => true,
    surFermeture: () => !recu && renoncer(),
  });
  if (source) lancer(champs[source] ? source : 'fichier');
}

// --- Si l'appareil referme le site pendant la prise de vue, faute de mémoire, on le saura à la réouverture

const CLE_ATTENTE = 'arbre-photo-attendue';
const TROP_ANCIEN = 1_800_000; // ms

export function noterAttente(id) {
  try {
    sessionStorage.setItem(CLE_ATTENTE, `${Date.now()} ${id}`);
  } catch {
    // mémoire du navigateur interdite : on s'en passe
  }
}

export function oublierAttente() {
  try {
    sessionStorage.removeItem(CLE_ATTENTE);
  } catch {
    // idem
  }
}

/** La personne dont on attendait une photo quand la page s'est refermée, ou null. */
export function attenteInterrompue() {
  try {
    const [heure, id] = (sessionStorage.getItem(CLE_ATTENTE) ?? '').split(' ');
    return id && Date.now() - heure < TROP_ANCIEN ? id : null;
  } catch {
    return null;
  }
}
