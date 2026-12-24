// Recadrer une photo au doigt, à la souris ou au clavier : un cadre à tirer, et un quart de tour.
//
// Rien n'est coupé ici : `coupe` dit seulement ce que l'on garde. images.js taille la vraie photo au moment de l'envoi.
import { element, boutonIcone } from './page.js';
import { PHOTO_ENTIERE, dessiner } from './images.js';

const COTE_MINI = 0.12; // part de la photo : le cadre ne se referme jamais sur lui-même
const PAS = 0.02; // d'un appui sur une flèche
const PRISES = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
]; // les côtés, puis les coins, qui passent devant
const FLECHES = { ArrowLeft: [-PAS, 0], ArrowRight: [PAS, 0], ArrowUp: [0, -PAS], ArrowDown: [0, PAS] };

const ZOOMS = { '+': PAS, '=': PAS, '-': -PAS };
const MODE_D_EMPLOI =
  'Partie gardée de la photo. Flèches pour la déplacer, plus et moins pour l’agrandir ou la réduire.';

const borner = (valeur, mini, maxi) => Math.min(maxi, Math.max(mini, valeur));

/** Le cadre après un glissement de (dx, dy). La prise [0, 0] le déplace ; les autres tirent un côté ou un coin. */
export function ajusterCadre(cadre, [versX, versY], dx, dy) {
  const { x, y, l, h } = cadre;
  if (!versX && !versY) return { x: borner(x + dx, 0, 1 - l), y: borner(y + dy, 0, 1 - h), l, h };
  const [x2, l2] = tirer(x, l, versX, dx);
  const [y2, h2] = tirer(y, h, versY, dy);
  return { x: x2, y: y2, l: l2, h: h2 };
}

/** Sur un axe, rend [début, longueur]. `vers` : -1 tire le début, 1 tire la fin, 0 ne change rien. */
function tirer(debut, longueur, vers, ecart) {
  const fin = debut + longueur;
  if (vers < 0) {
    const nouveau = borner(debut + ecart, 0, fin - COTE_MINI);
    return [nouveau, fin - nouveau];
  }
  if (vers > 0) return [debut, borner(longueur + ecart, COTE_MINI, 1 - debut)];
  return [debut, longueur];
}

/** Un quart de tour vers la droite : le cadre suit la photo. */
export const tourner = ({ cadre: { x, y, l, h }, tours }) => ({
  cadre: { x: 1 - y - h, y: x, l: h, h: l },
  tours: (tours + 1) % 4,
});

/** L'outil de recadrage : `bloc` se place dans la page, `coupe` dit ce que l'on garde. */
export class Recadrage {
  /**
   * @param apercu petite copie dessinée de la photo
   * @param quandChange appelée à chaque changement
   */
  constructor(apercu, coupe = PHOTO_ENTIERE, quandChange = () => {}) {
    Object.assign(this, { apercu, coupe, quandChange });
    this.photo = element('div', { className: 'photo-entiere' });
    this.trou = element('div', { className: 'trou' });
    this.rond = element('span', { className: 'rond-de-fiche', hidden: true }); // ce que la fiche montrera en tête
    this.cadre = element(
      'div',
      { className: 'cadre', tabIndex: 0, role: 'group', 'aria-label': MODE_D_EMPLOI },
      this.rond,
      PRISES.map(vers => this.creerPrise(vers)),
    );
    this.cadre.addEventListener('keydown', evenement => this.auClavier(evenement));
    this.suivreLeDoigt(this.cadre, [0, 0]);
    const voile = element('div', { className: 'voile' }, this.trou);
    this.zone = element('div', { className: 'zone' }, this.photo, voile, this.cadre);
    this.bloc = element('div', { className: 'recadrage' }, this.zone, this.creerOutils());
    this.dessinerPhoto();
    this.placerCadre();
  }

  creerOutils() {
    const entiere = () => this.changer({ ...PHOTO_ENTIERE, tours: this.coupe.tours });
    return element(
      'div',
      { className: 'outils' },
      boutonIcone('pivoter', 'Pivoter', () => this.changer(tourner(this.coupe)), 'bouton'),
      boutonIcone('image', 'Photo entière', entiere, 'bouton'),
    );
  }

  creerPrise(vers) {
    const prise = element('i', { className: vers[0] && vers[1] ? 'prise coin' : 'prise' });
    [prise.dataset.x, prise.dataset.y] = vers;
    this.suivreLeDoigt(prise, vers);
    return prise;
  }

  montrerRond(oui) {
    this.rond.hidden = !oui;
  }

  changer(coupe) {
    const tournee = coupe.tours !== this.coupe.tours;
    this.coupe = coupe;
    if (tournee) this.dessinerPhoto();
    this.placerCadre();
    this.quandChange(coupe);
  }

  dessinerPhoto() {
    const { width, height } = this.apercu;
    const entiere = { cadre: PHOTO_ENTIERE.cadre, tours: this.coupe.tours };
    this.photo.replaceChildren(dessiner(this.apercu, entiere, Math.max(width, height)));
  }

  placerCadre() {
    const { x, y, l, h } = this.coupe.cadre;
    for (const { style } of [this.trou, this.cadre]) {
      style.left = `${x * 100}%`;
      style.top = `${y * 100}%`;
      style.width = `${l * 100}%`;
      style.height = `${h * 100}%`;
    }
  }

  /** Tant que le même doigt reste posé sur la prise, le cadre le suit. */
  suivreLeDoigt(prise, vers) {
    let depart = null;
    prise.addEventListener('pointerdown', evenement => {
      if (evenement.button || depart) return;
      evenement.preventDefault();
      evenement.stopPropagation(); // un coin tiré ne déplace pas aussi le cadre
      const { pointerId, clientX, clientY } = evenement;
      const { width, height } = this.zone.getBoundingClientRect();
      depart = { pointerId, clientX, clientY, width, height, cadre: this.coupe.cadre };
      prise.setPointerCapture(pointerId);
    });
    prise.addEventListener('pointermove', ({ pointerId, clientX, clientY }) => {
      if (pointerId !== depart?.pointerId) return;
      const dx = (clientX - depart.clientX) / depart.width;
      const dy = (clientY - depart.clientY) / depart.height;
      this.changer({ ...this.coupe, cadre: ajusterCadre(depart.cadre, vers, dx, dy) });
    });
    for (const fin of ['pointerup', 'pointercancel'])
      prise.addEventListener(fin, ({ pointerId }) => {
        if (pointerId === depart?.pointerId) depart = null;
      });
  }

  auClavier(evenement) {
    const fleche = FLECHES[evenement.key];
    const zoom = ZOOMS[evenement.key];
    if (!fleche && !zoom) return;
    evenement.preventDefault();
    const { cadre } = this.coupe;
    const nouveau = fleche
      ? ajusterCadre(cadre, [0, 0], ...fleche)
      : ajusterCadre(ajusterCadre(cadre, [-1, -1], -zoom, -zoom), [1, 1], zoom, zoom);
    this.changer({ ...this.coupe, cadre: nouveau });
  }
}
