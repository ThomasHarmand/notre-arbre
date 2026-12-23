// Le relief d'un niveau de la carte (Europe, région ou berceau) : terrain, mers gravées, côtes et rivières.
// Le monde glisse et grandit sous un anneau fixe : seules quelques valeurs changent à chaque image,
// jamais les formes. Les couleurs sont calculées ici, sans les lampes de three.js.
import * as THREE from 'three';
import { CERCLE, CONSTANTES, DEVANT, PAVES, SUR_TABLE, changerForme, liberer } from './carte-table.js';
import { maillageLibre } from './chene-commun.js';
import { borne } from './scene.js';
import { ALTITUDE_MAX, FOND_MAX } from './carte-niveaux.js';

// --- Réglages
const ORDRE_DE_DESSIN = -2 * (2 * PAVES + 2); // terrain puis lignes de chaque niveau, le plus large d'abord
const SERREE = 10; // demi-largeur sur la table où les mailles d'une région sont trop fines pour se voir
const HORIZON_MAX = Math.PI / 3; // angle codé par la valeur 255 (voir outils/cartes/ajouter-une-carte.py)

// Sortes de lignes, dans l'ordre des teintes du programme TRAIT_SOMMETS.
const SORTES = { cotes: 1, frontieres: 2, limites: 3, lacs: 4, rivieres: 5 };

/** Accent du relief selon la demi-largeur affichée, en mètres. Même loi que dans l'outil des cartes. */
export function accent(demi) {
  return Math.min(14, 1.9 * (demi / 11000) ** 0.42);
}

// --- Programmes de la carte graphique

// Quel relief montre quoi en un point de la table. Du plus large au plus fin : l'Europe, l'étage des
// contrées, celui des régions, puis le berceau. Les cartes d'un étage n'en font qu'une, qui se fond dans
// l'étage du dessous là où il n'y en a plus. Même calcul en JavaScript dans Monde.hauteur.
const LOUPES = `
  uniform vec3 uPaves[2 * PAVES]; // contrees puis regions : centre sur la table et demi-largeur, ou zero
  uniform vec3 uEtages[2]; // fondu au bord, part de detail vue de cette hauteur, melange entre voisines
  uniform vec4 uBerceau; // centre, demi-largeur, fondu
  uniform int uRang; // 0 : l'Europe ; puis les contrees, les regions, et le berceau

  float profondeur(vec2 p, vec3 loupe) { // comme en JavaScript, mais nulle au-dehors
    vec2 d = abs(p - loupe.xy);
    float grand = max(max(d.x, d.y), .0001);
    d /= grand;
    d *= d * d;
    return max(0., loupe.z - grand * pow(dot(d, d), 1. / 6.));
  }
  /** Du bord vers l'interieur : la couleur apparait (x), puis le terrain quitte la hauteur du voisin (y). */
  vec2 fondre(float profondeur, float fondu) {
    float avance = profondeur / max(fondu, .0001);
    float net = 1. - min(1., fondu * 2.); // contre l'anneau, plus de raccord : le terrain garde sa hauteur
    return vec2(smoothstep(0., .5, avance), max(net, smoothstep(.5, 1., avance)));
  }
  vec2 partsDuBerceau(vec2 p) {
    return fondre(profondeur(p, uBerceau.xyz), uBerceau.w);
  }
  /** x et y : parts d'un etage (voir fondre) ; z : opacite de la carte uRang, posee sur les precedentes. */
  vec3 partsDeLEtage(int etage, vec2 p) {
    vec3 reglage = uEtages[etage];
    if (reglage.y == 0.) return vec3(0.);
    int premier = etage * PAVES;
    float profondeurs[PAVES];
    float total = 0.;
    float maxi = 0.;
    for (int i = 0; i < PAVES; i++) {
      profondeurs[i] = profondeur(p, uPaves[premier + i]);
      total += profondeurs[i];
      maxi = max(maxi, profondeurs[i]);
    }
    float poids = 0.;
    float ici = 0.;
    float dessus = 0.;
    for (int i = 0; i < PAVES; i++) {
      float part = min(profondeurs[i], max(0., profondeurs[i] - maxi + reglage.z));
      poids += part;
      if (premier + i + 1 == uRang) ici = part;
      if (premier + i + 1 > uRang) dessus += part;
    }
    vec2 parts = fondre(total, reglage.x) * smoothstep(vec2(0., .5), vec2(.5, 1.), vec2(reglage.y));
    return vec3(parts, parts.x * ici / max(poids - parts.x * dessus, .00001));
  }
  /** Opacite de ce relief ; nulle hors du disque, et la ou un plus fin le cache. */
  float opacite(vec2 p) {
    if (length(p) > CERCLE) return 0.;
    float cache = partsDuBerceau(p).x;
    if (uRang > 2 * PAVES) return cache;
    float ici = 1.;
    for (int etage = 0; etage < 2; etage++) {
      if (uRang > (etage + 1) * PAVES) continue;
      vec3 parts = partsDeLEtage(etage, p);
      if (uRang > etage * PAVES) ici = parts.z;
      else cache = max(cache, parts.x);
    }
    return cache > .999 ? 0. : ici;
  }
  float partDuRelief(vec2 p) {
    if (uRang == 0) return 1.;
    return uRang > 2 * PAVES ? partsDuBerceau(p).y : partsDeLEtage((uRang - 1) / PAVES, p).y;
  }
`;

