'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { isReadOnlyRole } from '@/types';
import ModuleGuard from '@/components/ModuleGuard';
import PeriodicReportsSection from '@/components/rapports/PeriodicReportsSection';
import IndicatorsReportSection from '@/components/rapports/IndicatorsReportSection';
import { FolderKanban, BarChart3 } from 'lucide-react';

function ReportsPageInner() {
  const { periodicReports, currentUser } = useApp();
  const isReadOnly = isReadOnlyRole(currentUser);
  const searchParams = useSearchParams();

  const [activeSubModule, setActiveSubModule] = useState<'PERIODIQUES' | 'INDICATEURS'>('PERIODIQUES');

  useEffect(() => {
    const tab = (searchParams.get('tab') || '').toLowerCase();
    if (tab === 'indicateurs' || tab === 'indicators') {
      setActiveSubModule('INDICATEURS');
    } else if (tab === 'periodiques' || tab === 'rapports') {
      setActiveSubModule('PERIODIQUES');
    }
  }, [searchParams]);

  return (
    <ModuleGuard moduleId="rapports">
      <div className="space-y-5 font-sans">
        {/* Top Institutional Banner */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200 uppercase tracking-wide">
                Rapports &amp; Exports
              </span>
              <span className="text-xs text-slate-500 font-medium">
                Centre de Reporting Officiel &amp; Suivi des Indicateurs
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                FY2026-2027
              </span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 mt-1.5 uppercase tracking-tight">
              Rapports Périodiques &amp; Rapport des Indicateurs
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Dépôt structuré des rapports mensuels, trimestriels, semestriels et annuels avec pièces justificatives, et suivi analytique en temps réel de tous les indicateurs du projet.
            </p>
          </div>

          {isReadOnly && (
            <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200 shrink-0">
              {currentUser?.role === 'conseil_admin'
                ? "👁️ Conseil d'Administration (Lecture seule)"
                : '👁️ Mode Consultation Seule (PSI / ABMS)'}
            </span>
          )}
        </div>

        {/* 2 Sub-Modules Navigation Bar */}
        <div className="bg-slate-100/90 p-1.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubModule('PERIODIQUES')}
            className={`px-4 py-3 rounded-lg text-xs font-bold transition flex items-center justify-between cursor-pointer ${
              activeSubModule === 'PERIODIQUES'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="flex items-center space-x-2">
              <FolderKanban className={`w-4 h-4 ${activeSubModule === 'PERIODIQUES' ? 'text-teal-700' : 'text-slate-500'}`} />
              <span>1. Rapports Périodiques (Mensuel, Trimestriel, Semestriel &amp; Annuel)</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 font-mono text-[10px] font-bold shrink-0 ml-2">
              {(periodicReports || []).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubModule('INDICATEURS')}
            className={`px-4 py-3 rounded-lg text-xs font-bold transition flex items-center justify-between cursor-pointer ${
              activeSubModule === 'INDICATEURS'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="flex items-center space-x-2">
              <BarChart3 className={`w-4 h-4 ${activeSubModule === 'INDICATEURS' ? 'text-indigo-700' : 'text-slate-500'}`} />
              <span>2. Rapport des Indicateurs &amp; Exports Consolidés</span>
            </span>
            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono text-[10px] font-bold shrink-0 ml-2">
              Temps réel
            </span>
          </button>
        </div>

        {/* Active Sub-Module Content */}
        {activeSubModule === 'PERIODIQUES' ? (
          <PeriodicReportsSection />
        ) : (
          <IndicatorsReportSection />
        )}
      </div>
    </ModuleGuard>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500 font-sans">Chargement du module Rapports &amp; Exports...</div>}>
      <ReportsPageInner />
    </Suspense>
  );
}
