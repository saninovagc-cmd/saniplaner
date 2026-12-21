'use client';

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { ALL_MODULES } from '@/types';
import Sidebar from '@/components/Sidebar';
import Header from '@/components/Header';
import NewYearBanner from '@/components/NewYearBanner';
import FirstLoginModal from '@/components/FirstLoginModal';
import SaniAIAssistant from '@/components/SaniAIAssistant';
import TeamChatWidget from '@/components/chat/TeamChatWidget';

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isAuthLoading, currentUser } = useApp();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isLoginPage = pathname === '/login';

  useEffect(() => {
    if (mounted && !isAuthLoading) {
      if (!isAuthenticated && !isLoginPage) {
        try {
          router.replace('/login');
        } catch {
          window.location.replace('/login');
        }
      } else if (isAuthenticated && isLoginPage) {
        const canAccessDashboard = currentUser?.role === 'direction' || 
          currentUser?.role === 'conseil_admin' ||
          (currentUser?.allowed_modules && currentUser.allowed_modules.includes('dashboard'));
        
        let targetPath = '/';
        if (!canAccessDashboard && currentUser?.allowed_modules && currentUser.allowed_modules.length > 0) {
          const firstAllowedId = currentUser.allowed_modules[0];
          const moduleInfo = ALL_MODULES.find(m => m.id === firstAllowedId);
          targetPath = moduleInfo ? moduleInfo.href : '/work-plan';
        }
        try {
          router.replace(targetPath);
        } catch {
          window.location.replace(targetPath);
        }
      }
    }
  }, [mounted, isAuthenticated, isAuthLoading, isLoginPage, currentUser, router]);

  // Loading state while checking localStorage session or before client mount (prevents SSR hydration mismatch)
  if (!mounted || isAuthLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4 font-sans text-center p-4">
        <div className="w-10 h-10 border-3 border-teal-500 border-t-transparent rounded-full animate-spin"></div>
        <div className="text-center">
          <p className="text-sm font-bold text-white uppercase tracking-wider">SANINOVA HUB</p>
          <p className="text-xs text-slate-400 mt-1">Chargement de la plateforme...</p>
        </div>
      </div>
    );
  }

  // Login page is rendered full-screen without Sidebar and Header
  if (isLoginPage) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-950">
        <NewYearBanner />
        <main className="flex-1 bg-slate-950">{children}</main>
      </div>
    );
  }

  // Not authenticated: show brief transition while redirecting with direct manual fallback button
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4 font-sans text-center p-4">
        <div className="w-10 h-10 border-3 border-teal-500 border-t-transparent rounded-full animate-spin"></div>
        <div className="space-y-1">
          <p className="text-sm font-bold text-white uppercase tracking-wider">SANINOVA HUB</p>
          <p className="text-xs text-slate-400">Redirection vers la page de connexion...</p>
        </div>
        <a
          href="/login"
          className="mt-3 px-5 py-2.5 bg-teal-800 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-lg transition inline-flex items-center space-x-2"
        >
          <span>Accéder à la connexion</span>
          <span>&rarr;</span>
        </a>
      </div>
    );
  }

  // Authenticated application layout
  return (
    <div className="flex h-screen supports-[height:100dvh]:h-[100dvh] overflow-hidden">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <NewYearBanner />
        <Header />
        <FirstLoginModal />
        <SaniAIAssistant />
        <TeamChatWidget />
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 md:p-6 pb-8 bg-slate-50/50">
          {children}
        </main>
      </div>
    </div>
  );
}
