'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  X,
  Bell,
  Activity,
  MessageSquare,
  Send,
  Copy,
  Check,
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  Info,
  ExternalLink,
  RotateCcw,
  CalendarClock,
  Bot,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '@/context/AppContext';
import {
  buildAIAssistantSnapshot,
  answerAIAssistantQuestion,
  AlertCategory,
  AIAssistantAlert,
  AIChatResponse,
} from '@/lib/ai-assistant-engine';

const DISMISSED_STORAGE_KEY = 'saniplaner_ai_dismissed_v1';

type DrawerTab = 'alerts' | 'briefing' | 'chat';
type CategoryFilter = 'ALL' | AlertCategory;

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  bullets?: string[];
  links?: AIChatResponse['links'];
  copyText?: string;
  timestamp: string;
}

const CATEGORY_LABELS: Record<CategoryFilter, string> = {
  ALL: 'Tout',
  INSTANCES: 'Instances',
  PLANNING: 'Plannings & Temps',
  RETARDS: 'Retards',
  MISSIONS: 'Missions',
  B09_B13: 'B09 / B13',
  LOE_BUDGET: 'LOE & Budget',
  RISQUES: 'Risques',
};

function todayYmdLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function SaniAIAssistant() {
  const router = useRouter();
  const {
    currentUser,
    users,
    activities,
    weeklyActivities,
    weeklySubmissions,
    timesheets,
    monthlyReports,
    projectRisks,
    b09Metrics,
    b13Items,
    expenditures,
    missions,
    trainings,
    meetings,
    deliverables,
    lastSyncTime,
    syncNow,
    isAuthenticated,
  } = useApp();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<DrawerTab>('alerts');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('ALL');
  const [showDismissed, setShowDismissed] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const contextData = useMemo(
    () => ({
      currentUser,
      users,
      activities,
      weeklyActivities,
      weeklySubmissions,
      timesheets,
      monthlyReports,
      projectRisks,
      b09Metrics,
      b13Items,
      expenditures,
      missions,
      trainings,
      meetings,
      deliverables,
    }),
    [
      currentUser,
      users,
      activities,
      weeklyActivities,
      weeklySubmissions,
      timesheets,
      monthlyReports,
      projectRisks,
      b09Metrics,
      b13Items,
      expenditures,
      missions,
      trainings,
      meetings,
      deliverables,
    ]
  );

  const snapshot = useMemo(() => buildAIAssistantSnapshot(contextData), [contextData]);

  // Charger les alertes marquées lues pour l'utilisateur et la journée en cours
  useEffect(() => {
    if (typeof window === 'undefined' || !currentUser?.id) return;
    try {
      const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
      if (!raw) {
        setDismissedIds([]);
        return;
      }
      const parsed = JSON.parse(raw);
      const userEntry = parsed?.[currentUser.id];
      if (userEntry && userEntry.date === todayYmdLocal() && Array.isArray(userEntry.ids)) {
        setDismissedIds(userEntry.ids);
      } else {
        setDismissedIds([]);
      }
    } catch {
      setDismissedIds([]);
    }
  }, [currentUser?.id]);

  const persistDismissed = (nextIds: string[]) => {
    setDismissedIds(nextIds);
    if (typeof window === 'undefined' || !currentUser?.id) return;
    try {
      const raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      parsed[currentUser.id] = {
        date: todayYmdLocal(),
        ids: nextIds,
      };
      localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(parsed));
    } catch {
      // ignore quota errors
    }
  };

  const activeAlerts = useMemo(
    () => snapshot.alerts.filter(a => !dismissedIds.includes(a.id)),
    [snapshot.alerts, dismissedIds]
  );

  const activeCriticalCount = useMemo(
    () => activeAlerts.filter(a => a.severity === 'CRITIQUE').length,
    [activeAlerts]
  );

  // Synchroniser le badge de l'en-tête via CustomEvent
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('sani-ai:badge', {
        detail: {
          total: activeAlerts.length,
          critical: activeCriticalCount,
        },
      })
    );
  }, [activeAlerts.length, activeCriticalCount]);

  // Écouter les raccourcis clavier (Alt+A / Escape) et les événements du Header
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleToggle = () => setIsOpen(prev => !prev);
    const handleOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tab?: DrawerTab }>)?.detail;
      if (detail?.tab) setActiveTab(detail.tab);
      setIsOpen(true);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setIsOpen(prev => !prev);
      } else if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener('sani-ai:toggle', handleToggle);
    window.addEventListener('sani-ai:open', handleOpen);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('sani-ai:toggle', handleToggle);
      window.removeEventListener('sani-ai:open', handleOpen);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Initialiser le message de bienvenue du chat lors du changement d'utilisateur
  useEffect(() => {
    setChatMessages([
      {
        id: 'welcome-msg',
        sender: 'assistant',
        text: `${snapshot.summary.greeting}. Je surveille en temps réel les instances de validation, plannings hebdomadaires, retards, missions, B09/B13 et quotas LOE (${snapshot.counts.total} point(s) détecté(s), Score Santé ${snapshot.health.score}/100).`,
        bullets: snapshot.summary.topPriorities.slice(0, 3),
        timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  useEffect(() => {
    if (activeTab === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, activeTab]);

  if (!isAuthenticated) return null;

  const displayedAlerts = (showDismissed ? snapshot.alerts : activeAlerts).filter(
    a => categoryFilter === 'ALL' || a.category === categoryFilter
  );

  const handleCopyText = async (text: string, id: string) => {
    if (!text || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2200);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleNavigate = (href: string) => {
    setIsOpen(false);
    router.push(href);
  };

  const handleDismissAlert = (id: string) => {
    if (!dismissedIds.includes(id)) {
      persistDismissed([...dismissedIds, id]);
    }
  };

  const handleRestoreAllAlerts = () => {
    persistDismissed([]);
  };

  const handleManualSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await syncNow();
    } catch {
      // ignore offline sync error
    } finally {
      setIsSyncing(false);
    }
  };

  const sendQuestion = (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    const nowTime = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: nowTime,
    };
    const reply = answerAIAssistantQuestion(trimmed, contextData, snapshot);
    const botMsg: ChatMessage = {
      id: `a-${Date.now() + 1}`,
      sender: 'assistant',
      text: reply.answer,
      bullets: reply.bullets,
      links: reply.links,
      copyText: reply.copyText,
      timestamp: nowTime,
    };
    setChatMessages(prev => [...prev, userMsg, botMsg]);
    setChatInput('');
  };

  const quickQuestions = snapshot.summary.isPartner
    ? [
        'Quel est le taux B09 actuel (< 70%) ?',
        'Résumé de la santé opérationnelle',
        'État du suivi B13 & livrables',
        'Réunions et formations à venir',
      ]
    : [
        'Qui n’a pas soumis son planning cette semaine ?',
        'Quelles instances attendent validation ?',
        'Quels sont les retards et missions sans rapport ?',
        'Rédige une relance WhatsApp pour l’équipe',
        'Mon compteur LOE et budget exécuté',
        'Zones B09 sous 70% et prochains RDV',
      ];

  const renderSeverityBadge = (severity: AIAssistantAlert['severity']) => {
    if (severity === 'CRITIQUE') {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200">
          <AlertOctagon className="w-3 h-3" />
          <span>CRITIQUE</span>
        </span>
      );
    }
    if (severity === 'ATTENTION') {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200">
          <AlertTriangle className="w-3 h-3" />
          <span>ATTENTION</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-100 text-sky-800 border border-sky-200">
        <Info className="w-3 h-3" />
        <span>INFO</span>
      </span>
    );
  };

  const healthBadgeColor =
    snapshot.health.grade === 'EXCELLENT'
      ? 'bg-emerald-500/20 text-emerald-100 border-emerald-400/40'
      : snapshot.health.grade === 'BON'
      ? 'bg-teal-500/20 text-teal-100 border-teal-400/40'
      : snapshot.health.grade === 'VIGILANCE'
      ? 'bg-amber-500/25 text-amber-100 border-amber-300/40'
      : 'bg-rose-500/30 text-rose-100 border-rose-300/40';

  return (
    <>
      {/* 1. BOUTON FLOTTANT D'ACCÈS RAPIDE (Bas droite) */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="fixed bottom-5 right-5 z-40 group flex items-center space-x-2.5 pl-3.5 pr-4 py-2.5 rounded-full bg-gradient-to-r from-teal-900 via-teal-800 to-emerald-700 hover:from-teal-950 hover:to-emerald-800 text-white shadow-xl border border-teal-400/30 transition-all duration-200 hover:scale-[1.03] cursor-pointer"
        title="Ouvrir SaniBot Assistant IA (Alt+A)"
      >
        <span className="relative flex items-center justify-center w-7 h-7 rounded-full bg-white/15">
          <Sparkles className="w-4 h-4 text-emerald-200" />
          {activeCriticalCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-teal-900 animate-ping" />
          )}
        </span>
        <div className="text-left leading-tight">
          <div className="text-xs font-extrabold tracking-wide flex items-center space-x-1.5">
            <span>Assistant IA</span>
            {activeAlerts.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  activeCriticalCount > 0
                    ? 'bg-rose-500 text-white'
                    : 'bg-amber-400 text-slate-950'
                }`}
              >
                {activeAlerts.length}
              </span>
            )}
          </div>
          <div className="text-[9.5px] text-teal-100/90 font-medium hidden sm:block">
            Santé {snapshot.health.score}/100 &bull; Alt+A
          </div>
        </div>
      </button>

      {/* 2. DRAWER LATÉRAL DE L'ASSISTANT IA */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end font-sans">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] transition-opacity"
            onClick={() => setIsOpen(false)}
          />

          {/* Panel */}
          <aside className="relative w-full sm:w-[470px] max-w-[100vw] h-full bg-slate-50 shadow-2xl border-l border-slate-200 flex flex-col z-10">
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-900 via-teal-950 to-teal-900 text-white px-4 py-3.5 shrink-0 border-b border-teal-800/60">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                    <Bot className="w-5 h-5 text-emerald-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center space-x-2">
                      <h2 className="text-sm font-extrabold tracking-wide truncate">
                        SaniBot &bull; Assistant IA
                      </h2>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${healthBadgeColor}`}>
                        Santé {snapshot.health.score}/100
                      </span>
                    </div>
                    <p className="text-[11px] text-teal-200/90 truncate">
                      {snapshot.summary.currentWeekLabel} &bull; Sync {lastSyncTime || 'Temps réel'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center space-x-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleManualSync}
                    disabled={isSyncing}
                    className="p-1.5 rounded-lg text-emerald-200 hover:text-white hover:bg-white/10 transition cursor-pointer disabled:opacity-50"
                    title="Actualiser les données en direct (Supabase)"
                    aria-label="Actualiser les données en direct"
                  >
                    <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsOpen(false)}
                    className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
                    aria-label="Fermer l'assistant IA"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="mt-3 grid grid-cols-3 gap-1.5 bg-slate-950/50 p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveTab('alerts')}
                  className={`flex items-center justify-center space-x-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeTab === 'alerts'
                      ? 'bg-white text-teal-950 shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Rappels</span>
                  {activeAlerts.length > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                        activeTab === 'alerts'
                          ? 'bg-rose-600 text-white'
                          : 'bg-rose-500/90 text-white'
                      }`}
                    >
                      {activeAlerts.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('briefing')}
                  className={`flex items-center justify-center space-x-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeTab === 'briefing'
                      ? 'bg-white text-teal-950 shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Briefing</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className={`flex items-center justify-center space-x-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeTab === 'chat'
                      ? 'bg-white text-teal-950 shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Chat IA</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
              {/* TAB 1 : ALERTES & RAPPELS PROACTIFS */}
              {activeTab === 'alerts' && (
                <>
                  {/* Category filters */}
                  <div className="flex flex-wrap items-center gap-1.5 pb-1">
                    {(Object.keys(CATEGORY_LABELS) as CategoryFilter[]).map(cat => {
                      const countInCat =
                        cat === 'ALL'
                          ? (showDismissed ? snapshot.alerts : activeAlerts).length
                          : (showDismissed ? snapshot.alerts : activeAlerts).filter(
                              a => a.category === cat
                            ).length;
                      if (cat !== 'ALL' && countInCat === 0) return null;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategoryFilter(cat)}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                            categoryFilter === cat
                              ? 'bg-teal-800 text-white border-teal-800'
                              : 'bg-white text-slate-700 border-slate-300 hover:border-teal-600'
                          }`}
                        >
                          {CATEGORY_LABELS[cat]} ({countInCat})
                        </button>
                      );
                    })}
                  </div>

                  {/* Dismissed bar */}
                  {dismissedIds.length > 0 && (
                    <div className="flex items-center justify-between bg-slate-100 border border-slate-200 rounded-lg px-3 py-1.5 text-[11px] text-slate-600">
                      <span>{dismissedIds.length} rappel(s) masqué(s) aujourd&apos;hui</span>
                      <div className="flex items-center space-x-2">
                        <button
                          type="button"
                          onClick={() => setShowDismissed(prev => !prev)}
                          className="font-bold text-teal-800 hover:underline cursor-pointer"
                        >
                          {showDismissed ? 'Masquer lus' : 'Tout afficher'}
                        </button>
                        <button
                          type="button"
                          onClick={handleRestoreAllAlerts}
                          className="inline-flex items-center space-x-1 font-bold text-slate-700 hover:text-slate-950 cursor-pointer"
                          title="Réafficher tous les rappels"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Réinitialiser</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {displayedAlerts.length === 0 ? (
                    <div className="bg-white rounded-xl border border-emerald-200 p-6 text-center space-y-2 shadow-2xs">
                      <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
                      <h3 className="text-sm font-bold text-slate-900">
                        Tout est à jour dans cette vue !
                      </h3>
                      <p className="text-xs text-slate-600">
                        Aucun rappel critique en attente. Consultez l&apos;onglet <strong>Briefing</strong> ou posez une question dans le <strong>Chat IA</strong>.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {displayedAlerts.map(alert => {
                        const isDismissed = dismissedIds.includes(alert.id);
                        return (
                          <div
                            key={alert.id}
                            className={`bg-white rounded-xl border p-3.5 shadow-2xs transition ${
                              alert.severity === 'CRITIQUE'
                                ? 'border-rose-200 ring-1 ring-rose-100'
                                : alert.severity === 'ATTENTION'
                                ? 'border-amber-200'
                                : 'border-slate-200'
                            } ${isDismissed ? 'opacity-65' : ''}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {renderSeverityBadge(alert.severity)}
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                  {CATEGORY_LABELS[alert.category]}
                                </span>
                              </div>

                              {!isDismissed && (
                                <button
                                  type="button"
                                  onClick={() => handleDismissAlert(alert.id)}
                                  className="text-[10px] font-semibold text-slate-400 hover:text-slate-700 px-1.5 py-0.5 rounded hover:bg-slate-100 transition cursor-pointer"
                                  title="Marquer comme lu pour aujourd'hui"
                                >
                                  Marquer lu
                                </button>
                              )}
                            </div>

                            <h4 className="text-xs sm:text-[13px] font-extrabold text-slate-900 mt-1.5">
                              {alert.title}
                            </h4>
                            <p className="text-[11.5px] text-slate-600 mt-0.5 leading-relaxed">
                              {alert.summary}
                            </p>

                            {alert.detailLines.length > 0 && (
                              <ul className="mt-2 space-y-1 bg-slate-50 rounded-lg p-2 border border-slate-200/80 text-[11px] text-slate-700">
                                {alert.detailLines.map((line, idx) => (
                                  <li key={idx} className="flex items-start space-x-1.5">
                                    <span className="text-teal-700 font-bold mt-0.2">&bull;</span>
                                    <span className="leading-snug">{line}</span>
                                  </li>
                                ))}
                              </ul>
                            )}

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => handleNavigate(alert.href)}
                                className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-[11px] font-bold shadow-2xs transition cursor-pointer"
                              >
                                <span>{alert.actionLabel}</span>
                                <ExternalLink className="w-3 h-3" />
                              </button>

                              {alert.reminderTemplate && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(alert.reminderTemplate!, alert.id)}
                                  className="inline-flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-[11px] font-bold transition cursor-pointer"
                                  title="Copier un message prêt pour WhatsApp ou Email"
                                >
                                  {copiedId === alert.id ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                                      <span>Relance copiée !</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      <span>Copier relance</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* TAB 2 : BRIEFING EXÉCUTIF & SCORE DE SANTÉ */}
              {activeTab === 'briefing' && (
                <div className="space-y-3">
                  {/* Sources live vérifiées */}
                  <div className="bg-emerald-50/70 rounded-xl border border-emerald-200 px-3 py-2 text-[10.5px] text-emerald-950">
                    <div className="font-extrabold uppercase tracking-wider text-emerald-800 mb-1 flex items-center justify-between">
                      <span>Sources live vérifiées</span>
                      <span className="font-mono font-semibold text-[10px] text-emerald-700">
                        Sync {lastSyncTime || 'Temps réel'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 font-semibold">
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200">
                        B09 ({snapshot.dataStats.b09PeriodLabel}) : {snapshot.dataStats.b09GlobalRate}%
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200">
                        {snapshot.dataStats.activitiesCount} activités WP
                      </span>
                      {!snapshot.summary.isPartner && (
                        <>
                          <span className="px-2 py-0.5 rounded bg-white border border-emerald-200">
                            Plannings : {snapshot.dataStats.weeklySubmittedCount}/{snapshot.dataStats.operationalStaffCount}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white border border-emerald-200">
                            {snapshot.dataStats.missionsCount} missions
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white border border-emerald-200">
                            {snapshot.dataStats.timesheetsCount} timesheets
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Health Gauge Card */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                          Radar Santé Opérationnelle
                        </span>
                        <h3 className="text-sm font-extrabold text-slate-900 mt-0.5">
                          Indice global de performance projet
                        </h3>
                      </div>
                      <div className="text-right">
                        <div
                          className={`text-2xl font-black font-mono ${
                            snapshot.health.score >= 85
                              ? 'text-emerald-700'
                              : snapshot.health.score >= 70
                              ? 'text-teal-700'
                              : snapshot.health.score >= 50
                              ? 'text-amber-600'
                              : 'text-rose-600'
                          }`}
                        >
                          {snapshot.health.score}
                          <span className="text-xs font-bold text-slate-400">/100</span>
                        </div>
                        <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {snapshot.health.grade}
                        </span>
                      </div>
                    </div>

                    <div className="mt-3.5 space-y-2.5">
                      {snapshot.health.pillars.map(p => (
                        <div key={p.id}>
                          <div className="flex justify-between text-[11px] font-bold text-slate-800 mb-1">
                            <span>{p.label}</span>
                            <span className="font-mono">{p.score}%</span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                p.score >= 80
                                  ? 'bg-emerald-600'
                                  : p.score >= 60
                                  ? 'bg-amber-500'
                                  : 'bg-rose-600'
                              }`}
                              style={{ width: `${Math.max(4, Math.min(100, p.score))}%` }}
                            />
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">{p.detail}</div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3.5 pt-3 border-t border-slate-100 flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyText(snapshot.summary.executiveDigestText, 'exec-digest')
                        }
                        className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold transition cursor-pointer"
                      >
                        {copiedId === 'exec-digest' ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Briefing copié !</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copier le Briefing Exécutif</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Top Priorities */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                    <div className="flex items-center space-x-1.5 text-xs font-extrabold text-slate-900 mb-2">
                      <ShieldCheck className="w-4 h-4 text-teal-700" />
                      <span>Priorités IA recommandées</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-700">
                      {snapshot.summary.topPriorities.map((pr, idx) => (
                        <li
                          key={idx}
                          className="p-2 rounded-lg bg-slate-50 border border-slate-200/70 leading-snug"
                        >
                          <span className="font-extrabold text-teal-800 mr-1">#{idx + 1}</span>
                          {pr}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Upcoming events */}
                  <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                    <div className="flex items-center space-x-1.5 text-xs font-extrabold text-slate-900 mb-2">
                      <CalendarClock className="w-4 h-4 text-teal-700" />
                      <span>Échéances &amp; Agenda à venir (7–14 j)</span>
                    </div>
                    {snapshot.summary.upcomingEvents.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Aucune réunion, formation ou mission planifiée sur les prochains jours.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {snapshot.summary.upcomingEvents.map(ev => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => handleNavigate(ev.href)}
                            className="w-full text-left p-2 rounded-lg border border-slate-200 hover:border-teal-500 hover:bg-teal-50/40 transition flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {ev.title}
                              </div>
                              <div className="text-[10.5px] text-slate-500 truncate">
                                {ev.subtitle}
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[9.5px] font-extrabold shrink-0">
                              {ev.kind}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3 : CHAT CONVERSATIONNEL IA */}
              {activeTab === 'chat' && (
                <div className="flex flex-col h-full min-h-[420px] space-y-3">
                  {/* Quick prompt chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {quickQuestions.map((qText, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => sendQuestion(qText)}
                        className="px-2.5 py-1 rounded-full bg-white hover:bg-teal-50 border border-slate-300 hover:border-teal-600 text-[11px] font-semibold text-slate-700 hover:text-teal-900 transition cursor-pointer text-left"
                      >
                        {qText}
                      </button>
                    ))}
                  </div>

                  {/* Conversation history */}
                  <div className="flex-1 space-y-2.5">
                    {chatMessages.map(msg => (
                      <div
                        key={msg.id}
                        className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs shadow-2xs ${
                            msg.sender === 'user'
                              ? 'bg-teal-800 text-white rounded-br-xs'
                              : 'bg-white border border-slate-200 text-slate-800 rounded-bl-xs'
                          }`}
                        >
                          <p className="leading-relaxed whitespace-pre-line">
                            {msg.text.replace(/\*\*/g, '')}
                          </p>

                          {msg.bullets && msg.bullets.length > 0 && (
                            <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-700">
                              {msg.bullets.map((b, i) => (
                                <li key={i} className="flex items-start space-x-1.5">
                                  <span className="text-teal-700 font-bold">&bull;</span>
                                  <span>{b}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          {msg.copyText && (
                            <div className="mt-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 whitespace-pre-line">
                              <div className="flex items-center justify-between mb-1">
                                <span className="font-extrabold text-[10px] uppercase tracking-wider text-emerald-800">
                                  Message prêt à envoyer
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(msg.copyText!, msg.id)}
                                  className="inline-flex items-center space-x-1 px-2 py-0.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  {copiedId === msg.id ? (
                                    <>
                                      <Check className="w-3 h-3" />
                                      <span>Copié</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copier</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              {msg.copyText}
                            </div>
                          )}

                          {msg.links && msg.links.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5 pt-1.5 border-t border-slate-100">
                              {msg.links.map((lnk, i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => handleNavigate(lnk.href)}
                                  className="inline-flex items-center space-x-1 px-2 py-1 rounded-md bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-200 text-[10.5px] font-bold transition cursor-pointer"
                                >
                                  <span>{lnk.label}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </button>
                              ))}
                            </div>
                          )}

                          <div
                            className={`text-[9.5px] mt-1 ${
                              msg.sender === 'user' ? 'text-teal-200 text-right' : 'text-slate-400'
                            }`}
                          >
                            {msg.timestamp}
                          </div>
                        </div>
                      </div>
                    ))}
                    <div ref={chatEndRef} />
                  </div>
                </div>
              )}
            </div>

            {/* Footer / Input in Chat tab */}
            {activeTab === 'chat' ? (
              <form
                onSubmit={e => {
                  e.preventDefault();
                  sendQuestion(chatInput);
                }}
                className="p-3 bg-white border-t border-slate-200 shrink-0 flex items-center space-x-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  placeholder="Posez une question (retards, plannings, B09, LOE...)"
                  className="flex-1 text-xs px-3 py-2 rounded-xl border border-slate-300 focus:border-teal-700 outline-none bg-slate-50 focus:bg-white transition"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="p-2 rounded-xl bg-teal-800 hover:bg-teal-900 disabled:opacity-40 text-white transition cursor-pointer"
                  aria-label="Envoyer la question"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <div className="px-4 py-2.5 bg-white border-t border-slate-200 shrink-0 flex items-center justify-between text-[10.5px] text-slate-500">
                <span>Analyse locale sécurisée sur vos données temps réel</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className="font-bold text-teal-800 hover:underline cursor-pointer"
                >
                  Poser une question &rarr;
                </button>
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
