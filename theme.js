// Runs before the page is drawn, so the app never flashes in the wrong colours.
const theme = {
  get choice() { try { return localStorage.getItem('money-theme') || 'dark'; } catch { return 'dark'; } },
  set choice(value) { try { localStorage.setItem('money-theme', value); } catch { /* kept until the app closes */ } theme.apply(value); },
  apply(value = theme.choice) {
    const light = value === 'light' || (value === 'auto' && theme.system.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.querySelector('meta[name=theme-color]').content = light ? '#f5f5f4' : '#060607';
  },
  system: matchMedia('(prefers-color-scheme: light)'),
};
theme.system.addEventListener('change', () => theme.apply());
theme.apply();
window.moneyTheme = theme;
