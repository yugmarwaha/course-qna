import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource-variable/mona-sans/wdth.css';
import '@shared/styles.css';
import { watchSystemTheme } from '@shared/lib/theme';
import App from './App';

watchSystemTheme();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
