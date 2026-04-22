import React from 'react';
import ReactDOM from 'react-dom/client';
import HudApp from './HudApp';
import '../../i18n';
import './HudApp.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HudApp />
  </React.StrictMode>
);
