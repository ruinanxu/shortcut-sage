import React from 'react';
import ReactDOM from 'react-dom/client';
import PillApp from './PillApp';
import '../../i18n';
import './PillApp.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PillApp />
  </React.StrictMode>
);
