// Retrouver un nom mal orthographié : « ivone » pour « Yvonne », « filipe » pour « Philippe ».
import { cle } from '../genealogie/lieux.js';

// lettres fausses permises, selon la longueur du mot tapé
const MOT_MOYEN = { lettres: 4, fautes: 1 };
const MOT_LONG = { lettres: 7, fautes: 2 };
const NOTE_MAX = 10;

/** Zéro si le nom ne ressemble pas à ce qui est tapé ; plus la note est haute, plus il en est proche. */
export function ressemblance(saisie, nom) {
  const mots = cle(saisie).split(' ').map(entendre);
  if (mots.every(mot => mot.length < MOT_MOYEN.lettres)) return 0; // trop court pour deviner
  const parties = cle(nom).split(' ').map(entendre);
  const fautes = mots.map(mot => Math.min(...parties.map(partie => fautesPermises(mot, partie))));
  return Math.max(0, NOTE_MAX - fautes.reduce((somme, n) => somme + n, 0));
}

/** Le mot à peu près comme il s'entend : ph/f, y/i, z/s, le h muet et les lettres doublées ne comptent pas. */
function entendre(mot) {
  return mot
    .replaceAll('ph', 'f')
    .replaceAll('h', '')
    .replaceAll('y', 'i')
    .replaceAll('z', 's')
    .replace(/(.)\1+/g, '$1');
}

/** Fautes entre un mot tapé et un mot du nom, ou son début si la frappe n'est pas finie. Infinity : trop loin. */
function fautesPermises(mot, partie) {
  const fautes = Math.min(compterFautes(mot, partie), compterFautes(mot, partie.slice(0, mot.length)));
  if (mot.length >= MOT_LONG.lettres) return fautes <= MOT_LONG.fautes ? fautes : Infinity;
  if (mot.length >= MOT_MOYEN.lettres) return fautes <= MOT_MOYEN.fautes ? fautes : Infinity;
  return fautes ? Infinity : 0;
}

/** Lettres à ajouter, enlever, changer ou échanger pour passer d'un mot à l'autre. */
function compterFautes(a, b) {
  const table = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    table.push([i]);
    for (let j = 1; j <= b.length; j++) {
      const changee = table[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      const echangees = a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? table[i - 2][j - 2] + 1 : Infinity;
      table[i].push(Math.min(changee, echangees, table[i - 1][j] + 1, table[i][j - 1] + 1));
    }
  }
  return table[a.length][b.length];
}
