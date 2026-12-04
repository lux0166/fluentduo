import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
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
import './teacher-workspace.css';
import './admin/admin.css';
import './assessment-workspace.css';
import { App, preloadLanding } from './app';
import { initializeMotion } from './motion';

initializeMotion();
if (location.pathname === '/' || location.pathname === '/index.html')
  await preloadLanding().catch(() => undefined);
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
