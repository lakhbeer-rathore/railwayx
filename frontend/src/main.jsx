import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ArrowUpRight, LogOut, Radio, Search, Ticket, TrainFront } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { Home, SearchResults } from './pages/Explore.jsx';
import Account from './pages/Account.jsx';
import Reserve from './pages/Reserve.jsx';
import { Booking, History, Pnr } from './pages/Bookings.jsx';
import Tracking from './pages/Tracking.jsx';
import './styles/main.css';

function Shell() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top"><div className="wrap top-inner">
      <Link className="brand" to="/"><span className="brand-icon"><TrainFront size={22} /></span>Railway<span>X</span></Link>
      <nav aria-label="Main navigation">
        <NavLink end to="/"><Search size={16} /> <span>Find trains</span></NavLink>
        <NavLink to="/bookings"><Ticket size={16} /> <span>My bookings</span></NavLink>
        <NavLink to="/tracking"><Radio size={16} /> <span>Tracking</span></NavLink>
      </nav>
      {session
        ? <button type="button" className="button nav-button" onClick={() => { logout(); navigate('/'); }}><LogOut size={16} /> Sign out</button>
        : <Link className="button nav-button" to="/login">Sign in <ArrowUpRight size={16} /></Link>}
    </div></header>
    <main id="main"><Outlet /></main>
    <footer className="footer"><div className="wrap"><span>RailwayX</span><p>Reservation and simulated train tracking</p></div></footer>
  </>;
}

function RequireAuth() {
  const { session } = useAuth();
  const location = useLocation();
  return session ? <Outlet /> : <Navigate replace to="/login" state={{ next: location.pathname + location.search }} />;
}

createRoot(document.getElementById('root')).render(<React.StrictMode>
  <BrowserRouter><AuthProvider><Routes>
    <Route element={<Shell />}>
      <Route index element={<Home />} />
      <Route path="trains" element={<SearchResults />} />
      <Route path="login" element={<Account />} />
      <Route path="register" element={<Account register />} />
      <Route path="tracking" element={<Tracking />} />
      <Route element={<RequireAuth />}>
        <Route path="reserve/:journeyId" element={<Reserve />} />
        <Route path="bookings" element={<History />} />
        <Route path="bookings/:id" element={<Booking />} />
        <Route path="pnr" element={<Pnr />} />
      </Route>
      <Route path="*" element={<section className="wrap page"><h1>Page not found</h1><Link to="/">Go to train search</Link></section>} />
    </Route>
  </Routes></AuthProvider></BrowserRouter>
</React.StrictMode>);
