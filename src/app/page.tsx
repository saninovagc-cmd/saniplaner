'use client';

import React, { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { exportToExcel, exportTableToPdf } from '@/lib/export-utils';
import {
  getCurrentFiscalWeekNum,
  getFiscalWeek,
  formatFiscalWeekShort,
  matchesFiscalWeek,
  getDefaultB09ReportingPeriod,
} from '@/lib/fiscal-weeks';
import { MOCK_BUDGET_METRICS, MOCK_PAYMENT_SCHEDULE } from '@/lib/mock-data';
import { buildUnifiedDocuments, buildUnifiedGalleryAlbums } from '@/lib/unified-media';
import ModuleGuard from '@/components/ModuleGuard';
import { ALL_MODULES, isBoardMember, isOperationalStaff } from '@/types';

// Configuration des 9 zones sanitaires contractuelles du Jalon B09
const OFFICIAL_9_ZONES_CONFIG = [
  { dept: 'Atacora', zone: 'Kouandé-Péhunco-Kérou (2KP)' },
  { dept: 'Atacora', zone: 'Natitingou-Boukoumbé-Toucountouna (NBT)' },
  { dept: 'Atacora', zone: 'Tanguiéta-Matéri-Cobly (TMC)' },
  { dept: 'Mono', zone: 'Lokossa-Athiémé (LA)' },
  { dept: 'Mono', zone: 'Comé-Grand-Popo-Bopa-Houéyogbé (CBGH)' },
  { dept: 'Plateau', zone: 'Pobè-Adja-Ouèrè-Kétou (PAK)' },
  { dept: 'Plateau', zone: 'Sakété-Ifangni (SAKIF)' },
  { dept: 'Donga', zone: 'Djougou-Copargo-Ouaké (DCO)' },
  { dept: 'Donga', zone: 'Bassila' },
];

const MONTHS_CONFIG = [
  { value: '10', label: 'Octobre' },
  { value: '11', label: 'Novembre' },
  { value: '12', label: 'Décembre' },
  { value: '1', label: 'Janvier' },
  { value: '2', label: 'Février' },
  { value: '3', label: 'Mars' },
  { value: '4', label: 'Avril' },
  { value: '5', label: 'Mai' },
  { value: '6', label: 'Juin' },
  { value: '7', label: 'Juillet' },
  { value: '8', label: 'Août' },
  { value: '9', label: 'Septembre' },
];

const formatFcfa = (amount: number): string =>
  `${Math.round(amount || 0).toLocaleString('fr-FR')} FCFA`;

const formatFcfaCompact = (amount: number): string => {
  const val = Math.round(amount || 0);
  if (val >= 1_000_000) {
    return `${(val / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} M FCFA`;
  }
  return `${val.toLocaleString('fr-FR')} FCFA`;
};

const formatDateFr = (iso?: string): string => {
  if (!iso) return '—';
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]}`;
};

export default function DashboardPage() {
  const {
    activities,
    b09Metrics,
    b13Items,
    missions,
    trainings,
    deliverables,
    documents,
    periodicReports,
    monthlyReports,
    galleryItems,
    expenditures,
    users,
    weeklyActivities,
    weeklySubmissions,
    timesheets,
    meetings,
    chatMessages,
    currentUser,
    lastSyncTime,
    syncNow,
    onlineUserIds,
  } = useApp();

  const isPartnerView = currentUser?.role === 'partenaire' || currentUser?.username === 'psiabms';
  const router = useRouter();
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Redirection si l'utilisateur connecté n'a pas accès au Tableau de bord
  useEffect(() => {
    if (
      currentUser &&
      currentUser.role !== 'direction' &&
      currentUser.allowed_modules &&
      !currentUser.allowed_modules.includes('dashboard')
    ) {
      const firstAllowed = currentUser.allowed_modules[0] || 'work_plan';
      const moduleInfo = ALL_MODULES.find((m) => m.id === firstAllowed);
      const targetPath = moduleInfo ? moduleInfo.href : '/work-plan';
      router.replace(targetPath);
    }
  }, [currentUser, router]);

  const handleManualSync = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await syncNow();
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  // Date du jour (YYYY-MM-DD en heure locale)
  const todayIso = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  // ====================================================================
  // 0. ÉQUIPE OPÉRATIONNELLE & PRÉSENCE TEMPS RÉEL
  // ====================================================================
  const operationalStaff = useMemo(
    () => (users || []).filter((u) => u && isOperationalStaff(u)),
    [users]
  );
  const operationalStaffIds = useMemo(
    () => new Set(operationalStaff.map((u) => u.id)),
    [operationalStaff]
  );
  const onlineSet = useMemo(() => new Set(onlineUserIds || []), [onlineUserIds]);
  const onlineOperationalCount = useMemo(
    () => operationalStaff.filter((u) => onlineSet.has(u.id)).length,
    [operationalStaff, onlineSet]
  );

  // ====================================================================
  // 1. WORK PLAN ANNUEL (Avancement réel & ventilation par jalon)
  // ====================================================================
  const workPlanStats = useMemo(() => {
    const list = (activities || []).filter(Boolean);
    const total = list.length;
    const completed = list.filter((a) => a.status === 'TERMINEE').length;
    const inProgress = list.filter((a) => a.status === 'EN_COURS').length;
    const upcoming = list.filter((a) => a.status === 'A_VENIR').length;
    const overdueList = list.filter(
      (a) =>
        a.status !== 'TERMINEE' &&
        (a.status === 'EN_RETARD' || (Boolean(a.deadline) && a.deadline < todayIso))
    );
    const avgProgress =
      total > 0 ? Math.round(list.reduce((sum, a) => sum + (a.progress_pct || 0), 0) / total) : 0;

    const byMilestone = (['B09', 'B13', 'TRANSVERSAL'] as const).map((ms) => {
      const items = list.filter((a) => a.milestone === ms);
      const count = items.length;
      const done = items.filter((a) => a.status === 'TERMINEE').length;
      const active = items.filter((a) => a.status === 'EN_COURS').length;
      const pct =
        count > 0 ? Math.round(items.reduce((s, a) => s + (a.progress_pct || 0), 0) / count) : 0;
      return { milestone: ms, count, done, active, pct };
    });

    return { total, completed, inProgress, upcoming, overdueList, avgProgress, byMilestone };
  }, [activities, todayIso]);

  // ====================================================================
  // 2. PLANNING HEBDOMADAIRE (Semaine fiscale réelle en cours)
  // ====================================================================
  const currentWeekNumber = getCurrentFiscalWeekNum();
  const currentWeekCode = `S${String(currentWeekNumber).padStart(2, '0')}`;
  const currentWeekInfo = useMemo(() => getFiscalWeek(currentWeekNumber), [currentWeekNumber]);
  const currentWeekShort = useMemo(() => formatFiscalWeekShort(currentWeekInfo), [currentWeekInfo]);

  const weeklyStats = useMemo(() => {
    const allActs = (weeklyActivities || []).filter(Boolean);
    const currentActs = allActs.filter((w) => matchesFiscalWeek(w.week_number, currentWeekNumber));
    const currentCompleted = currentActs.filter(
      (w) => w.status === 'TERMINEE' || w.status === 'REALISE'
    ).length;
    const currentInProgress = currentActs.filter((w) => w.status === 'EN_COURS').length;
    const currentAvgProgress =
      currentActs.length > 0
        ? Math.round(
            currentActs.reduce((s, a) => s + (a.progress_pct || 0), 0) / currentActs.length
          )
        : 0;

    const currentSubmittedSubs = (weeklySubmissions || []).filter(
      (s) =>
        s &&
        s.is_submitted &&
        matchesFiscalWeek(s.week_number, currentWeekNumber) &&
        operationalStaffIds.has(s.expert_id)
    );
    const submittedExpertIds = new Set(currentSubmittedSubs.map((s) => s.expert_id));
    const submittedCount = submittedExpertIds.size;
    const pendingStaff = operationalStaff.filter((u) => !submittedExpertIds.has(u.id));
    const submissionRate =
      operationalStaff.length > 0
        ? Math.round((submittedCount / operationalStaff.length) * 100)
        : 0;

    const totalActs = allActs.length;
    const totalCompleted = allActs.filter(
      (w) => w.status === 'TERMINEE' || w.status === 'REALISE'
    ).length;

    return {
      currentActs,
      currentCompleted,
      currentInProgress,
      currentAvgProgress,
      submittedExpertIds,
      submittedCount,
      pendingStaff,
      submissionRate,
      totalActs,
      totalCompleted,
    };
  }, [weeklyActivities, weeklySubmissions, currentWeekNumber, operationalStaff, operationalStaffIds]);

  // ====================================================================
  // 3. PROMPTITUDE & COMPLÉTUDE eSIGL (Jalon B09 — 356 FOSA)
  // ====================================================================
  const defaultB09Period = useMemo(() => getDefaultB09ReportingPeriod(), []);
  const defaultB09MonthStr = String(defaultB09Period.month);
  const defaultB09YearStr = String(defaultB09Period.year);
  const defaultB09PeriodName = useMemo(() => {
    const mLabel =
      MONTHS_CONFIG.find((m) => m.value === defaultB09MonthStr)?.label ||
      `Mois ${defaultB09Period.month}`;
    return `${mLabel} ${defaultB09Period.year}`;
  }, [defaultB09MonthStr, defaultB09Period]);

  const b09ActiveStats = useMemo(() => {
    const periodMetrics = (b09Metrics || []).filter(
      (m) =>
        m &&
        m.period_month === defaultB09Period.month &&
        m.period_year === defaultB09Period.year
    );
    const expected = periodMetrics.reduce((s, m) => s + (m.expected_reports || 0), 0);
    const onTime = periodMetrics.reduce((s, m) => s + (m.submitted_on_time || 0), 0);
    const late = periodMetrics.reduce((s, m) => s + (m.submitted_late || 0), 0);
    const submitted = onTime + late;
    const hasData = submitted > 0;
    const rate = expected > 0 ? Number(((onTime / expected) * 100).toFixed(1)) : 0;
    const targetMet = hasData && rate >= 70;

    const zonesWithData = periodMetrics.filter(
      (m) => (m.submitted_on_time || 0) > 0 || (m.submitted_late || 0) > 0
    );
    const zonesMetCount = zonesWithData.filter((m) => m.target_met || m.promptitude_rate >= 70).length;
    const zonesUnderTarget = zonesWithData.filter((m) => !m.target_met && m.promptitude_rate < 70);

    const lastUpdatedAt =
      periodMetrics
        .map((m) => m.last_updated_at)
        .filter((v): v is string => Boolean(v))
        .sort()
        .pop() || '';

    return {
      periodMetrics,
      expected,
      onTime,
      late,
      submitted,
      hasData,
      rate,
      targetMet,
      zonesWithDataCount: zonesWithData.length,
      zonesMetCount,
      zonesUnderTarget,
      lastUpdatedAt,
    };
  }, [b09Metrics, defaultB09Period]);

  // Filtres interactifs de la matrice B09
  const [b09FilterMonth, setB09FilterMonth] = useState<string>(defaultB09MonthStr);
  const [b09FilterYear, setB09FilterYear] = useState<string>(defaultB09YearStr);
  const [b09FilterDept, setB09FilterDept] = useState<string>('ALL');
  const [b09FilterZone, setB09FilterZone] = useState<string>('ALL');

  const availableB09Zones = useMemo(() => {
    if (b09FilterDept === 'ALL') return OFFICIAL_9_ZONES_CONFIG;
    return OFFICIAL_9_ZONES_CONFIG.filter((z) => z.dept === b09FilterDept);
  }, [b09FilterDept]);

  const filteredB09Metrics = useMemo(() => {
    return (b09Metrics || []).filter((m) => {
      if (!m) return false;
      if (b09FilterMonth !== 'ALL' && m.period_month !== Number(b09FilterMonth)) return false;
      if (b09FilterYear !== 'ALL' && m.period_year !== Number(b09FilterYear)) return false;
      if (b09FilterDept !== 'ALL' && m.department !== b09FilterDept) return false;
      if (b09FilterZone !== 'ALL' && m.zone_name !== b09FilterZone) return false;
      return true;
    });
  }, [b09Metrics, b09FilterMonth, b09FilterYear, b09FilterDept, b09FilterZone]);

  const filteredB09Expected = filteredB09Metrics.reduce((s, m) => s + (m?.expected_reports || 0), 0);
  const filteredB09OnTime = filteredB09Metrics.reduce((s, m) => s + (m?.submitted_on_time || 0), 0);
  const filteredB09Submitted = filteredB09Metrics.reduce(
    (s, m) => s + (m?.submitted_on_time || 0) + (m?.submitted_late || 0),
    0
  );
  const filteredB09Rate =
    filteredB09Expected > 0
      ? Number(((filteredB09OnTime / filteredB09Expected) * 100).toFixed(1))
      : 0;
  const uniqueFilteredZonesCount = new Set(filteredB09Metrics.map((m) => m.zone_name)).size;
  const distinctB09PeriodsCount = Math.max(
    1,
    new Set(filteredB09Metrics.map((m) => `${m.period_year}-${m.period_month}`)).size
  );

  const b09FilterPeriodLabel = useMemo(() => {
    const monthName =
      b09FilterMonth !== 'ALL'
        ? MONTHS_CONFIG.find((m) => m.value === b09FilterMonth)?.label || `Mois ${b09FilterMonth}`
        : 'Tous les mois';
    const yearName = b09FilterYear !== 'ALL' ? b09FilterYear : 'Toutes années';
    const deptName = b09FilterDept !== 'ALL' ? `Dép. ${b09FilterDept}` : '4 Départements';
    const zoneName =
      b09FilterZone !== 'ALL' ? b09FilterZone : `${uniqueFilteredZonesCount} Zone(s)`;
    return `${monthName} ${yearName} • ${deptName} • ${zoneName}`;
  }, [b09FilterMonth, b09FilterYear, b09FilterDept, b09FilterZone, uniqueFilteredZonesCount]);

  // ====================================================================
  // 4. JALON B13 (Quantification & Unités Contractuelles Semestrielles)
  // ====================================================================
  const b13Stats = useMemo(() => {
    const all = (b13Items || []).filter(Boolean);
    const predefined = all.filter((i) => i.is_predefined_deliverable);
    const operational = all.filter((i) => !i.is_predefined_deliverable);
    const base = predefined.length > 0 ? predefined : all;
    const s1 = base.filter((i) => i.semester === 'S1_2026_2027');
    const s2 = base.filter((i) => i.semester === 'S2_2026_2027');
    const completed = base.filter((i) => i.status === 'VALIDE' || i.status === 'TRANSMIS').length;
    const inProgress = base.filter((i) => i.status === 'EN_COURS').length;
    const opCompleted = operational.filter(
      (i) => i.status === 'VALIDE' || i.status === 'TRANSMIS' || (i.progress_pct || 0) >= 100
    ).length;
    // Aligné exactement avec le module /b13 : moyenne globale de tous les items B13 (unités + opérationnel)
    const avgProgress =
      all.length > 0
        ? Math.round(all.reduce((s, i) => s + (i.progress_pct || 0), 0) / all.length)
        : 0;

    const pendingDated = base
      .filter((i) => i.status !== 'VALIDE' && i.status !== 'TRANSMIS' && Boolean(i.execution_date))
      .sort((a, b) => a.execution_date.localeCompare(b.execution_date));

    const nextItem = pendingDated.find((i) => i.execution_date >= todayIso) || pendingDated[0];
    let nextDaysDelta: number | null = null;
    if (nextItem?.execution_date) {
      const todayMs = new Date(`${todayIso}T00:00:00`).getTime();
      const targetMs = new Date(`${nextItem.execution_date}T00:00:00`).getTime();
      if (Number.isFinite(todayMs) && Number.isFinite(targetMs)) {
        nextDaysDelta = Math.round((targetMs - todayMs) / (1000 * 60 * 60 * 24));
      }
    }

    const overdueItems = pendingDated.filter((i) => i.execution_date < todayIso);

    return {
      total: base.length,
      s1Count: s1.length,
      s2Count: s2.length,
      completed,
      inProgress,
      opTotal: operational.length,
      opCompleted,
      avgProgress,
      nextItem,
      nextDaysDelta,
      overdueItems,
    };
  }, [b13Items, todayIso]);

  // ====================================================================
  // 5. BUDGET FAA & EXÉCUTION FINANCIÈRE RÉELLE
  // ====================================================================
  const budgetStats = useMemo(() => {
    const list = (expenditures || []).filter(Boolean);
    const totalSpent = list.reduce((sum, e) => sum + (e.amount_fcfa || 0), 0);
    const spentB09 = list
      .filter((e) => e.milestone === 'B09' || e.milestone === 'TRANSVERSAL')
      .reduce(
        (sum, e) => sum + (e.milestone === 'TRANSVERSAL' ? (e.amount_fcfa || 0) * 0.429 : e.amount_fcfa || 0),
        0
      );
    const spentB13 = list
      .filter((e) => e.milestone === 'B13' || e.milestone === 'TRANSVERSAL')
      .reduce(
        (sum, e) => sum + (e.milestone === 'TRANSVERSAL' ? (e.amount_fcfa || 0) * 0.571 : e.amount_fcfa || 0),
        0
      );

    const totalBudget = MOCK_BUDGET_METRICS.total_award_fcfa;
    const remaining = Math.max(0, totalBudget - totalSpent);
    const execRate = totalBudget > 0 ? Number(((totalSpent / totalBudget) * 100).toFixed(1)) : 0;
    const b09ExecRate =
      MOCK_BUDGET_METRICS.b09_total_fcfa > 0
        ? Number(((spentB09 / MOCK_BUDGET_METRICS.b09_total_fcfa) * 100).toFixed(1))
        : 0;
    const b13ExecRate =
      MOCK_BUDGET_METRICS.b13_total_fcfa > 0
        ? Number(((spentB13 / MOCK_BUDGET_METRICS.b13_total_fcfa) * 100).toFixed(1))
        : 0;
    const justifiedCount = list.filter(
      (e) => e.status === 'JUSTIFIE' || e.status === 'CLOTURE' || Boolean(e.receipt_file_name)
    ).length;

    const nextTranche =
      MOCK_PAYMENT_SCHEDULE.find(
        (p) => p.status !== 'VALIDE_PAYE' && p.submission_deadline >= todayIso
      ) || MOCK_PAYMENT_SCHEDULE[0];

    return {
      totalBudget,
      totalSpent,
      spentB09,
      spentB13,
      remaining,
      execRate,
      b09ExecRate,
      b13ExecRate,
      count: list.length,
      justifiedCount,
      nextTranche,
    };
  }, [expenditures, todayIso]);

  // ====================================================================
  // 6. MISSIONS DE TERRAIN & RAPPORTS D'ÉQUIPES (Temps réel)
  // ====================================================================
  const missionStats = useMemo(() => {
    const list = (missions || []).filter(Boolean);
    const active = list.filter((m) => m.status === 'VALIDEE' || m.status === 'EN_COURS');
    const completed = list.filter((m) => m.status === 'REALISEE' || m.status === 'CLOTUREE');
    const planned = list.filter((m) => m.status === 'BROUILLON' || m.status === 'SOUMISE');

    let totalTeams = 0;
    let submittedTeamReports = 0;
    let expectedTeamReports = 0;
    const deployedExpertIds = new Set<string>();
    const missionsWithPendingReports: typeof list = [];

    list.forEach((m) => {
      if (m.lead_expert_id) deployedExpertIds.add(m.lead_expert_id);
      (m.companion_expert_ids || []).forEach((id) => deployedExpertIds.add(id));

      const teams = (m.teams || []).filter(Boolean);
      const isReportExpected =
        m.status === 'EN_COURS' ||
        m.status === 'REALISEE' ||
        m.status === 'RAPPORT_A_PRODUIRE' ||
        m.status === 'CLOTUREE';

      if (teams.length > 0) {
        totalTeams += teams.length;
        let hasPendingInMission = false;
        teams.forEach((t) => {
          if (t.lead_expert_id) deployedExpertIds.add(t.lead_expert_id);
          (t.companion_expert_ids || []).forEach((id) => deployedExpertIds.add(id));

          const status = t.report?.report_status;
          const isSubmitted = status === 'SOUMIS' || status === 'VALIDE';
          if (isReportExpected) {
            expectedTeamReports += 1;
            if (isSubmitted) {
              submittedTeamReports += 1;
            } else {
              hasPendingInMission = true;
            }
          } else if (isSubmitted) {
            expectedTeamReports += 1;
            submittedTeamReports += 1;
          }
        });
        if (hasPendingInMission) missionsWithPendingReports.push(m);
      } else if (isReportExpected) {
        totalTeams += 1;
        expectedTeamReports += 1;
        const hasGlobalReport = Boolean(
          m.report_status === 'SOUMIS' ||
            m.report_status === 'VALIDE' ||
            m.mission_report_summary?.trim() ||
            m.status === 'CLOTUREE'
        );
        if (hasGlobalReport) {
          submittedTeamReports += 1;
        } else {
          missionsWithPendingReports.push(m);
        }
      }
    });

    return {
      total: list.length,
      activeCount: active.length,
      completedCount: completed.length,
      plannedCount: planned.length,
      totalTeams,
      deployedExpertsCount: deployedExpertIds.size,
      expectedTeamReports,
      submittedTeamReports,
      missionsWithPendingReports,
    };
  }, [missions]);

  // ====================================================================
  // 7. SÉANCES, RÉUNIONS & FORMATIONS
  // ====================================================================
  const governanceStats = useMemo(() => {
    const mList = (meetings || []).filter(Boolean);
    const completedMeetings = mList.filter((m) => m.status === 'TERMINEE').length;
    const plannedMeetings = mList.filter((m) => m.status === 'PLANIFIEE').length;
    const gttMeetings = mList.filter((m) => m.meeting_type === 'GTT').length;
    const meetingsWithProofs = mList.filter((m) =>
      Boolean(m.attendance_sheet_name || m.pv_attachment_name || m.report_attachment_name)
    ).length;

    const tList = (trainings || []).filter(Boolean);
    const completedTrainings = tList.filter(
      (t) => t.status === 'REALISEE' || t.status === 'EVALUEE'
    ).length;
    const totalTrainedActors = tList.reduce((sum, t) => {
      const actorsCount =
        t.trained_actors && t.trained_actors.length > 0
          ? t.trained_actors.length
          : t.participants_count || 0;
      return sum + actorsCount;
    }, 0);

    return {
      totalMeetings: mList.length,
      completedMeetings,
      plannedMeetings,
      gttMeetings,
      meetingsWithProofs,
      totalTrainings: tList.length,
      completedTrainings,
      totalTrainedActors,
    };
  }, [meetings, trainings]);

  // ====================================================================
  // 8. TIMESHEETS & RAPPORTS MENSUELS (Mois actif dynamique + file globale)
  // ====================================================================
  const reportingStats = useMemo(() => {
    const tsList = (timesheets || []).filter(Boolean);
    const mrList = (monthlyReports || []).filter(Boolean);

    const activeMonthTs = tsList.filter(
      (t) =>
        t.period_month === defaultB09Period.month &&
        t.period_year === defaultB09Period.year
    );
    const activeMonthTsValidated = activeMonthTs.filter(
      (t) => t.status === 'VALIDE_DIRECTION'
    ).length;
    const allPendingTs = tsList.filter(
      (t) => t.status === 'SOUMIS' || t.status === 'VERIFIE_SE'
    );

    const activeMonthReports = mrList.filter(
      (r) =>
        r.period_month === defaultB09Period.month &&
        r.period_year === defaultB09Period.year
    );
    const activeMonthReportsValidated = activeMonthReports.filter(
      (r) => r.status === 'VALIDE'
    ).length;
    const allPendingReports = mrList.filter((r) => r.status === 'SOUMIS');

    const totalDeliverables = (deliverables || []).length;
    const transmittedDeliverables = (deliverables || []).filter(
      (d) => d?.validation_status === 'TRANSMISSION_PSI'
    ).length;
    const pendingDeliverables = (deliverables || []).filter(
      (d) =>
        d?.validation_status === 'SOUMISSION_INTERNE' ||
        d?.validation_status === 'VERIFICATION'
    ).length;

    return {
      activeMonthTsCount: activeMonthTs.length,
      activeMonthTsValidated,
      allPendingTs,
      activeMonthReportsCount: activeMonthReports.length,
      activeMonthReportsValidated,
      allPendingReports,
      totalDeliverables,
      transmittedDeliverables,
      pendingDeliverables,
    };
  }, [timesheets, monthlyReports, deliverables, defaultB09Period]);

  // ====================================================================
  // 9. DOCUMENTATION GED & GALERIE PHOTOS UNIFIÉES (Temps réel)
  // ====================================================================
  const mediaStats = useMemo(() => {
    const unifiedDocs = buildUnifiedDocuments({
      documents: documents || [],
      b13Items: b13Items || [],
      meetings: meetings || [],
      missions: missions || [],
      periodicReports: periodicReports || [],
      monthlyReports: monthlyReports || [],
      weeklyActivities: weeklyActivities || [],
      budgetExpenditures: expenditures || [],
      chatMessages: chatMessages || [],
      currentUserId: currentUser?.id,
      users: users || [],
    });

    const unifiedAlbums = buildUnifiedGalleryAlbums({
      galleryItems: galleryItems || [],
      missions: missions || [],
      meetings: meetings || [],
      trainings: trainings || [],
      weeklyActivities: weeklyActivities || [],
      activities: activities || [],
      users: users || [],
    });

    const totalPhotos = unifiedAlbums.reduce((sum, a) => sum + (a.photos?.length || 0), 0);
    const teamReportsIndexed = unifiedDocs.filter(
      (d) => d.source_module === 'RAPPORTS_EQUIPE'
    ).length;

    return {
      totalDocs: unifiedDocs.length,
      teamReportsIndexed,
      totalAlbums: unifiedAlbums.length,
      totalPhotos,
    };
  }, [
    documents,
    b13Items,
    meetings,
    missions,
    periodicReports,
    monthlyReports,
    weeklyActivities,
    expenditures,
    chatMessages,
    currentUser?.id,
    users,
    galleryItems,
    trainings,
    activities,
  ]);

  // Compteur global d'alertes réelles prioritaires (aligné exactement avec les alertes affichées)
  const totalAlertsCount =
    b09ActiveStats.zonesUnderTarget.length +
    (workPlanStats.overdueList.length > 0 ? 1 : 0) +
    (b13Stats.overdueItems.length > 0 ? 1 : 0) +
    (!isPartnerView && weeklyStats.pendingStaff.length > 0 ? 1 : 0) +
    (missionStats.missionsWithPendingReports.length > 0 ? 1 : 0) +
    (!isPartnerView && reportingStats.allPendingTs.length > 0 ? 1 : 0) +
    (!isPartnerView && reportingStats.allPendingReports.length > 0 ? 1 : 0) +
    (reportingStats.pendingDeliverables > 0 ? 1 : 0);

  // ====================================================================
  // EXPORT SYNTHÈSE (EXCEL & PDF — 100% DONNÉES RÉELLES)
  // ====================================================================
  const handleExportSummary = (format: 'pdf' | 'excel') => {
    const nextB13Label = b13Stats.nextItem
      ? `${b13Stats.nextItem.deliverable_code || b13Stats.nextItem.title} (${formatDateFr(b13Stats.nextItem.execution_date)})`
      : 'Toutes validées';

    if (format === 'excel') {
      const data = [
        { Indicateur: 'Taux d’Exécution Work Plan Annuel', Valeur: `${workPlanStats.avgProgress}%` },
        {
          Indicateur: 'Activités Work Plan (Terminées / En cours / Total)',
          Valeur: `${workPlanStats.completed} terminées / ${workPlanStats.inProgress} en cours / ${workPlanStats.total} total`,
        },
        {
          Indicateur: `Promptitude eSIGL B09 (${defaultB09PeriodName})`,
          Valeur: b09ActiveStats.hasData
            ? `${b09ActiveStats.rate}% (${b09ActiveStats.onTime}/${b09ActiveStats.expected} FOSA à temps)`
            : `En collecte (${b09ActiveStats.expected} FOSA attendues)`,
        },
        {
          Indicateur: 'Unités Contractuelles B13',
          Valeur: `${b13Stats.completed}/${b13Stats.total} validées (${b13Stats.avgProgress}% avancement moyen)`,
        },
        { Indicateur: 'Prochaine Échéance B13', Valeur: nextB13Label },
        {
          Indicateur: 'Exécution Budgétaire FAA',
          Valeur: `${formatFcfa(budgetStats.totalSpent)} / ${formatFcfa(budgetStats.totalBudget)} (${budgetStats.execRate}%)`,
        },
        {
          Indicateur: `Planning Hebdomadaire (${currentWeekShort})`,
          Valeur: `${weeklyStats.submittedCount}/${operationalStaff.length} soumissions (${weeklyStats.currentActs.length} activités)`,
        },
        {
          Indicateur: 'Missions de Terrain & Rapports d’Équipes',
          Valeur: `${missionStats.total} missions (${missionStats.activeCount} actives, ${missionStats.completedCount} réalisées) — ${missionStats.submittedTeamReports}/${missionStats.expectedTeamReports} rapports soumis`,
        },
        {
          Indicateur: 'Séances & Formations',
          Valeur: `${governanceStats.totalMeetings} séances (${governanceStats.completedMeetings} achevées) | ${governanceStats.totalTrainings} formations (${governanceStats.totalTrainedActors} acteurs formés)`,
        },
        {
          Indicateur: `Timesheets & Rapports Mensuels (${defaultB09PeriodName})`,
          Valeur: `${reportingStats.activeMonthTsValidated}/${reportingStats.activeMonthTsCount} timesheets validés | ${reportingStats.activeMonthReportsValidated}/${reportingStats.activeMonthReportsCount} rapports validés`,
        },
        {
          Indicateur: 'Documentation GED & Galerie Photos',
          Valeur: `${mediaStats.totalDocs} documents indexés | ${mediaStats.totalPhotos} photos (${mediaStats.totalAlbums} albums)`,
        },
      ];
      exportToExcel(data, `SANINOVA_Synthese_AFGHS_${todayIso}`);
    } else {
      const headers = ['Indicateur Clé', 'Situation Réelle', 'Cible / Périmètre', 'Statut'];
      const rows = [
        [
          'Work Plan Annuel AFGHS',
          `${workPlanStats.avgProgress}% (${workPlanStats.completed}/${workPlanStats.total} terminées)`,
          `${workPlanStats.inProgress} en cours, ${workPlanStats.overdueList.length} en retard`,
          workPlanStats.overdueList.length > 0 ? 'Vigilance' : 'Conforme',
        ],
        [
          `Promptitude eSIGL B09 (${defaultB09PeriodName})`,
          b09ActiveStats.hasData
            ? `${b09ActiveStats.rate}% (${b09ActiveStats.onTime}/${b09ActiveStats.expected} FOSA)`
            : 'Collecte en cours',
          'Seuil contractuel >= 70% (20 du mois 23h59)',
          b09ActiveStats.hasData
            ? b09ActiveStats.targetMet
              ? 'OBJECTIF ATTEINT'
              : 'SOUS SEUIL'
            : 'En collecte',
        ],
        [
          'Quantification & Livrables B13',
          `${b13Stats.completed}/${b13Stats.total} validées (${b13Stats.avgProgress}% moy.)`,
          `Prochaine échéance : ${nextB13Label}`,
          b13Stats.overdueItems.length > 0 ? 'Retard' : 'Dans les délais',
        ],
        [
          'Exécution Budgétaire FAA',
          `${formatFcfa(budgetStats.totalSpent)} (${budgetStats.execRate}%)`,
          `Enveloppe : ${formatFcfa(budgetStats.totalBudget)} (${budgetStats.count} dépenses)`,
          'Suivi actif',
        ],
        [
          `Planning Hebdo (${currentWeekCode})`,
          `${weeklyStats.submittedCount}/${operationalStaff.length} soumissions (${weeklyStats.submissionRate}%)`,
          `${weeklyStats.currentActs.length} activités (${weeklyStats.currentCompleted} réalisées)`,
          weeklyStats.pendingStaff.length === 0 ? 'Complet' : `${weeklyStats.pendingStaff.length} en attente`,
        ],
        [
          'Missions de Terrain',
          `${missionStats.total} missions (${missionStats.activeCount} actives, ${missionStats.completedCount} réalisées)`,
          `Rapports d’équipes : ${missionStats.submittedTeamReports}/${missionStats.expectedTeamReports}`,
          missionStats.missionsWithPendingReports.length > 0 ? 'Rapports attendus' : 'À jour',
        ],
        [
          'Séances & Formations',
          `${governanceStats.completedMeetings}/${governanceStats.totalMeetings} séances | ${governanceStats.totalTrainings} formations`,
          `${governanceStats.totalTrainedActors} acteurs formés | ${governanceStats.meetingsWithProofs} PV/émargements`,
          'Actif',
        ],
        [
          'GED & Galerie Photos',
          `${mediaStats.totalDocs} documents | ${mediaStats.totalPhotos} photos`,
          `${mediaStats.teamReportsIndexed} rapports d’équipe | ${mediaStats.totalAlbums} albums`,
          'Synchronisé',
        ],
      ];
      exportTableToPdf(
        'Tableau de Bord Général — Synthèse Exécutive Temps Réel',
        headers,
        rows,
        `SANINOVA_Synthese_Executive_AFGHS_${todayIso}`,
        `Année Fiscale FY2026-2027 • Semaine ${currentWeekCode} • Période B09 : ${defaultB09PeriodName} • Édité le ${new Date().toLocaleDateString('fr-FR')}`
      );
    }
  };

  if (
    currentUser &&
    currentUser.role !== 'direction' &&
    currentUser.allowed_modules &&
    !currentUser.allowed_modules.includes('dashboard')
  ) {
    return (
      <ModuleGuard moduleId="dashboard">
        <div />
      </ModuleGuard>
    );
  }

  return (
    <ModuleGuard moduleId="dashboard">
      <div className="space-y-6 font-sans pb-8">
        {/* ==================================================================== */}
        {/* 1. EN-TÊTE EXÉCUTIF & BARRE DE SYNCHRONISATION TEMPS RÉEL            */}
        {/* ==================================================================== */}
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-teal-950 to-teal-900 text-white shadow-sm">
          <div
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-teal-400/10 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-400/15 text-emerald-200 border border-emerald-400/30">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-300 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                  </span>
                  Temps réel {lastSyncTime ? `• Synchro ${lastSyncTime}` : '• Connecté'}
                </span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/10 text-teal-100 border border-white/15">
                  {currentWeekShort}
                </span>
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/10 text-slate-200 border border-white/15">
                  B09 actif : {defaultB09PeriodName}
                </span>
                {onlineOperationalCount > 0 && !isPartnerView && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/10 text-emerald-200 border border-white/15">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {onlineOperationalCount} membre{onlineOperationalCount > 1 ? 's' : ''} en ligne
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  {isPartnerView
                    ? 'Portail de Suivi Contractuel — Projet AFGHS'
                    : 'Tableau de Bord de Pilotage — Projet AFGHS'}
                </h1>
                {isPartnerView && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-teal-400/20 text-teal-200 border border-teal-300/30">
                    Vue Partenaire PSI / ABMS
                  </span>
                )}
                {isBoardMember(currentUser) && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/30">
                    Conseil d&apos;Administration
                  </span>
                )}
              </div>

              <p className="text-xs sm:text-sm text-slate-300 max-w-2xl">
                {isPartnerView
                  ? 'Suivi consolidé en temps réel des jalons B09 (356 FOSA), B13 (Quantification), Work Plan et livrables contractuels.'
                  : 'Pilotage opérationnel, financier et contractuel en temps réel • Année fiscale FY2026-2027 (01 Oct 2026 – 30 Sept 2027).'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={handleManualSync}
                disabled={isRefreshing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold transition cursor-pointer disabled:opacity-60"
                title="Rafraîchir les données en direct"
              >
                <svg
                  className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
                <span>{isRefreshing ? 'Synchro...' : 'Actualiser'}</span>
              </button>
              <button
                onClick={() => handleExportSummary('excel')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-semibold transition cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                <span>Excel</span>
              </button>
              <button
                onClick={() => handleExportSummary('pdf')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-bold shadow-xs transition cursor-pointer"
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
                <span>Synthèse PDF</span>
              </button>
            </div>
          </div>
        </section>

        {/* ==================================================================== */}
        {/* 2. LES 4 INDICATEURS CONTRACTUELS MAJEURS (100% DYNAMIQUES)          */}
        {/* ==================================================================== */}
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1 : Work Plan Annuel */}
          <Link
            href="/work-plan"
            className="group bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Work Plan Annuel
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    workPlanStats.overdueList.length > 0
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-teal-50 text-teal-800 border border-teal-200'
                  }`}
                >
                  {workPlanStats.overdueList.length > 0
                    ? `${workPlanStats.overdueList.length} en retard`
                    : `${workPlanStats.total} activités`}
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                  {workPlanStats.avgProgress}%
                </span>
                <span className="text-xs font-medium text-slate-500">avancement global</span>
              </div>

              <div className="w-full bg-slate-100 h-2 rounded-full mt-3 overflow-hidden">
                <div
                  className="bg-teal-700 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(workPlanStats.avgProgress, 100)}%` }}
                />
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
              <span>
                <strong className="text-emerald-700">{workPlanStats.completed}</strong> terminées •{' '}
                <strong className="text-teal-700">{workPlanStats.inProgress}</strong> en cours
              </span>
              <span className="text-teal-700 font-semibold group-hover:translate-x-0.5 transition">
                &rarr;
              </span>
            </div>
          </Link>

          {/* KPI 2 : Promptitude eSIGL B09 */}
          <Link
            href="/b09"
            className="group bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Promptitude B09
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    b09ActiveStats.hasData
                      ? b09ActiveStats.targetMet
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {defaultB09PeriodName}
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                  {b09ActiveStats.hasData ? `${b09ActiveStats.rate}%` : '0%'}
                </span>
                <span className="text-xs font-medium text-slate-500">cible ≥ 70%</span>
              </div>

              <div className="w-full bg-slate-100 h-2 rounded-full mt-3 overflow-hidden relative">
                <div
                  className={`h-2 rounded-full transition-all duration-500 ${
                    b09ActiveStats.hasData
                      ? b09ActiveStats.targetMet
                        ? 'bg-emerald-600'
                        : 'bg-amber-500'
                      : 'bg-slate-300'
                  }`}
                  style={{ width: `${b09ActiveStats.hasData ? Math.min(b09ActiveStats.rate, 100) : 0}%` }}
                />
                {/* Repère seuil contractuel 70% */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-800/40"
                  style={{ left: '70%' }}
                  title="Seuil contractuel 70%"
                />
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
              <span>
                {b09ActiveStats.hasData ? (
                  <>
                    <strong className="text-slate-900">
                      {b09ActiveStats.onTime}/{b09ActiveStats.expected}
                    </strong>{' '}
                    FOSA à temps • {b09ActiveStats.zonesMetCount}/9 zones ≥ 70%
                  </>
                ) : (
                  <>
                    Collecte en cours ({b09ActiveStats.expected || 356} FOSA attendues)
                  </>
                )}
              </span>
              <span className="text-teal-700 font-semibold group-hover:translate-x-0.5 transition">
                &rarr;
              </span>
            </div>
          </Link>

          {/* KPI 3 : Quantification B13 */}
          <Link
            href="/b13"
            className="group bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Quantification B13
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    b13Stats.overdueItems.length > 0
                      ? 'bg-rose-50 text-rose-700 border border-rose-200'
                      : 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                  }`}
                >
                  {b13Stats.nextDaysDelta !== null
                    ? b13Stats.nextDaysDelta > 0
                      ? `Prochaine : J-${b13Stats.nextDaysDelta}`
                      : b13Stats.nextDaysDelta === 0
                        ? "Échéance aujourd'hui"
                        : `Échu (${Math.abs(b13Stats.nextDaysDelta)}j)`
                    : 'S1 & S2'}
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                  {b13Stats.completed}
                  <span className="text-lg font-semibold text-slate-400">/{b13Stats.total}</span>
                </span>
                <span className="text-xs font-medium text-slate-500">
                  unités validées ({b13Stats.avgProgress}% moy.)
                </span>
              </div>

              <div className="w-full bg-slate-100 h-2 rounded-full mt-3 overflow-hidden">
                <div
                  className="bg-indigo-600 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(b13Stats.avgProgress, 100)}%` }}
                />
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
              <span className="truncate pr-2">
                {b13Stats.opTotal > 0 ? (
                  <>
                    Op. : <strong className="text-emerald-700">{b13Stats.opCompleted}/{b13Stats.opTotal}</strong>
                    {b13Stats.nextItem ? (
                      <> · Éch. <strong className="text-slate-800">{formatDateFr(b13Stats.nextItem.execution_date)}</strong></>
                    ) : null}
                  </>
                ) : b13Stats.nextItem ? (
                  <>
                    Suiv. : <strong className="text-slate-800">{formatDateFr(b13Stats.nextItem.execution_date)}</strong> ({b13Stats.s1Count} S1 · {b13Stats.s2Count} S2)
                  </>
                ) : (
                  `${b13Stats.s1Count} unités S1 • ${b13Stats.s2Count} unités S2`
                )}
              </span>
              <span className="text-indigo-700 font-semibold group-hover:translate-x-0.5 transition shrink-0">
                &rarr;
              </span>
            </div>
          </Link>

          {/* KPI 4 : Budget FAA & Exécution Réelle */}
          <Link
            href="/budget"
            className="group bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Exécution Budget FAA
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                  {budgetStats.count} dépense{budgetStats.count > 1 ? 's' : ''}
                </span>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                  {budgetStats.execRate}%
                </span>
                <span className="text-xs font-medium text-slate-500 truncate">
                  {formatFcfaCompact(budgetStats.totalSpent)} engagés
                </span>
              </div>

              <div className="w-full bg-slate-100 h-2 rounded-full mt-3 overflow-hidden">
                <div
                  className="bg-emerald-600 h-2 rounded-full transition-all duration-500"
                  style={{ width: `${Math.min(budgetStats.execRate, 100)}%` }}
                />
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
              <span className="truncate pr-2">
                Solde : <strong className="text-slate-900">{formatFcfaCompact(budgetStats.remaining)}</strong> / 406,96 M
              </span>
              <span className="text-emerald-700 font-semibold group-hover:translate-x-0.5 transition shrink-0">
                &rarr;
              </span>
            </div>
          </Link>
        </section>

        {/* ==================================================================== */}
        {/* 3. POULS OPÉRATIONNEL EN TEMPS RÉEL (4 CARTES TERRAIN & SUPPORT)     */}
        {/* ==================================================================== */}
        <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* Planning Hebdomadaire (Semaine réelle en cours) */}
          <Link
            href="/planning-hebdo"
            className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-teal-800 uppercase tracking-wider">
                  Planning Hebdo • {currentWeekCode}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    weeklyStats.pendingStaff.length === 0
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {weeklyStats.submittedCount}/{operationalStaff.length} soumis
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3.5 text-center">
                <div className="rounded-xl bg-slate-50 px-2 py-2 border border-slate-100">
                  <span className="block text-lg font-bold text-slate-900">
                    {weeklyStats.currentActs.length}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">Act. {currentWeekCode}</span>
                </div>
                <div className="rounded-xl bg-teal-50/70 px-2 py-2 border border-teal-100">
                  <span className="block text-lg font-bold text-teal-800">
                    {weeklyStats.currentInProgress}
                  </span>
                  <span className="text-[10px] text-teal-700 font-medium">En cours</span>
                </div>
                <div className="rounded-xl bg-emerald-50/70 px-2 py-2 border border-emerald-100">
                  <span className="block text-lg font-bold text-emerald-800">
                    {weeklyStats.totalCompleted}
                  </span>
                  <span className="text-[10px] text-emerald-700 font-medium">Cumul fait</span>
                </div>
              </div>
            </div>

            <p className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
              <span>
                Taux soumission : <strong className="text-slate-800">{weeklyStats.submissionRate}%</strong> ({weeklyStats.totalActs} total)
              </span>
              <span className="text-teal-700 font-semibold group-hover:underline">Ouvrir</span>
            </p>
          </Link>

          {/* Missions de Terrain & Rapports d'équipes */}
          <Link
            href="/missions"
            className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-800 uppercase tracking-wider">
                  Missions de Terrain
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    missionStats.missionsWithPendingReports.length > 0
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  }`}
                >
                  {missionStats.activeCount} active{missionStats.activeCount > 1 ? 's' : ''}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3.5 text-center">
                <div className="rounded-xl bg-slate-50 px-2 py-2 border border-slate-100">
                  <span className="block text-lg font-bold text-slate-900">
                    {missionStats.total}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">Total</span>
                </div>
                <div className="rounded-xl bg-emerald-50/70 px-2 py-2 border border-emerald-100">
                  <span className="block text-lg font-bold text-emerald-800">
                    {missionStats.completedCount}
                  </span>
                  <span className="text-[10px] text-emerald-700 font-medium">Réalisées</span>
                </div>
                <div className="rounded-xl bg-indigo-50/70 px-2 py-2 border border-indigo-100">
                  <span className="block text-lg font-bold text-indigo-800">
                    {missionStats.submittedTeamReports}/{missionStats.expectedTeamReports}
                  </span>
                  <span className="text-[10px] text-indigo-700 font-medium">Rapports</span>
                </div>
              </div>
            </div>

            <p className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
              <span>
                <strong className="text-slate-800">{missionStats.totalTeams}</strong> équipe{missionStats.totalTeams > 1 ? 's' : ''} •{' '}
                <strong className="text-slate-800">{missionStats.deployedExpertsCount}</strong> experts
              </span>
              <span className="text-emerald-700 font-semibold group-hover:underline">Ouvrir</span>
            </p>
          </Link>

          {/* Séances, Réunions & Formations */}
          <Link
            href="/seances"
            className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs hover:border-teal-300 hover:shadow-md transition flex flex-col justify-between group"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-indigo-800 uppercase tracking-wider">
                  Séances & Formations
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                  {governanceStats.gttMeetings} GTT
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3.5 text-center">
                <div className="rounded-xl bg-slate-50 px-2 py-2 border border-slate-100">
                  <span className="block text-lg font-bold text-slate-900">
                    {governanceStats.completedMeetings}/{governanceStats.totalMeetings}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">Séances</span>
                </div>
                <div className="rounded-xl bg-amber-50/70 px-2 py-2 border border-amber-100">
                  <span className="block text-lg font-bold text-amber-800">
                    {governanceStats.totalTrainings}
                  </span>
                  <span className="text-[10px] text-amber-700 font-medium">Formations</span>
                </div>
                <div className="rounded-xl bg-purple-50/70 px-2 py-2 border border-purple-100">
                  <span className="block text-lg font-bold text-purple-800">
                    {governanceStats.totalTrainedActors}
                  </span>
                  <span className="text-[10px] text-purple-700 font-medium">Formés</span>
                </div>
              </div>
            </div>

            <p className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
              <span>
                <strong className="text-slate-800">{governanceStats.meetingsWithProofs}</strong> PV / émargements
              </span>
              <span className="text-indigo-700 font-semibold group-hover:underline">Ouvrir</span>
            </p>
          </Link>

          {/* GED, Galerie & Timesheets */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Preuves, GED & Timesheets
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                  Auto-indexé
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 mt-3.5 text-center">
                <Link
                  href="/documentation"
                  className="rounded-xl bg-slate-50 hover:bg-teal-50 px-2 py-2 border border-slate-100 hover:border-teal-200 transition"
                >
                  <span className="block text-lg font-bold text-slate-900">
                    {mediaStats.totalDocs}
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">Docs GED</span>
                </Link>
                <Link
                  href="/galerie"
                  className="rounded-xl bg-slate-50 hover:bg-teal-50 px-2 py-2 border border-slate-100 hover:border-teal-200 transition"
                >
                  <span className="block text-lg font-bold text-teal-800">
                    {mediaStats.totalPhotos}
                  </span>
                  <span className="text-[10px] text-teal-700 font-medium">Photos</span>
                </Link>
                <Link
                  href="/timesheets"
                  className="rounded-xl bg-slate-50 hover:bg-amber-50 px-2 py-2 border border-slate-100 hover:border-amber-200 transition"
                >
                  <span className="block text-lg font-bold text-amber-800">
                    {reportingStats.allPendingTs.length + reportingStats.allPendingReports.length}
                  </span>
                  <span className="text-[10px] text-amber-700 font-medium">À valider</span>
                </Link>
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between gap-2">
              <span className="truncate">
                <strong className="text-slate-800">{mediaStats.totalAlbums}</strong> albums •{' '}
                <strong className="text-slate-800">{mediaStats.teamReportsIndexed}</strong> rap. équipe
              </span>
              <Link href="/documentation" className="text-teal-700 font-semibold hover:underline shrink-0">
                GED &rarr;
              </Link>
            </div>
          </div>
        </section>

        {/* ==================================================================== */}
        {/* 4. VENTILATION WORK PLAN PAR JALON & CADRE FINANCIER DÉTAILLÉ        */}
        {/* ==================================================================== */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Avancement Work Plan par Jalon */}
          <div className="lg:col-span-5 bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div>
                  <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Avancement Work Plan par Jalon
                  </h2>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Répartition temps réel des {workPlanStats.total} activités contractuelles
                  </p>
                </div>
                <Link href="/work-plan" className="text-xs font-semibold text-teal-700 hover:underline">
                  Détails &rarr;
                </Link>
              </div>

              <div className="mt-4 space-y-3.5">
                {workPlanStats.byMilestone.map((row) => {
                  const style =
                    row.milestone === 'B09'
                      ? { label: 'Jalon B09 — Complétude & Promptitude eSIGL', bar: 'bg-teal-600', badge: 'bg-teal-50 text-teal-800' }
                      : row.milestone === 'B13'
                        ? { label: 'Jalon B13 — Quantification & Supply Plan', bar: 'bg-indigo-600', badge: 'bg-indigo-50 text-indigo-800' }
                        : { label: 'Transversal — Coordination, S&E & Gouvernance', bar: 'bg-slate-700', badge: 'bg-slate-100 text-slate-700' };
                  return (
                    <div key={row.milestone} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-800 truncate">{style.label}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-slate-500">
                            {row.done}/{row.count} finies
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${style.badge}`}>
                            {row.pct}%
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-2 rounded-full transition-all duration-500 ${style.bar}`}
                          style={{ width: `${Math.min(row.pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>À venir : <strong className="text-slate-700">{workPlanStats.upcoming}</strong></span>
              <span>En cours : <strong className="text-teal-700">{workPlanStats.inProgress}</strong></span>
              <span>Terminées : <strong className="text-emerald-700">{workPlanStats.completed}</strong></span>
            </div>
          </div>

          {/* Synthèse Budgétaire FAA en Temps Réel */}
          <div className="lg:col-span-7 bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Suivi Budgétaire Fixed Amount Award (FAA)
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                      SAQMMA26CA0351
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Consommation réelle consolidée des dépenses saisies sur le journal financier
                  </p>
                </div>
                <Link
                  href="/budget"
                  className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-teal-900 text-white text-xs font-semibold transition"
                >
                  Journal & Échéancier &rarr;
                </Link>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Enveloppe Totale FAA
                  </span>
                  <div className="text-base font-extrabold text-slate-900 font-mono mt-1">
                    {formatFcfa(budgetStats.totalBudget)}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    B09 : {formatFcfaCompact(MOCK_BUDGET_METRICS.b09_total_fcfa)} · B13 : {formatFcfaCompact(MOCK_BUDGET_METRICS.b13_total_fcfa)}
                  </p>
                </div>

                <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 p-3.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                    Dépenses Réelles ({budgetStats.execRate}%)
                  </span>
                  <div className="text-base font-extrabold text-emerald-900 font-mono mt-1">
                    {formatFcfa(budgetStats.totalSpent)}
                  </div>
                  <p className="text-[11px] text-emerald-700 mt-1">
                    {budgetStats.count} écriture{budgetStats.count > 1 ? 's' : ''} ({budgetStats.justifiedCount} justifiée{budgetStats.justifiedCount > 1 ? 's' : ''})
                  </p>
                </div>

                <div className="rounded-xl bg-teal-50/50 border border-teal-200/70 p-3.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
                    Solde Disponible
                  </span>
                  <div className="text-base font-extrabold text-teal-950 font-mono mt-1">
                    {formatFcfa(budgetStats.remaining)}
                  </div>
                  <p className="text-[11px] text-teal-700 mt-1">
                    B09 : {budgetStats.b09ExecRate}% · B13 : {budgetStats.b13ExecRate}%
                  </p>
                </div>
              </div>
            </div>

            {budgetStats.nextTranche && (
              <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-600">
                  Prochaine tranche PSI :{' '}
                  <strong className="text-slate-900">
                    {budgetStats.nextTranche.quarter} ({budgetStats.nextTranche.milestone}) —{' '}
                    {formatFcfa(budgetStats.nextTranche.max_payment_fcfa)}
                  </strong>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                  Échéance : {formatDateFr(budgetStats.nextTranche.submission_deadline)}
                </span>
              </div>
            )}
          </div>
        </section>

        {/* ==================================================================== */}
        {/* 5. ALERTES PRIORITAIRES TEMPS RÉEL + MATRICE INTERACTIVE B09         */}
        {/* ==================================================================== */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Colonne gauche : Alertes & Actions prioritaires en temps réel */}
          <div className="lg:col-span-4 bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Alertes & Actions Temps Réel
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Points de vigilance vérifiés sur les données actives
                </p>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                  totalAlertsCount > 0
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                }`}
              >
                {totalAlertsCount} point{totalAlertsCount > 1 ? 's' : ''}
              </span>
            </div>

            <div className="mt-4 space-y-2.5 flex-1">
              {/* 1. Zones B09 sous 70% */}
              {b09ActiveStats.zonesUnderTarget.map((z) => (
                <Link
                  key={z.id}
                  href="/b09"
                  className="block p-3 rounded-xl border-l-4 border-rose-500 bg-rose-50/70 hover:bg-rose-50 border border-rose-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-rose-900 truncate">
                      B09 sous seuil : {z.zone_name}
                    </span>
                    <span className="text-xs font-extrabold text-rose-700 shrink-0">
                      {z.promptitude_rate}%
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-700 mt-0.5">
                    {z.submitted_on_time}/{z.expected_reports} FOSA à temps ({defaultB09PeriodName}) • RSCO : {z.rsco_name || 'À relancer'}
                  </p>
                </Link>
              ))}

              {/* 2. Activités Work Plan en retard */}
              {workPlanStats.overdueList.length > 0 && (
                <Link
                  href="/work-plan"
                  className="block p-3 rounded-xl border-l-4 border-rose-500 bg-rose-50/60 hover:bg-rose-50 border border-rose-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-rose-900">
                      Activités Work Plan en retard
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                      {workPlanStats.overdueList.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-700 mt-0.5 line-clamp-2">
                    {workPlanStats.overdueList
                      .slice(0, 3)
                      .map((a) => a.code)
                      .join(', ')}
                    {workPlanStats.overdueList.length > 3
                      ? ` et +${workPlanStats.overdueList.length - 3}`
                      : ''}
                  </p>
                </Link>
              )}

              {/* 2b. Unités B13 dépassant l'échéance */}
              {b13Stats.overdueItems.length > 0 && (
                <Link
                  href="/b13"
                  className="block p-3 rounded-xl border-l-4 border-rose-500 bg-rose-50/60 hover:bg-rose-50 border border-rose-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-rose-900">
                      Échéances B13 à régulariser
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                      {b13Stats.overdueItems.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-rose-700 mt-0.5 line-clamp-2">
                    {b13Stats.overdueItems
                      .slice(0, 2)
                      .map((i) => i.deliverable_code || i.title)
                      .join(', ')}
                  </p>
                </Link>
              )}

              {/* 3. Plannings hebdo non soumis pour la semaine en cours */}
              {!isPartnerView && weeklyStats.pendingStaff.length > 0 && (
                <Link
                  href="/planning-hebdo"
                  className="block p-3 rounded-xl border-l-4 border-amber-500 bg-amber-50/70 hover:bg-amber-50 border border-amber-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-950">
                      Plannings {currentWeekCode} en attente
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                      {weeklyStats.pendingStaff.length}/{operationalStaff.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-amber-800 mt-0.5 line-clamp-2">
                    {weeklyStats.pendingStaff
                      .slice(0, 3)
                      .map((u) => u.full_name)
                      .join(', ')}
                    {weeklyStats.pendingStaff.length > 3
                      ? ` (+${weeklyStats.pendingStaff.length - 3} autres)`
                      : ''}
                  </p>
                </Link>
              )}

              {/* 4. Missions avec rapports d'équipes attendus */}
              {missionStats.missionsWithPendingReports.length > 0 && (
                <Link
                  href="/missions"
                  className="block p-3 rounded-xl border-l-4 border-indigo-500 bg-indigo-50/60 hover:bg-indigo-50 border border-indigo-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-indigo-950">
                      Rapports d&apos;équipes de mission attendus
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                      {missionStats.missionsWithPendingReports.length} mission
                      {missionStats.missionsWithPendingReports.length > 1 ? 's' : ''}
                    </span>
                  </div>
                  <p className="text-[11px] text-indigo-800 mt-0.5">
                    {missionStats.submittedTeamReports}/{missionStats.expectedTeamReports} rapports soumis sur les missions en cours/réalisées
                  </p>
                </Link>
              )}

              {/* 5. Timesheets en attente de validation */}
              {!isPartnerView && reportingStats.allPendingTs.length > 0 && (
                <Link
                  href="/timesheets"
                  className="block p-3 rounded-xl border-l-4 border-teal-600 bg-teal-50/70 hover:bg-teal-50 border border-teal-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-teal-950">
                      Timesheets en attente de visa
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800">
                      {reportingStats.allPendingTs.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-teal-800 mt-0.5">
                    {reportingStats.activeMonthTsValidated}/{reportingStats.activeMonthTsCount} validés sur {defaultB09PeriodName}
                  </p>
                </Link>
              )}

              {/* 6. Rapports mensuels individuels en attente */}
              {!isPartnerView && reportingStats.allPendingReports.length > 0 && (
                <Link
                  href="/timesheets"
                  className="block p-3 rounded-xl border-l-4 border-sky-600 bg-sky-50/70 hover:bg-sky-50 border border-sky-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-sky-950">
                      Rapports mensuels à valider
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800">
                      {reportingStats.allPendingReports.length}
                    </span>
                  </div>
                  <p className="text-[11px] text-sky-800 mt-0.5">
                    Soumis par l&apos;équipe et en attente d&apos;approbation Direction
                  </p>
                </Link>
              )}

              {/* 7. Livrables PSI en revue */}
              {reportingStats.pendingDeliverables > 0 && (
                <Link
                  href="/livrables"
                  className="block p-3 rounded-xl border-l-4 border-purple-600 bg-purple-50/60 hover:bg-purple-50 border border-purple-200/70 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-purple-950">
                      Livrables PSI en revue interne
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800">
                      {reportingStats.pendingDeliverables}
                    </span>
                  </div>
                  <p className="text-[11px] text-purple-800 mt-0.5">
                    Contrôle qualité S&amp;E / Direction avant transmission officielle
                  </p>
                </Link>
              )}

              {/* 8. Tout est conforme */}
              {totalAlertsCount === 0 && (
                <div className="p-5 rounded-xl border border-emerald-200 bg-emerald-50/60 text-center my-auto">
                  <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto font-bold text-base">
                    ✓
                  </div>
                  <p className="text-xs font-bold text-emerald-900 mt-2">
                    Situation Opérationnelle Conforme
                  </p>
                  <p className="text-[11px] text-emerald-700 mt-1">
                    Aucun retard critique ni validation en suspens détecté sur la période active.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Colonne droite : Matrice Interactive B09 (9 Zones Sanitaires) */}
          <div className="lg:col-span-8 bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Promptitude Rapportage eSIGL par Zone Sanitaire (Jalon B09)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {b09FilterPeriodLabel}
                  {b09ActiveStats.lastUpdatedAt &&
                    b09FilterMonth === defaultB09MonthStr &&
                    b09FilterYear === defaultB09YearStr && (
                      <span className="ml-2 text-teal-700 font-medium">
                        • MàJ : {b09ActiveStats.lastUpdatedAt}
                      </span>
                    )}
                </p>
              </div>
              <Link
                href="/b09"
                className="text-xs text-teal-700 font-semibold hover:underline shrink-0"
              >
                Ouvrir le suivi B09 &rarr;
              </Link>
            </div>

            {/* Barre de filtres interactifs */}
            <div className="bg-slate-50/90 p-3 rounded-xl border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">
                  Mois
                </label>
                <select
                  value={b09FilterMonth}
                  onChange={(e) => setB09FilterMonth(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                >
                  <option value="ALL">Tous les mois (Cumul)</option>
                  {MONTHS_CONFIG.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">
                  Année
                </label>
                <select
                  value={b09FilterYear}
                  onChange={(e) => setB09FilterYear(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                >
                  <option value="ALL">Toutes années (FY27)</option>
                  <option value="2026">2026</option>
                  <option value="2027">2027</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">
                  Département
                </label>
                <select
                  value={b09FilterDept}
                  onChange={(e) => {
                    setB09FilterDept(e.target.value);
                    setB09FilterZone('ALL');
                  }}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                >
                  <option value="ALL">Tous (4 Départements)</option>
                  <option value="Atacora">Atacora (3 zones)</option>
                  <option value="Mono">Mono (2 zones)</option>
                  <option value="Plateau">Plateau (2 zones)</option>
                  <option value="Donga">Donga (2 zones)</option>
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1">
                  Zone Sanitaire
                </label>
                <select
                  value={b09FilterZone}
                  onChange={(e) => setB09FilterZone(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                >
                  <option value="ALL">Toutes ({availableB09Zones.length} zones)</option>
                  {availableB09Zones.map((z) => (
                    <option key={z.zone} value={z.zone}>
                      {z.zone}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ruban de synthèse de la sélection */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-teal-50/60 border border-teal-200/70 text-xs">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-bold text-teal-950">
                  Sélection ({filteredB09Metrics.length} enreg.
                  {distinctB09PeriodsCount > 1 ? ` • ${distinctB09PeriodsCount} mois` : ''}) :
                </span>
                <span className="text-slate-700">
                  Promptitude :{' '}
                  <strong
                    className={
                      filteredB09Submitted > 0
                        ? filteredB09Rate >= 70
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                        : 'text-slate-600'
                    }
                  >
                    {filteredB09Submitted > 0 ? `${filteredB09Rate}%` : 'En collecte'}
                  </strong>
                </span>
                <span className="text-slate-700">
                  FOSA à temps :{' '}
                  <strong className="text-slate-900">
                    {filteredB09OnTime}/{filteredB09Expected}
                  </strong>
                </span>
              </div>

              {(b09FilterMonth !== defaultB09MonthStr ||
                b09FilterYear !== defaultB09YearStr ||
                b09FilterDept !== 'ALL' ||
                b09FilterZone !== 'ALL') && (
                <button
                  onClick={() => {
                    setB09FilterMonth(defaultB09MonthStr);
                    setB09FilterYear(defaultB09YearStr);
                    setB09FilterDept('ALL');
                    setB09FilterZone('ALL');
                  }}
                  className="text-[11px] font-semibold text-teal-800 hover:underline cursor-pointer"
                >
                  Réinitialiser
                </button>
              )}
            </div>

            {/* Grille des cartes de zones */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-0.5">
              {filteredB09Metrics.length > 0 ? (
                filteredB09Metrics.map((m) => {
                  const hasData = (m.submitted_on_time || 0) > 0 || (m.submitted_late || 0) > 0;
                  const rate =
                    m.expected_reports > 0
                      ? Number(((m.submitted_on_time / m.expected_reports) * 100).toFixed(1))
                      : 0;
                  const isAbove = rate >= 70;
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 rounded-xl border border-slate-200/90 bg-slate-50/50 hover:bg-white hover:border-teal-200 hover:shadow-xs transition"
                    >
                      <div className="flex justify-between items-start gap-2 text-xs">
                        <div className="min-w-0">
                          <span
                            className="font-bold text-slate-900 truncate block"
                            title={m.zone_name}
                          >
                            {m.zone_name}
                          </span>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-[11px] text-slate-500 font-medium">
                              {m.department}
                            </span>
                            {(b09FilterMonth === 'ALL' || b09FilterYear === 'ALL') && (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-slate-200/80 text-slate-700">
                                {MONTHS_CONFIG.find((mc) => mc.value === String(m.period_month))
                                  ?.label || `M${m.period_month}`}{' '}
                                {m.period_year}
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                            hasData
                              ? isAbove
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {hasData ? `${rate}%` : 'Collecte'}
                        </span>
                      </div>

                      <div className="w-full bg-slate-200/80 h-1.5 rounded-full mt-2.5 overflow-hidden">
                        <div
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            hasData
                              ? isAbove
                                ? 'bg-emerald-600'
                                : 'bg-amber-500'
                              : 'bg-slate-300'
                          }`}
                          style={{ width: `${hasData ? Math.min(rate, 100) : 0}%` }}
                        />
                      </div>

                      <div className="flex justify-between text-[10px] text-slate-500 mt-2">
                        <span className="font-medium">
                          {hasData
                            ? `${m.submitted_on_time}/${m.expected_reports} FOSA à temps`
                            : `${m.expected_reports} FOSA attendues`}
                        </span>
                        <span
                          className="font-semibold text-slate-700 truncate max-w-[110px]"
                          title={m.rsco_name}
                        >
                          {m.rsco_name || 'RSCO'}
                        </span>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-full py-10 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-300">
                  <p className="text-xs font-semibold text-slate-700">
                    Aucune donnée eSIGL trouvée pour cette sélection.
                  </p>
                  <Link
                    href="/b09"
                    className="inline-block mt-3 px-3.5 py-1.5 text-xs font-bold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition"
                  >
                    Saisir ou actualiser dans le module B09 &rarr;
                  </Link>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ==================================================================== */}
        {/* 6. ENGAGEMENT ÉQUIPE EN TEMPS RÉEL (ou LIVRABLES VUE PARTENAIRE)     */}
        {/* ==================================================================== */}
        {!isPartnerView ? (
          <section className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3.5 border-b border-slate-100 gap-2">
              <div>
                <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Engagement Opérationnel de l&apos;Équipe en Temps Réel ({operationalStaff.length} membres)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Activités réelles ({currentWeekCode} &amp; cumul), missions terrain, séances et statut de soumission hebdomadaire / mensuel
                </p>
              </div>
              <Link
                href="/planning-hebdo"
                className="text-xs text-teal-700 font-semibold hover:underline shrink-0"
              >
                Planning {currentWeekCode} complet &rarr;
              </Link>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {operationalStaff.map((u) => {
                const isOnline = onlineSet.has(u.id);
                const userCurrentWeekActs = weeklyStats.currentActs.filter(
                  (w) => w.expert_id === u.id
                );
                const userTotalWeeklyActs = (weeklyActivities || []).filter(
                  (w) => w?.expert_id === u.id
                );
                const userWorkPlanActs = (activities || []).filter(
                  (a) => a?.lead_expert_id === u.id
                );
                const totalUserActs = userTotalWeeklyActs.length + userWorkPlanActs.length;

                // Nombre RÉEL de missions auxquelles le membre participe
                const userMissionsCount = (missions || []).filter(
                  (m) =>
                    m &&
                    (m.lead_expert_id === u.id ||
                      m.companion_expert_ids?.includes(u.id) ||
                      m.teams?.some(
                        (t) => t?.lead_expert_id === u.id || t?.companion_expert_ids?.includes(u.id)
                      ))
                ).length;

                // Séances auxquelles le membre participe
                const userMeetingsCount = (meetings || []).filter(
                  (meet) =>
                    meet &&
                    (meet.organizer_id === u.id ||
                      meet.internal_participants_ids?.includes(u.id))
                ).length;

                const hasSubmittedCurrentWeek = weeklyStats.submittedExpertIds.has(u.id);

                const userActiveTs = (timesheets || []).find(
                  (t) =>
                    t?.expert_id === u.id &&
                    t?.period_month === defaultB09Period.month &&
                    t?.period_year === defaultB09Period.year
                );
                const tsBadge =
                  userActiveTs?.status === 'VALIDE_DIRECTION'
                    ? { label: 'TS Validé', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                    : userActiveTs?.status === 'SOUMIS' || userActiveTs?.status === 'VERIFIE_SE'
                      ? { label: 'TS Soumis', cls: 'bg-sky-50 text-sky-700 border-sky-200' }
                      : null;

                return (
                  <div
                    key={u.id}
                    className="p-3.5 rounded-xl border border-slate-200/90 bg-slate-50/40 hover:bg-white hover:border-teal-200 hover:shadow-xs transition"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="relative shrink-0">
                        <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-900 font-bold flex items-center justify-center text-xs border border-teal-200/80">
                          {u.full_name ? u.full_name.charAt(0).toUpperCase() : 'U'}
                        </div>
                        {isOnline && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
                            title="Connecté en ce moment"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-xs font-bold text-slate-900 truncate" title={u.full_name}>
                          {u.full_name || 'Membre de l’équipe'}
                        </h3>
                        <p className="text-[10px] text-slate-500 truncate" title={u.title}>
                          {u.title || u.role}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 mt-3 pt-2.5 border-t border-slate-100 text-center">
                      <div className="bg-white p-1.5 rounded-lg border border-slate-100">
                        <span className="block text-xs font-bold text-slate-900">
                          {userCurrentWeekActs.length}
                          <span className="text-[10px] font-normal text-slate-400">
                            /{totalUserActs}
                          </span>
                        </span>
                        <span className="text-[9px] text-slate-500 uppercase font-semibold">
                          {currentWeekCode}/Tot
                        </span>
                      </div>
                      <div className="bg-white p-1.5 rounded-lg border border-slate-100">
                        <span className="block text-xs font-bold text-slate-900">
                          {userMissionsCount}
                        </span>
                        <span className="text-[9px] text-slate-500 uppercase font-semibold">
                          Mission{userMissionsCount > 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="bg-white p-1.5 rounded-lg border border-slate-100">
                        <span className="block text-xs font-bold text-slate-900">
                          {userMeetingsCount}
                        </span>
                        <span className="text-[9px] text-slate-500 uppercase font-semibold">
                          Séance{userMeetingsCount > 1 ? 's' : ''}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-1 text-[10px]">
                      <span className="text-slate-500 font-medium">
                        {currentWeekCode} :
                      </span>
                      <div className="flex items-center gap-1">
                        {tsBadge && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full font-semibold border ${tsBadge.cls}`}
                          >
                            {tsBadge.label}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold border ${
                            hasSubmittedCurrentWeek
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                          }`}
                        >
                          {hasSubmittedCurrentWeek ? '✓ Soumis' : 'En attente'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section className="bg-white rounded-2xl p-5 border border-slate-200/90 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-100 gap-2">
              <div>
                <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                  Synthèse des Livrables Contractuels &amp; Transmissions Officielles (PSI / ABMS)
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Suivi temps réel des livrables Fixed Amount Award (FAA), rapports d&apos;étapes et approbations
                </p>
              </div>
              <Link
                href="/livrables"
                className="text-xs text-teal-700 font-semibold hover:underline shrink-0"
              >
                Consulter tous les livrables &rarr;
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div className="p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40">
                <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                  Transmis à PSI / ABMS
                </span>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {reportingStats.transmittedDeliverables}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Livrable(s) officiel(s) déposé(s)</p>
              </div>

              <div className="p-4 rounded-xl border border-teal-200/80 bg-teal-50/40">
                <span className="text-[10px] font-bold text-teal-800 uppercase tracking-wider">
                  En Revue / Validation
                </span>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {reportingStats.pendingDeliverables}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">En cours de contrôle qualité S&amp;E</p>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
                <span className="text-[10px] font-bold text-slate-600 uppercase tracking-wider">
                  Périmètre Contractuel Total
                </span>
                <div className="text-2xl font-extrabold text-slate-900 mt-1">
                  {reportingStats.totalDeliverables}
                </div>
                <p className="text-[11px] text-slate-500 mt-1">Livrables inscrits au contrat FAA</p>
              </div>
            </div>
          </section>
        )}
      </div>
    </ModuleGuard>
  );
}
