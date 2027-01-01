// Read the fragment before loading the normal router or any application telemetry.
// Opening another link in this tab may only trigger hashchange.
if (location.pathname === '/reset-password') {
  let generation = 0;
  function openReset() {
    const current = ++generation;
    const values = new URLSearchParams(location.hash.slice(1)).getAll('token');
    history.replaceState(null, '', '/reset-password');
    void import('./features/passwordReset/Public').then(({ mount }) => {
      if (generation === current) mount(values.length === 1 ? values[0] : '');
    });
  }
  window.addEventListener('hashchange', openReset);
  openReset();
} else {
  void import('./bootstrap');
}
