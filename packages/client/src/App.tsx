import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { VersionUpdateBanner } from './components/common/VersionUpdateBanner.js';
import { useViewportMetrics } from './hooks/useViewport.js';
import { AdminPage } from './pages/AdminPage.js';
import { CreditsPage } from './pages/CreditsPage.js';
import { HomePage } from './pages/HomePage.js';
import { PlayPage } from './pages/PlayPage.js';
import { TvPage } from './pages/TvPage.js';

export const App: React.FC = () => {
  // Continuously synchronizes --app-vh / --app-vw with visualViewport & fullscreen resizes
  useViewportMetrics();

  return (
    <BrowserRouter>
      <VersionUpdateBanner />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/tv" element={<TvPage />} />
        <Route path="/tv/:code" element={<TvPage />} />
        <Route path="/play" element={<PlayPage />} />
        <Route path="/join/:code" element={<PlayPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/credits" element={<CreditsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
};
