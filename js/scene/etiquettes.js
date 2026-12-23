// Noms des personnes et des lieux posés sur l'image : projetés, triés par importance, sans chevauchement.
import * as THREE from 'three';

const PRIME_AFFICHE = 0.6; // avantage aux noms déjà visibles, pour qu'ils ne clignotent pas
const DISPARITION = 350; // ms, avant de retirer de la page un nom effacé
const CALAGES = ['right', 'center', 'left']; // nom à gauche de son point, au milieu, à droite : il reste contre lui
const RELEVE_OBSTACLES = 15; // images entre deux relevés de la place prise par les barres et panneaux

export class Etiquettes {
  constructor(zone) {
    this.zone = zone;
    this.max = 40; // nombre de noms affichés à la fois, réglé par l'univers
    this.actif = true;
    this.vues = new Map(); // clé → nom affiché : { element, id, x, y, cote, boite, decalage, effaceDepuis }
    this.styles = new Map(); // classe → ce qui compte pour mesurer un nom, voir styleDe
    this.largeurs = new Map(); // largeurs de texte déjà mesurées
    this.crayon = document.createElement('canvas').getContext('2d');
    this.obstacles = [];
    this.tour = 0;
    // une police arrivée après coup change la largeur des noms : on les remesure
    document.fonts.addEventListener('loadingdone', () => this.largeurs.clear());
    // l'écran, en tournant ou en s'élargissant, change aussi leur taille : voir @media dans css/ecran.css
    addEventListener('resize', () => {
      this.styles.clear();
      this.largeurs.clear();
    });
  }

  /**
   * Met à jour les noms. liste : { cle, id, pos, texte, sous, classe, priorite, dy, force, tenace }, où
   * « tenace » cherche une place autour de son point et « force » s'affiche même sans place libre.
   */
  maj(liste, camera, largeur, hauteur) {
    if (this.tour++ % RELEVE_OBSTACLES === 0) this.obstacles = releverObstacles();
    const poses = new Set();
    const prises = [];
    const candidats = this.actif ? this.projeter(liste, camera, largeur, hauteur) : [];
    for (const candidat of candidats) {
      const { nom } = candidat;
      if (poses.size >= this.max && !nom.force && !nom.tenace) continue;
      const place = this.trouverPlace(candidat, prises, largeur);
      if (!place) continue;
      prises.push(place.boite);
      poses.add(nom.cle);
      this.afficher(nom, place);
    }
    this.effacerSauf(poses);
  }

  /** Noms visibles à l'écran, du plus important au moins important. */
  projeter(liste, camera, largeur, hauteur) {
    const candidats = [];
    const vue = new THREE.Vector3();
    for (const nom of liste) {
      vue.copy(nom.pos).project(camera);
      if (vue.z > 1 || Math.abs(vue.x) > 1.05 || Math.abs(vue.y) > 1.05) continue;
      candidats.push({
        nom,
        poids: nom.priorite + (this.vues.has(nom.cle) ? PRIME_AFFICHE : 0),
        x: ((vue.x + 1) / 2) * largeur,
        y: ((1 - vue.y) / 2) * hauteur + (nom.dy ?? 16),
        demiLargeur: this.largeurDe(nom) / 2,
        hauteur: this.hauteurDe(nom),
      });
    }
    return candidats.sort((a, b) => b.poids - a.poids);
  }

  /** Largeur de la plus large des deux lignes, marges comprises. */
  largeurDe({ texte, sous = '', classe = '' }) {
    const cle = [classe, texte, sous].join('\n');
    if (!this.largeurs.has(cle)) {
      const style = this.styleDe(classe);
      const largeur = Math.max(this.mesurer(texte, style.texte), this.mesurer(sous, style.sous));
      this.largeurs.set(cle, largeur + style.marges);
    }
    return this.largeurs.get(cle);
  }

  hauteurDe({ sous, classe = '' }) {
    const { hauteur, hauteurSous } = this.styleDe(classe);
    return sous ? hauteur + hauteurSous : hauteur;
  }

  mesurer(texte, { police, capitales, espacement }) {
    const ecrit = capitales ? texte.toLocaleUpperCase('fr') : texte;
    this.crayon.font = police;
    return this.crayon.measureText(ecrit).width + ecrit.length * espacement;
  }