const TERRAIN_SOMMETS = `
  ${SUR_TABLE}
  ${LOUPES}
  ${DEVANT}
  attribute float aAltitude;
  attribute float aAutour; // altitude du niveau plus large au meme endroit
  uniform float uDemi;
  varying vec3 vTable;
  varying vec2 vImage;
  varying float vNord; // m, depuis le centre du niveau
  void main() {
    vImage = vec2(position.x, -position.y) * .5 + .5;
    vNord = position.y * uDemi;
    vec2 metres = position.xy * uDemi;
    float part = partDuRelief(surTable(metres, 0.).xz);
    vTable = surTable(metres, mix(aAutour, aAltitude, part));
    gl_Position = projectionMatrix * viewMatrix * vec4(vTable, 1.);
    // dans un fondu, chaque relief passe devant les precedents
    gl_Position.z = devant(gl_Position, (.05 + .01 * float(uRang)) * (1. - part));
  }
`;

const TERRAIN_COULEUR = `
  ${CONSTANTES}
  ${LOUPES}
  varying vec3 vTable;
  uniform sampler2D uFormes; // pente vers l'est, pente vers le nord, altitude, profondeur (voir FORMES)
  uniform sampler2D uAbri; // horizon a l'est, horizon a l'ouest, ciel visible, distance a la cote
  uniform sampler2D uFoyers; // lueur des lieux de la famille, vue de dessus
  uniform float uTemps, uRapport, uLatitude, uDemiVue;
  uniform vec3 uSoleil; // direction
  uniform vec4 uCiel; // hauteur du soleil sur l'horizon, jour, force des foyers, part du decor de la mer
  varying vec2 vImage;
  varying float vNord;

  const vec3 OR = vec3(1., .66, .27);

  /** Teinte du sol : pres, collines blondes, forets de moyenne montagne, alpages, roche, puis neige. */
  vec3 teinteDuSol(float altitude, float latitude) {
    float nord = smoothstep(35., 50., latitude);
    vec3 plaine = mix(vec3(.150, .138, .066), vec3(.052, .098, .052), nord);
    vec3 colline = mix(vec3(.190, .150, .075), vec3(.092, .112, .056), nord);
    vec3 foret = mix(vec3(.088, .090, .045), vec3(.034, .064, .040), nord);
    vec3 alpage = vec3(.150, .145, .080);
    vec3 roche = vec3(.270, .245, .215);
    float etages = mix(1., .42, smoothstep(47., 66., latitude)); // tout descend quand on monte vers le nord
    float h = altitude / etages;
    vec3 sol = mix(plaine, colline, smoothstep(60., 420., h));
    sol = mix(sol, foret, smoothstep(480., 950., h) * .85);
    sol = mix(sol, alpage, smoothstep(1350., 1950., h));
    sol = mix(sol, roche, smoothstep(1950., 2600., h));
    return mix(sol, vec3(.74, .79, .86), .85 * smoothstep(2550., 3350., h));
  }

  /** Lignes d'eau des cartes gravees : serrees le long des cotes, espacees puis effacees au large. */
  float lignesDEau(float distanceCote) {
    float large = distanceCote / uDemiVue * 2080000.; // meme dessin a toutes les echelles
    float u = log2(1. + large / 7.) * 3. - uTemps * .035;
    float trait = 1. - smoothstep(0., 1.25, abs(fract(u) - .5) / fwidth(u));
    return trait * exp(-large / 42.) * smoothstep(1., 5., large) * step(fwidth(u), .45);
  }

  vec3 couleurDeLaMer(vec4 formes, vec4 abri, vec3 lumiere, vec3 regard, float foyer) {
    float code = max(0., (formes.a - .25) / .75);
    float fond = code * code; // 1 = ${FOND_MAX} m
    vec3 transparence = exp(-vec3(26., 10., 7.) * fond);
    vec3 sable = vec3(.050, .112, .112) * (.35 + .65 * lumiere);
    vec3 eau = sable * transparence + vec3(.0035, .0100, .0150);
    float km = 4. * (exp2(abri.a * ${Math.log2(101).toFixed(4)}) - 1.);
    float trait = lignesDEau(km);
    eau += OR * trait * (.085 + .10 * uCiel.y + .30 * foyer);
    // surface polie : le ciel et le soleil s'y refletent a peine
    vec3 plan = normalize(vec3(trait * .05, 1., trait * .03));
    float rasant = pow(1. - max(dot(plan, regard), 0.), 4.);
    float eclat = pow(max(dot(reflect(-regard, plan), uSoleil), 0.), 90.);
    return eau + vec3(.060, .085, .110) * rasant + vec3(1., .72, .42) * eclat * .30 * uCiel.y;
  }

  void main() {
    float visible = opacite(vTable.xz);
    if (visible < .004) discard;
    vec4 formes = texture2D(uFormes, vImage);
    vec4 abri = texture2D(uAbri, vImage);
    vec2 code = formes.xy * 2. - 1.;
    vec2 pente = sign(code) * code * code / (1.004 - code * code) * uRapport;
    float mer = clamp((formes.a - .125) / max(fwidth(formes.a), .002) + .5, 0., 1.);
    vec3 foyer = texture2D(uFoyers, vTable.xz / (2. * CERCLE) + .5).rgb;
    vec3 regard = normalize(cameraPosition - vTable);

    // le soleil passe-t-il au-dessus des montagnes, a l'est ou a l'ouest ?
    float angle = uSoleil.x > 0. ? abri.r : abri.g;
    float horizon = atan(tan(angle * angle * ${HORIZON_MAX.toFixed(5)}) * uRapport);
    float ombre = smoothstep(-.05, .07, uCiel.x - horizon);
    vec3 normale = normalize(vec3(-pente.x, 1., pente.y));
    float face = max(dot(normale, uSoleil), 0.);
    float ciel = mix(1., abri.b * abri.b, min(1., uRapport));

    float altitude = formes.b * formes.b * ${ALTITUDE_MAX.toFixed(1)};
    vec3 sol = teinteDuSol(altitude, uLatitude + vNord / 111000.);
    sol *= mix(vec3(.80, .95, .86), vec3(1.10, 1.03, .96), ciel); // creux humides, cretes seches
    vec3 soleil = mix(vec3(1., .46, .19), vec3(1., .87, .68), smoothstep(.05, .75, uCiel.x)) * 4.6 * uCiel.y;
    vec3 voute = mix(vec3(.035, .055, .105), vec3(.30, .39, .54), uCiel.y);
    vec3 lumiere = soleil * face * ombre + voute * (.18 + .82 * ciel) * (.55 + .45 * normale.y);
    vec3 couleur = sol * lumiere;
    // brume froide au creux des vallees
    float creux = smoothstep(.12, .75, 1. - ciel) * (1. - smoothstep(500., 2200., altitude));
    couleur = mix(couleur, voute * vec3(.15, .18, .20), creux * .50);
    couleur += (sol + .015) * foyer * uCiel.z;

    float clair = dot(soleil * max(uSoleil.y, .2) * .25 + voute, vec3(.33));
    vec3 eau = couleurDeLaMer(formes, abri, vec3(clair) * (.4 + 1.2 * face), regard, foyer.r);
    couleur = mix(couleur, eau, mer);

    // filet clair contre l'anneau
    float bord = CERCLE - length(vTable.xz);
    couleur = mix(couleur, OR * 1.5, 1. - smoothstep(.018, .018 + fwidth(bord) * 1.5, bord));
    couleur += OR * .16 * exp(-bord * 11.);
    gl_FragColor = vec4(couleur, visible);
  }
`;

