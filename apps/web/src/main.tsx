import { StrictMode } from 'react';
import { flushSync, preload } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import '@fontsource/be-vietnam-pro/vietnamese-400.css';
import '@fontsource/be-vietnam-pro/latin-400.css';
import '@fontsource/be-vietnam-pro/vietnamese-500.css';
import '@fontsource/be-vietnam-pro/latin-500.css';
import '@fontsource/be-vietnam-pro/vietnamese-600.css';
import '@fontsource/be-vietnam-pro/latin-600.css';
import '@fontsource/be-vietnam-pro/vietnamese-700.css';
import '@fontsource/be-vietnam-pro/latin-700.css';
import '@fontsource/inter/vietnamese-400.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/vietnamese-500.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/vietnamese-600.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/vietnamese-700.css';
import '@fontsource/inter/latin-700.css';
import './brand-tokens.css';
import './design-system.css';
import './tailwind.css';
import './styles.css';
import './motion.css';
import { App, preloadLanding } from './app';
import { landingHero } from './landing-hero';
import { initializeMotion } from './motion';

initializeMotion();
if (location.pathname === '/' || location.pathname === '/index.html') {
  // Fetch the same image as <picture> while the landing module is still loading.
  const src = matchMedia(landingHero.media).matches ? landingHero.mobile : landingHero.desktop;
  preload(src, { as: 'image', fetchPriority: 'high' });
  await preloadLanding().catch(() => undefined);
}
const root = document.getElementById('root');
if (root) {
  const appRoot = createRoot(root);
  flushSync(() => {
    appRoot.render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </StrictMode>,
    );
  });
}
