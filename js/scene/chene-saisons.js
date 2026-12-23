// Les saisons du chêne : à chacune son heure du jour et ses couleurs. On passe de l'une à l'autre par une
// vague de vent qui traverse l'arbre ; à l'ouverture, le ciel se lève depuis la nuit.
import * as THREE from 'three';
import { borne, doux } from './scene.js';

const { lerp } = THREE.MathUtils;

// Couleurs de chaque heure : [teinte, force]. Une force au-delà de 1 éblouit.
// haut, milieu, bas : le ciel, du sommet à l'horizon ; halo : autour du soleil ; brume : la vallée ;
// soleil, voute, sol, face : la lumière reçue par l'arbre, de derrière, d'en haut, d'en bas et de devant.
// astre : hauteur du soleil, en radians ; etoiles : 0 à 1.
const PRINTEMPS = {
  // aube rose
  haut: [0x1d4a5c, 0.55],
  milieu: [0x6d8f9c, 0.42],
  bas: [0xf2a892, 0.55],
  halo: [0xffb08a, 0.95],
  brume: [0xa9a6b4, 0.24],
  soleil: [0xffc6a0, 2.6],
  voute: [0x9fc3d6, 0.62],
  sol: [0x4a3a38, 0.5],
  face: [0xffe2cf, 0.62],
  astre: 0.015,
  etoiles: 0,
};
const ETE = {
  // soir doré
  haut: [0x0c4350, 0.42],
  milieu: [0x3f8288, 0.36],
  bas: [0xf2b070, 0.52],
  halo: [0xffa550, 1.1],
  brume: [0x86aaa8, 0.24],
  soleil: [0xffc070, 3.0],
  voute: [0x86bdbb, 0.6],
  sol: [0x3a2c1c, 0.5],
  face: [0xffe0b8, 0.62],
  astre: 0.0,
  etoiles: 0,
};
const AUTOMNE = {
  // ambre
  haut: [0x1b3f4d, 0.42],
  milieu: [0x6f7568, 0.34],
  bas: [0xf08a3e, 0.6],
  halo: [0xff8330, 1.2],
  brume: [0xa08a78, 0.2],
  soleil: [0xffa552, 3.2],
  voute: [0x93a9b0, 0.52],
  sol: [0x46301c, 0.5],
  face: [0xffd6a6, 0.62],
  astre: -0.01,
  etoiles: 0,
};
const HIVER = {
  // heure bleue
  haut: [0x0d2c4c, 0.42],
  milieu: [0x3f6d94, 0.36],
  bas: [0x9fb4cc, 0.42],
  halo: [0xe8c6b0, 0.45],
  brume: [0x8fabc8, 0.24],
  soleil: [0xd6dcf0, 1.5],
  voute: [0x8fb4e0, 0.75],
  sol: [0x3a4a60, 0.6],
  face: [0xffe6cc, 0.55],
  astre: -0.03,
  etoiles: 0.55,
};
const NUIT = {
  // avant l'aube
  haut: [0x06131f, 0.25],
  milieu: [0x0d2632, 0.22],
  bas: [0x173642, 0.22],
  halo: [0x30506a, 0.05],
  brume: [0x1c3440, 0.1],
  soleil: [0x5a7ea0, 0.12],
  voute: [0x3a5a70, 0.16],
  sol: [0x10161c, 0.2],
  face: [0x7088a0, 0.06],
  astre: -0.12,
  etoiles: 1,
};
const HEURES = [PRINTEMPS, ETE, AUTOMNE, HIVER];

// Vague de vent
const VITESSE_VAGUE = 8.5; // unités par seconde ; l'arbre fait une vingtaine d'unités de large
const BORD = 13; // la vague part d'aussi loin à gauche…
const TRAINE = 13; // … et court d'autant après l'arbre, le temps que les feuilles envolées se posent
const FONDU_CALME = 1.8; // sans animation : part du chemin parcourue par seconde

// Le soleil reste derrière l'arbre quand on tourne autour, en glissant un peu : contre-jour permanent.
const ECART_SOLEIL = 0.3; // de côté, en part de la demi-largeur de l'image
const GLISSEMENT = 0.12; // radians
const COTE_LAMPE = -0.75; // la lampe douce : à gauche de la caméra, en radians…
const HAUTEUR_LAMPE = 0.55; // … et au-dessus

export class Saisons {
  /** `calme` : animations réduites. Les uniformes créés ici sont partagés par tous les shaders du chêne. */
  constructor(calme) {
    this.calme = calme;
    this.actuelle = 1; // 0 printemps, 1 été, 2 automne, 3 hiver
    this.suivante = null; // pendant une vague ; 4 quand le printemps suit l'hiver
    this.pressee = false; // une autre saison attend
    this.uni = {
      uSaison: { value: 1 },
      uSaisonSuivante: { value: 1 },
      uVague: { value: -99 },
      uVent: { value: new THREE.Vector2(1, 0) },
      uSoleil: { value: new THREE.Vector3(0, 0, -1) },
      uFace: { value: new THREE.Vector3(0, 0, 1) },
      uEtoiles: { value: 0 },
    };
    this.couleurs = {
      // champ des heures ci-dessus → uniforme
      haut: 'uCielHaut',
      milieu: 'uCielMilieu',
      bas: 'uCielBas',
      halo: 'uHalo',
      brume: 'uBrume',
      soleil: 'uLumiereSoleil',
      voute: 'uLumiereCiel',
      sol: 'uLumiereSol',
      face: 'uLumiereFace',
    };
    for (const uniforme of Object.values(this.couleurs)) this.uni[uniforme] = { value: new THREE.Color() };
  }

