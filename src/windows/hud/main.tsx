import React from 'react';
import ReactDOM from 'react-dom/client';
import HudApp from './HudApp';
import '../../i18n';
import './HudApp.css';

// macOS uses a transparent native window (see tauri.macos.conf.json) so the
// CSS card's border-radius isn't masked by an opaque html background. Other
// platforms keep the opaque slab — see HudApp.css top comment for rationale.
// hud.html sets an inline dark background to prevent a startup white flash
// before CSS loads on Windows/Linux; on macOS we strip it so the transparent
// window can show through.
if (/Mac/i.test(navigator.platform)) {
  document.documentElement.dataset.platform = 'macos';
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HudApp />
  </React.StrictMode>
);
