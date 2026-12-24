// En ligne, le téléphone garde les pages en mémoire : sans rien faire, il montrerait longtemps l'ancien site.
// La page compare donc sa version à celle du site, à l'ouverture et chaque fois qu'on y revient.
// Les deux sont écrites à la publication ; sur l'ordinateur il n'y en a pas, et rien ne se passe.
const ICI = document.querySelector('meta[name="version"]')?.content;
const DERNIER_ESSAI = 'arbre-version-essayee';
const REPIT = 600_000; // ms avant de réessayer la même version, pour ne pas recharger sans fin
const PATIENCE = 5000; // ms : la page s'ouvre encore, on repasse

/**
 * `rienAPerdre` dit si l'on peut recharger sans gêner : 'oui', 'non' ou 'plus tard'.
 * `prevenir` reçoit, sinon, l'action à proposer.
 */
export function guetterLaVersion(rienAPerdre, prevenir) {
  if (!ICI) return;
  let minuterie = 0;
  const verifier = async () => {
    clearTimeout(minuterie);
    const version = await versionDuSite();
    if (!version || version === ICI || document.hidden) return;
    const reponse = await rienAPerdre();
    if (reponse === 'plus tard') minuterie = setTimeout(verifier, PATIENCE);
    else if (reponse === 'non') prevenir(() => ouvrir(version));
    else if (!dejaEssayee(version)) ouvrir(version);
  };
  verifier();
  addEventListener('visibilitychange', verifier);
  addEventListener('pageshow', ({ persisted }) => persisted && verifier());
}

async function versionDuSite() {
  try {
    const reponse = await fetch('version.txt', { cache: 'no-store' });
    return reponse.ok ? (await reponse.text()).trim() : null;
  } catch {
    return null; // hors connexion : la page ouverte reste bonne
  }
}

function dejaEssayee(version) {
  const [essayee, quand] = (sessionStorage.getItem(DERNIER_ESSAI) ?? '').split(' ');
  return essayee === version && Date.now() - quand < REPIT;
}

/** La page neuve remplace l'ancienne dans la mémoire du navigateur ; elle nomme elle-même ses fichiers neufs. */
async function ouvrir(version) {
  sessionStorage.setItem(DERNIER_ESSAI, `${version} ${Date.now()}`);
  await fetch(location.pathname, { cache: 'reload' }).catch(() => {});
  location.reload();
}