  get enVague() {
    return this.suivante !== null;
  }

  /** Vrai s'il peut neiger. */
  get neige() {
    return Math.max(this.actuelle, this.suivante ?? 0) > 2.01;
  }

  /** Change de saison sans transition. */
  fixer(saison) {
    this.actuelle = saison;
    this.suivante = null;
  }

  /**
   * Va vers une saison ; à appeler à chaque image. La vague suit le vent, de gauche à droite de l'image.
   * Si on en demande une autre pendant une vague, celle-ci se presse de finir.
   */
  viser(saison, camera) {
    const dejaVisee = (this.suivante ?? this.actuelle) % 4 === saison;
    this.pressee = this.enVague && !dejaVisee;
    if (this.enVague || dejaVisee) return;
    this.suivante = saison === 0 && this.actuelle >= 2 ? 4 : saison;
    this.vague = -BORD;
    const droite = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    this.uni.uVent.value.set(droite.x, droite.z).normalize();
  }

  /** aube : 0 en pleine nuit, 1 quand le jour est levé. */
  maj(dt, camera, cible, aube) {
    const passage = this.enVague ? this.avancer(dt) : 0;
    const { uSaison, uSaisonSuivante, uVague } = this.uni;
    uSaison.value = this.actuelle;
    uSaisonSuivante.value = this.suivante ?? this.actuelle;
    uVague.value = this.enVague ? this.vague : -99;
    this.eclairer(passage, aube);
    this.orienter(camera, cible);
  }

  /** Fait avancer la vague. Rend la part du ciel déjà passée à la saison suivante. */
  avancer(dt) {
    if (this.calme) return this.fondre(dt);
    this.vague += dt * VITESSE_VAGUE * (this.pressee ? 3 : 1);
    if (this.vague > BORD + TRAINE) {
      this.fixer(this.suivante % 4);
      return 0;
    }
    return doux((this.vague + BORD) / (2 * BORD));
  }

  /** Animations réduites : les couleurs glissent partout à la fois, sans vent. */
  fondre(dt) {
    const reste = this.suivante - this.actuelle;
    this.actuelle += reste * Math.min(1, dt * FONDU_CALME);
    if (Math.abs(reste) < 0.01) this.fixer(this.suivante % 4);
    this.vague = -99;
    return 0;
  }

  eclairer(passage, aube) {
    const a = new THREE.Color();
    for (const [champ, uniforme] of Object.entries(this.couleurs)) {
      const couleur = this.uni[uniforme].value;
      couleurDe(champ, this.actuelle, couleur);
      if (passage) couleur.lerp(couleurDe(champ, this.suivante, a), passage);
      if (aube < 1) couleur.lerp(teindre(NUIT[champ], a), 1 - aube);
    }
    const entreDeux = champ => {
      return lerp(nombreDe(champ, this.actuelle), nombreDe(champ, this.suivante ?? this.actuelle), passage);
    };
    this.uni.uEtoiles.value = Math.max(entreDeux('etoiles'), NUIT.etoiles * (1 - aube));
    this.astre = lerp(entreDeux('astre'), NUIT.astre, 1 - aube);
  }

  orienter(camera, cible) {
    const { x, z } = camera.position;
    const cap = Math.atan2(x - cible.x, z - cible.z);
    const demiLargeur = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    const glisse = GLISSEMENT * Math.min(1, camera.aspect) * Math.sin(cap);
    const cote = Math.min(demiLargeur, 0.6) * ECART_SOLEIL + glisse;
    direction(cap + Math.PI - cote, this.astre, this.uni.uSoleil.value);
    direction(cap + COTE_LAMPE, HAUTEUR_LAMPE, this.uni.uFace.value);
  }
}

function direction(cap, hauteur, vecteur) {
  return vecteur.set(Math.sin(cap) * Math.cos(hauteur), Math.sin(hauteur), Math.cos(cap) * Math.cos(hauteur));
}

/** Couleur d'un champ des heures pour une saison, y compris entre deux saisons (animations réduites). */
function couleurDe(champ, saison, couleur) {
  const rang = Math.floor(saison);
  teindre(HEURES[rang % 4][champ], couleur);
  if (saison > rang) couleur.lerp(teindre(HEURES[(rang + 1) % 4][champ], new THREE.Color()), saison - rang);
  return couleur;
}

function nombreDe(champ, saison) {
  const rang = Math.floor(saison);
  return lerp(HEURES[rang % 4][champ], HEURES[(rang + 1) % 4][champ], borne(saison - rang, 0, 1));
}

function teindre([teinte, force], couleur) {
  return couleur.set(teinte).multiplyScalar(force);
}