// Un trait est un rectangle d'épaisseur constante à l'écran, tendu entre deux points de la ligne.
const TRAIT_SOMMETS = `
  ${SUR_TABLE}
  ${DEVANT}
  attribute vec4 aDebut; // est, nord, altitude (m), sorte ; une sorte nulle interrompt la ligne
  attribute vec4 aFin;
  uniform vec3 uEcran; // largeur et hauteur de l'image, points de l'image par pixel de la page
  varying vec3 vTable;
  varying vec4 vCouleur;
  varying vec2 vTravers; // distance au milieu du trait, demi-epaisseur (en points de l'image)
  void main() {
    vec3 a = surTable(aDebut.xy, aDebut.z);
    vec3 b = surTable(aFin.xy, aFin.z);
    vec4 pa = projectionMatrix * viewMatrix * vec4(a, 1.);
    vec4 pb = projectionMatrix * viewMatrix * vec4(b, 1.);
    float sorte = aDebut.w;
    if (sorte == 0. || pa.w < .05 || pb.w < .05) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    float epaisseur = 1.25;
    vCouleur = vec4(1., .69, .32, .95); // cotes
    if (sorte > 1.5) {
      vCouleur = vec4(1., .74, .42, .50); // frontieres
      epaisseur = 1.1;
    }
    if (sorte > 2.5) vCouleur = vec4(1., .78, .50, .17); // limites de departements
    if (sorte > 3.5) vCouleur = vec4(.42, .60, .68, .55); // rives des lacs
    if (sorte > 4.5) { // rivieres, du grand fleuve (5) au ruisseau (13)
      float rang = sorte - 5.;
      vCouleur = vec4(.36, .56, .66, mix(.85, .30, clamp(rang / 7., 0., 1.)));
      epaisseur = mix(2.1, .9, clamp(rang / 6., 0., 1.));
    }
    float demi = max(epaisseur * uEcran.z, 1.1) * .5;
    vec2 sens = (pb.xy / pb.w - pa.xy / pa.w) * uEcran.xy;
    sens /= max(length(sens), 1e-4);
    vec4 p = mix(pa, pb, position.x);
    vTable = mix(a, b, position.x);
    vTravers = vec2(position.y * (demi + .75), demi);
    p.xy += (vec2(-sens.y, sens.x) * vTravers.x + sens * (position.x * 2. - 1.) * .5) * 2. / uEcran.xy * p.w;
    p.z = devant(p, .12);
    gl_Position = p;
  }
`;

