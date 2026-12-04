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

  const totalAttachments = (periodicReports || []).reduce(
    (sum, r) => sum + 1 + (r?.attachments?.length || 0),
    0
  );

  return (
    <ModuleGuard moduleId="rapports">
      <div className="space-y-6 font-sans pb-10">
        {/* En-tête exécutif premium */}
        <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-teal-900 rounded-2xl p-6 text-white shadow-md relative overflow-hidden">
          <div className="absolute right-0 top-0 w-72 h-full bg-white/[0.03] -skew-x-12 pointer-events-none" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-teal-400/20 text-teal-200 border border-teal-400/30">
                  Rapports &amp; Exports
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-white/10 text-teal-100 border border-white/15">
                  FY2026-2027
                </span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight">
                Centre de Reporting &amp; Indicateurs
              </h1>
              <p className="text-xs sm:text-sm text-teal-100/75 max-w-2xl leading-relaxed">
                Archivage structuré des rapports périodiques avec pièces justificatives et tableau de bord analytique en temps réel.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-4 px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-xs border border-white/15">
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-teal-200/80 font-semibold">Rapports</span>
                  <span className="text-lg font-extrabold leading-tight">{(periodicReports || []).length}</span>
                </div>
                <div className="w-px h-7 bg-white/15" />
                <div>
                  <span className="block text-[10px] uppercase tracking-wider text-teal-200/80 font-semibold">Pièces</span>
                  <span className="text-lg font-extrabold leading-tight">{totalAttachments}</span>
                </div>
              </div>

              {isReadOnly && (
                <span className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-white/10 text-teal-100 border border-white/20">
                  {currentUser?.role === 'conseil_admin'
                    ? "👁️ Conseil d'Administration"
                    : '👁️ Consultation Seule'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Navigation épurée entre les 2 sous-modules */}
        <div className="bg-white p-1.5 rounded-2xl border border-slate-200/90 shadow-2xs grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubModule('PERIODIQUES')}
            className={`px-4 py-3 rounded-xl text-xs font-bold transition flex items-center justify-between cursor-pointer ${
              activeSubModule === 'PERIODIQUES'
                ? 'bg-teal-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center space-x-2.5">
              <FolderKanban className={`w-4 h-4 ${activeSubModule === 'PERIODIQUES' ? 'text-teal-300' : 'text-slate-400'}`} />
              <span>Rapports Périodiques (Mensuel, Trimestriel, Semestriel &amp; Annuel)</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold shrink-0 ml-2 ${
                activeSubModule === 'PERIODIQUES'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {(periodicReports || []).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubModule('INDICATEURS')}
            className={`px-4 py-3 rounded-xl text-xs font-bold transition flex items-center justify-between cursor-pointer ${
              activeSubModule === 'INDICATEURS'
                ? 'bg-teal-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span className="flex items-center space-x-2.5">
              <BarChart3 className={`w-4 h-4 ${activeSubModule === 'INDICATEURS' ? 'text-teal-300' : 'text-slate-400'}`} />
              <span>Rapport des Indicateurs &amp; Exports Consolidés</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold shrink-0 ml-2 ${
                activeSubModule === 'INDICATEURS'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              Temps réel
            </span>
          </button>
        </div>

        {/* Contenu du sous-module actif */}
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
