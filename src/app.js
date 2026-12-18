import page from './page.html';
import brand from '../brand-fallback.svg';

const assetBaseUrl = new URL('.', document.currentScript.src);

function addLink(rel, href) {
  const link = document.createElement('link');
  link.rel = rel;
  link.href = href;
  document.head.append(link);
}

function mount() {
  document.documentElement.lang = 'pt-BR';
  document.title = 'CFO Fiscal | Fiscalização de Aulas';
  addLink('icon', brand);
  addLink('stylesheet', 'https://fonts.googleapis.com/css2?family=Merriweather:ital,wght@1,700&family=Oswald:wght@400;500;600;700&family=Poppins:wght@400;500;600;700;800;900&display=swap');
  addLink('stylesheet', new URL('styles.css', assetBaseUrl).href);

  document.body.innerHTML = page;
  document.querySelector('.brand-mark').src = brand;
  document.querySelector('.brand').href = window.location.pathname;
  void import('./fiscal-ui.js');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount, { once: true });
} else {
  mount();
}