const TRAIT_COULEUR = `
  ${CONSTANTES}
  ${LOUPES}
  varying vec3 vTable;
  uniform vec4 uCiel;
  uniform sampler2D uFoyers;
  varying vec4 vCouleur;
  varying vec2 vTravers;
  void main() {
    float visible = opacite(vTable.xz);
    if (visible < .004) discard;
    float net = clamp(vTravers.y + .5 - abs(vTravers.x), 0., 1.);
    float foyer = texture2D(uFoyers, vTable.xz / (2. * CERCLE) + .5).r;
    gl_FragColor = vec4(vCouleur.rgb * (.34 + .42 * uCiel.y + foyer), vCouleur.a * net * visible);
  }
`;

// --- Un niveau

function creerImage() {
  return new THREE.WebGLRenderTarget(1, 1, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    anisotropy: 8,
  });
}

export class Relief {
  /**
   * rang : 0 pour l'Europe, puis les contrées, les régions, et le berceau. loupe : sa place sur la table, à
   * tenir à jour. communs : valeurs partagées par tous ; calculs : voir carte-niveaux.js.
   */
  constructor(rang, { grille, loupe, communs, calculs }) {
    this.rang = rang;
    this.grille = grille;
    this.loupe = loupe;
    this.calculs = calculs;
    this.niveau = null; // description lue dans index.json, une fois le relief chargé
    this.ouverture = 0; // de 0 (loupe fermée) à 1
    this.finesse = 0; // réglée par alleger
    this.formes = creerImage(); // elles prennent leur taille avec les données
    this.abri = creerImage();
    this.uniformes = {
      ...communs,
      uPlace: { value: new THREE.Vector3() },
      uHausse: { value: 0 },
      uDemi: { value: 1 },
      uRapport: { value: 1 },
      uLatitude: { value: 50 },
      uRang: { value: rang },
      uFormes: { value: this.formes.texture },
      uAbri: { value: this.abri.texture },
    };
    this.groupe = new THREE.Group();
    this.groupe.visible = false;
    this.poserTerrain();
    this.poserTraits();
  }

