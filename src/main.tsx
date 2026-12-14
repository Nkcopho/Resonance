import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './ui/base.css';
import './shared/theme';
import App from './App';
import { registerPwa } from './shared/pwa';
import { initDesktop } from './shared/desktop';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerPwa();
void initDesktop();
