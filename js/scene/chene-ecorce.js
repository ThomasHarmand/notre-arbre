// La matière du bois : écorce fissurée, veines de lumière, sève qui monte, neige. Forme : chene-bois.js.
import * as THREE from 'three';
import { GLSL_BRUIT, GLSL_LUMIERE, GLSL_PERSONNE } from './chene-commun.js';

// Couleurs, en rouge, vert, bleu de 0 à 1 (échelle linéaire : 0.2 est déjà un ton moyen)
const FISSURE = 'vec3(.030, .020, .014)';
const ECORCE = 'vec3(.300, .215, .145)';
const MOUSSE = 'vec3(.050, .085, .022)';
const NEIGE = 'vec3(.52, .62, .76)';
const SEVE = 'vec3(1., .50, .13)';
const PART_DE_LA_LIGNEE = 0.48; // teinte de la grande branche dans l'écorce : 0 = bois nu, 1 = bois teint
const FORCE_DE_LA_TEINTE = 0.72; // plus haut, le bois teint est plus clair
const VEINE_AU_REPOS = 3.4; // éclat des veines quand rien n'est choisi
const BOIS_ECLAIRE = 1.7; // le bois ressort sur le décor sombre
const VEINE_ALLUMEE = 1.5; // et sur un chemin choisi
const AVANCE_DU_CHEMIN = 0.9; // épaisseur de feuillage que le chemin choisi traverse
const AVANCE_AU_REPOS = 0.42; // et une grosse branche quand rien n'est choisi : on la suit jusqu'à la cime
const SORTIE_DU_TRONC = [0.8, 2.2]; // l'avance s'installe entre ces deux distances de la fourche
const GROS_BRIN = [0.012, 0.035]; // rayons entre lesquels un brin devient une grosse branche

const ECORCE_SOMMET = `
  ${GLSL_PERSONNE}
  attribute vec3 aPlat, aNormalePlat, aCouleur;
  attribute vec4 aInfo; // personne, avancement sur la branche, distance depuis la fourche, rayon
  attribute float aAngle; // position autour du brin ; les veines courent dans les creux, tous les 2 pi
  varying vec3 vPlace, vNormale, vCouleur;
  varying vec4 vInfo, vEtat;
  varying float vAngle, vHiver;

  void main() {
    vEtat = etatDe(aInfo.x);
    vCouleur = aCouleur;
    vInfo = aInfo;
    vAngle = aAngle;
    vNormale = normalize(mix(normal, aNormalePlat, uAplat) + 1e-4);

    // une branche qui pousse s'etire en pointe, au lieu d'un tuyau coupe
    float pousse = min(1., vEtat.x / .8);
    float epaisseur = smoothstep(0., .45, pousse * 1.45 - aInfo.y);
    vec3 p = mix(position, aPlat, uAplat) - vNormale * aInfo.w * (1. - epaisseur);
    p = etirer(p);
    vHiver = hiverEn(saisonEn(p));
    p += souffleDansLesBranches(p);

    vPlace = p;
    vec4 vue = viewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * vue;
    // le chemin choisi se voit a travers le feuillage : pour la seule profondeur, il passe devant
    float avance = ${AVANCE_DU_CHEMIN.toFixed(2)} * max(smoothstep(1.8, 2., vEtat.y), step(.001, vEtat.w));
    float grosse = smoothstep(${GROS_BRIN.map(rayon => rayon.toFixed(3)).join(', ')}, aInfo.w);
    grosse *= smoothstep(0., .2, aInfo.y); // pas la où elle sort de sa mere
    avance = max(avance, ${AVANCE_AU_REPOS.toFixed(2)} * grosse * smoothstep(.5, 1., vEtat.y));
    // sauf dans le tronc et juste au-dessus : les branches s'y cachent sous ses brins
    avance *= smoothstep(${SORTIE_DU_TRONC.map(z => z.toFixed(1)).join(', ')}, aInfo.z);
    vec4 avancee = projectionMatrix * vec4(vue.xyz * max(.2, 1. + avance / min(vue.z, -.1)), 1.);
    gl_Position.z = avancee.z / avancee.w * gl_Position.w;
    if (pousse < .005) gl_Position = vec4(0., 0., 2., 1.); // pas encore nee : hors de l'image
  }
`;

