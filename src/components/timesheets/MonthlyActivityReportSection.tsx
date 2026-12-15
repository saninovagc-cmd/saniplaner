'use client';

import React, { useMemo, useState } from 'react';
import { useApp } from '@/context/AppContext';
import {
  MonthlyActivityReport,
  MonthlyReportActivityRow,
  MonthlyReportB09A7Row,
  MonthlyReportB13DeliverableRow,
  MonthlyReportDifficultyRow,
  MonthlyReportOperationalIndicatorRow,
  MonthlyReportStatus,
  isBoardMember,
  isReadOnlyRole,
  isOperationalStaff,
} from '@/types';
import { FISCAL_MONTHS, FISCAL_QUARTERS } from '@/lib/fiscal-weeks';
import { InterventionZoneSelector } from '@/components/InterventionZoneSelector';
import { canUserApproveTimesheet, getTimesheetApprover } from '@/lib/timesheet-export';
import {
  PTA_SUGGESTED_CODES,
  computeB09RowRate,
  computeB09Totals,
  createEmptyOperationalIndicators,
  exportMonthlyActivityReportToPdf,
  exportMonthlyReportsListToExcel,
  getFiscalQuarterFromMonth,
  mergeOperationalIndicators,
} from '@/lib/monthly-report-export';

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

const makeEmptyActivity = (): MonthlyReportActivityRow => ({
  id: uid('act'),
  code_pta: '',
  activity: '',
  location_zone: '',
  dates: '',
  result_output: '',
});

const makeEmptyB09Row = (): MonthlyReportB09A7Row => ({
  id: uid('b09'),
  department: '',
  health_zone: '',
  structure: '',
  expected_reports: '',
  on_time_reports: '',
  comment: '',
});

const makeEmptyB13Row = (): MonthlyReportB13DeliverableRow => ({
  id: uid('b13'),
  deliverable: '',
  planned_date: '',
  actual_date: '',
  timeliness_status: '',
  proof: '',
});

const makeEmptyDifficulty = (): MonthlyReportDifficultyRow => ({
  id: uid('diff'),
  difficulty: '',
  effect: '',
  solution: '',
  support_needed: '',
});

const STATUS_META: Record<
  MonthlyReportStatus,
  { label: string; badgeClass: string }
