import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './theme.css';
import { App } from './App';
import { chooseLanguage, savedLanguage } from './i18n';
import { applyTheme, savedTheme } from './theme';

applyTheme(savedTheme());
chooseLanguage(savedLanguage());

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
