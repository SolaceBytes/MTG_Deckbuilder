import { useEffect } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ensureDefaultFolder } from './lib/db';
import CollectionPage from './pages/CollectionPage';
import FolderPage from './pages/FolderPage';
import ScanPage from './pages/ScanPage';
import DecksPage from './pages/DecksPage';
import DeckPage from './pages/DeckPage';
import DeckMakerPage from './pages/DeckMakerPage';
import PrimerPage from './pages/PrimerPage';
import ExportPage from './pages/ExportPage';
import AccountPage from './pages/AccountPage';
import SharedDeckPage from './pages/SharedDeckPage';
import { useAuth } from './components/AuthProvider';
import { HoverPreviewLayer } from './components/HoverPreview';
import { cloudEnabled } from './lib/supabase';

const NAV = [
  { to: '/collection', label: 'Collection', icon: '🗂️' },
  { to: '/scan', label: 'Scan', icon: '📷' },
  { to: '/decks', label: 'Decks', icon: '🃏' },
  { to: '/maker', label: 'Deck Maker', icon: '✨' },
  { to: '/export', label: 'Export', icon: '⇪' },
];

function AccountChip() {
  const { session, profile } = useAuth();
  if (!cloudEnabled) return null;
  return (
    <NavLink to="/account" className="account-chip" title={session ? 'Your account' : 'Sign in'}>
      {session && profile?.username ? (
        <>
          <span className="avatar sm">{profile.username[0].toUpperCase()}</span>
          <span className="chip-label">@{profile.username}</span>
        </>
      ) : (
        <span className="chip-label always">Sign in</span>
      )}
    </NavLink>
  );
}

export default function App() {
  const location = useLocation();
  useEffect(() => {
    ensureDefaultFolder();
  }, []);
  // Start each page at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className="app">
      <header className="topbar">
        <NavLink to="/" className="brand">
          <img src="./icon.svg" alt="" />
          <span className="wordmark">
            Deck<span>builder</span>
          </span>
        </NavLink>
        <nav className="topnav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <AccountChip />
      </header>
      {/* key = path: replays the page fade-in on navigation */}
      <main key={location.pathname} className="fade-in">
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
          <Route path="/account" element={<AccountPage />} />
          <Route path="/s/:slug" element={<SharedDeckPage />} />
          <Route path="/view" element={<SharedDeckPage />} />
          <Route path="*" element={<Navigate to="/collection" replace />} />
        </Routes>
      </main>
      <HoverPreviewLayer />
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