> = {
  BROUILLON: {
    label: 'Brouillon',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
  },
  SOUMIS: {
    label: 'Soumis (Attente validation)',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  VALIDE: {
    label: 'Validé',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  REJETE: {
    label: 'Rejeté / À corriger',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
};

export interface MonthlyActivityReportSectionProps {
  selectedMonthId?: string;
  onSelectMonthId?: (monthId: string) => void;
}

export default function MonthlyActivityReportSection({
  selectedMonthId: parentMonthId,
  onSelectMonthId: onParentMonthChange,
}: MonthlyActivityReportSectionProps) {
  const {
    monthlyReports,
    createOrUpdateMonthlyReport,
    submitMonthlyReport,
    validateMonthlyReport,
    rejectMonthlyReport,
    deleteMonthlyReport,
    users,
    currentUser,
  } = useApp();

  // Filtres supérieurs (communs + filtre personnel dédié Chef de projet / Direction / Superviseurs)
  const [localMonthId, setLocalMonthId] = useState<string>(parentMonthId || 'ALL');
  const filterMonthId = parentMonthId !== undefined ? parentMonthId : localMonthId;
  const setFilterMonthId = (val: string) => {
    setLocalMonthId(val);
    if (onParentMonthChange) onParentMonthChange(val);
  };

  const [selectedQuarter, setSelectedQuarter] = useState<string>('ALL');
  const [selectedExpert, setSelectedExpert] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [selectedFocus, setSelectedFocus] = useState<'ALL' | 'B09' | 'B13' | 'DIFFICULTIES'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'TOUS' | 'A_VALIDER' | 'MES_RAPPORTS' | 'VALIDES'>('TOUS');

  // Modals (édition / consultation / rejet)
  const [editorOpen, setEditorOpen] = useState(false);
  const [isViewOnly, setIsViewOnly] = useState(false);
  const [lockedMonthSelector, setLockedMonthSelector] = useState(false);
  const [editingReportId, setEditingReportId] = useState<string | null>(null);

  const [formExpertId, setFormExpertId] = useState<string>(currentUser?.id || 'usr-dir');
  const [formMonthId, setFormMonthId] = useState<string>('2026-11');
  const [formZone, setFormZone] = useState<string>('');
  const [formHighlights, setFormHighlights] = useState<string>('');
  const [formActivities, setFormActivities] = useState<MonthlyReportActivityRow[]>([makeEmptyActivity()]);
  const [formB09Rows, setFormB09Rows] = useState<MonthlyReportB09A7Row[]>([makeEmptyB09Row()]);
  const [formB13Rows, setFormB13Rows] = useState<MonthlyReportB13DeliverableRow[]>([makeEmptyB13Row()]);
  const [formOpIndicators, setFormOpIndicators] = useState<MonthlyReportOperationalIndicatorRow[]>(
    createEmptyOperationalIndicators()
  );
  const [formDifficulties, setFormDifficulties] = useState<MonthlyReportDifficultyRow[]>([makeEmptyDifficulty()]);
  const [opGroupFilter, setOpGroupFilter] = useState<'ALL' | 'B09' | 'B13' | 'FILLED'>('ALL');
  const [formError, setFormError] = useState<string>('');

  const [rejectModalReport, setRejectModalReport] = useState<MonthlyActivityReport | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('');

  // Rôles & Habilitations
  const isBoard = isBoardMember(currentUser);
  const isReadOnly = isReadOnlyRole(currentUser);
  const isDirection =
    currentUser?.role === 'direction' ||
    currentUser?.id === 'usr-dir' ||
    currentUser?.is_super_admin === true;
  const isSE = currentUser?.role === 'se_specialist' || currentUser?.id === 'usr-se';

  const staffMembers = useMemo(
    () =>
      users.filter(
        u => isOperationalStaff(u)
      ),
    [users]
  );

  const canFilterByPersonnel = useMemo(() => {
    if (!currentUser) return false;
    if (isDirection || isSE || isBoard) return true;
    return staffMembers.some(
      u =>
        u.id !== currentUser.id &&
        canUserApproveTimesheet(currentUser.id, u.id, currentUser.role, users)
    );
  }, [currentUser, isDirection, isSE, isBoard, staffMembers, users]);

  const canValidateReport = (report: MonthlyActivityReport): boolean => {
    if (!currentUser || isReadOnly) return false;
    if (report.expert_id === currentUser.id && !isDirection) return false;
    if (isDirection || isSE) return true;
    return canUserApproveTimesheet(currentUser.id, report.expert_id, currentUser.role, users);
  };

  // Portée visible : Chef de projet / Direction / S&E / Superviseurs voient l'équipe ; autres agents voient leurs rapports
  const accessibleReports = useMemo(() => {
    if (!currentUser) return [];
    if (canFilterByPersonnel) return monthlyReports;
    return monthlyReports.filter(r => r.expert_id === currentUser.id);
  }, [monthlyReports, currentUser, canFilterByPersonnel]);

  const pendingForMe = useMemo(() => {
    if (!currentUser) return [];
    return accessibleReports.filter(
      r => r.status === 'SOUMIS' && r.expert_id !== currentUser.id && canValidateReport(r)
    );
  }, [accessibleReports, currentUser, isDirection, isSE, users]);

  // Mois de référence pour le bandeau personnel et la matrice de suivi des soumissions
  const trackingMonthId = filterMonthId !== 'ALL' ? filterMonthId : '2026-11';
  const [trackYear, trackMonth] = useMemo(() => {
    const parts = trackingMonthId.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 11];
  }, [trackingMonthId]);
  const trackingMonthConfig = useMemo(
    () => FISCAL_MONTHS.find(m => m.id === trackingMonthId) || FISCAL_MONTHS[2],
    [trackingMonthId]
  );

  const myTrackingReport = useMemo(() => {
    if (!currentUser) return undefined;
    return monthlyReports.find(
      r =>
        r.expert_id === currentUser.id &&
        r.period_year === trackYear &&
        r.period_month === trackMonth
    );
  }, [monthlyReports, currentUser, trackYear, trackMonth]);

  // Suivi des soumissions de tout le personnel sur le mois suivi (Chef de projet / Direction)
  const teamTrackingStatus = useMemo(() => {
    return staffMembers.map(member => {
      const rep = monthlyReports.find(
        r =>
          r.expert_id === member.id &&
          r.period_year === trackYear &&
          r.period_month === trackMonth
      );
      return { member, report: rep };
    });
  }, [staffMembers, monthlyReports, trackYear, trackMonth]);

  // Application de tous les filtres
  const filteredReports = useMemo(() => {
    let base: MonthlyActivityReport[] = accessibleReports;

    if (activeTab === 'A_VALIDER') {
      base = pendingForMe;
    } else if (activeTab === 'MES_RAPPORTS') {
      base = accessibleReports.filter(r => r.expert_id === (currentUser?.id || ''));
    } else if (activeTab === 'VALIDES') {
      base = accessibleReports.filter(r => r.status === 'VALIDE');
    }

    const q = searchQuery.trim().toLowerCase();

    return base.filter(r => {
      // Filtre Mois (FY27)
      if (filterMonthId !== 'ALL') {
        const repMonthId = `${r.period_year}-${String(r.period_month).padStart(2, '0')}`;
        if (repMonthId !== filterMonthId) return false;
      }

      // Filtre Trimestre
      if (selectedQuarter !== 'ALL') {
        const repQuarter = r.quarter || getFiscalQuarterFromMonth(r.period_month);
        if (repQuarter !== selectedQuarter) return false;
      }

      // Filtre Personnel (Chef de projet / superviseurs)
      if (selectedExpert !== 'ALL' && r.expert_id !== selectedExpert) {
        return false;
      }

      // Filtre Statut
      if (selectedStatus !== 'ALL' && r.status !== selectedStatus) {
        return false;
      }

      // Filtre Volet / Jalon
      if (selectedFocus === 'B09') {
        const hasB09Activity = (r.activities || []).some(a =>
          (a.code_pta || '').toUpperCase().includes('B09')
        );
        const hasB09A7 = (r.b09_a7_rows || []).some(
          x => x.structure || x.health_zone || x.expected_reports !== ''
        );
        const hasB09Op = (r.operational_indicators || []).some(
          i => i.group === 'B09' && (i.realized_month.trim() !== '' && i.realized_month.trim() !== '–')
        );
        if (!hasB09Activity && !hasB09A7 && !hasB09Op) return false;
      } else if (selectedFocus === 'B13') {
        const hasB13Activity = (r.activities || []).some(a =>
          (a.code_pta || '').toUpperCase().includes('B13')
        );
        const hasB13Deliv = (r.b13_deliverable_rows || []).some(x => x.deliverable.trim() !== '');
        const hasB13Op = (r.operational_indicators || []).some(
          i => i.group === 'B13' && (i.realized_month.trim() !== '' && i.realized_month.trim() !== '–')
        );
        if (!hasB13Activity && !hasB13Deliv && !hasB13Op) return false;
      } else if (selectedFocus === 'DIFFICULTIES') {
        const hasDiff = (r.difficulties || []).some(d => d.difficulty.trim() !== '');
        if (!hasDiff) return false;
      }

      // Recherche mot-clé
      if (q) {
        const expert = users.find(u => u.id === r.expert_id);
        const haystack = [
          expert?.full_name || '',
          expert?.title || '',
          r.expert_name || '',
          r.zone_or_department || '',
          r.month_name || '',
          r.highlights || '',
          ...(r.activities || []).flatMap(a => [a.code_pta, a.activity, a.location_zone, a.result_output]),
          ...(r.difficulties || []).flatMap(d => [d.difficulty, d.solution, d.support_needed]),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    accessibleReports,
    activeTab,
    pendingForMe,
    currentUser,
    filterMonthId,
    selectedQuarter,
    selectedExpert,
    selectedStatus,
    selectedFocus,
    searchQuery,
    users,
  ]);

  // KPIs
  const totalCount = filteredReports.length;
  const validatedCount = filteredReports.filter(r => r.status === 'VALIDE').length;
  const submittedCount = filteredReports.filter(r => r.status === 'SOUMIS').length;
  const draftOrRejectCount = filteredReports.filter(
    r => r.status === 'BROUILLON' || r.status === 'REJETE'
  ).length;

  const handleResetFilters = () => {
    setFilterMonthId('ALL');
    setSelectedQuarter('ALL');
    setSelectedExpert('ALL');
    setSelectedStatus('ALL');
    setSelectedFocus('ALL');
    setSearchQuery('');
  };

  // Ouverture du formulaire modal (création, édition ou consultation)
  const loadReportIntoForm = (report: MonthlyActivityReport | null, expertId: string, monthId: string) => {
    const expert = users.find(u => u.id === expertId) || currentUser;
    setFormExpertId(expertId);
    setFormMonthId(monthId);
    setFormError('');
    setOpGroupFilter('ALL');

    if (report) {
      setEditingReportId(report.id);
      setFormZone(
        report.zone_or_department ||
          expert?.base_location ||
          expert?.assigned_departments?.join(', ') ||
          'National'
      );
      setFormHighlights(report.highlights || '');
      setFormActivities(
        report.activities && report.activities.length > 0
          ? report.activities
          : [makeEmptyActivity()]
      );
      setFormB09Rows(
        report.b09_a7_rows && report.b09_a7_rows.length > 0
          ? report.b09_a7_rows
          : [makeEmptyB09Row()]
      );
      setFormB13Rows(
        report.b13_deliverable_rows && report.b13_deliverable_rows.length > 0
          ? report.b13_deliverable_rows
          : [makeEmptyB13Row()]
      );
      setFormOpIndicators(mergeOperationalIndicators(report.operational_indicators));
      setFormDifficulties(
        report.difficulties && report.difficulties.length > 0
          ? report.difficulties
          : [makeEmptyDifficulty()]
      );
    } else {
      setEditingReportId(null);
      setFormZone(
        expert?.base_location || expert?.assigned_departments?.join(', ') || 'National'
      );
      setFormHighlights('');
      setFormActivities([makeEmptyActivity()]);
      setFormB09Rows([makeEmptyB09Row()]);
      setFormB13Rows([makeEmptyB13Row()]);
      setFormOpIndicators(createEmptyOperationalIndicators());
      setFormDifficulties([makeEmptyDifficulty()]);
    }
  };

  const handleOpenReportModal = (existing?: MonthlyActivityReport, viewOnly = false, targetExpertId?: string) => {
    setIsViewOnly(viewOnly);
    setLockedMonthSelector(Boolean(existing));
    const defaultExpertId = existing ? existing.expert_id : targetExpertId || currentUser?.id || 'usr-dir';
    const defaultMonthId = existing
      ? `${existing.period_year}-${String(existing.period_month).padStart(2, '0')}`
      : filterMonthId !== 'ALL'
      ? filterMonthId
      : '2026-11';
    const [y, m] = defaultMonthId.split('-').map(Number);
    const resolved =
      existing ||
      monthlyReports.find(
        r => r.expert_id === defaultExpertId && r.period_year === y && r.period_month === m
      ) ||
      null;

    loadReportIntoForm(resolved, defaultExpertId, defaultMonthId);
    setEditorOpen(true);
  };

  const handleFormMonthOrExpertChange = (nextExpertId: string, nextMonthId: string) => {
    if (lockedMonthSelector || isViewOnly) return;
    const [y, m] = nextMonthId.split('-').map(Number);
    const existing =
      monthlyReports.find(
        r => r.expert_id === nextExpertId && r.period_year === y && r.period_month === m
      ) || null;
    loadReportIntoForm(existing, nextExpertId, nextMonthId);
  };

  const handleSaveReport = (andSubmit: boolean) => {
    const cleanActivities = formActivities.filter(
      a => a.code_pta.trim() || a.activity.trim() || a.location_zone.trim() || a.dates.trim() || a.result_output.trim()
    );
    const cleanB09 = formB09Rows.filter(
      r =>
        r.department.trim() ||
        r.health_zone.trim() ||
        r.structure.trim() ||
        r.expected_reports !== '' ||
        r.on_time_reports !== '' ||
        r.comment.trim()
    );
    const cleanB13 = formB13Rows.filter(
      r =>
        r.deliverable.trim() ||
        r.planned_date.trim() ||
        r.actual_date.trim() ||
        r.timeliness_status !== '' ||
        r.proof.trim()
    );
    const cleanDiffs = formDifficulties.filter(
      d => d.difficulty.trim() || d.effect.trim() || d.solution.trim() || d.support_needed.trim()
    );
    const hasAnyOp = formOpIndicators.some(
      i => i.realized_month.trim() !== '' || i.cumulative.trim() !== '' || i.comment_proof.trim() !== ''
    );

    if (
      andSubmit &&
      !formHighlights.trim() &&
      cleanActivities.length === 0 &&
      cleanB09.length === 0 &&
      cleanB13.length === 0 &&
      !hasAnyOp
    ) {
      setFormError(
        'Veuillez renseigner au minimum les faits marquants du mois ou au moins une activité/contribution avant de soumettre le rapport.'
      );
      return;
    }

    const [y, m] = formMonthId.split('-').map(Number);
    const monthConfig = FISCAL_MONTHS.find(x => x.id === formMonthId) || FISCAL_MONTHS[2];
    const expert = users.find(u => u.id === formExpertId) || currentUser;
    const existing = monthlyReports.find(
      r => r.id === editingReportId || (r.expert_id === formExpertId && r.period_year === y && r.period_month === m)
    );
    const nowIso = new Date().toISOString();
    const today = nowIso.substring(0, 10);

    const payload: MonthlyActivityReport = {
      id: existing?.id || `rep-${y}-${String(m).padStart(2, '0')}-${formExpertId}`,
      expert_id: formExpertId,
      expert_name: expert?.full_name || existing?.expert_name,
      expert_title: expert?.title || existing?.expert_title,
      zone_or_department: formZone.trim() || expert?.base_location || 'National',
      period_month: m,
      period_year: y,
      month_name: monthConfig.label,
      quarter: (monthConfig.quarter as 'T1' | 'T2' | 'T3' | 'T4') || getFiscalQuarterFromMonth(m),
      status: andSubmit
        ? 'SOUMIS'
        : existing?.status === 'VALIDE' && isDirection
        ? 'VALIDE'
        : 'BROUILLON',
      submission_date: andSubmit ? today : existing?.submission_date,
      validated_by: andSubmit ? undefined : existing?.validated_by,
      validation_date: andSubmit ? undefined : existing?.validation_date,
      rejection_reason: undefined,
      highlights: formHighlights.trim(),
      activities: cleanActivities,
      b09_a7_rows: cleanB09,
      b13_deliverable_rows: cleanB13,
      operational_indicators: formOpIndicators,
      difficulties: cleanDiffs,
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    };

    createOrUpdateMonthlyReport(payload);
    setEditorOpen(false);
  };

  const formB09Totals = useMemo(() => computeB09Totals(formB09Rows), [formB09Rows]);

  const displayedOpIndicators = useMemo(() => {
    if (opGroupFilter === 'B09') return formOpIndicators.filter(i => i.group === 'B09');
    if (opGroupFilter === 'B13') return formOpIndicators.filter(i => i.group === 'B13');
    if (opGroupFilter === 'FILLED') {
      return formOpIndicators.filter(
        i => i.realized_month.trim() !== '' || i.cumulative.trim() !== '' || i.comment_proof.trim() !== ''
      );
    }
    return formOpIndicators;
  }, [formOpIndicators, opGroupFilter]);

  const handleUpdateOpField = (
    code: string,
    field: keyof MonthlyReportOperationalIndicatorRow,
    value: string
  ) => {
    setFormOpIndicators(prev =>
      prev.map(row => (row.code === code ? { ...row, [field]: value } : row))
    );
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalReport) return;
    rejectMonthlyReport(
      rejectModalReport.id,
      rejectionReason.trim() || 'Compléments ou justificatifs attendus selon observations'
    );
    setRejectModalReport(null);
    setRejectionReason('');
  };

  const formExpert = users.find(u => u.id === formExpertId) || currentUser;

  return (
    <div className="space-y-5 font-sans">
      {/* BARRE DE FILTRES EN HAUT (COMMUNE + FILTRE PERSONNEL CHEF DE PROJET) */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <span>Filtres &amp; Actions — Rapport d&apos;activité mensuel</span>
              <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-mono">
                Modèle Saninova AFGHS v2
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {canFilterByPersonnel
                ? 'Filtrez par mois, trimestre, personnel ou statut pour suivre les soumissions et valider les rapports.'
                : 'Renseignez et soumettez votre rapport individuel chaque mois selon le canevas officiel AFGHS B09/B13.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                exportMonthlyReportsListToExcel(
                  filteredReports,
                  users,
                  filterMonthId === 'ALL' ? 'FY27' : filterMonthId
                )
              }
              className="px-2.5 py-1.5 border border-slate-300 hover:bg-slate-50 rounded-lg text-slate-700 text-xs font-semibold transition"
            >
              Export Excel Liste
            </button>

            {!isReadOnly ? (
              <button
                type="button"
                onClick={() => handleOpenReportModal(undefined, false, currentUser?.id)}
                className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold shadow-xs transition"
              >
                + Rédiger mon Rapport Mensuel
              </button>
            ) : (
              <span className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                Supervision Globale (Lecture seule)
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
          {/* Mois */}
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Mois (FY27)
            </label>
            <select
              value={filterMonthId}
              onChange={(e) => setFilterMonthId(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-900 outline-none focus:border-teal-700"
            >
              {FISCAL_MONTHS.map(m => (
                <option key={m.id} value={m.id}>
                  {m.label} {m.quarter !== 'ALL' ? `(${m.quarter})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Trimestre */}
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Trimestre
            </label>
            <select
              value={selectedQuarter}
              onChange={(e) => setSelectedQuarter(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-medium text-slate-800 outline-none focus:border-teal-700"
            >
              {FISCAL_QUARTERS.map(q => (
                <option key={q.id} value={q.id}>
                  {q.id === 'ALL' ? 'Tous les trimestres' : q.label.split('(')[0].trim()}
                </option>
              ))}
            </select>
          </div>

          {/* Personnel (Chef de projet / Direction / S&E / Superviseurs) */}
          {canFilterByPersonnel && (
            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                Personnel
              </label>
              <select
                value={selectedExpert}
                onChange={(e) => setSelectedExpert(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-semibold text-slate-900 outline-none focus:border-teal-700"
              >
                <option value="ALL">Tout le personnel ({staffMembers.length})</option>
                {staffMembers.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Statut */}
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Statut
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-medium text-slate-800 outline-none focus:border-teal-700"
            >
              <option value="ALL">Tous les statuts</option>
              <option value="BROUILLON">Brouillon</option>
              <option value="SOUMIS">Soumis (Attente validation)</option>
              <option value="VALIDE">Validé</option>
              <option value="REJETE">Rejeté / À corriger</option>
            </select>
          </div>

          {/* Jalon / Volet */}
          <div>
            <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
              Jalon / Volet
            </label>
            <select
              value={selectedFocus}
              onChange={(e) => setSelectedFocus(e.target.value as any)}
              className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-medium text-slate-800 outline-none focus:border-teal-700"
            >
              <option value="ALL">Tous (B09 &amp; B13)</option>
              <option value="B09">Contribution B09 (eSIGL)</option>
              <option value="B13">Contribution B13 (Quantif / POA)</option>
              <option value="DIFFICULTIES">Avec difficultés signalées</option>
            </select>
          </div>

          {/* Recherche + Reset */}
          <div className="flex items-center gap-1.5">
            <div className="flex-1">
              <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                Recherche
              </label>
              <input
                type="text"
                placeholder="Mot-clé, code PTA..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-medium outline-none focus:border-teal-700"
              />
            </div>
            <button
              type="button"
              onClick={handleResetFilters}
              className="mt-4 px-2.5 py-1.5 border border-slate-300 hover:bg-slate-100 rounded-lg text-[11px] font-bold text-slate-600 transition shrink-0"
              title="Réinitialiser les filtres"
            >
              Réinit.
            </button>
          </div>
        </div>
      </div>

      {/* BANDEAU PERSONNEL : ÉTAT DE MON RAPPORT MENSUEL */}
      {currentUser && !isReadOnly && (
        <div
          className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            myTrackingReport?.status === 'VALIDE'
              ? 'bg-emerald-50/80 border-emerald-200'
              : myTrackingReport?.status === 'SOUMIS'
              ? 'bg-blue-50/80 border-blue-200'
              : myTrackingReport?.status === 'REJETE'
              ? 'bg-rose-50/80 border-rose-200'
              : 'bg-amber-50/80 border-amber-300'
          }`}
        >
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-900">
                Mon rapport d&apos;activité — {trackingMonthConfig.label}
              </span>
              {myTrackingReport ? (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    STATUS_META[myTrackingReport.status].badgeClass
                  }`}
                >
                  {STATUS_META[myTrackingReport.status].label}
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-200 text-amber-950 border border-amber-300">
                  Non encore rédigé
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600">
              {myTrackingReport?.status === 'VALIDE'
                ? `Validé par ${myTrackingReport.validated_by || 'la Coordination'} le ${myTrackingReport.validation_date || '-'}.`
                : myTrackingReport?.status === 'SOUMIS'
                ? `Transmis le ${myTrackingReport.submission_date || '-'} — en attente de validation.`
                : myTrackingReport?.status === 'REJETE'
                ? `Correction demandée : ${myTrackingReport.rejection_reason || 'Voir observations'}`
                : myTrackingReport?.status === 'BROUILLON'
                ? 'Un brouillon est enregistré. Complétez-le puis soumettez-le pour validation mensuelle.'
                : 'Chaque membre du personnel doit renseigner et soumettre son rapport individuel chaque mois.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {myTrackingReport ? (
              <>
                <button
                  type="button"
                  onClick={() => handleOpenReportModal(myTrackingReport, true)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition"
                >
                  Voir
                </button>
                {(myTrackingReport.status === 'BROUILLON' || myTrackingReport.status === 'REJETE') && (
                  <button
                    type="button"
                    onClick={() => handleOpenReportModal(myTrackingReport, false)}
                    className="px-3 py-1.5 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold transition"
                  >
                    Compléter &amp; Soumettre
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenReportModal(undefined, false, currentUser.id)}
                className="px-3.5 py-1.5 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold shadow-xs transition"
              >
                + Rédiger mon rapport ({trackingMonthConfig.shortLabel})
              </button>
            )}
          </div>
        </div>
      )}

      {/* PANNEAU CHEF DE PROJET : SUIVI DES SOUMISSIONS PAR PERSONNEL */}
      {canFilterByPersonnel && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-700">
              Suivi des soumissions du personnel — {trackingMonthConfig.label}
            </h3>
            <span className="text-[11px] text-slate-500">
              Cliquez sur un membre du personnel pour filtrer ses rapports
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {teamTrackingStatus.map(({ member, report }) => {
              const isFiltered = selectedExpert === member.id;
              const chipTone = report
                ? report.status === 'VALIDE'
                  ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                  : report.status === 'SOUMIS'
                  ? 'bg-blue-50 text-blue-900 border-blue-300'
                  : report.status === 'REJETE'
                  ? 'bg-rose-50 text-rose-900 border-rose-300'
                  : 'bg-slate-100 text-slate-800 border-slate-300'
                : 'bg-amber-50 text-amber-900 border-amber-200';
              const statusShort = report
                ? report.status === 'VALIDE'
                  ? 'Validé'
                  : report.status === 'SOUMIS'
                  ? 'Soumis'
                  : report.status === 'REJETE'
                  ? 'À corriger'
                  : 'Brouillon'
                : 'Manquant';

              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() =>
                    setSelectedExpert(prev => (prev === member.id ? 'ALL' : member.id))
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition flex items-center gap-1.5 ${chipTone} ${
                    isFiltered ? 'ring-2 ring-teal-700 font-bold' : 'hover:opacity-90'
                  }`}
                  title={`${member.full_name} (${member.title}) : ${statusShort}`}
                >
                  <span>{member.full_name}</span>
                  <span className="text-[10px] opacity-80 font-mono">&bull; {statusShort}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ONGLETS DE VUE */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {canFilterByPersonnel && !isReadOnly && (
          <button
            type="button"
            onClick={() => setActiveTab('A_VALIDER')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 ${
              activeTab === 'A_VALIDER'
                ? 'bg-amber-700 text-white shadow-xs'
                : pendingForMe.length > 0
                ? 'bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-300'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <span>À valider</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                activeTab === 'A_VALIDER'
                  ? 'bg-white text-amber-800'
                  : pendingForMe.length > 0
                  ? 'bg-amber-600 text-white'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {pendingForMe.length}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('TOUS')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
            activeTab === 'TOUS'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <span>{canFilterByPersonnel ? 'Tous les rapports' : 'Mes rapports'}</span>
          <span className="text-[10px] px-1.5 rounded bg-slate-100 text-slate-700 font-mono">
            {accessibleReports.length}
          </span>
        </button>

        {canFilterByPersonnel && !isReadOnly && (
          <button
            type="button"
            onClick={() => setActiveTab('MES_RAPPORTS')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
              activeTab === 'MES_RAPPORTS'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <span>Mes rapports</span>
            <span className="text-[10px] px-1.5 rounded bg-slate-100 text-slate-700 font-mono">
              {accessibleReports.filter(r => r.expert_id === (currentUser?.id || '')).length}
            </span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('VALIDES')}
          className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
            activeTab === 'VALIDES'
              ? 'bg-emerald-700 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
          }`}
        >
          <span>Validés</span>
          <span className="text-[10px] px-1.5 rounded bg-slate-100 text-slate-700 font-mono">
            {accessibleReports.filter(r => r.status === 'VALIDE').length}
          </span>
        </button>
      </div>

      {/* CARTES KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Rapports Filtrés</p>
          <div className="flex items-baseline justify-between mt-1">
            <h3 className="text-2xl font-bold text-slate-900">{totalCount}</h3>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
              {filterMonthId === 'ALL' ? 'FY27' : trackingMonthConfig.shortLabel}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">Rapports individuels selon les filtres actifs</p>
        </div>

        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Validés</p>
          <div className="flex items-baseline justify-between mt-1">
            <h3 className="text-2xl font-bold text-emerald-700">{validatedCount}</h3>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
              Approuvés
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">Validés par la coordination / S&amp;E</p>
        </div>

        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Soumis (En attente)</p>
          <div className="flex items-baseline justify-between mt-1">
            <h3 className="text-2xl font-bold text-blue-700">{submittedCount}</h3>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
              Revue requise
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">En attente de validation chef de projet</p>
        </div>

        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Brouillons / À corriger</p>
          <div className="flex items-baseline justify-between mt-1">
            <h3 className="text-2xl font-bold text-amber-700">{draftOrRejectCount}</h3>
            <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
              En saisie
            </span>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">À finaliser et soumettre par l&apos;agent</p>
        </div>
      </div>

      {/* LISTE DES RAPPORTS */}
      <div className="space-y-4">
        {filteredReports.length === 0 ? (
          <div className="bg-white rounded-xl p-10 border border-slate-200 text-center space-y-3">
            <p className="text-xs text-slate-500">
              Aucun rapport d&apos;activité mensuel trouvé pour les critères sélectionnés.
            </p>
            <button
              type="button"
              onClick={() => handleOpenReportModal(undefined, false, currentUser?.id)}
              className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition"
            >
              + Rédiger mon Rapport d&apos;Activité Mensuel
            </button>
          </div>
        ) : (
          filteredReports.map(rep => {
            const expert = users.find(u => u.id === rep.expert_id);
            const isAuthor = (currentUser?.id || '') === rep.expert_id;
            const approver = getTimesheetApprover(rep.expert_id, users);
            const canApproveThis = canValidateReport(rep) && rep.status === 'SOUMIS';
            const canEditThis =
              (isAuthor || isDirection) &&
              (rep.status === 'BROUILLON' || rep.status === 'REJETE' || isDirection);
            const canSubmitThis =
              (isAuthor || isDirection) && (rep.status === 'BROUILLON' || rep.status === 'REJETE');
            const canDeleteThis =
              (isAuthor && rep.status === 'BROUILLON') || isDirection;

            const actCount = (rep.activities || []).filter(a => a.activity || a.code_pta).length;
            const b09Tot = computeB09Totals(rep.b09_a7_rows || []);
            const b13Count = (rep.b13_deliverable_rows || []).filter(d => d.deliverable).length;
            const opFilledCount = (rep.operational_indicators || []).filter(
              i =>
                i.realized_month.trim() !== '' &&
                i.realized_month.trim() !== '–' &&
                i.realized_month.trim() !== '-'
            ).length;
            const diffCount = (rep.difficulties || []).filter(d => d.difficulty).length;

            return (
              <div
                key={rep.id}
                className={`bg-white rounded-xl border p-5 space-y-4 shadow-xs transition ${
                  canApproveThis ? 'border-amber-400 ring-1 ring-amber-300' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                  <div className="flex items-start gap-3">
                    <div className="w-9 h-9 rounded-lg bg-teal-900 text-white font-bold flex items-center justify-center text-xs shrink-0">
                      {(expert?.full_name || rep.expert_name || 'A').charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">
                        {expert?.full_name || rep.expert_name || rep.expert_id}
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        {expert?.title || rep.expert_title || 'Consultant AFGHS'} &bull;{' '}
                        <span className="font-semibold text-slate-800">{rep.month_name}</span> (
                        {rep.quarter || getFiscalQuarterFromMonth(rep.period_month)}) &bull; Zone :{' '}
                        {rep.zone_or_department || expert?.base_location || 'National'}
                      </p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Superviseur / Validation : <strong className="text-slate-600">{approver.name}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2.5 py-1 rounded text-xs font-bold border ${
                        STATUS_META[rep.status].badgeClass
                      }`}
                    >
                      {STATUS_META[rep.status].label}
                    </span>
                  </div>
                </div>

                {rep.status === 'REJETE' && rep.rejection_reason && (
                  <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
                    <strong className="uppercase text-[10px] block">
                      Correction demandée :
                    </strong>
                    {rep.rejection_reason}
                  </div>
                )}

                {/* Faits marquants */}
                <div className="bg-slate-50 rounded-lg border border-slate-200 p-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                    1. Faits marquants du mois
                  </span>
                  <p className="text-xs text-slate-800 whitespace-pre-line leading-relaxed">
                    {rep.highlights || 'Aucun fait marquant saisi.'}
                  </p>
                </div>

                {/* Compteurs des 4 sections */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-teal-50/60 border border-teal-200">
                    <span className="text-[10px] font-bold text-teal-900 uppercase block">
                      2. Activités
                    </span>
                    <span className="text-sm font-bold text-teal-950 font-mono">{actCount} ligne(s)</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-cyan-50/60 border border-cyan-200">
                    <span className="text-[10px] font-bold text-cyan-900 uppercase block">
                      3.1 B09 (A7 à temps)
                    </span>
                    <span className="text-sm font-bold text-cyan-950 font-mono">
                      {b09Tot.expected > 0
                        ? `${b09Tot.onTime}/${b09Tot.expected} (${b09Tot.rateLabel})`
                        : 'Non renseigné'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-indigo-50/60 border border-indigo-200">
                    <span className="text-[10px] font-bold text-indigo-900 uppercase block">
                      3.2 B13 Livrables
                    </span>
                    <span className="text-sm font-bold text-indigo-950 font-mono">
                      {b13Count} livrable(s)
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-100 border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-700 uppercase block">
                      3.3 Suivi opérat.
                    </span>
                    <span className="text-sm font-bold text-slate-900 font-mono">
                      {opFilledCount} / 16
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50/60 border border-amber-200">
                    <span className="text-[10px] font-bold text-amber-900 uppercase block">
                      4. Difficultés
                    </span>
                    <span className="text-sm font-bold text-amber-950 font-mono">
                      {diffCount} signalée(s)
                    </span>
                  </div>
                </div>

                {/* Pied d'actions */}
                <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                    <span>
                      <strong className="text-slate-700">Soumis le :</strong>{' '}
                      {rep.submission_date || 'Non soumis'}
                    </span>
                    {rep.validated_by && (
                      <span>
                        <strong className="text-slate-700">Validé par :</strong> {rep.validated_by}{' '}
                        ({rep.validation_date || '-'})
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenReportModal(rep, true)}
                      className="px-3 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded font-bold transition"
                    >
                      Voir
                    </button>

                    <button
                      type="button"
                      onClick={() => exportMonthlyActivityReportToPdf(rep, expert)}
                      className="px-3 py-1 bg-slate-700 hover:bg-slate-800 text-white rounded font-bold transition"
                    >
                      PDF Officiel
                    </button>

                    {canEditThis && (
                      <button
                        type="button"
                        onClick={() => handleOpenReportModal(rep, false)}
                        className="px-3 py-1 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded font-bold transition"
                      >
                        Modifier
                      </button>
                    )}

                    {canSubmitThis && (
                      <button
                        type="button"
                        onClick={() => submitMonthlyReport(rep.id)}
                        className="px-3 py-1 bg-blue-700 hover:bg-blue-800 text-white rounded font-bold transition"
                      >
                        Soumettre
                      </button>
                    )}

                    {canApproveThis && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            validateMonthlyReport(rep.id, currentUser?.full_name || 'Chef de Projet')
                          }
                          className="px-3 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded font-bold transition"
                        >
                          Valider le Rapport
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectModalReport(rep);
                            setRejectionReason('');
                          }}
                          className="px-3 py-1 border border-rose-200 text-rose-700 hover:bg-rose-50 rounded font-bold transition"
                        >
                          Demander Correction
                        </button>
                      </>
                    )}

                    {canDeleteThis && (
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Supprimer définitivement le rapport mensuel de ${expert?.full_name || rep.expert_name} (${rep.month_name}) ?`
                            )
                          ) {
                            deleteMonthlyReport(rep.id);
                          }
                        }}
                        className="px-2.5 py-1 border border-slate-200 text-slate-500 hover:text-rose-700 hover:border-rose-200 rounded font-semibold transition"
                      >
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ===================================================================== */}
      {/* MODAL FORMULAIRE / CONSULTATION DU RAPPORT MENSUEL D'ACTIVITÉS       */}
      {/* Conforme à Modele_Rapport_mensuel_individuel_Saninova_AFGHS_v2.docx   */}
      {/* ===================================================================== */}
      {editorOpen && (
        <div className="fixed inset-0 bg-slate-900/65 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-6xl max-h-[95vh] flex flex-col overflow-hidden">
            {/* Header Modal */}
            <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40 uppercase">
                    SANINOVA GLOBAL CONSULTING &bull; AFGHS B09/B13
                  </span>
                  <span className="text-[11px] text-slate-300">
                    {formExpert?.full_name} &bull; {formExpert?.title}
                  </span>
                </div>
                <h3 className="text-sm sm:text-base font-bold mt-1">
                  {isViewOnly
                    ? 'Consultation — Rapport Mensuel d’Activités Individuel'
                    : 'RAPPORT MENSUEL D’ACTIVITÉS INDIVIDUEL'}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Projet AFGHS – Bénin · Appui technique aux jalons B09 (rapportage LMIS) et B13 (quantification / plans de distribution)
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isDirection && !lockedMonthSelector && !isViewOnly && (
                  <select
                    value={formExpertId}
                    onChange={(e) => handleFormMonthOrExpertChange(e.target.value, formMonthId)}
                    className="text-xs border border-slate-700 rounded px-2.5 py-1.5 bg-slate-800 text-white font-semibold outline-none max-w-[190px]"
                    title="Sélectionner l'agent"
                  >
                    {staffMembers.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.full_name}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  disabled={isViewOnly || lockedMonthSelector}
                  value={formMonthId}
                  onChange={(e) => handleFormMonthOrExpertChange(formExpertId, e.target.value)}
                  className={`text-xs border border-slate-700 rounded px-2.5 py-1.5 bg-slate-800 text-white font-semibold outline-none ${
                    isViewOnly || lockedMonthSelector ? 'opacity-70 cursor-not-allowed' : ''
                  }`}
                >
                  {FISCAL_MONTHS.filter(m => m.id !== 'ALL').map(m => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.quarter})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="text-slate-400 hover:text-white p-1 text-lg font-bold rounded"
                >
                  &times;
                </button>
              </div>
            </div>

            {/* Corps scrollable */}
            <div className="p-4 sm:p-6 flex-1 overflow-y-auto space-y-6 bg-slate-50/40">
              {formError && (
                <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-800 font-semibold">
                  {formError}
                </div>
              )}

              {/* Zone / Département */}
              <div className="bg-white rounded-lg border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Personnel
                  </span>
                  <span className="font-bold text-slate-900">{formExpert?.full_name}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">
                    Fonction
                  </span>
                  <span className="text-slate-700">{formExpert?.title || 'Consultant AFGHS'}</span>
                </div>
                <div className="sm:col-span-3">
                  {isViewOnly ? (
                    <>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">
                        Département / Zone couverte
                      </span>
                      <span className="text-slate-700 font-medium">{formZone || 'National'}</span>
                    </>
                  ) : (
                    <InterventionZoneSelector
                      compact
                      label="Département / Zone sanitaire couverte"
                      value={formZone}
                      onChange={setFormZone}
                    />
                  )}
                </div>
              </div>

              {/* SECTION 1 : FAITS MARQUANTS DU MOIS */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5 shadow-2xs">
                <div>
                  <h4 className="text-sm font-bold text-teal-900">1. Faits marquants du mois</h4>
                  <p className="text-[11px] text-slate-500">
                    3 à 5 lignes : ce qui a avancé, le principal résultat obtenu, le point qui mérite l’attention de la coordination.
                  </p>
                  <p className="text-[11px] italic text-slate-400">
                    Ex. : Le taux de rapportage à temps de la ZS X est passé de 48 % à 63 % après le coaching de 12 FOSA ; 3 FOSA restent sans connexion.
                  </p>
                </div>
                <textarea
                  rows={4}
                  disabled={isViewOnly}
                  value={formHighlights}
                  onChange={(e) => setFormHighlights(e.target.value)}
                  placeholder="Rédigez ici les faits marquants du mois..."
                  className="w-full text-xs border border-slate-300 rounded-lg p-3 bg-white outline-none focus:border-teal-700 disabled:bg-slate-50"
                />
              </div>

              {/* SECTION 2 : ACTIVITÉS RÉALISÉES */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-teal-900">2. Activités réalisées</h4>
                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => setFormActivities(prev => [...prev, makeEmptyActivity()])}
                      className="px-3 py-1 bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-300 rounded text-xs font-bold transition self-start sm:self-auto"
                    >
                      + Ajouter une activité
                    </button>
                  )}
                </div>

                <datalist id="pta-codes-list">
                  {PTA_SUGGESTED_CODES.map(c => (
                    <option key={c} value={c} />
                  ))}
                </datalist>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse min-w-[760px]">
                    <thead>
                      <tr className="bg-teal-900 text-white text-left">
                        <th className="p-2 border border-teal-800 w-24">Code PTA</th>
                        <th className="p-2 border border-teal-800">Activité réalisée</th>
                        <th className="p-2 border border-teal-800 w-40">Lieu / zone</th>
                        <th className="p-2 border border-teal-800 w-28">Date(s)</th>
                        <th className="p-2 border border-teal-800">Résultat ou produit obtenu</th>
                        {!isViewOnly && <th className="p-2 border border-teal-800 w-10"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {formActivities.map((row, idx) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="p-1.5 border border-slate-200 align-top">
                            <input
                              type="text"
                              list="pta-codes-list"
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'B09.4' : ''}
                              value={row.code_pta}
                              onChange={(e) =>
                                setFormActivities(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, code_pta: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700 font-mono"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <textarea
                              rows={2}
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'Ex: Suivi de la complétude et de la promptitude des rapports A7...' : ''}
                              value={row.activity}
                              onChange={(e) =>
                                setFormActivities(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, activity: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <input
                              type="text"
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'ZS / Département' : ''}
                              value={row.location_zone}
                              onChange={(e) =>
                                setFormActivities(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, location_zone: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <input
                              type="text"
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? '03–28/11' : ''}
                              value={row.dates}
                              onChange={(e) =>
                                setFormActivities(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, dates: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <textarea
                              rows={2}
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'Ex: Taux 48 % → 63 % ; 21 FOSA relancées' : ''}
                              value={row.result_output}
                              onChange={(e) =>
                                setFormActivities(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, result_output: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                            />
                          </td>
                          {!isViewOnly && (
                            <td className="p-1.5 border border-slate-200 text-center align-top">
                              {formActivities.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormActivities(prev => prev.filter(x => x.id !== row.id))
                                  }
                                  className="text-rose-600 hover:text-rose-800 font-bold px-1.5 py-0.5"
                                  title="Supprimer cette ligne"
                                >
                                  &times;
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* SECTION 3 : CONTRIBUTION AUX INDICATEURS */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-5 shadow-2xs">
                <div>
                  <h4 className="text-sm font-bold text-teal-900">3. Contribution aux indicateurs</h4>
                  <p className="text-[11px] text-slate-500">
                    Ne renseigner que les indicateurs sur lesquels vous avez travaillé ce mois-ci. Les chiffres doivent pouvoir être retrouvés dans la source indiquée (extraction eSIGL, historique QAT, document signé…).
                  </p>
                </div>

                {/* 3.1 Indicateur de milestone B09 */}
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-bold text-slate-900">
                        3.1 Indicateur de milestone B09 – Rapports A7 transmis à temps (trimestriel)
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        Calcul : rapports A7 transmis à temps &divide; rapports attendus. Cible : &ge; 70 % par trimestre. Source : extraction eSIGL horodatée. Saisie : RSCO, consolidation : S&amp;E.
                      </p>
                    </div>
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={() => setFormB09Rows(prev => [...prev, makeEmptyB09Row()])}
                        className="px-2.5 py-1 bg-cyan-50 hover:bg-cyan-100 text-cyan-900 border border-cyan-300 rounded text-[11px] font-bold transition shrink-0 self-start sm:self-auto"
                      >
                        + Ajouter une structure
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse min-w-[780px]">
                      <thead>
                        <tr className="bg-teal-800 text-white text-left">
                          <th className="p-2 border border-teal-700 w-32">Département</th>
                          <th className="p-2 border border-teal-700 w-40">Zone sanitaire</th>
                          <th className="p-2 border border-teal-700">Structure (FOSA / DRZ / BZS)</th>
                          <th className="p-2 border border-teal-700 w-24">Attendus</th>
                          <th className="p-2 border border-teal-700 w-24">À temps</th>
                          <th className="p-2 border border-teal-700 w-20 text-center">Taux (%)</th>
                          <th className="p-2 border border-teal-700">Commentaire</th>
                          {!isViewOnly && <th className="p-2 border border-teal-700 w-10"></th>}
                        </tr>
                      </thead>
                      <tbody>
                        {formB09Rows.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50">
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder={idx === 0 ? 'Atlantique' : ''}
                                value={row.department}
                                onChange={(e) =>
                                  setFormB09Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, department: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder={idx === 0 ? 'Abomey-Calavi / Sô-Ava' : ''}
                                value={row.health_zone}
                                onChange={(e) =>
                                  setFormB09Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, health_zone: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder={idx === 0 ? 'CS Glo-Djigbé' : ''}
                                value={row.structure}
                                onChange={(e) =>
                                  setFormB09Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, structure: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="number"
                                min={0}
                                disabled={isViewOnly}
                                value={row.expected_reports}
                                onChange={(e) => {
                                  const v = e.target.value === '' ? '' : Math.max(0, Number(e.target.value));
                                  setFormB09Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, expected_reports: v } : x))
                                  );
                                }}
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none font-mono"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="number"
                                min={0}
                                disabled={isViewOnly}
                                value={row.on_time_reports}
                                onChange={(e) => {
                                  const v = e.target.value === '' ? '' : Math.max(0, Number(e.target.value));
                                  setFormB09Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, on_time_reports: v } : x))
                                  );
                                }}
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none font-mono"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-mono font-bold text-teal-900 bg-slate-50">
                              {computeB09RowRate(row.expected_reports, row.on_time_reports)}
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder={idx === 0 ? 'Saisi le 04/11' : ''}
                                value={row.comment}
                                onChange={(e) =>
                                  setFormB09Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, comment: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            {!isViewOnly && (
                              <td className="p-1.5 border border-slate-200 text-center">
                                {formB09Rows.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFormB09Rows(prev => prev.filter(x => x.id !== row.id))
                                    }
                                    className="text-rose-600 hover:text-rose-800 font-bold px-1"
                                  >
                                    &times;
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                        <tr className="bg-slate-100 font-bold text-slate-800">
                          <td colSpan={3} className="p-2 border border-slate-200">
                            Sous-total de la zone / du département
                          </td>
                          <td className="p-2 border border-slate-200 font-mono">{formB09Totals.expected}</td>
                          <td className="p-2 border border-slate-200 font-mono">{formB09Totals.onTime}</td>
                          <td className="p-2 border border-slate-200 text-center font-mono text-teal-900">
                            {formB09Totals.rateLabel}
                          </td>
                          <td colSpan={!isViewOnly ? 2 : 1} className="p-2 border border-slate-200"></td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 3.2 Indicateur de milestone B13 */}
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-bold text-slate-900">
                        3.2 Indicateur de milestone B13 – Livrables soumis dans les délais (semestriel)
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        Cible : 2 livrables (rapports de quantification / plans de distribution) soumis dans les délais par semestre. Sources : historique QAT, POA signés. Saisie : FASP, consolidation : S&amp;E.
                      </p>
                    </div>
                    {!isViewOnly && (
                      <button
                        type="button"
                        onClick={() => setFormB13Rows(prev => [...prev, makeEmptyB13Row()])}
                        className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-300 rounded text-[11px] font-bold transition shrink-0 self-start sm:self-auto"
                      >
                        + Ajouter un livrable
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse min-w-[740px]">
                      <thead>
                        <tr className="bg-indigo-900 text-white text-left">
                          <th className="p-2 border border-indigo-800">Livrable</th>
                          <th className="p-2 border border-indigo-800 w-32">Date prévue</th>
                          <th className="p-2 border border-indigo-800 w-32">Date réelle</th>
                          <th className="p-2 border border-indigo-800 w-44">Statut</th>
                          <th className="p-2 border border-indigo-800">Preuve (réf. QAT, POA signé…)</th>
                          {!isViewOnly && <th className="p-2 border border-indigo-800 w-10"></th>}
                        </tr>
                      </thead>
                      <tbody>
                        {formB13Rows.map((row, idx) => (
                          <tr key={row.id} className="hover:bg-slate-50">
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder={idx === 0 ? 'Plan d’approvisionnement national ILP – version finale T1' : ''}
                                value={row.deliverable}
                                onChange={(e) =>
                                  setFormB13Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, deliverable: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder="31/12/2026"
                                value={row.planned_date}
                                onChange={(e) =>
                                  setFormB13Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, planned_date: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder="20/12/2026"
                                value={row.actual_date}
                                onChange={(e) =>
                                  setFormB13Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, actual_date: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <div className="flex items-center gap-2 text-[11px]">
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="radio"
                                    disabled={isViewOnly}
                                    name={`timeliness-${row.id}`}
                                    checked={row.timeliness_status === 'A_TEMPS'}
                                    onChange={() =>
                                      setFormB13Rows(prev =>
                                        prev.map(x =>
                                          x.id === row.id ? { ...x, timeliness_status: 'A_TEMPS' } : x
                                        )
                                      )
                                    }
                                  />
                                  <span className="font-semibold text-emerald-800">À temps</span>
                                </label>
                                <label className="flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="radio"
                                    disabled={isViewOnly}
                                    name={`timeliness-${row.id}`}
                                    checked={row.timeliness_status === 'EN_RETARD'}
                                    onChange={() =>
                                      setFormB13Rows(prev =>
                                        prev.map(x =>
                                          x.id === row.id ? { ...x, timeliness_status: 'EN_RETARD' } : x
                                        )
                                      )
                                    }
                                  />
                                  <span className="font-semibold text-rose-700">En retard</span>
                                </label>
                              </div>
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <input
                                type="text"
                                disabled={isViewOnly}
                                placeholder={idx === 0 ? 'QAT – historique de soumission' : ''}
                                value={row.proof}
                                onChange={(e) =>
                                  setFormB13Rows(prev =>
                                    prev.map(x => (x.id === row.id ? { ...x, proof: e.target.value } : x))
                                  )
                                }
                                className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                              />
                            </td>
                            {!isViewOnly && (
                              <td className="p-1.5 border border-slate-200 text-center">
                                {formB13Rows.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setFormB13Rows(prev => prev.filter(x => x.id !== row.id))
                                    }
                                    className="text-rose-600 hover:text-rose-800 font-bold px-1"
                                  >
                                    &times;
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 3.3 Indicateurs de suivi opérationnel (5 pour B09, 10 pour B13) */}
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h5 className="text-xs font-bold text-slate-900">
                        3.3 Indicateurs de suivi opérationnel (5 pour B09, 10 pour B13)
                      </h5>
                      <p className="text-[11px] text-slate-500">
                        « Réalisé ce mois » : ce que vous avez fait pendant le mois. « Cumul » : total depuis le 1er octobre 2026. Indiquer « – » si l’indicateur ne vous concerne pas ce mois-ci.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1 shrink-0">
                      {(
                        [
                          { id: 'ALL', label: 'Tous (16)' },
                          { id: 'B09', label: 'Suivi B09 (5)' },
                          { id: 'B13', label: 'Suivi B13 (10)' },
                          { id: 'FILLED', label: 'Renseignés' },
                        ] as const
                      ).map(tab => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setOpGroupFilter(tab.id)}
                          className={`px-2 py-1 rounded text-[11px] font-bold border transition ${
                            opGroupFilter === tab.id
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse min-w-[820px]">
                      <thead>
                        <tr className="bg-slate-800 text-white text-left">
                          <th className="p-2 border border-slate-700 w-24">Code</th>
                          <th className="p-2 border border-slate-700">Indicateur de suivi</th>
                          <th className="p-2 border border-slate-700 w-44">Cible / échéance</th>
                          <th className="p-2 border border-slate-700 w-32">Réalisé ce mois</th>
                          <th className="p-2 border border-slate-700 w-24">Cumul</th>
                          <th className="p-2 border border-slate-700 w-48">Commentaire / preuve</th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayedOpIndicators.map((ind, idx) => {
                          const prevGroup = idx > 0 ? displayedOpIndicators[idx - 1].group : null;
                          const showGroupHeader =
                            opGroupFilter === 'ALL' &&
                            (ind.group === 'B09' || ind.group === 'B13') &&
                            ind.group !== prevGroup;

                          return (
                            <React.Fragment key={ind.code}>
                              {showGroupHeader && (
                                <tr
                                  className={
                                    ind.group === 'B09'
                                      ? 'bg-teal-50 text-teal-900 font-bold'
                                      : 'bg-indigo-50 text-indigo-900 font-bold'
                                  }
                                >
                                  <td colSpan={6} className="p-2 border border-slate-200 text-[11px] uppercase">
                                    {ind.group === 'B09'
                                      ? 'Suivi B09 (5 indicateurs)'
                                      : 'Suivi B13 (10 indicateurs)'}
                                  </td>
                                </tr>
                              )}
                              <tr className="hover:bg-slate-50">
                                <td className="p-1.5 border border-slate-200 font-mono font-bold text-slate-800 align-top">
                                  {ind.code}
                                </td>
                                <td className="p-1.5 border border-slate-200 align-top">
                                  {ind.code === 'Autre' && !isViewOnly ? (
                                    <input
                                      type="text"
                                      placeholder="Préciser l'indicateur..."
                                      value={ind.label === 'Préciser' ? '' : ind.label}
                                      onChange={(e) =>
                                        handleUpdateOpField(ind.code, 'label', e.target.value || 'Préciser')
                                      }
                                      className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                                    />
                                  ) : (
                                    <span className="text-slate-800">{ind.label}</span>
                                  )}
                                </td>
                                <td className="p-1.5 border border-slate-200 text-[11px] text-slate-600 align-top">
                                  {ind.code === 'Autre' && !isViewOnly ? (
                                    <input
                                      type="text"
                                      placeholder="Cible / échéance"
                                      value={ind.target}
                                      onChange={(e) => handleUpdateOpField(ind.code, 'target', e.target.value)}
                                      className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                                    />
                                  ) : (
                                    ind.target || '—'
                                  )}
                                </td>
                                <td className="p-1.5 border border-slate-200 align-top">
                                  <input
                                    type="text"
                                    disabled={isViewOnly}
                                    placeholder="–"
                                    value={ind.realized_month}
                                    onChange={(e) =>
                                      handleUpdateOpField(ind.code, 'realized_month', e.target.value)
                                    }
                                    className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                                  />
                                </td>
                                <td className="p-1.5 border border-slate-200 align-top">
                                  <input
                                    type="text"
                                    disabled={isViewOnly}
                                    placeholder="–"
                                    value={ind.cumulative}
                                    onChange={(e) =>
                                      handleUpdateOpField(ind.code, 'cumulative', e.target.value)
                                    }
                                    className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                                  />
                                </td>
                                <td className="p-1.5 border border-slate-200 align-top">
                                  <input
                                    type="text"
                                    disabled={isViewOnly}
                                    placeholder="Source / preuve..."
                                    value={ind.comment_proof}
                                    onChange={(e) =>
                                      handleUpdateOpField(ind.code, 'comment_proof', e.target.value)
                                    }
                                    className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none focus:border-teal-700"
                                  />
                                </td>
                              </tr>
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* SECTION 4 : DIFFICULTÉS RENCONTRÉES ET APPUIS NÉCESSAIRES */}
              <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-teal-900">
                    4. Difficultés rencontrées et appuis nécessaires
                  </h4>
                  {!isViewOnly && (
                    <button
                      type="button"
                      onClick={() => setFormDifficulties(prev => [...prev, makeEmptyDifficulty()])}
                      className="px-3 py-1 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded text-xs font-bold transition self-start sm:self-auto"
                    >
                      + Ajouter une difficulté
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse min-w-[740px]">
                    <thead>
                      <tr className="bg-amber-800 text-white text-left">
                        <th className="p-2 border border-amber-700">Difficulté</th>
                        <th className="p-2 border border-amber-700">Effet sur les activités</th>
                        <th className="p-2 border border-amber-700">Solution apportée ou proposée</th>
                        <th className="p-2 border border-amber-700">Appui attendu (de qui)</th>
                        {!isViewOnly && <th className="p-2 border border-amber-700 w-10"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {formDifficulties.map((row, idx) => (
                        <tr key={row.id} className="hover:bg-slate-50">
                          <td className="p-1.5 border border-slate-200 align-top">
                            <textarea
                              rows={2}
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'Ex. : Coupure de connexion dans 3 FOSA de la ZS Y' : ''}
                              value={row.difficulty}
                              onChange={(e) =>
                                setFormDifficulties(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, difficulty: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <textarea
                              rows={2}
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'Rapports A7 saisis en retard' : ''}
                              value={row.effect}
                              onChange={(e) =>
                                setFormDifficulties(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, effect: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <textarea
                              rows={2}
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'Saisie hors ligne puis synchronisation au BZS' : ''}
                              value={row.solution}
                              onChange={(e) =>
                                setFormDifficulties(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, solution: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                            />
                          </td>
                          <td className="p-1.5 border border-slate-200 align-top">
                            <textarea
                              rows={2}
                              disabled={isViewOnly}
                              placeholder={idx === 0 ? 'DRZS : dotation en clés internet' : ''}
                              value={row.support_needed}
                              onChange={(e) =>
                                setFormDifficulties(prev =>
                                  prev.map(x => (x.id === row.id ? { ...x, support_needed: e.target.value } : x))
                                )
                              }
                              className="w-full px-2 py-1 border border-slate-200 rounded bg-white outline-none"
                            />
                          </td>
                          {!isViewOnly && (
                            <td className="p-1.5 border border-slate-200 text-center align-top">
                              {formDifficulties.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormDifficulties(prev => prev.filter(x => x.id !== row.id))
                                  }
                                  className="text-rose-600 hover:text-rose-800 font-bold px-1"
                                >
                                  &times;
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footer Modal */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] text-slate-500">
                Saninova Global Consulting &ndash; Usage interne &bull; Synchronisation temps réel activée
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {editingReportId && (
                  <button
                    type="button"
                    onClick={() => {
                      const found = monthlyReports.find(r => r.id === editingReportId);
                      if (found) exportMonthlyActivityReportToPdf(found, formExpert);
                    }}
                    className="px-3 py-1.5 bg-slate-700 hover:bg-slate-800 text-white rounded text-xs font-bold transition"
                  >
                    Exporter PDF
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 text-xs font-bold transition"
                >
                  {isViewOnly ? 'Fermer' : 'Annuler'}
                </button>

                {!isViewOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSaveReport(false)}
                      className="px-3.5 py-1.5 border border-teal-300 text-teal-800 hover:bg-teal-50 rounded text-xs font-bold transition"
                    >
                      Enregistrer Brouillon
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveReport(true)}
                      className="px-4 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded text-xs font-bold shadow-xs transition"
                    >
                      Soumettre le Rapport
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DEMANDE DE CORRECTION / REJET */}
      {rejectModalReport && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-slate-300 w-full max-w-md overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <h3 className="font-bold text-xs uppercase tracking-wide text-slate-900">
                Demander une correction — Rapport mensuel
              </h3>
              <button
                type="button"
                onClick={() => setRejectModalReport(null)}
                className="text-slate-500 hover:text-slate-800 text-base font-bold"
              >
                &times;
              </button>
            </div>
            <form onSubmit={handleConfirmReject} className="p-5 space-y-3 text-xs">
              <p className="text-slate-600">
                Précisez les points à compléter ou corriger avant nouvelle soumission ({rejectModalReport.month_name}) :
              </p>
              <textarea
                required
                rows={3}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Ex. : Préciser le nombre de rapports attendus par FOSA en section 3.1..."
                className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-rose-600"
              />
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectModalReport(null)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-slate-600 hover:bg-slate-50 font-semibold"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded font-bold"
                >
                  Confirmer la demande
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
