'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { canUserApproveTimesheet, isSoleTimesheetValidator } from '@/lib/timesheet-export';

interface NavItemDef {
  id: string;
  label: string;
  href: string;
  badge?: string;
}

const NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', label: 'Tableau de Bord', href: '/', badge: 'Général' },
  { id: 'work_plan', label: 'Work Plan', href: '/work-plan', badge: 'Activités' },
  { id: 'planning_hebdo', label: 'Planning Hebdo', href: '/planning-hebdo', badge: 'Semaine' },
  { id: 'timesheets', label: 'Timesheet & Rapport', href: '/timesheets', badge: 'Temps & Rap.' },
  { id: 'budget', label: 'Budget & Finances PSI', href: '/budget', badge: '406,9M' },
  { id: 'b09', label: 'Complétude B09 (eSIGL)', href: '/b09', badge: '>= 70%' },
  { id: 'b13', label: 'Suivi B13 (Quantif)', href: '/b13', badge: 'Unités B13' },
  { id: 'missions', label: 'Missions de Terrain', href: '/missions' },
  { id: 'formations', label: 'Formations', href: '/formations' },
  { id: 'seances', label: 'Séances & Réunions', href: '/seances', badge: 'GTT / Coord' },
  { id: 'galerie', label: 'Galerie Photos', href: '/galerie', badge: 'Terrain' },
  { id: 'livrables', label: 'Livrables PSI', href: '/livrables' },
  { id: 'documentation', label: 'Documentation & GED', href: '/documentation' },
  { id: 'rapports', label: 'Rapports & Exports', href: '/rapports', badge: 'PDF / XLS' },
  { id: 'chat', label: 'Messagerie (Chat)', href: '/chat', badge: 'Direct' },
  { id: 'administration', label: 'Administration', href: '/administration', badge: 'Sécurité' },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { currentUser, mobileSidebarOpen, setMobileSidebarOpen, timesheets, monthlyReports, users, unreadChatCount } = useApp();

  // Calcul des instances à valider (Dr Hope AKOHOUVI AMOU uniquement pour les timesheets) et corrections à apporter
  const pendingTimesheetsCount = useMemo(() => {
    if (!currentUser || !Array.isArray(timesheets)) return 0;
    const isValidator = isSoleTimesheetValidator(currentUser);
    const pendingSheets = isValidator
      ? timesheets.filter(t => t && (t.status === 'SOUMIS' || t.status === 'VERIFIE_SE')).length
      : 0;
    const isSE = currentUser?.role === 'se_specialist' || currentUser?.id === 'usr-se' || currentUser?.role === 'direction';
    const pendingReps = (monthlyReports || []).filter(r => {
      if (!r || !r.expert_id || r.expert_id === currentUser?.id || r.status !== 'SOUMIS') return false;
      const canApprove = canUserApproveTimesheet(currentUser?.id || '', r.expert_id, currentUser?.role || '', users || []);
      return isSE || canApprove;
    }).length;
    return pendingSheets + pendingReps;
  }, [timesheets, monthlyReports, currentUser, users]);

  const myTimesheetCorrectionsCount = useMemo(() => {
    if (!currentUser || !Array.isArray(timesheets)) return 0;
    return timesheets.filter(
      t => t && t.expert_id === currentUser.id && t.status === 'REJETE'
    ).length;
  }, [timesheets, currentUser]);

  // Filter modules based on user's authorized modules
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (!currentUser) return false;
    // Direction & Conseil d'Administration always see all modules
    if (currentUser.role === 'direction' || currentUser.role === 'conseil_admin') return true;

    // Messagerie (Chat) accessible à tout le personnel interne
    if (item.id === 'chat' && currentUser.role !== 'partenaire') return true;

    // If allowed_modules is customized for this user, respect it strictly
    if (currentUser.allowed_modules && Array.isArray(currentUser.allowed_modules)) {
      return currentUser.allowed_modules.includes(item.id);
    }

    // Default fallback: all modules except administration
    return item.id !== 'administration';
  });

  const renderNavList = () => (
    <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
      <div className="px-3 pb-2 text-[10px] uppercase font-bold text-slate-400 tracking-wider flex justify-between items-center">
        <span>Modules Autorisés</span>
        <span className="font-mono text-[9px] text-slate-500">
          {visibleItems.length}/{NAV_ITEMS.length}
        </span>
      </div>
      {visibleItems.map((item) => {
        const isActive = pathname === item.href;
        return (
          <div key={item.href} className="space-y-0.5">
            <Link
              href={item.href}
              onClick={() => setMobileSidebarOpen(false)}
              className={`flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-medium transition-all ${
                isActive
                  ? 'bg-teal-700 text-white shadow-xs font-semibold'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <div className="flex items-center truncate">
                <span className="truncate">{item.label}</span>
              </div>
              {item.id === 'timesheets' && pendingTimesheetsCount > 0 ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500 text-slate-950 animate-pulse shrink-0 ml-1.5 shadow-xs flex items-center space-x-1" title={`${pendingTimesheetsCount} instance(s) en attente de votre validation`}>
                  <span>{pendingTimesheetsCount} à valider</span>
                </span>
              ) : item.id === 'timesheets' && myTimesheetCorrectionsCount > 0 ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-500 text-white animate-pulse shrink-0 ml-1.5 shadow-xs flex items-center space-x-1" title={`${myTimesheetCorrectionsCount} feuille(s) de temps renvoyée(s) à corriger`}>
                  <span>{myTimesheetCorrectionsCount} à corriger</span>
                </span>
              ) : item.id === 'chat' && unreadChatCount > 0 ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-500 text-white animate-pulse shrink-0 ml-1.5 shadow-xs flex items-center space-x-1" title={`${unreadChatCount} message(s) non lu(s)`}>
                  <span>{unreadChatCount}</span>
                </span>
              ) : item.badge ? (
                <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono shrink-0 ml-1.5 ${
                  isActive ? 'bg-teal-800 text-teal-100' : 'bg-slate-800 text-slate-400'
                }`}>
                  {item.badge}
                </span>
              ) : null}
            </Link>

            {/* Sous-menu pour Planning Hebdo & Rapport de Suivi Work Plan */}
            {item.id === 'planning_hebdo' && isActive && (
              <div className="pl-4 pr-1 py-1 space-y-0.5">
                <Link
                  href="/planning-hebdo"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    if (typeof window !== 'undefined') {
                      window.history.replaceState({}, '', '/planning-hebdo');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }
                  }}
                  className="block px-2.5 py-1 text-[11px] rounded text-teal-200 hover:text-white hover:bg-slate-800/80 transition font-medium"
                >
                  &bull; Planning & Saisie
                </Link>
                <Link
                  href="/planning-hebdo?tab=suivi"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    if (typeof window !== 'undefined') {
                      window.history.replaceState({}, '', '/planning-hebdo?tab=suivi');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }
                  }}
                  className="block px-2.5 py-1 text-[11px] rounded text-teal-200 hover:text-white hover:bg-slate-800/80 transition font-medium"
                >
                  &bull; Suivi Sous-Activités / WP
                </Link>
              </div>
            )}

            {/* Sous-menu pour Timesheet & Rapport */}
            {item.id === 'timesheets' && isActive && (
              <div className="pl-4 pr-1 py-1 space-y-0.5">
                <Link
                  href="/timesheets"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    if (typeof window !== 'undefined') {
                      window.history.replaceState({}, '', '/timesheets');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }
                  }}
                  className="block px-2.5 py-1 text-[11px] rounded text-teal-200 hover:text-white hover:bg-slate-800/80 transition font-medium"
                >
                  &bull; Timesheet Mensuel
                </Link>
                <Link
                  href="/timesheets?tab=rapports"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    if (typeof window !== 'undefined') {
                      window.history.replaceState({}, '', '/timesheets?tab=rapports');
                      window.dispatchEvent(new PopStateEvent('popstate'));
                    }
                  }}
                  className="block px-2.5 py-1 text-[11px] rounded text-teal-200 hover:text-white hover:bg-slate-800/80 transition font-medium"
                >
                  &bull; Rapport d&apos;activité mensuel
                </Link>
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );

  const renderFooter = () => (
    <div className="px-4 py-3 border-t border-slate-800 bg-slate-950/50 text-[11px] text-slate-400">
      <div className="flex justify-between items-center text-[10px] text-slate-400">
        <span className="font-medium text-slate-400">Année Fiscale</span>
        <span className="text-teal-400 font-semibold">2026 - 2027</span>
      </div>
    </div>
  );

  return (
    <>
      {/* 1. DESKTOP SIDEBAR (Visible on lg and larger) */}
      <aside className="hidden lg:flex w-64 bg-slate-900 text-slate-200 h-screen flex-col border-r border-slate-800 shrink-0 font-sans sticky top-0">
        {/* Brand Header */}
        <div className="p-4 border-b border-slate-800">
          <Link href="/" className="flex items-center space-x-2.5 group">
            <div className="relative h-9 w-auto max-w-[110px] flex items-center shrink-0">
              <Image
                src="/images/logo-saninova-white.png"
                alt="SaniNova"
                width={110}
                height={36}
                className="h-8 w-auto object-contain"
                priority
              />
            </div>
            <div className="truncate border-l border-slate-800 pl-2">
              <h1 className="font-bold text-[11px] tracking-wider text-white uppercase group-hover:text-teal-300 transition truncate">
                HUB OPÉRATIONNEL
              </h1>
              <p className="text-[10px] text-teal-400 font-medium truncate">AFGHS-PSI Bénin</p>
            </div>
          </Link>
        </div>

        {/* Nav List */}
        {renderNavList()}

        {/* Footer Info & Auto-Sync status */}
        {renderFooter()}
      </aside>

      {/* 2. MOBILE OFF-CANVAS DRAWER (Slide-over on mobile & tablet < lg) */}
      <div
        className={`fixed inset-0 z-50 lg:hidden transition-all duration-300 ${
          mobileSidebarOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Dark Backdrop */}
        <div
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity duration-300"
          onClick={() => setMobileSidebarOpen(false)}
        />

        {/* Slide-in Navigation Sheet */}
        <aside
          className={`fixed inset-y-0 left-0 h-full w-72 max-w-[85vw] bg-slate-900 text-slate-200 flex flex-col shadow-2xl border-r border-slate-800 transition-transform duration-300 ease-in-out ${
            mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Mobile Header with Close button */}
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <Link 
              href="/" 
              onClick={() => setMobileSidebarOpen(false)}
              className="flex items-center space-x-2.5 group"
            >
              <div className="relative h-8 w-auto max-w-[100px] flex items-center shrink-0">
                <Image
                  src="/images/logo-saninova-white.png"
                  alt="SaniNova"
                  width={100}
                  height={32}
                  className="h-7 w-auto object-contain"
                />
              </div>
              <div className="border-l border-slate-800 pl-2">
                <h2 className="font-bold text-[11px] tracking-wider text-white uppercase">HUB OPÉRATIONNEL</h2>
                <p className="text-[10px] text-teal-400 font-medium">AFGHS-PSI Bénin</p>
              </div>
            </Link>

            <button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition"
              aria-label="Fermer le menu"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* User summary card on mobile */}
          {currentUser && (
            <div className="mx-3 mt-3 p-2.5 rounded-lg bg-slate-800/70 border border-slate-700/70 flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded bg-teal-700 text-white font-bold flex items-center justify-center text-xs shrink-0">
                {currentUser.full_name ? currentUser.full_name.charAt(0).toUpperCase() : 'U'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-white truncate flex items-center gap-1.5">
                  <span className="truncate">{currentUser.full_name}</span>
                  <span className="font-mono text-[9px] text-teal-300 bg-teal-950/80 px-1 rounded border border-teal-800 shrink-0">
                    @{currentUser.username}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                  {currentUser.title ? currentUser.title.split('—')[0].trim() : currentUser.role}
                </div>
              </div>
            </div>
          )}

          {/* Nav List */}
          {renderNavList()}

          {/* Footer Info */}
          {renderFooter()}
        </aside>
      </div>
    </>
  );
}