  poserTerrain() {
    const { cote, positions, finesses } = this.grille;
    this.altitudes = new Float32Array(cote * cote);
    this.autour = new Float32Array(cote * cote);
    const geometrie = new THREE.BufferGeometry();
    geometrie.setAttribute('position', positions);
    geometrie.setAttribute('aAltitude', new THREE.BufferAttribute(this.altitudes, 1));
    geometrie.setAttribute('aAutour', new THREE.BufferAttribute(this.autour, 1));
    geometrie.setIndex(finesses[0]);
    const materiau = new THREE.ShaderMaterial({
      uniforms: this.uniformes,
      precision: 'highp',
      vertexShader: TERRAIN_SOMMETS,
      fragmentShader: TERRAIN_COULEUR,
    });
    this.terrain = maillageLibre(geometrie, materiau);
    this.terrain.renderOrder = ORDRE_DE_DESSIN + 2 * this.rang;
    this.groupe.add(this.terrain);
  }

  poserTraits() {
    const materiau = new THREE.ShaderMaterial({
      uniforms: this.uniformes,
      precision: 'highp',
      transparent: true,
      depthWrite: false,
      vertexShader: TRAIT_SOMMETS,
      fragmentShader: TRAIT_COULEUR,
    });
    this.traits = maillageLibre(geometrieTraits([]), materiau);
    this.traits.renderOrder = this.terrain.renderOrder + 1;
    this.groupe.add(this.traits);
  }

  /** Prend la forme d'un niveau. L'ancien, s'il y en avait un, est remplacé sans mémoire supplémentaire. */
  remplir(rendu, niveau, { altitudes, image, lignes }) {
    this.niveau = niveau;
    this.ouverture = 0;
    this.accent = accent(niveau.demi);
    this.uniformes.uDemi.value = niveau.demi;
    this.uniformes.uLatitude.value = niveau.lat;
    this.lisserAltitudes(altitudes);
    this.calculs.calculerFormes(rendu, this.formes, altitudes, lignes.lacs ?? [], this);
    this.calculs.calculerAbri(rendu, this.abri, image);
    this.tracerLignes(lignes);
  }

  /** Altitude de chaque point du terrain : moyenne de la grille d'origine autour de lui. */
  lisserAltitudes({ cote: grille, metres }) {
    const { cote, mailles } = this.grille;
    const ecart = grille / mailles; // points d'origine par case
    const premier = centre => Math.max(0, Math.round((centre - 0.5) * ecart));
    const dernier = centre => Math.min(grille, Math.max(1, Math.round((centre + 0.5) * ecart)));
    for (let j = 0; j < cote; j++) {
      for (let i = 0; i < cote; i++) {
        let somme = 0;
        let nombre = 0;
        for (let v = premier(j); v < dernier(j); v++) {
          for (let u = premier(i); u < dernier(i); u++) {
            somme += Math.max(0, metres[v * grille + u]);
            nombre++;
          }
        }
        this.altitudes[j * cote + i] = somme / nombre;
      }
    }
    this.terrain.geometry.attributes.aAltitude.needsUpdate = true;
  }

  /** Retient la hauteur du terrain plus large sous chaque point, pour s'y raccorder. */
  raccorder(altitudeEn) {
    const { cx, cy, demi } = this.niveau;
    const { cote, mailles } = this.grille;
    const pas = (2 * demi) / mailles;
    for (let k = 0; k < this.autour.length; k++) {
      const x = cx - demi + (k % cote) * pas;
      const y = cy + demi - Math.floor(k / cote) * pas;
      this.autour[k] = altitudeEn(x, y);
    }
    this.terrain.geometry.attributes.aAutour.needsUpdate = true;
  }

  // --- Lignes

  tracerLignes(lignes) {
    const points = [];
    for (const nom of ['cotes', 'frontieres', 'limites', 'lacs']) {
      for (const ligne of lignes[nom] ?? []) this.ajouterLigne(points, ligne, SORTES[nom]);
    }
    for (const { l, rang } of lignes.rivieres ?? []) {
      this.ajouterLigne(points, l ?? [], SORTES.rivieres + (rang ?? 8) - 1);
    }
    changerForme(this.traits, geometrieTraits(points));
  }

