import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './hooks/useAuth.js';
import { registerServiceWorker } from './hooks/useInstallPrompt.js';
import './styles.css';
import './dashboard.css';

if (import.meta.env.PROD) {
  registerServiceWorker();
  // A tab opened before a deploy can still request a chunk from the previous build. Reload once.
  window.addEventListener('vite:preloadError', (event) => {
    if (!navigator.onLine) return;
    try {
      const key = 'itsc-last-build-reload';
      if (Date.now() - Number(sessionStorage.getItem(key)) < 60_000) return;
      sessionStorage.setItem(key, String(Date.now()));
      event.preventDefault();
      window.location.reload();
    } catch {
      // The original error remains visible when session storage is unavailable.
    }
  });
}

// The dashboard has one prescribed light palette, independent of an older saved theme preference.
document.documentElement.setAttribute('data-theme', 'light');

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
