'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';
import { Sparkles, MessageSquare } from 'lucide-react';
import { useApp } from '@/context/AppContext';

export default function Header() {
  const { currentUser, lastSyncTime, logout, toggleMobileSidebar, unreadChatCount } = useApp();
  const [aiBadge, setAiBadge] = useState<{ total: number; critical: number }>({ total: 0, critical: 0 });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBadge = (ev: Event) => {
      const detail = (ev as CustomEvent<{ total?: number; critical?: number }>)?.detail;
      setAiBadge({
        total: detail?.total || 0,
        critical: detail?.critical || 0,
      });
    };
    window.addEventListener('sani-ai:badge', onBadge);
    return () => window.removeEventListener('sani-ai:badge', onBadge);
  }, []);

  const handleLogout = () => {
    if (window.confirm(`Confirmez-vous la déconnexion de ${currentUser?.full_name || 'votre compte'} ?`)) {
      logout();
      window.location.href = '/login';
    }
  };

  return (
    <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-5 md:px-6 flex items-center justify-between shrink-0 shadow-xs font-sans z-30">
      {/* Title & Mobile Hamburger */}
      <div className="flex items-center space-x-2 sm:space-x-4 min-w-0 flex-1">
        {/* Mobile Hamburger Button */}
        <button
          type="button"
          onClick={toggleMobileSidebar}
          className="lg:hidden p-2 -ml-1 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-md transition focus:outline-none focus:ring-2 focus:ring-teal-700 shrink-0"
          aria-label="Ouvrir le menu de navigation"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>

        {/* Brand logo on mobile/tablet only (desktop sidebar already shows it) */}
        <div className="hidden sm:flex lg:hidden items-center shrink-0 pr-3 border-r border-slate-200">
          <Image
            src="/images/logo-saninova.png"
            alt="SaniNova"
            width={110}
            height={32}
            className="h-7 w-auto object-contain"
          />
        </div>

        <div className="min-w-0">
          <div className="flex items-center space-x-2">
            <h2 className="text-[11px] sm:text-xs font-bold text-slate-900 uppercase tracking-wide truncate">
              PROJET AFGHS-PSI BÉNIN
            </h2>
          </div>
          <p className="text-[10px] text-slate-500 truncate hidden md:block">
            Plateforme intégrée de gestion et de pilotage technique &amp; opérationnel
          </p>
        </div>
      </div>

      {/* User Connected Card (Read-only, strictly locked to current user) & Déconnexion */}
      <div className="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
        {/* Bouton Messagerie d'Équipe (Chat en direct) */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('sani-chat:toggle'))}
          className="relative flex items-center space-x-1.5 px-2 sm:px-2.5 py-1.5 rounded-full bg-slate-800 hover:bg-slate-900 text-teal-100 hover:text-white text-[10px] sm:text-[11px] font-bold shadow-2xs transition cursor-pointer border border-teal-700/40"
          title="Ouvrir la Messagerie d'Équipe (Alt+C)"
        >
          <MessageSquare className="w-3.5 h-3.5 text-teal-300 shrink-0" />
          <span className="hidden md:inline">Messagerie</span>
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-black leading-tight bg-rose-500 text-white animate-pulse">
              {unreadChatCount}
            </span>
          )}
        </button>

        {/* Bouton Assistant IA (SaniBot) */}
        <button
          type="button"
          onClick={() => window.dispatchEvent(new CustomEvent('sani-ai:toggle'))}
          className="relative flex items-center space-x-1.5 px-2 sm:px-2.5 py-1.5 rounded-full bg-gradient-to-r from-teal-800 to-emerald-700 hover:from-teal-900 hover:to-emerald-800 text-white text-[10px] sm:text-[11px] font-bold shadow-2xs transition cursor-pointer"
          title="Ouvrir l'Assistant IA SaniBot (Alt+A)"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
          <span className="hidden md:inline">Assistant IA</span>
          {aiBadge.total > 0 && (
            <span
              className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-black leading-tight ${
                aiBadge.critical > 0
                  ? 'bg-rose-500 text-white'
                  : 'bg-amber-400 text-slate-950'
              }`}
            >
              {aiBadge.total}
            </span>
          )}
        </button>

        {/* Indicateur compact Temps Réel sur mobile */}
        <div
          className="flex sm:hidden items-center px-1.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 shadow-2xs"
          title={`Sync • ${lastSyncTime || 'Temps réel'}`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block"></span>
        </div>

        {/* Badge Temps Réel Multi-Postes (indicateur unique global) */}
        <div className="hidden sm:flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] sm:text-[11px] font-bold shadow-2xs">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse inline-block"></span>
          <span>Sync &bull; {lastSyncTime || 'Temps réel'}</span>
        </div>

        <div className="flex items-center space-x-1.5 sm:space-x-2 px-1.5 sm:px-3 py-1 sm:py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-left">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded bg-teal-800 text-white font-bold flex items-center justify-center text-xs shrink-0 shadow-xs">
            {currentUser?.full_name ? currentUser.full_name.charAt(0).toUpperCase() : 'U'}
          </div>
          <div className="hidden sm:block max-w-[130px] md:max-w-[180px]">
            <div className="text-xs font-bold text-slate-900 flex items-center space-x-1.5 truncate">
              <span className="truncate">{currentUser?.full_name || 'Utilisateur'}</span>
              <span className="font-mono text-[9px] font-semibold text-teal-800 bg-teal-50 px-1 rounded border border-teal-200 shrink-0">
                @{currentUser?.username || 'user'}
              </span>
            </div>
            <div className="text-[10px] text-slate-500 flex items-center space-x-1 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0"></span>
              <span className="truncate">
                {currentUser?.title
                  ? currentUser.title.split('—')[0].trim()
                  : currentUser?.role || 'Membre de l’équipe'}
              </span>
            </div>
          </div>
        </div>

        {/* Bouton Déconnexion */}
        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center space-x-1 px-2 sm:px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 hover:text-rose-800 text-xs font-bold transition shadow-2xs group cursor-pointer"
          title="Se déconnecter de la plateforme"
        >
          <svg className="w-4 h-4 text-rose-600 group-hover:scale-110 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          <span className="hidden md:inline">Déconnexion</span>
        </button>
      </div>
    </header>
  );
}