const ECORCE_PIXEL = `
  ${GLSL_BRUIT}
  ${GLSL_LUMIERE}
  uniform float uTemps;
  varying vec3 vPlace, vNormale, vCouleur;
  varying vec4 vInfo, vEtat;
  varying float vAngle, vHiver;

  // Reseau de fissures la ou le bruit passe par sa moyenne.
  // Rend la hauteur (0 au fond, 1 en surface) et sa pente.
  vec3 fissures(vec2 q, float largeur) {
    vec3 b = bruitEtPente(q);
    float ecart = (b.x - .5) * 2.;
    float t = min(abs(ecart) / largeur, 1.);
    return vec3(t * t * (3. - 2. * t), 12. * t * (1. - t) / largeur * sign(ecart) * b.yz);
  }

  // Incline la normale selon la pente du relief, le long du contour puis le long du bois.
  vec3 bosseler(vec3 n, vec2 pente) {
    vec3 versX = dFdx(vPlace), versY = dFdy(vPlace);
    vec3 a = cross(versY, n), b = cross(n, versX);
    float aire = dot(versX, a);
    float enX = dot(pente, vec2(dFdx(vAngle), dFdx(vInfo.z)));
    float enY = dot(pente, vec2(dFdy(vAngle), dFdy(vInfo.z)));
    return normalize(abs(aire) * n - sign(aire) * (enX * a + enY * b) + n * 1e-9);
  }

  void main() {
    float avancement = vInfo.y, parcours = vInfo.z, rayon = vInfo.w;
    float atteint = step(.001, vEtat.w) * step(avancement, vEtat.w); // la seve est passee ici
    float allume = max(smoothstep(1.8, 2., vEtat.y), atteint); // un siecle choisi (1.75) n'allume pas le bois
    float presence = max(clamp(vEtat.y, 0., 1.), atteint);

    // relief : de longues plaques separees par des fissures, d'autres plus fines, et un grain
    float creux = .5 + .5 * cos(vAngle);
    float detour = bruit(vec2(vAngle * .6, parcours * 2.2)) * 2.4;
    vec3 larges = fissures(vec2(vAngle * 1.3 + detour, parcours * 2.3), .42);
    vec3 fines = fissures(vec2(vAngle * 2.9 - detour, parcours * 6.1 + 5.), .55);
    vec3 grain = bruitEtPente(vec2(vAngle * 6.1 + 9., parcours * 23.));
    float relief = larges.x * .50 + fines.x * .30 + grain.x * .20;
    vec2 pente = larges.yz * vec2(1.3, 2.3) * .50 + fines.yz * vec2(2.9, 6.1) * .30;
    pente += grain.yz * vec2(6.1, 23.) * .12;
    // la lumiere d'un chemin sort du fond des fissures
    float braise = pow(max(0., 1. - relief), 4.) * smoothstep(0., .05, rayon);
    relief *= 1. - .7 * creux * creux * creux;
    vec3 lisse = normalize(vNormale);
    vec3 n = bosseler(lisse, pente * min(.040, rayon * .20));

    vec3 couleurDuBois = vCouleur * ${FORCE_DE_LA_TEINTE.toFixed(2)};
    vec3 teinte = mix(${ECORCE}, couleurDuBois, ${PART_DE_LA_LIGNEE.toFixed(2)});
    vec3 bois = mix(${FISSURE}, teinte, relief) * (.75 + .5 * bruit(vPlace.xy * 2.3 + vPlace.z));
    float mousse = smoothstep(.15, .85, n.y) * smoothstep(.35, .75, bruit(vPlace.xz * 3. + vPlace.y));
    bois = mix(bois, ${MOUSSE} * (.5 + relief), mousse * .75 * (1. - smoothstep(1., 7., vPlace.y)));
    float neige = smoothstep(.30, .72, mix(lisse.y, n.y, .35) + (relief - .5) * .5);
    neige *= vHiver * step(.02, rayon);
    bois = mix(bois, ${NEIGE}, neige);

    // lumieres
    vec3 regard = normalize(cameraPosition - vPlace);
    float profil = 1. - max(0., dot(lisse, regard));
    float contre = max(0., -dot(regard, uSoleil));
    float lisere = smoothstep(.45, .95, profil) * contre * contre; // le soleil rase les bords
    float ombre = .35 + .65 * relief;
    vec3 recue = lumiereDuCiel(n) * ombre
      + uLumiereFace * max(0., dot(n, uFace)) * ombre
      + uLumiereSoleil * (max(0., dot(n, uSoleil)) + lisere * .5)
      + lumiereDuCoeur(vPlace, n, .22);
    float reflet = pow(max(0., dot(reflect(-uFace, n), regard)), 18.) * .05 * relief;
    vec3 couleur = (bois * recue + uLumiereFace * reflet) * ${BOIS_ECLAIRE.toFixed(2)} * mix(.34, 1., presence);

    // veines de lumiere au fond des creux, parcourues de lueurs qui montent
    float zigzag = (bruit(vec2(parcours * 2.4, vInfo.x + vAngle * .16)) - .5) * 1.5;
    float fond = max(0., .5 + .5 * cos(vAngle + zigzag));
    float ouverte = smoothstep(.42, .72, bruit(vec2(parcours * 1.3 + 7., vInfo.x * 3. + vAngle * .16)));
    // plus le nombre est grand, plus la veine est fine ; plus fine qu'un point de l'image, elle se
    // briserait en pointilles : on l'elargit alors, en baissant sa lumiere d'autant
    float voulue = mix(900., 120., grain.x * ouverte);
    float unPoint = max(fwidth(vAngle), 1e-3);
    float finesse = min(voulue, 5.5 / (unPoint * unPoint));
    float filet = pow(fond, finesse) * sqrt(finesse / voulue) * (.10 + .90 * ouverte);
    float veine = (filet + .09 * ouverte * pow(fond, 9.)) * smoothstep(.02, .06, rayon);
    float onde = fract(parcours * .13 - uTemps * .11) - .5;
    float lueur = .25 + 1.1 * bruit(vec2(parcours * 2.7, vInfo.x * 7.)) + 1.2 * exp(-onde * onde * 60.);
    vec3 miel = 1.6 * vCouleur * vCouleur; // la couleur de la branche, plus dense
    couleur += miel * veine * lueur * ${VEINE_AU_REPOS.toFixed(2)} * presence * (1. - allume);
    vec3 seve = mix(vCouleur, ${SEVE}, .60);
    float eclat = veine * lueur * ${VEINE_ALLUMEE.toFixed(2)} + 1.6 * braise;
    couleur += seve * allume * (eclat + .022 + .07 * profil * profil);

    // la tete de la seve, et la pointe d'une branche qui pousse
    float tete = (avancement - vEtat.w) * 9.;
    float enRoute = step(.001, vEtat.w) * step(vEtat.w, .999);
    couleur += ${SEVE} * exp(-tete * tete) * (.45 + 5. * braise + 2. * veine) * enRoute;
    float pointe = (avancement - vEtat.x / .8) * 11.;
    couleur += ${SEVE} * exp(-pointe * pointe) * (.12 + 1.6 * braise + veine) * step(vEtat.x, .795);

    gl_FragColor = vec4(couleur, 1.);
  }
`;

export function creerEcorce(uniformes) {
  return new THREE.ShaderMaterial({
    uniforms: uniformes,
    vertexShader: ECORCE_SOMMET,
    fragmentShader: ECORCE_PIXEL,
  });
}