  /** Ajoute les points d'une ligne posée sur le terrain, assez serrés pour en suivre les bosses. */
  ajouterLigne(points, ligne, sorte) {
    const longueurMax = (2 * this.niveau.demi) / this.grille.mailles;
    const { cx, cy } = this.niveau;
    for (let i = 0; i < ligne.length; i += 2) {
      const [x, y] = [ligne[i], ligne[i + 1]];
      const [x0, y0] = i ? [ligne[i - 2], ligne[i - 1]] : [x, y];
      const etapes = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / longueurMax));
      for (let k = 1; k <= etapes; k++) {
        const est = x0 + ((x - x0) * k) / etapes;
        const nord = y0 + ((y - y0) * k) / etapes;
        points.push(est, nord, this.altitude(cx + est, cy + nord), sorte);
      }
    }
    if (ligne.length) points[points.length - 1] = 0; // la ligne s'arrête ici
  }

  // --- Place sur la table

  /** Altitude du terrain affiché en un point, en mètres. x et y : projection de l'Europe. */
  altitude(x, y) {
    const { cx, cy, demi } = this.niveau;
    const { cote, mailles } = this.grille;
    const u = THREE.MathUtils.clamp(((x - cx) / demi) * 0.5 + 0.5, 0, 0.99999) * mailles;
    const v = THREE.MathUtils.clamp(0.5 - ((y - cy) / demi) * 0.5, 0, 0.99999) * mailles;
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [fu, fv] = [u - i, v - j];
    const k = j * cote + i;
    const { altitudes } = this;
    const [b, c] = [altitudes[k + 1], altitudes[k + cote]]; // les deux bouts de la diagonale de la case
    if (fu + fv < 1) return altitudes[k] * (1 - fu - fv) + b * fu + c * fv;
    return altitudes[k + cote + 1] * (fu + fv - 1) + b * (1 - fv) + c * (1 - fu);
  }

  /** Suit la fenêtre { x, y, demi } ; hausse : unités de table par mètre d'altitude. */
  placer(fenetre, hausse, accentVu) {
    const echelle = CERCLE / fenetre.demi;
    const { cx, cy, demi } = this.niveau;
    const { uPlace, uHausse, uRapport } = this.uniformes;
    const [x, z] = [(cx - fenetre.x) * echelle, (fenetre.y - cy) * echelle];
    uPlace.value.set(x, z, echelle);
    uHausse.value = hausse;
    uRapport.value = accentVu / this.accent;
    const ouverte = 1 - (1 - this.ouverture) ** 3;
    Object.assign(this.loupe, { x, y: z, z: demi * echelle * ouverte });
    this.choisirMailles(demi * echelle);
    this.choisirRangees(z, demi * echelle);
  }

  /** Plusieurs régions vues de haut coûtent cher : une maille sur deux y suffit. */
  choisirMailles(demi) {
    const estRegion = this.rang > PAVES && this.rang <= 2 * PAVES;
    const finesse = estRegion && demi < SERREE ? Math.max(1, this.finesse) : this.finesse;
    this.terrain.geometry.setIndex(this.grille.finesses[finesse]);
  }

  /** Ne dessine que les rangées du terrain qui passent sous l'anneau, du nord au sud. */
  choisirRangees(z, demi) {
    const { geometry } = this.terrain;
    const rangees = Math.sqrt(geometry.index.count / 6);
    const rangee = bord => ((bord - z) / demi + 1) * 0.5 * rangees;
    const premiere = borne(Math.floor(rangee(-CERCLE)), 0, rangees);
    const derniere = borne(Math.ceil(rangee(CERCLE)), 0, rangees);
    geometry.setDrawRange(premiere * rangees * 6, (derniere - premiere) * rangees * 6);
  }

  /** finesse : 0 = tous les points, 1 = un sur deux, 2 = un sur quatre. Agit au prochain placer. */
  alleger(finesse) {
    this.finesse = finesse;
  }

  liberer() {
    this.formes.dispose();
    this.abri.dispose();
    liberer(this.groupe);
  }
}

/** Un rectangle par segment : chaque point sert de fin à l'un et de début au suivant. */
function geometrieTraits(points) {
  const geometrie = new THREE.InstancedBufferGeometry();
  geometrie.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3),
  );
  geometrie.setIndex([0, 1, 2, 0, 2, 3]);
  const suite = new THREE.InstancedInterleavedBuffer(new Float32Array(points.length ? points : 8), 4);
  geometrie.setAttribute('aDebut', new THREE.InterleavedBufferAttribute(suite, 4, 0));
  geometrie.setAttribute('aFin', new THREE.InterleavedBufferAttribute(suite, 4, 4));
  geometrie.instanceCount = Math.max(0, points.length / 4 - 1);
  return geometrie;
}
