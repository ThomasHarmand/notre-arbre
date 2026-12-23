// La sève : la lumière court dans le bois, du cœur de l'arbre jusqu'à la personne choisie, puis de génération
// en génération. Elle remplit la quatrième valeur d'état de chacun : 0 = rien, 1 = sa branche est éclairée.
import { borne } from './scene.js';

const VITESSE = 10; // unités de bois par seconde…
const DUREE = [0.9, 1.7]; // … mais jamais plus court ni plus long que cela, en secondes
const RETARD_PAR_GENERATION = 0.22; // s, entre deux générations d'une ascendance ou d'une descendance
const DUREE_D_UNE_BRANCHE = 0.45; // s, dans ces générations

export class Seve {
  /** arriver(p) est appelée quand la lumière atteint le bourgeon de p. */
  constructor(etats, arriver) {
    this.etats = etats;
    this.arriver = arriver;
    this.trajets = new Map(); // personne → { debut, fin }, en secondes depuis le départ
    this.temps = 0;
  }

  /**
   * chemin : du tronc à la personne choisie ; vagues : les générations suivantes, une liste chacune.
   * Une branche déjà éclairée le reste : la lumière repart de là, jamais de zéro.
   */
  lancer(chemin, vagues, immediat = false) {
    const gardes = new Set([...chemin, ...vagues.flat()]);
    this.eteindreSauf(gardes);
    this.temps = 0;
    const reste = chemin.filter(p => !this.aAtteint(p));
    const depart = reste.length ? distanceAvant(reste[0], chemin) : 0;
    const longueur = reste.length ? reste.at(-1).longueur - depart : 0;
    const duree = reste.length ? borne(longueur / VITESSE, ...DUREE) : 0;
    const instant = distance => (duree * (distance - depart)) / Math.max(0.01, longueur);
    for (const p of reste) {
      this.trajets.set(p, { debut: instant(distanceAvant(p, chemin)), fin: instant(p.longueur) });
    }

    vagues.forEach((generation, rang) => {
      for (const p of generation) {
        if (this.aAtteint(p)) continue;
        const debut = duree + rang * RETARD_PAR_GENERATION;
        this.trajets.set(p, { debut, fin: debut + DUREE_D_UNE_BRANCHE });
      }
    });
    if (immediat) this.maj(Infinity);
  }

  eteindreSauf(gardes) {
    this.trajets.clear();
    const indexGardes = new Set([...gardes].map(p => p.index));
    for (let i = 0; i < this.etats.n; i++) {
      if (!indexGardes.has(i)) this.remplir(i, 0);
    }
  }

  remplir(index, part) {
    this.etats.actuel[index * 4 + 3] = part;
    this.etats.cible[index * 4 + 3] = part;
    this.etats.texture.needsUpdate = true;
  }

  partDe(p) {
    return this.etats.actuel[p.index * 4 + 3];
  }

  aAtteint(p) {
    return this.partDe(p) >= 1;
  }

  get enRoute() {
    return this.trajets.size > 0;
  }

  /** Vrai tant que la lumière est en route vers cette personne. */
  attend(p) {
    return this.trajets.has(p);
  }

  maj(dt) {
    if (!this.trajets.size) return;
    this.temps += dt;
    for (const [p, { debut, fin }] of this.trajets) {
      const part = borne((this.temps - debut) / Math.max(0.001, fin - debut), 0, 1);
      this.remplir(p.index, Math.max(part, this.partDe(p)));
      if (part < 1) continue;
      this.trajets.delete(p);
      this.arriver(p);
    }
  }
}

/** Longueur de bois entre le tronc et la naissance de la branche de p. */
function distanceAvant(p, chemin) {
  return chemin[chemin.indexOf(p) - 1]?.longueur ?? 0;
}
