// Ce qui est tapé mais pas encore envoyé : retrouvé si la fenêtre se ferme ou si la page se recharge.
//
// Les brouillons restent dans la mémoire de l'onglet (sessionStorage) : ils disparaissent quand on le ferme.

const PREFIXE = 'brouillon:';

export function lireBrouillon(cle) {
  try {
    return JSON.parse(sessionStorage.getItem(PREFIXE + cle));
  } catch {
    return null; // mémoire interdite, ou abîmée
  }
}

export function garderBrouillon(cle, contenu) {
  try {
    sessionStorage.setItem(PREFIXE + cle, JSON.stringify(contenu));
  } catch {
    // navigation privée ou mémoire pleine : on continue sans brouillon
  }
}

export function oublierBrouillon(cle) {
  try {
    sessionStorage.removeItem(PREFIXE + cle);
  } catch {
    // rien à oublier
  }
}

/** À la déconnexion : rien de la famille ne doit rester sur l'appareil. */
export function oublierTousLesBrouillons() {
  try {
    for (const cle of Object.keys(sessionStorage)) {
      if (cle.startsWith(PREFIXE)) sessionStorage.removeItem(cle);
    }
  } catch {
    // rien à oublier
  }
}

// --- Formulaires entiers

/** Retient ce qui est tapé dans un formulaire. Si un brouillon y est remis en place, rend de quoi l'effacer. */
export function suivreFormulaire(formulaire, cle) {
  const depart = releverChamps(formulaire);
  const ancien = lireBrouillon(cle);
  const reprend = Array.isArray(ancien) && ancien.length === depart.length && ancien.join() !== depart.join();
  if (reprend) remettre(formulaire, ancien);
  const retenir = () => {
    const actuel = releverChamps(formulaire);
    if (actuel.join() === depart.join()) oublierBrouillon(cle);
    else garderBrouillon(cle, actuel);
  };
  formulaire.addEventListener('input', retenir);
  formulaire.addEventListener('change', retenir);
  return reprend ? () => remettre(formulaire, depart) : null;
}

const champsDe = formulaire =>
  [...formulaire.elements].filter(champ => champ.matches('input:not([type=file]), select, textarea'));
const estCoche = champ => champ.type === 'checkbox' || champ.type === 'radio';

function releverChamps(formulaire) {
  return champsDe(formulaire).map(champ => (estCoche(champ) ? champ.checked : champ.value));
}

function remettre(formulaire, valeurs) {
  for (const [rang, champ] of champsDe(formulaire).entries()) {
    if (estCoche(champ)) champ.checked = valeurs[rang];
    else champ.value = valeurs[rang];
  }
  for (const champ of champsDe(formulaire)) {
    if (champ.type !== 'radio' || champ.checked) champ.dispatchEvent(new Event('change', { bubbles: true }));
  }
}
