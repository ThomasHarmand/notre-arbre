// Message clair quand la page ne peut pas démarrer : index.html ouvert par un double-clic, navigateur trop ancien.
(function () {
  var etat = document.getElementById('accueil-etat'),
    s = document.createElement('script');
  // un fichier du site manque ou le programme s'est arrêté pendant le chargement
  window.addEventListener(
    'error',
    function (e) {
      if (e.target && e.target.tagName === 'SCRIPT')
        etat.textContent =
          'Un fichier de la page ne s’est pas chargé. Rouvrez le programme de l’arbre, puis rechargez la page.';
    },
    true,
  );
  if (location.protocol === 'file:')
    etat.textContent =
      'Cette page a besoin de son programme : double-cliquez sur le fichier .exe rangé à côté du dossier « site-web ».';
  else if (
    !('noModule' in s) ||
    !window.WebGL2RenderingContext ||
    !(HTMLScriptElement.supports && HTMLScriptElement.supports('importmap'))
  )
    etat.textContent =
      'Ce navigateur est trop ancien pour la 3D. Essayez Chrome, Edge, Firefox ou Safari à jour.';
})();
