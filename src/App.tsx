import { useEffect } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { ensureDefaultFolder } from './lib/db';
import CollectionPage from './pages/CollectionPage';
import FolderPage from './pages/FolderPage';
import ScanPage from './pages/ScanPage';
import DecksPage from './pages/DecksPage';
import DeckPage from './pages/DeckPage';
import DeckMakerPage from './pages/DeckMakerPage';
import PrimerPage from './pages/PrimerPage';
import ExportPage from './pages/ExportPage';

const NAV = [
  { to: '/collection', label: 'Collection', icon: '🗂️' },
  { to: '/scan', label: 'Scan', icon: '📷' },
  { to: '/decks', label: 'Decks', icon: '🃏' },
  { to: '/maker', label: 'Deck Maker', icon: '✨' },
  { to: '/export', label: 'Export', icon: '⇪' },
];

export default function App() {
  useEffect(() => {
    ensureDefaultFolder();
  }, []);

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <img src="./icon.svg" alt="" /> Deckbuilder
        </NavLink>
        <nav className="topnav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}>
              {n.label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Navigate to="/collection" replace />} />
          <Route path="/collection" element={<CollectionPage />} />
          <Route path="/folder/:id" element={<FolderPage />} />
          <Route path="/scan" element={<ScanPage />} />
          <Route path="/decks" element={<DecksPage />} />
          <Route path="/deck/:id" element={<DeckPage />} />
          <Route path="/deck/:id/primer" element={<PrimerPage />} />
          <Route path="/maker" element={<DeckMakerPage />} />
          <Route path="/export" element={<ExportPage />} />
          <Route path="*" element={<Navigate to="/collection" replace />} />
        </Routes>
      </main>
      <nav className="tabbar">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to}>
            <span className="tab-icon">{n.icon}</span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