  /** Mesures d'une classe de noms, lues une seule fois sur une étiquette témoin : css/ecran.css fait foi. */
  styleDe(classe) {
    if (!this.styles.has(classe)) {
      const temoin = document.createElement('div');
      const sous = document.createElement('small');
      temoin.className = `etiquette ${classe}`;
      sous.textContent = 'É';
      temoin.append('É', sous);
      this.zone.append(temoin);
      const style = getComputedStyle(temoin);
      this.styles.set(classe, {
        texte: ecritureDe(style),
        sous: ecritureDe(getComputedStyle(sous)),
        marges: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight),
        hauteur: temoin.offsetHeight - sous.offsetHeight,
        hauteurSous: sous.offsetHeight,
      });
      temoin.remove();
    }
    return this.styles.get(classe);
  }

  /** Première place libre pour un nom, ou null. */
  trouverPlace(candidat, prises, largeurEcran) {
    const { nom } = candidat;
    const insiste = nom.force || nom.tenace;
    const decalages = insiste ? decalagesDe(candidat) : [[0, 0]];
    // la place de l'image précédente d'abord, pour que le nom ne saute pas d'un côté à l'autre
    const precedent = insiste ? (this.vues.get(nom.cle)?.decalage ?? 0) : 0;
    for (const decalage of [precedent, ...decalages.keys()]) {
      const place = placeDe(candidat, decalages[decalage]);
      if (this.estLibre(place.boite, prises, largeurEcran)) return { ...place, decalage };
    }
    if (!nom.force) return null;
    const marge = candidat.demiLargeur + 4;
    const x = THREE.MathUtils.clamp(candidat.x, marge, largeurEcran - marge);
    return { ...placeDe({ ...candidat, x }, [0, 0]), decalage: 0 };
  }

  estLibre(boite, prises, largeurEcran) {
    if (boite.gauche < 2 || boite.droite > largeurEcran - 2) return false;
    if (boite.haut < 0 || boite.bas > innerHeight) return false;
    const surUnNom = prises.some(
      prise =>
        prise.gauche < boite.droite + 4 &&
        prise.droite > boite.gauche - 4 &&
        prise.haut < boite.bas + 2 &&
        prise.bas > boite.haut - 2,
    );
    if (surUnNom) return false;
    return !this.obstacles.some(
      obstacle =>
        obstacle.left < boite.droite &&
        obstacle.right > boite.gauche &&
        obstacle.top < boite.bas &&
        obstacle.bottom > boite.haut,
    );
  }

  afficher(nom, { x, y, cote, boite, decalage }) {
    let vue = this.vues.get(nom.cle);
    if (vue) {
      vue.element.style.opacity = 1;
    } else {
      vue = { element: document.createElement('div') };
      vue.element.style.opacity = 0; // passe à 1 à l'image suivante : le nom apparaît en fondu
      this.zone.append(vue.element);
      this.vues.set(nom.cle, vue);
    }
    Object.assign(vue, { id: nom.id ?? nom.cle, x, y, cote, boite, decalage, effaceDepuis: 0 });
    ecrireNom(vue, nom);
  }

  /** Efface les noms qui ne sont plus retenus, puis les retire de la page une fois transparents. */
  effacerSauf(gardes) {
    const maintenant = performance.now();
    for (const [cle, vue] of this.vues) {
      if (gardes.has(cle)) continue;
      if (!vue.effaceDepuis) {
        vue.effaceDepuis = maintenant;
        vue.element.style.opacity = 0;
      } else if (maintenant - vue.effaceDepuis > DISPARITION) {
        vue.element.remove();
        this.vues.delete(cle);
      }
    }
  }

  vider() {
    for (const { element } of this.vues.values()) element.remove();
    this.vues.clear();
  }

  /** Identifiant du nom affiché sous le pointeur : cliquer un nom, c'est cliquer la personne ou le lieu. */
  sous(x, y) {
    for (const { boite, id, effaceDepuis } of this.vues.values()) {
      const dedans = x > boite.gauche + 6 && x < boite.droite - 6 && y > boite.haut && y < boite.bas;
      if (dedans && !effaceDepuis) return id;
    }
    return null;
  }
}

/** Police d'un élément de la page, telle qu'un dessin sur une toile l'attend. */
export const policeDe = style =>
  `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;

/** Ce qui compte pour mesurer une ligne de texte. */
function ecritureDe(style) {
  return {
    police: policeDe(style),
    capitales: style.textTransform === 'uppercase',
    espacement: parseFloat(style.letterSpacing) || 0, // px ; « normal » quand il n'y en a pas
  };
}

/** Endroits où poser un nom important : sous son point, à droite, à gauche, au-dessus, un peu plus bas… */
function decalagesDe({ nom, demiLargeur, hauteur }) {
  const cote = demiLargeur + 14;
  const niveau = -(nom.dy ?? 16) - 12;
  return [
    [0, 0],
    [cote, niveau],
    [-cote, niveau],
    [0, niveau + 2 - hauteur],
    [cote, 12],
    [-cote, 12],
    [0, 30],
  ];
}

function placeDe({ x, y, demiLargeur, hauteur }, [dx, dy]) {
  const gauche = x + dx - demiLargeur;
  const droite = x + dx + demiLargeur;
  const boite = { gauche, droite, haut: y + dy - 2, bas: y + dy + hauteur };
  return { x: x + dx, y: y + dy, cote: Math.sign(dx), boite };
}

/** Écrit le nom dans la page, sans toucher à ce qui n'a pas changé, pour ménager le navigateur. */
function ecrireNom(vue, nom) {
  const { element } = vue;
  const classe = `etiquette ${nom.classe ?? ''}`;
  if (vue.classe !== classe) {
    vue.classe = classe;
    element.className = classe;
  }
  const texte = `${nom.texte}\n${nom.sous ?? ''}`;
  if (vue.texte !== texte) {
    vue.texte = texte;
    element.textContent = nom.texte;
    if (nom.sous) {
      const ligne = document.createElement('small');
      ligne.textContent = nom.sous;
      element.append(ligne);
    }
  }
  if (vue.calage !== vue.cote) {
    vue.calage = vue.cote;
    element.style.textAlign = CALAGES[vue.cote + 1];
  }
  const endroit = `translate(${vue.x.toFixed(1)}px, ${vue.y.toFixed(1)}px) translateX(-50%)`;
  if (vue.endroit !== endroit) {
    vue.endroit = endroit;
    element.style.transform = endroit;
  }
}

/** Rectangles des barres et panneaux visibles (« data-obstacle » dans index.html), que les noms évitent. */
function releverObstacles() {
  if (document.body.classList.contains('nu')) return []; // interface masquée
  return [...document.querySelectorAll('[data-obstacle]')]
    .map(element => element.getBoundingClientRect())
    .filter(rectangle => rectangle.width && rectangle.height);
}
