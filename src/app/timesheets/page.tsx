'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useApp } from '@/context/AppContext';
import { MonthlyTimesheet, TimesheetStatus, TimesheetDayRecord, TimesheetDayType, isBoardMember, isReadOnlyRole, isOperationalStaff } from '@/types';
import { exportToExcel } from '@/lib/export-utils';
import {
  exportTechnicalTimesheetToExcel,
  exportTechnicalTimesheetToPdf,
  generateInitialMonthDays,
  getDaysInMonth,
  KNOWN_BENIN_HOLIDAYS,
  getTimesheetApprover,
  canUserApproveTimesheet,
  isSoleTimesheetValidator,
  sanitizeConsultantDays,
} from '@/lib/timesheet-export';
import { FISCAL_MONTHS, FISCAL_QUARTERS } from '@/lib/fiscal-weeks';
import { getFiscalQuarterFromMonth } from '@/lib/monthly-report-export';
import {
  aggregateMonthActivityHours,
  BUDGET_ACTIVITY_BY_CODE,
  computeMilestoneHoursFromActivities,
  computePersonnelLoeLedger,
  getTimesheetActivityHoursMap,
  PersonnelLoeLedger,
} from '@/lib/personnel-loe-quotas';
import MonthlyActivityReportSection from '@/components/timesheets/MonthlyActivityReportSection';
import ModuleGuard from '@/components/ModuleGuard';

const DAY_NAMES_HEADER = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export default function TimesheetsPage() {
  const {
    timesheets,
    monthlyReports,
    createOrUpdateTimesheet,
    submitTimesheet,
    validateTimesheet,
    rejectTimesheet,
    users,
    currentUser,
  } = useApp();

  // Sous-module actif : Timesheet Mensuel | Rapport d'activité mensuel (synchronisé avec ?tab=rapports)
  const [activeSubModule, setActiveSubModule] = useState<'TIMESHEET' | 'RAPPORT'>('TIMESHEET');

  useEffect(() => {
    const syncSubFromUrl = () => {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const t = params.get('tab');
      setActiveSubModule(t === 'rapports' || t === 'rapport' ? 'RAPPORT' : 'TIMESHEET');
    };
    syncSubFromUrl();
    window.addEventListener('popstate', syncSubFromUrl);
    return () => window.removeEventListener('popstate', syncSubFromUrl);
  }, []);

  const switchSubModule = (next: 'TIMESHEET' | 'RAPPORT') => {
    setActiveSubModule(next);
    if (typeof window !== 'undefined') {
      const targetUrl = next === 'RAPPORT' ? '/timesheets?tab=rapports' : '/timesheets';
      window.history.replaceState({}, '', targetUrl);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const [selectedMonthId, setSelectedMonthId] = useState<string>('2026-11');
  const [selectedQuarter, setSelectedQuarter] = useState<string>('ALL');
  const [selectedExpert, setSelectedExpert] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Navigation par onglets prioritaires
  const [activeTab, setActiveTab] = useState<'A_VALIDER' | 'TOUS' | 'MES_TIMESHEETS' | 'VALIDES'>('TOUS');
  const [monthScope, setMonthScope] = useState<'ALL' | 'CURRENT'>('ALL');

  // Modals state
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [activeTimesheet, setActiveTimesheet] = useState<MonthlyTimesheet | null>(null);
  const [lockedMonthSelector, setLockedMonthSelector] = useState<boolean>(false);
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [isViewOnly, setIsViewOnly] = useState<boolean>(false);

  // Calendar form state
  const [calendarExpertId, setCalendarExpertId] = useState<string>(currentUser?.id || 'usr-dir');
  const [calendarMonthId, setCalendarMonthId] = useState<string>('2026-11');
  const [calendarDays, setCalendarDays] = useState<TimesheetDayRecord[]>([]);
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(0);
  const [calendarComments, setCalendarComments] = useState<string>('');
  const [validationAlert, setValidationAlert] = useState<string>('');
  const [showLoeDetails, setShowLoeDetails] = useState<boolean>(true);
  const [dayActivityFilter, setDayActivityFilter] = useState<'ALL' | 'PLANNED' | 'B09' | 'B13'>('ALL');
  const [quickFillActivityCode, setQuickFillActivityCode] = useState<string>('');

  const isBoard = isBoardMember(currentUser);
  const isReadOnly = isReadOnlyRole(currentUser);
  const isValidator = isSoleTimesheetValidator(currentUser);
  const isDirection = isValidator || currentUser?.is_super_admin === true;
  const canViewAllStaff = isValidator || currentUser?.is_super_admin === true || isBoard;

  const staffMembers = useMemo(
    () =>
      users.filter(
        u => isOperationalStaff(u)
      ),
    [users]
  );

  const canFilterByPersonnel = useMemo(() => {
    if (!currentUser) return false;
    return isValidator || currentUser?.is_super_admin === true || isBoard;
  }, [currentUser, isValidator, isBoard]);

  const pendingReportsForMeCount = useMemo(() => {
    if (!currentUser || !isValidator) return 0;
    return (monthlyReports || []).filter(r => {
      if (!r || r.status !== 'SOUMIS' || r.expert_id === currentUser.id) return false;
      return true;
    }).length;
  }, [monthlyReports, currentUser, isValidator]);

  // Extraction mois / année courants depuis `selectedMonthId`
  const [curYear, curMonth] = useMemo(() => {
    const parts = selectedMonthId.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 11];
  }, [selectedMonthId]);

  const currentMonthConfig = useMemo(() => {
    return FISCAL_MONTHS.find(m => m.id === selectedMonthId) || FISCAL_MONTHS[2];
  }, [selectedMonthId]);

  // Portée visible : Dr Hope AKOHOUVI AMOU voit tout le personnel ; chaque agent voit ses propres feuilles
  const accessibleTimesheets = useMemo(() => {
    if (!currentUser) return [];
    if (canViewAllStaff) return timesheets;
    return timesheets.filter(t => t.expert_id === currentUser.id);
  }, [timesheets, currentUser, canViewAllStaff]);

  // Instances de validation : strictement Dr Hope AKOHOUVI AMOU pour tout le personnel
  const pendingForMe = useMemo(() => {
    if (!currentUser || !isValidator) return [];
    return timesheets.filter(
      t => t.status === 'SOUMIS' || t.status === 'VERIFIE_SE'
    );
  }, [timesheets, currentUser, isValidator]);

  // Feuilles de l'agent connecté renvoyées à corriger
  const myCorrectionsNeeded = useMemo(() => {
    if (!currentUser) return [];
    return timesheets.filter(
      t => t.expert_id === currentUser.id && t.status === 'REJETE'
    );
  }, [timesheets, currentUser]);

  // Basculement automatique vers l'onglet adapté selon le profil (validateur vs personnel)
  const prevUserRef = useRef(currentUser?.id || '');
  useEffect(() => {
    const currentId = currentUser?.id || '';
    if (prevUserRef.current !== currentId) {
      prevUserRef.current = currentId;
      if (isValidator && pendingForMe.length > 0) {
        setActiveTab('A_VALIDER');
      } else if (!canViewAllStaff) {
        setActiveTab('MES_TIMESHEETS');
      } else {
        setActiveTab('TOUS');
      }
    }
  }, [currentUser?.id, isValidator, canViewAllStaff, pendingForMe.length]);

  useEffect(() => {
    if (isValidator && pendingForMe.length > 0) {
      setActiveTab('A_VALIDER');
    } else if (!canViewAllStaff) {
      setActiveTab('MES_TIMESHEETS');
    }
  }, []); // Run on initial mount

  // Filtrage des timesheets selon l'onglet actif, la portée mensuelle et les filtres de recherche
  const filteredTimesheets = useMemo(() => {
    let list: MonthlyTimesheet[] = [];

    if (activeTab === 'A_VALIDER') {
      list = pendingForMe;
      if (monthScope === 'CURRENT') {
        list = list.filter(t => t.period_month === curMonth && t.period_year === curYear);
      }
    } else if (activeTab === 'MES_TIMESHEETS') {
      list = accessibleTimesheets.filter(t => t.expert_id === (currentUser?.id || ''));
      if (monthScope === 'CURRENT') {
        list = list.filter(t => t.period_month === curMonth && t.period_year === curYear);
      }
    } else if (activeTab === 'VALIDES') {
      list = accessibleTimesheets.filter(t => t.status === 'VALIDE_DIRECTION');
      if (monthScope === 'CURRENT') {
        list = list.filter(t => t.period_month === curMonth && t.period_year === curYear);
      }
    } else {
      // TOUS
      list = monthScope === 'ALL'
        ? accessibleTimesheets
        : accessibleTimesheets.filter(t => t.period_month === curMonth && t.period_year === curYear);
    }

    return list.filter(t => {
      const matchQuarter =
        selectedQuarter === 'ALL' || getFiscalQuarterFromMonth(t.period_month) === selectedQuarter;
      const matchExpert = selectedExpert === 'ALL' || t.expert_id === selectedExpert;
      const matchStatus =
        selectedStatus === 'ALL' ||
        (selectedStatus === 'SOUMIS'
          ? t.status === 'SOUMIS' || t.status === 'VERIFIE_SE'
          : t.status === selectedStatus);

      const expertObj = users.find(u => u.id === t.expert_id);
      const matchSearch =
        !searchQuery ||
        (expertObj && expertObj.full_name.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (t.comments && t.comments.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (t.month_name && t.month_name.toLowerCase().includes(searchQuery.toLowerCase()));

      return matchQuarter && matchExpert && matchStatus && matchSearch;
    });
  }, [activeTab, pendingForMe, monthScope, accessibleTimesheets, currentUser, curMonth, curYear, selectedQuarter, selectedExpert, selectedStatus, users, searchQuery]);

  // Indicateurs statistiques sur la vue actuelle
  const totalDeclared = filteredTimesheets.length;
  const validatedCount = filteredTimesheets.filter(t => t.status === 'VALIDE_DIRECTION').length;
  const submittedCount = filteredTimesheets.filter(
    t => t.status === 'SOUMIS' || t.status === 'VERIFIE_SE'
  ).length;
  const rejectedCount = filteredTimesheets.filter(t => t.status === 'REJETE').length;
  const draftOnlyCount = filteredTimesheets.filter(t => t.status === 'BROUILLON').length;
  const totalDays = filteredTimesheets.reduce((s, t) => s + t.total_days_worked, 0);

  const handleSelectTab = (tab: 'A_VALIDER' | 'TOUS' | 'MES_TIMESHEETS' | 'VALIDES') => {
    setActiveTab(tab);
    setSelectedExpert('ALL');
    setSelectedStatus('ALL');
  };

  const handleResetTimesheetFilters = () => {
    setMonthScope('ALL');
    setSelectedQuarter('ALL');
    setSelectedExpert('ALL');
    setSelectedStatus('ALL');
    setSearchQuery('');
  };

  // ----------------------------------------------------
  // GESTION DU CALENDRIER (OUVERTURE & PRÉPARATION)
  // ----------------------------------------------------
  const handleOpenCalendar = (existing?: MonthlyTimesheet, viewOnly = false) => {
    setIsViewOnly(viewOnly);
    setValidationAlert('');
    setLockedMonthSelector(Boolean(existing));
    setDayActivityFilter('ALL');
    setQuickFillActivityCode('');

    const targetExpertId = existing ? existing.expert_id : (currentUser?.id || 'usr-dir');
    const resolvedExisting = existing || timesheets.find(
      t => t.expert_id === targetExpertId && t.period_year === curYear && t.period_month === curMonth
    ) || null;

    let loadedDays: TimesheetDayRecord[] = [];
    if (resolvedExisting) {
      setActiveTimesheet(resolvedExisting);
      setCalendarExpertId(resolvedExisting.expert_id);
      const monthStr = `${resolvedExisting.period_year}-${String(resolvedExisting.period_month).padStart(2, '0')}`;
      setCalendarMonthId(monthStr);
      setCalendarComments(resolvedExisting.comments || '');

      loadedDays = sanitizeConsultantDays(
        resolvedExisting.daily_records && resolvedExisting.daily_records.length > 0
          ? resolvedExisting.daily_records
          : generateInitialMonthDays(resolvedExisting.period_year, resolvedExisting.period_month, true)
      );
      setCalendarDays(loadedDays);
    } else {
      setActiveTimesheet(null);
      setCalendarExpertId(targetExpertId);
      setCalendarMonthId(selectedMonthId);
      setCalendarComments('');
      loadedDays = generateInitialMonthDays(curYear, curMonth, true);
      setCalendarDays(loadedDays);
    }

    // Sélectionner le premier jour ouvré non férié par défaut
    const firstWorkIdx = loadedDays.findIndex(d => !d.is_weekend && d.type !== 'HOLIDAY');
    setSelectedDayIndex(firstWorkIdx >= 0 ? firstWorkIdx : 0);
    setCalendarModalOpen(true);
  };

  // Changement de mois à l'intérieur du modal (charge l'existant éventuel pour éviter tout doublon)
  const handleChangeCalendarMonth = (newMonthId: string) => {
    if (lockedMonthSelector) return;
    setCalendarMonthId(newMonthId);
    const [y, m] = newMonthId.split('-').map(Number);
    const existingForNewMonth = timesheets.find(
      t => t.expert_id === calendarExpertId && t.period_year === y && t.period_month === m
    ) || null;
    let loadedDays: TimesheetDayRecord[] = [];
    if (existingForNewMonth) {
      setActiveTimesheet(existingForNewMonth);
      setCalendarComments(existingForNewMonth.comments || '');
      loadedDays = sanitizeConsultantDays(
        existingForNewMonth.daily_records && existingForNewMonth.daily_records.length > 0
          ? existingForNewMonth.daily_records
          : generateInitialMonthDays(y, m, true)
      );
    } else {
      setActiveTimesheet(null);
      setCalendarComments('');
      loadedDays = generateInitialMonthDays(y, m, true);
    }
    setCalendarDays(loadedDays);
    const firstWorkIdx = loadedDays.findIndex(d => !d.is_weekend && d.type !== 'HOLIDAY');
    setSelectedDayIndex(firstWorkIdx >= 0 ? firstWorkIdx : 0);
  };

  // Calcul du grand livre LOE (temps utilisé + temps restant par ligne d'activité)
  const [calendarMonthYear, calendarMonthNum] = useMemo(() => {
    const parts = calendarMonthId.split('-').map(Number);
    return [parts[0] || 2026, parts[1] || 11];
  }, [calendarMonthId]);

  const calendarExpertObj = useMemo(
    () => users.find(u => u.id === calendarExpertId) || currentUser,
    [users, calendarExpertId, currentUser]
  );

  const liveLedger = useMemo(
    () =>
      computePersonnelLoeLedger(calendarExpertId, timesheets, calendarExpertObj, {
        year: calendarMonthYear,
        month: calendarMonthNum,
        days: calendarDays,
      }),
    [calendarExpertId, timesheets, calendarExpertObj, calendarMonthYear, calendarMonthNum, calendarDays]
  );

  const summaryExpertId =
    selectedExpert !== 'ALL' && canViewAllStaff
      ? selectedExpert
      : currentUser?.id || 'usr-dir';

  const summaryExpertObj = useMemo(
    () => users.find(u => u.id === summaryExpertId) || currentUser,
    [users, summaryExpertId, currentUser]
  );

  const summaryLedger = useMemo(
    () => computePersonnelLoeLedger(summaryExpertId, timesheets, summaryExpertObj),
    [summaryExpertId, timesheets, summaryExpertObj]
  );

  const ledgerByExpertId = useMemo(() => {
    const map = new Map<string, PersonnelLoeLedger>();
    const uniqueExpertIds = new Set(timesheets.map(t => t.expert_id).filter(Boolean));
    uniqueExpertIds.forEach(expId => {
      const u = users.find(x => x.id === expId);
      map.set(expId, computePersonnelLoeLedger(expId, timesheets, u));
    });
    return map;
  }, [timesheets, users]);

  // Jour actif sélectionné dans le calendrier
  const activeDayRecord: TimesheetDayRecord | undefined = calendarDays[selectedDayIndex];

  // ----------------------------------------------------
  // ÉDITION DU JOUR SÉLECTIONNÉ (VENTILATION PAR ACTIVITÉ BUDGÉTAIRE, MAX 8H STRICT)
  // Contrat consultant : week-ends et jours fériés non payés et bloqués à 0h
  // ----------------------------------------------------
  const handleUpdateDayActivityHours = (activityCode: string, rawVal: number) => {
    if (
      isViewOnly ||
      !activeDayRecord ||
      activeDayRecord.is_weekend ||
      activeDayRecord.type === 'HOLIDAY'
    ) {
      return;
    }
    const requested = Math.max(0, isNaN(rawVal) ? 0 : Math.round(rawVal * 2) / 2);

    setCalendarDays(prev => {
      const copy = [...prev];
      const day = { ...copy[selectedDayIndex] };
      if (day.is_weekend || day.type === 'HOLIDAY') return prev;
      const nextActHours: Record<string, number> = { ...(day.activity_hours || {}) };

      const otherSum = Object.entries(nextActHours).reduce(
        (s, [k, v]) => (k === activityCode ? s : s + (Number(v) || 0)),
        0
      );
      const maxAllowed = Math.max(0, 8 - otherSum);
      const clamped = Math.min(requested, maxAllowed);

      if (clamped > 0) {
        nextActHours[activityCode] = clamped;
      } else {
        delete nextActHours[activityCode];
      }

      const derived = computeMilestoneHoursFromActivities(nextActHours);
      day.type = 'WORK';
      day.activity_hours = nextActHours;
      day.hours_b09 = derived.hours_b09;
      day.hours_b13 = derived.hours_b13;
      day.hours_holiday = 0;
      day.hours_annual_leave = 0;
      day.hours_sick_leave = 0;
      day.hours_other_leave = 0;
      day.total_hours = derived.total_hours;

      copy[selectedDayIndex] = day;
      return copy;
    });
  };

  const handleSetDayType = (type: TimesheetDayType) => {
    if (isViewOnly || !activeDayRecord) return;
    // En contrat consultant, un week-end reste strictement non rémunéré (OFF ou HOLIDAY à 0h)
    if (activeDayRecord.is_weekend && type !== 'OFF' && type !== 'HOLIDAY') return;

    setCalendarDays(prev => {
      const copy = [...prev];
      const day = { ...copy[selectedDayIndex] };

      day.type = type;

      if (type === 'HOLIDAY') {
        // Jour férié non payé en contrat de consultant : 0h facturable, aucune imputation autorisée
        day.hours_holiday = 0;
        day.hours_b09 = 0;
        day.hours_b13 = 0;
        day.hours_annual_leave = 0;
        day.hours_sick_leave = 0;
        day.hours_other_leave = 0;
        day.total_hours = 0;
        day.activity_hours = {};
        if (!day.note) {
          day.note = KNOWN_BENIN_HOLIDAYS[day.date] || 'Jour Férié';
        }
      } else if (type === 'ANNUAL_LEAVE') {
        day.hours_annual_leave = 8;
        day.hours_holiday = 0;
        day.hours_b09 = 0;
        day.hours_b13 = 0;
        day.hours_sick_leave = 0;
        day.hours_other_leave = 0;
        day.total_hours = 8;
        day.activity_hours = {};
        if (!day.note) day.note = 'Congé Annuel';
      } else if (type === 'SICK_LEAVE') {
        day.hours_sick_leave = 8;
        day.hours_holiday = 0;
        day.hours_b09 = 0;
        day.hours_b13 = 0;
        day.hours_annual_leave = 0;
        day.hours_other_leave = 0;
        day.total_hours = 8;
        day.activity_hours = {};
        if (!day.note) day.note = 'Congé Maladie';
      } else if (type === 'OTHER_LEAVE') {
        day.hours_other_leave = 8;
        day.hours_holiday = 0;
        day.hours_b09 = 0;
        day.hours_b13 = 0;
        day.hours_annual_leave = 0;
        day.hours_sick_leave = 0;
        day.total_hours = 8;
        day.activity_hours = {};
        if (!day.note) day.note = 'Autre Absence';
      } else if (type === 'OFF') {
        day.hours_b09 = 0;
        day.hours_b13 = 0;
        day.hours_holiday = 0;
        day.hours_annual_leave = 0;
        day.hours_sick_leave = 0;
        day.hours_other_leave = 0;
        day.total_hours = 0;
        day.activity_hours = {};
        day.note = '';
      } else {
        const existingActs = day.activity_hours || {};
        const derived = computeMilestoneHoursFromActivities(existingActs);
        day.activity_hours = existingActs;
        day.hours_b09 = derived.hours_b09;
        day.hours_b13 = derived.hours_b13;
        day.hours_holiday = 0;
        day.hours_annual_leave = 0;
        day.hours_sick_leave = 0;
        day.hours_other_leave = 0;
        day.total_hours = derived.total_hours;
      }

      copy[selectedDayIndex] = day;
      return copy;
    });
  };

  const handleUpdateDayNote = (noteText: string) => {
    if (isViewOnly || !activeDayRecord) return;
    setCalendarDays(prev => {
      const copy = [...prev];
      copy[selectedDayIndex] = { ...copy[selectedDayIndex], note: noteText };
      return copy;
    });
  };

  // Copie la ventilation d'activités du jour sélectionné sur tous les jours ouvrés du mois
  const handleApplyDayToAllWeekdays = () => {
    if (
      isViewOnly ||
      !activeDayRecord ||
      activeDayRecord.is_weekend ||
      activeDayRecord.type !== 'WORK'
    ) {
      return;
    }
    const templateActs: Record<string, number> = { ...(activeDayRecord.activity_hours || {}) };
    const templateHasActs = Object.keys(templateActs).length > 0;
    const derived = templateHasActs
      ? computeMilestoneHoursFromActivities(templateActs)
      : {
          hours_b09: activeDayRecord.hours_b09,
          hours_b13: activeDayRecord.hours_b13,
          total_hours: activeDayRecord.hours_b09 + activeDayRecord.hours_b13,
        };

    setCalendarDays(prev =>
      prev.map(d => {
        if (
          d.is_weekend ||
          d.type === 'HOLIDAY' ||
          d.type === 'ANNUAL_LEAVE' ||
          d.type === 'SICK_LEAVE' ||
          d.type === 'OTHER_LEAVE'
        ) {
          return d;
        }
        return {
          ...d,
          type: 'WORK',
          activity_hours: { ...templateActs },
          hours_b09: derived.hours_b09,
          hours_b13: derived.hours_b13,
          hours_holiday: 0,
          hours_annual_leave: 0,
          hours_sick_leave: 0,
          hours_other_leave: 0,
          total_hours: derived.total_hours,
        };
      })
    );
  };

  // Pré-remplissage rapide de tous les jours ouvrés sur une activité budgétaire donnée
  const handlePresetActivityOnWeekdays = (activityCode: string, hoursPerDay: number) => {
    if (isViewOnly || !activityCode) return;
    const actMap: Record<string, number> = hoursPerDay > 0 ? { [activityCode]: hoursPerDay } : {};
    const derived = computeMilestoneHoursFromActivities(actMap);

    setCalendarDays(prev =>
      prev.map(d => {
        if (
          d.is_weekend ||
          d.type === 'HOLIDAY' ||
          d.type === 'ANNUAL_LEAVE' ||
          d.type === 'SICK_LEAVE' ||
          d.type === 'OTHER_LEAVE'
        ) {
          return d;
        }
        return {
          ...d,
          type: 'WORK',
          activity_hours: { ...actMap },
          hours_b09: derived.hours_b09,
          hours_b13: derived.hours_b13,
          hours_holiday: 0,
          hours_annual_leave: 0,
          hours_sick_leave: 0,
          hours_other_leave: 0,
          total_hours: derived.total_hours,
        };
      })
    );
  };

  const handleResetMonth = () => {
    if (isViewOnly) return;
    const [y, m] = calendarMonthId.split('-').map(Number);
    setCalendarDays(generateInitialMonthDays(y, m, true));
  };

  // Calculs totaux du calendrier en cours d'édition (week-ends et jours fériés non rémunérés = 0h)
  const calendarTotals = useMemo(() => {
    const cleanDays = sanitizeConsultantDays(calendarDays);
    const totalB09 = Math.round(cleanDays.reduce((s, d) => s + d.hours_b09, 0) * 100) / 100;
    const totalB13 = Math.round(cleanDays.reduce((s, d) => s + d.hours_b13, 0) * 100) / 100;
    const holidayDaysCount = cleanDays.filter(d => d.type === 'HOLIDAY').length;
    const totalLeave = cleanDays.reduce(
      (s, d) => s + (d.hours_annual_leave + d.hours_sick_leave + d.hours_other_leave),
      0
    );
    const grandTotalHours = Math.round((totalB09 + totalB13 + totalLeave) * 100) / 100;
    const totalDaysWorked = Number((grandTotalHours / 8).toFixed(1));

    // Nombre théorique de jours ouvrés facturables (Lun - Ven hors jours fériés)
    const workingDaysCount = cleanDays.filter(d => !d.is_weekend && d.type !== 'HOLIDAY').length;
    const expectedHours = workingDaysCount * 8;
    const completionPct = expectedHours > 0 ? Math.min(100, Math.round((grandTotalHours / expectedHours) * 100)) : 0;

    return {
      totalB09,
      totalB13,
      totalHol: 0,
      holidayDaysCount,
      totalLeave,
      grandTotalHours,
      totalDaysWorked,
      workingDaysCount,
      expectedHours,
      completionPct,
    };
  }, [calendarDays]);

  // Enregistrement du timesheet mensuel
  const handleSaveTimesheet = (andSubmit = false) => {
    const [y, m] = calendarMonthId.split('-').map(Number);
    const monthConfig = FISCAL_MONTHS.find(x => x.id === calendarMonthId) || FISCAL_MONTHS[2];
    const cleanDays = sanitizeConsultantDays(calendarDays);
    const activityTotals = aggregateMonthActivityHours(cleanDays);

    const existingForMonth = timesheets.find(
      t => t.expert_id === calendarExpertId && t.period_year === y && t.period_month === m
    );
    const tsId = activeTimesheet
      ? activeTimesheet.id
      : existingForMonth
        ? existingForMonth.id
        : `ts-${y}-${String(m).padStart(2, '0')}-${calendarExpertId}`;

    const activityEntries = Object.entries(activityTotals)
      .filter(([, h]) => h > 0)
      .map(([code, h], idx) => {
        const cat = BUDGET_ACTIVITY_BY_CODE[code];
        const isB09 = cat?.milestone === 'B09' || code.startsWith('B09.');
        return {
          id: `tse-act-${code}-${Date.now()}-${idx}`,
          category: (isB09 ? 'B09_ESIGL' : 'B13_QUANTIFICATION') as 'B09_ESIGL' | 'B13_QUANTIFICATION',
          category_label: `${code} — ${cat?.title || code}`,
          activity_code: code,
          days_worked: Number((h / 8).toFixed(2)),
          hours_worked: h,
          description_tasks: `Imputation sur la ligne budgétaire ${code} (${h}h / ${(h / 8).toFixed(2)}j).`,
        };
      });

    const newTs: MonthlyTimesheet = {
      id: tsId,
      expert_id: calendarExpertId,
      period_month: m,
      period_year: y,
      month_name: monthConfig.label,
      total_days_worked: calendarTotals.totalDaysWorked,
      total_hours_worked: Math.round((calendarTotals.totalB09 + calendarTotals.totalB13) * 100) / 100,
      total_hours_b09: calendarTotals.totalB09,
      total_hours_b13: calendarTotals.totalB13,
      total_hours_holiday: 0,
      total_hours_leave: calendarTotals.totalLeave,
      grand_total_hours: calendarTotals.grandTotalHours,
      activity_totals: activityTotals,
      daily_records: cleanDays,
      status: andSubmit
        ? 'SOUMIS'
        : activeTimesheet?.status === 'REJETE'
          ? 'REJETE'
          : activeTimesheet
            ? activeTimesheet.status
            : 'BROUILLON',
      submission_date: andSubmit
        ? new Date().toISOString().substring(0, 10)
        : activeTimesheet?.submission_date,
      rejection_reason: andSubmit ? undefined : activeTimesheet?.rejection_reason,
      comments: calendarComments,
      entries:
        activityEntries.length > 0
          ? activityEntries
          : [
              {
                id: `tse-b09-${Date.now()}`,
                category: 'B09_ESIGL',
                category_label: 'Milestone B09 : Promptitude eSIGL & Données logistiques',
                days_worked: Number((calendarTotals.totalB09 / 8).toFixed(1)),
                hours_worked: calendarTotals.totalB09,
                description_tasks: `Contribution active aux activités de promptitude eSIGL (${calendarTotals.totalB09}h déclarées).`,
              },
              {
                id: `tse-b13-${Date.now()}`,
                category: 'B13_QUANTIFICATION',
                category_label: 'Milestone B13 : Quantification & Approvisionnements',
                days_worked: Number((calendarTotals.totalB13 / 8).toFixed(1)),
                hours_worked: calendarTotals.totalB13,
                description_tasks: `Suivi des approvisionnements et plans de distribution (${calendarTotals.totalB13}h déclarées).`,
              },
            ],
    };

    createOrUpdateTimesheet(newTs);
    setCalendarModalOpen(false);
  };

  // Rejet
  const handleOpenReject = (ts: MonthlyTimesheet) => {
    setActiveTimesheet(ts);
    setRejectionReason('');
    setRejectModalOpen(true);
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTimesheet) return;
    rejectTimesheet(activeTimesheet.id, rejectionReason || 'Données à corriger selon les observations');
    setRejectModalOpen(false);
  };

  // Calcul du premier jour de la semaine pour l'alignement de la grille calendrier
  const monthFirstDayOfWeek = useMemo(() => {
    const [y, m] = calendarMonthId.split('-').map(Number);
    const d = new Date(y, m - 1, 1).getDay(); // 0 = Dim, 1 = Lun ... 6 = Sam
    return d === 0 ? 6 : d - 1; // 0 = Lundi ... 6 = Dimanche
  }, [calendarMonthId]);

  return (
    <ModuleGuard moduleId="timesheets">
      <div className="space-y-6 font-sans">
        {/* BANNER HEADER */}
        <div className="bg-white rounded-lg p-5 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-teal-50 text-teal-800 border border-teal-200 uppercase tracking-wide">
                Temps &amp; Rapports
              </span>
              <span className="text-xs text-slate-500 font-medium">AFGHS-PSI Bénin</span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                FY2026-2027
              </span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 mt-1 uppercase tracking-tight">
              Timesheet &amp; Rapport
            </h1>
            <p className="text-xs text-slate-500">
              Module unifié : feuilles de temps mensuelles (imputation B09/B13 à 8h/j) et rapports d&apos;activité mensuels individuels.
            </p>
          </div>

          {activeSubModule === 'TIMESHEET' ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  const data = filteredTimesheets.map(t => {
                    const expert = users.find(u => u.id === t.expert_id);
                    return {
                      Période: t.month_name,
                      Expert: expert?.full_name || 'Non assigné',
                      Rôle: expert?.title || '',
                      'Heures B09': t.total_hours_b09 || 0,
                      'Heures B13': t.total_hours_b13 || 0,
                      'Heures Fériées': t.total_hours_holiday || 0,
                      'Heures Congés': t.total_hours_leave || 0,
                      'Total Heures': t.grand_total_hours || (t.total_days_worked * 8),
                      'Total Jours': t.total_days_worked,
                      Statut: t.status,
                      'Date Soumission': t.submission_date || 'Non soumis',
                    };
                  });
                  exportToExcel(
                    data,
                    `SANINOVA_Recapitulatif_Timesheets_${monthScope === 'ALL' ? 'FY27' : selectedMonthId}`
                  );
                }}
                className="px-2.5 py-1.5 border border-slate-300 hover:bg-slate-50 rounded text-slate-700 text-xs font-semibold transition"
                title="Exporter la liste récapitulative"
              >
                Export Excel Liste
              </button>

              {!isReadOnly ? (
                <button
                  onClick={() => handleOpenCalendar()}
                  className="px-3.5 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded text-xs font-bold shadow-xs transition flex items-center space-x-1"
                >
                  <span>+ Renseigner ma Feuille de Temps</span>
                </button>
              ) : (
                <span className="px-2.5 py-1.5 rounded text-[11px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                  Supervision Globale (Lecture seule)
                </span>
              )}
            </div>
          ) : null}
        </div>

        {/* SÉLECTEUR DE SOUS-MODULES : TIMESHEET MENSUEL | RAPPORT D'ACTIVITÉ MENSUEL */}
        <div className="bg-slate-100/90 p-1.5 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => switchSubModule('TIMESHEET')}
            className={`px-4 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-between ${
              activeSubModule === 'TIMESHEET'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-teal-600" />
              <span>Timesheet Mensuel</span>
            </span>
            <span className="flex items-center gap-1.5">
              {pendingForMe.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                  {pendingForMe.length} à valider
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                {timesheets.length}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => switchSubModule('RAPPORT')}
            className={`px-4 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-between ${
              activeSubModule === 'RAPPORT'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
            }`}
          >
            <span className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-indigo-600" />
              <span>Rapport d&apos;activité mensuel</span>
            </span>
            <span className="flex items-center gap-1.5">
              {pendingReportsForMeCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                  {pendingReportsForMeCount} à valider
                </span>
              )}
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                {(monthlyReports || []).length}
              </span>
            </span>
          </button>
        </div>

        {activeSubModule === 'TIMESHEET' ? (
          <>
        {/* BARRE DE FILTRES EN HAUT — TIMESHEET MENSUEL */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end">
            {/* Filtre Mois (FY27) */}
            <div>
              <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                Mois (FY27)
              </label>
              <select
                value={monthScope === 'ALL' ? 'ALL' : selectedMonthId}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'ALL') {
                    setMonthScope('ALL');
                  } else {
                    setSelectedMonthId(val);
                    setMonthScope('CURRENT');
                  }
                }}
                className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-slate-50 font-semibold text-slate-900 outline-none focus:border-teal-700"
              >
                {FISCAL_MONTHS.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.label} {m.quarter !== 'ALL' ? `(${m.quarter})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Filtre Trimestre */}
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

            {/* Filtre Personnel (Chef de projet / Direction / S&E / Superviseurs) */}
            {canFilterByPersonnel && activeTab !== 'MES_TIMESHEETS' && (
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

            {/* Filtre Statut */}
            {activeTab !== 'VALIDES' && activeTab !== 'A_VALIDER' && (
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
                  <option value="SOUMIS">Soumis (En attente)</option>
                  <option value="VALIDE_DIRECTION">Validé</option>
                  <option value="REJETE">À corriger</option>
                </select>
              </div>
            )}

            {/* Recherche + Réinitialiser */}
            <div className="flex items-center gap-1.5">
              <div className="flex-1">
                <label className="block text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Recherche
                </label>
                <input
                  type="text"
                  placeholder="Expert, notes, mois..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg outline-none focus:border-teal-700 font-medium bg-white"
                />
              </div>
              <button
                type="button"
                onClick={handleResetTimesheetFilters}
                className="mt-4 px-2.5 py-1.5 border border-slate-300 hover:bg-slate-100 rounded-lg text-[11px] font-bold text-slate-600 transition shrink-0"
                title="Réinitialiser tous les filtres"
              >
                Réinit.
              </button>
            </div>
          </div>
        </div>

        {/* ALERTE POUR LE VALIDATEUR UNIQUE (Dr Hope AKOHOUVI AMOU) : INSTANCES EN ATTENTE */}
        {isValidator && pendingForMe.length > 0 && activeTab !== 'A_VALIDER' && (
          <div className="bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-amber-500/5 border-l-4 border-amber-600 rounded-r-lg p-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start space-x-3">
                <span className="text-2xl shrink-0">⏳</span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-amber-950 uppercase tracking-wide">
                      Instances de validation : {pendingForMe.length} Feuille{pendingForMe.length > 1 ? 's' : ''} de Temps en Attente
                    </h4>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-200 text-amber-900 animate-pulse border border-amber-300">
                      Validateur Unique
                    </span>
                  </div>
                  <p className="text-xs text-amber-900/90 mt-1">
                    En tant que validateur unique (<strong>Dr Hope AKOHOUVI AMOU</strong>), vous pouvez valider chaque feuille soumise ou la renvoyer avec vos observations.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    {pendingForMe.slice(0, 5).map(p => {
                      const u = users.find(x => x.id === p.expert_id);
                      return (
                        <span key={p.id} className="text-[11px] px-2 py-0.5 rounded bg-white/90 border border-amber-300 text-amber-950 font-medium">
                          {u?.full_name || 'Expert'} ({p.month_name}) &bull; <strong className="font-mono">{p.total_days_worked}j</strong>
                        </span>
                      );
                    })}
                    {pendingForMe.length > 5 && (
                      <span className="text-[11px] text-amber-900 font-bold self-center">
                        +{pendingForMe.length - 5} autre(s)
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => {
                  handleSelectTab('A_VALIDER');
                  setMonthScope('ALL');
                }}
                className="px-4 py-2 bg-amber-700 hover:bg-amber-800 text-white rounded-lg text-xs font-bold shadow-xs transition shrink-0 flex items-center space-x-1.5 self-start sm:self-auto"
              >
                <span>Voir les instances ({pendingForMe.length})</span>
                <span>&rarr;</span>
              </button>
            </div>
          </div>
        )}

        {/* ALERTE POUR L'AGENT : FEUILLES RENVOYÉES À CORRIGER AVEC OBSERVATIONS */}
        {myCorrectionsNeeded.length > 0 && (
          <div className="bg-rose-50/90 border-l-4 border-rose-600 rounded-r-lg p-4 shadow-xs space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-bold text-rose-950 uppercase tracking-wide">
                Action requise : {myCorrectionsNeeded.length} feuille{myCorrectionsNeeded.length > 1 ? 's' : ''} de temps à corriger
              </h4>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-200 text-rose-950 border border-rose-300">
                Observations du validateur
              </span>
            </div>
            <div className="space-y-2">
              {myCorrectionsNeeded.map(item => (
                <div
                  key={item.id}
                  className="bg-white border border-rose-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-rose-900 block">
                      {item.month_name} &bull; Statut : À corriger
                    </span>
                    <p className="text-rose-800 mt-0.5">
                      <strong>Observations de Dr Hope AKOHOUVI AMOU :</strong>{' '}
                      {item.rejection_reason || 'Merci de vérifier et compléter votre feuille de temps avant nouvelle soumission.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleOpenCalendar(item, false)}
                    className="px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-bold shadow-xs transition shrink-0 self-start sm:self-auto"
                  >
                    Corriger maintenant
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* BARRE D'ONGLETS PRINCIPALE & SCOPE MENSUEL */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <div className="flex flex-wrap items-center gap-2">
            {isValidator && (
              <button
                onClick={() => handleSelectTab('A_VALIDER')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-2 ${
                  activeTab === 'A_VALIDER'
                    ? 'bg-amber-700 text-white shadow-xs'
                    : pendingForMe.length > 0
                    ? 'bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-300'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <span>⏳ Instances de Validation</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  activeTab === 'A_VALIDER'
                    ? 'bg-white text-amber-800'
                    : pendingForMe.length > 0
                    ? 'bg-amber-600 text-white animate-pulse'
                    : 'bg-slate-200 text-slate-700'
                }`}>
                  {pendingForMe.length}
                </span>
              </button>
            )}

            {canViewAllStaff && (
              <button
                onClick={() => handleSelectTab('TOUS')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
                  activeTab === 'TOUS'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <span>Toutes les Feuilles</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                  {accessibleTimesheets.length}
                </span>
              </button>
            )}

            {!isReadOnly && (
              <button
                onClick={() => handleSelectTab('MES_TIMESHEETS')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
                  activeTab === 'MES_TIMESHEETS'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <span>Mes Feuilles</span>
                {myCorrectionsNeeded.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                    {myCorrectionsNeeded.length} à corriger
                  </span>
                )}
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                  {accessibleTimesheets.filter(t => t.expert_id === (currentUser?.id || '')).length}
                </span>
              </button>
            )}

            <button
              onClick={() => handleSelectTab('VALIDES')}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 ${
                activeTab === 'VALIDES'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>Validées</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono">
                {accessibleTimesheets.filter(t => t.status === 'VALIDE_DIRECTION').length}
              </span>
            </button>
          </div>

          {/* Commutateur de portée temporelle */}
          <div className="flex items-center space-x-1 text-xs bg-slate-100 p-1 rounded-lg border border-slate-200 self-start sm:self-auto">
            <button
              onClick={() => setMonthScope('ALL')}
              className={`px-2.5 py-1 rounded text-xs font-bold transition ${
                monthScope === 'ALL'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Tous les mois
            </button>
            <button
              onClick={() => setMonthScope('CURRENT')}
              className={`px-2.5 py-1 rounded text-xs font-bold transition ${
                monthScope === 'CURRENT'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              {currentMonthConfig.label.split(' ')[0]} {curYear}
            </button>
          </div>
        </div>

        {/* CARTES STATISTIQUES */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Jours Déclarés</p>
            <div className="flex items-baseline justify-between mt-1">
              <h3 className="text-2xl font-bold text-slate-900">{totalDays} j</h3>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                {totalDeclared} fiche(s)
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              {monthScope === 'ALL' ? 'Tous les mois (FY27)' : `Mois de ${currentMonthConfig.label}`} ({totalDays * 8} heures)
            </p>
          </div>

          <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Validés</p>
            <div className="flex items-baseline justify-between mt-1">
              <h3 className="text-2xl font-bold text-emerald-700">{validatedCount}</h3>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                Validé
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              Approuvés par Dr Hope AKOHOUVI AMOU
            </p>
          </div>

          <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-xs">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Soumis (En attente)</p>
            <div className="flex items-baseline justify-between mt-1">
              <h3 className="text-2xl font-bold text-blue-700">{submittedCount}</h3>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                Soumis
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              En attente de validation Direction
            </p>
          </div>

          <div className={`bg-white p-4 rounded-lg border shadow-xs ${
            rejectedCount > 0 ? 'border-rose-300 ring-1 ring-rose-200' : 'border-slate-200'
          }`}>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">À corriger / Brouillon</p>
            <div className="flex items-baseline justify-between mt-1">
              <h3 className={`text-2xl font-bold ${
                rejectedCount > 0 ? 'text-rose-700' : draftOnlyCount > 0 ? 'text-amber-700' : 'text-slate-700'
              }`}>
                {rejectedCount + draftOnlyCount}
              </h3>
              <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                rejectedCount > 0
                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}>
                {rejectedCount} à corriger / {draftOnlyCount} brouillon
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">
              À compléter ou corriger puis soumettre
            </p>
          </div>
        </div>

        {/* PANNEAU SUIVI DU QUOTA ANNUEL LOE & TEMPS RESTANT PAR ACTIVITÉ (FY27) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-4 bg-slate-50/80 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  Suivi du Quota Annuel &amp; Temps Restant par Activité — {summaryExpertObj?.full_name || 'Personnel'}
                </h3>
                <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-900 border border-teal-200 text-[10px] font-mono font-bold">
                  {summaryLedger.total_worked_days} j / {summaryLedger.annual_quota_days} j utilisés
                </span>
                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                  summaryLedger.total_remaining_days < 0
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}>
                  Reste annuel : {summaryLedger.total_remaining_days} j ({summaryLedger.total_remaining_hours} h)
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                B09 : <strong className="font-mono text-teal-900">{summaryLedger.b09.used_days} j</strong> / {summaryLedger.b09.quota_days} j (reste <strong className="font-mono">{summaryLedger.b09.remaining_days} j</strong>)
                &nbsp;&bull;&nbsp;
                B13 : <strong className="font-mono text-indigo-900">{summaryLedger.b13.used_days} j</strong> / {summaryLedger.b13.quota_days} j (reste <strong className="font-mono">{summaryLedger.b13.remaining_days} j</strong>)
                {summaryLedger.unattributed_legacy_hours > 0 && (
                  <span className="text-amber-700">
                    &nbsp;&bull;&nbsp;Dont {Number((summaryLedger.unattributed_legacy_hours / 8).toFixed(1))} j d&apos;anciennes fiches non ventilées par activité
                  </span>
                )}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowLoeDetails(v => !v)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition self-start lg:self-auto shrink-0"
            >
              {showLoeDetails
                ? `Masquer les lignes (${summaryLedger.lines.length})`
                : `Voir le temps restant par activité (${summaryLedger.lines.length})`}
            </button>
          </div>

          {showLoeDetails && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-600 uppercase text-[10px] font-bold tracking-wider border-b border-slate-200">
                    <th className="py-2 px-3">Code</th>
                    <th className="py-2 px-3">Jalon</th>
                    <th className="py-2 px-3">Ligne d&apos;Activité Budgétaire</th>
                    <th className="py-2 px-3 text-right">Quota Annuel</th>
                    <th className="py-2 px-3 text-right">Imputé (FY27)</th>
                    <th className="py-2 px-3 text-right">Temps Restant</th>
                    <th className="py-2 px-3 text-center w-32">Consommation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summaryLedger.lines.map(line => (
                    <tr key={line.code} className="hover:bg-slate-50/70">
                      <td className="py-2 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {line.code}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          line.milestone === 'B09'
                            ? 'bg-teal-50 text-teal-800 border border-teal-200'
                            : line.milestone === 'TRANSVERSAL'
                            ? 'bg-purple-50 text-purple-800 border border-purple-200'
                            : 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                        }`}>
                          {line.milestone === 'TRANSVERSAL' ? 'B09/B13' : line.milestone}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-slate-700 max-w-md">
                        <span className="line-clamp-1" title={line.title}>{line.title}</span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-700 whitespace-nowrap">
                        <strong>{line.quota_days} j</strong> <span className="text-[10px] text-slate-400">({line.quota_hours}h)</span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-slate-900 whitespace-nowrap">
                        <strong>{line.total_used_days} j</strong> <span className="text-[10px] text-slate-500">({line.total_used_hours}h)</span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded font-bold border ${
                          line.is_over_quota
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : line.remaining_days === 0
                            ? 'bg-slate-100 text-slate-600 border-slate-200'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        }`}>
                          {line.remaining_days} j ({line.remaining_hours}h)
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-slate-200 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${
                                line.is_over_quota
                                  ? 'bg-rose-600'
                                  : line.pct_used >= 85
                                  ? 'bg-amber-500'
                                  : 'bg-teal-600'
                              }`}
                              style={{ width: `${Math.min(100, line.pct_used)}%` }}
                            />
                          </div>
                          <span className="text-[10px] font-mono font-bold text-slate-600 w-9 text-right">
                            {line.pct_used}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* LISTE DES TIMESHEETS */}
        <div className="space-y-4">
          {filteredTimesheets.length === 0 ? (
            activeTab === 'A_VALIDER' ? (
              <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-10 text-center space-y-2">
                <h4 className="text-sm font-bold text-emerald-950">Toutes les validations sont à jour !</h4>
                <p className="text-xs text-emerald-800/80 max-w-md mx-auto">
                  Aucune feuille de temps n’est actuellement en instance de validation.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-lg p-12 border border-slate-200 text-center text-xs text-slate-400 space-y-3">
                <p>Aucune feuille de temps enregistrée avec les critères sélectionnés.</p>
                <button
                  onClick={() => handleOpenCalendar()}
                  className="px-4 py-2 bg-teal-800 text-white rounded text-xs font-semibold hover:bg-teal-900 transition"
                >
                  + Renseigner ma Feuille de Temps
                </button>
              </div>
            )
          ) : (
            filteredTimesheets.map((ts) => {
              const expert = users.find(u => u.id === ts.expert_id);
              const isAuthor = (currentUser?.id || '') === ts.expert_id;
              const approver = getTimesheetApprover(ts.expert_id, users);
              const isPendingValidation = ts.status === 'SOUMIS' || ts.status === 'VERIFIE_SE';
              const isSubmitted = isPendingValidation;
              const isPendingForMe = isValidator && isPendingValidation;

              const b09H = ts.total_hours_b09 ?? ts.entries.find(e => e.category === 'B09_ESIGL')?.hours_worked ?? 0;
              const b13H = ts.total_hours_b13 ?? ts.entries.find(e => e.category === 'B13_QUANTIFICATION')?.hours_worked ?? 0;
              const holH = ts.total_hours_holiday ?? 0;
              const holidayDaysInCard =
                (ts.daily_records || []).filter(d => d.type === 'HOLIDAY').length ||
                (holH > 0 ? Math.round(holH / 8) : 0);
              const leaveH = ts.total_hours_leave ?? 0;
              // Contrat consultant : jours fériés et week-ends non rémunérés (0h)
              const grandH = Math.round((b09H + b13H + leaveH) * 100) / 100;
              const billableDaysCard = Number((grandH / 8).toFixed(1));

              return (
                <div
                  key={ts.id}
                  className={`bg-white rounded-lg border shadow-xs p-5 space-y-4 hover:border-slate-300 transition ${
                    ts.status === 'REJETE' && isAuthor
                      ? 'border-rose-400 ring-1 ring-rose-300'
                      : isPendingForMe
                      ? 'border-amber-400 ring-1 ring-amber-300'
                      : 'border-slate-200'
                  }`}
                >
                  {/* Alerte action requise pour le Validateur Unique (Dr Hope AKOHOUVI AMOU) */}
                  {isPendingForMe && (
                    <div className="bg-gradient-to-r from-amber-50 to-amber-100/70 border border-amber-300 rounded-md p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="flex items-center space-x-2">
                        <span className="text-amber-700 text-sm font-bold">⏳</span>
                        <div>
                          <span className="text-amber-950 font-bold block">
                            Instance de validation : cette feuille attend votre décision
                          </span>
                          <span className="text-amber-900 text-[11px]">
                            Validez si les heures déclarées sont conformes, ou renvoyez avec vos observations à {expert?.full_name || 'l’agent'}.
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 shrink-0">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-200 text-amber-900 border border-amber-300 animate-pulse">
                          À valider
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Ligne Header Fiche */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div className="flex items-center space-x-3">
                      <div className="w-9 h-9 rounded bg-slate-900 text-teal-300 font-bold flex items-center justify-center text-xs shadow-2xs">
                        {expert?.full_name.charAt(0) || 'E'}
                      </div>
                      <div>
                        <h3 className="font-bold text-slate-900 text-sm">
                          {expert?.full_name}
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          {expert?.title} &bull; <span className="font-medium text-slate-700">{ts.month_name}</span> &bull; Base : {expert?.base_location || 'Cotonou'}
                        </p>
                        {/* Validateur unique pour tout le personnel */}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <span className="text-[10px] text-slate-400 font-semibold">
                            Validateur :
                          </span>
                          <span className="px-2 py-0.2 rounded text-[10px] font-bold bg-teal-50 text-teal-900 border border-teal-200">
                            {approver.name}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-3">
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Facturable</span>
                        <span className="text-base font-bold text-slate-900 font-mono">
                          {billableDaysCard} jours ({grandH}h)
                        </span>
                      </div>

                      <span className={`px-2.5 py-1 rounded text-xs font-bold border ${
                        ts.status === 'VALIDE_DIRECTION' ? 'bg-emerald-50 text-emerald-800 border-emerald-200' :
                        isSubmitted ? 'bg-blue-50 text-blue-800 border-blue-200' :
                        ts.status === 'REJETE' ? 'bg-rose-50 text-rose-800 border-rose-300' :
                        'bg-slate-100 text-slate-700 border-slate-200'
                      }`}>
                        {ts.status === 'VALIDE_DIRECTION' ? 'Validé' :
                         isSubmitted ? 'Soumis' :
                         ts.status === 'REJETE' ? 'À corriger' : 'Brouillon'}
                      </span>
                    </div>
                  </div>

                  {/* Observations du validateur / Corrections à apporter */}
                  {ts.status === 'REJETE' && (
                    <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-lg text-xs text-rose-900 space-y-1">
                      <span className="font-bold block uppercase text-[10px] tracking-wider text-rose-800">
                        Observations de {approver.name} — Corrections à apporter :
                      </span>
                      <p className="font-medium leading-relaxed">
                        {ts.rejection_reason || 'Des ajustements ont été demandés par le validateur. Veuillez corriger votre feuille de temps puis la resoumettre.'}
                      </p>
                    </div>
                  )}

                  {/* Synthèse des 2 Milestones & Congés */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 bg-teal-50/60 rounded border border-teal-200">
                      <span className="text-[10px] font-bold text-teal-900 uppercase block">Milestone B09 (eSIGL)</span>
                      <div className="font-bold text-sm text-teal-950 font-mono mt-0.5">
                        {b09H} h <span className="text-[11px] text-teal-700 font-normal">({(b09H / 8).toFixed(1)} j)</span>
                      </div>
                    </div>

                    <div className="p-2.5 bg-indigo-50/60 rounded border border-indigo-200">
                      <span className="text-[10px] font-bold text-indigo-900 uppercase block">Milestone B13 (Appro)</span>
                      <div className="font-bold text-sm text-indigo-950 font-mono mt-0.5">
                        {b13H} h <span className="text-[11px] text-indigo-700 font-normal">({(b13H / 8).toFixed(1)} j)</span>
                      </div>
                    </div>

                    <div className="p-2.5 bg-amber-50/60 rounded border border-amber-200">
                      <span className="text-[10px] font-bold text-amber-900 uppercase block">Jours Fériés (Non payés)</span>
                      <div className="font-bold text-sm text-amber-950 font-mono mt-0.5">
                        {holidayDaysInCard} j <span className="text-[11px] text-amber-700 font-normal">(0 h · Consultant)</span>
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-100 rounded border border-slate-200">
                      <span className="text-[10px] font-bold text-slate-700 uppercase block">Congés & Absences</span>
                      <div className="font-bold text-sm text-slate-900 font-mono mt-0.5">
                        {leaveH} h <span className="text-[11px] text-slate-600 font-normal">({(leaveH / 8).toFixed(1)} j)</span>
                      </div>
                    </div>
                  </div>

                  {/* Détail des activités budgétaires imputées ce mois & temps restant annuel */}
                  {(() => {
                    const cardActMap = getTimesheetActivityHoursMap(ts);
                    const cardActEntries = Object.entries(cardActMap).filter(([, h]) => h > 0);
                    if (cardActEntries.length === 0) return null;
                    const expertLedger = ledgerByExpertId.get(ts.expert_id);
                    return (
                      <div className="bg-slate-50/80 border border-slate-200 rounded-lg p-3 space-y-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 block">
                          Répartition par ligne d&apos;activité &amp; temps restant (FY27)
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {cardActEntries.map(([code, h]) => {
                            const lineInfo = expertLedger?.lines.find(l => l.code === code);
                            const over = lineInfo?.is_over_quota;
                            return (
                              <span
                                key={code}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] border bg-white ${
                                  over ? 'border-rose-300 text-rose-900' : 'border-slate-200 text-slate-800'
                                }`}
                                title={lineInfo?.title || BUDGET_ACTIVITY_BY_CODE[code]?.title || code}
                              >
                                <strong className="font-mono text-teal-900">{code}</strong>
                                <span className="font-mono font-bold">{h}h</span>
                                <span className="text-slate-400">({Number((h / 8).toFixed(2))}j)</span>
                                {lineInfo && (
                                  <span className={`font-mono text-[10px] font-bold px-1.5 py-0.2 rounded ${
                                    over
                                      ? 'bg-rose-100 text-rose-800'
                                      : 'bg-emerald-50 text-emerald-800'
                                  }`}>
                                    Reste : {lineInfo.remaining_days}j / {lineInfo.quota_days}j
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Pied d'actions avec Exports officiels (Excel conforme à l'exemplaire & PDF) */}
                  <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-4 text-slate-500 text-[11px]">
                      <div>
                        <span className="font-semibold text-slate-700">Soumis le :</span> {ts.submission_date || 'Non soumis'}
                      </div>
                      {ts.validated_by && (
                        <div>
                          <span className="font-semibold text-slate-700">Validé par :</span> {ts.validated_by} ({ts.validation_date})
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Bouton Consulter le Calendrier Journalier */}
                      <button
                        onClick={() => handleOpenCalendar(ts, true)}
                        className="px-2.5 py-1 text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded text-xs font-bold transition shadow-2xs"
                        title="Consulter la grille journalière du mois"
                      >
                        Voir Calendrier
                      </button>

                      {/* Export Excel Officiel (modèle exemplaire timesheet.xlsx) */}
                      <button
                        onClick={() => exportTechnicalTimesheetToExcel(ts, expert, undefined, users)}
                        className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-bold transition flex items-center space-x-1 shadow-2xs"
                        title="Télécharger le fichier Excel officiel conforme à l'exemplaire"
                      >
                        <span>Export Excel (Officiel)</span>
                      </button>

                      {/* Export PDF Officiel */}
                      <button
                        onClick={() => exportTechnicalTimesheetToPdf(ts, expert, undefined, users)}
                        className="px-2.5 py-1 bg-slate-700 hover:bg-slate-800 text-white rounded text-xs font-bold transition flex items-center space-x-1 shadow-2xs"
                        title="Télécharger la fiche de temps officielle en PDF Paysage"
                      >
                        <span>PDF Officiel</span>
                      </button>

                      {/* Modifier / Corriger (si Brouillon ou À corriger) */}
                      {(isAuthor || isDirection) && (ts.status === 'BROUILLON' || ts.status === 'REJETE') && (
                        <button
                          onClick={() => handleOpenCalendar(ts, false)}
                          className={`px-2.5 py-1 rounded text-xs font-bold transition border ${
                            ts.status === 'REJETE'
                              ? 'text-rose-800 bg-rose-50 border-rose-300 hover:bg-rose-100'
                              : 'text-slate-700 hover:text-slate-900 border-slate-300'
                          }`}
                        >
                          {ts.status === 'REJETE' ? 'Corriger' : 'Modifier'}
                        </button>
                      )}

                      {/* Soumettre / Resoumettre */}
                      {(isAuthor || isDirection) && (ts.status === 'BROUILLON' || ts.status === 'REJETE') && (
                        <button
                          onClick={() => submitTimesheet(ts.id)}
                          className="px-3 py-1 bg-blue-700 hover:bg-blue-800 text-white rounded text-xs font-bold transition"
                        >
                          {ts.status === 'REJETE' ? 'Resoumettre' : 'Soumettre'}
                        </button>
                      )}

                      {/* Validation ou Renvoi avec observations par le Validateur Unique (Dr Hope AKOHOUVI AMOU) */}
                      {isValidator && isPendingValidation && (
                        <>
                          <button
                            onClick={() => validateTimesheet(ts.id, currentUser?.full_name || 'Dr Hope AKOHOUVI AMOU')}
                            className="px-3.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-bold shadow-xs transition flex items-center space-x-1"
                            title={`Valider la feuille de temps de ${expert?.full_name}`}
                          >
                            <span>Valider</span>
                          </button>
                          <button
                            onClick={() => handleOpenReject(ts)}
                            className="px-2.5 py-1 text-rose-700 hover:bg-rose-50 border border-rose-200 rounded text-xs font-bold transition"
                            title="Saisir des observations et renvoyer à corriger"
                          >
                            Renvoyer à corriger
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
          </>
        ) : (
          <MonthlyActivityReportSection
            selectedMonthId={monthScope === 'ALL' ? 'ALL' : selectedMonthId}
            onSelectMonthId={(val) => {
              if (val === 'ALL') {
                setMonthScope('ALL');
              } else {
                setSelectedMonthId(val);
                setMonthScope('CURRENT');
              }
            }}
          />
        )}

        {/* ==================================================== */}
        {/* MODAL DU CALENDRIER DU MOIS : RENSEIGNER MON TIMESHEET */}
        {/* AVEC LES 8H PAR JOUR, LES 2 MILESTONES, FÉRIÉS & CONGÉS */}
        {/* ==================================================== */}
        {calendarModalOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-2 sm:p-4">
            <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-6xl max-h-[95vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
              {/* Header Modal */}
              <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
                <div>
                  <div className="flex items-center space-x-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-teal-500/20 text-teal-300 border border-teal-500/40 uppercase">
                      Imputation Journalière (Max 8H/Jour)
                    </span>
                    <span className="text-xs text-slate-400">Projet AFGHS-PSI Bénin</span>
                  </div>
                  <h2 className="text-sm sm:text-base font-bold text-white mt-1">
                    {isViewOnly ? 'Consultation du Calendrier Mensuel' : 'Renseigner ma Feuille de Temps (Calendrier du Mois)'}
                  </h2>
                </div>

                <div className="flex items-center space-x-2">
                  {/* Sélecteur de mois (verrouillé lors de l'édition directe d'une fiche existante pour éviter tout doublon) */}
                  <select
                    disabled={isViewOnly || lockedMonthSelector}
                    value={calendarMonthId}
                    onChange={(e) => handleChangeCalendarMonth(e.target.value)}
                    className={`text-xs border border-slate-700 rounded px-2.5 py-1 bg-slate-800 text-white font-semibold outline-none focus:border-teal-500 ${
                      (isViewOnly || lockedMonthSelector) ? 'opacity-70 cursor-not-allowed' : ''
                    }`}
                  >
                    {FISCAL_MONTHS.filter(m => m.id !== 'ALL').map(m => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>

                  <button
                    onClick={() => setCalendarModalOpen(false)}
                    className="text-slate-400 hover:text-white p-1 text-lg font-bold rounded"
                  >
                    &times;
                  </button>
                </div>
              </div>

              {/* Rappel des observations si feuille renvoyée à corriger */}
              {activeTimesheet?.status === 'REJETE' && activeTimesheet?.rejection_reason && (
                <div className="bg-rose-50 border-b border-rose-200 px-4 py-3 text-xs text-rose-900 shrink-0">
                  <span className="font-bold uppercase text-[10px] tracking-wider text-rose-800 block">
                    Observations de Dr Hope AKOHOUVI AMOU — Corrections à apporter :
                  </span>
                  <p className="font-medium mt-0.5">{activeTimesheet.rejection_reason}</p>
                </div>
              )}

              {/* Barre de synthèse & Raccourcis de pré-remplissage */}
              <div className="bg-slate-50 border-b border-slate-200 p-4 shrink-0 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                  <div className="p-2 bg-white rounded border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Milestone B09</span>
                    <span className="text-sm font-bold text-teal-800 font-mono">
                      {calendarTotals.totalB09} h <span className="text-[11px] font-normal text-slate-500">({(calendarTotals.totalB09 / 8).toFixed(1)} j)</span>
                    </span>
                  </div>

                  <div className="p-2 bg-white rounded border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Milestone B13</span>
                    <span className="text-sm font-bold text-indigo-800 font-mono">
                      {calendarTotals.totalB13} h <span className="text-[11px] font-normal text-slate-500">({(calendarTotals.totalB13 / 8).toFixed(1)} j)</span>
                    </span>
                  </div>

                  <div className="p-2 bg-white rounded border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Fériés (Non payés)</span>
                    <span className="text-sm font-bold text-amber-700 font-mono">
                      {calendarTotals.holidayDaysCount} j <span className="text-[11px] font-normal text-slate-500">(0h · Consultant)</span>
                    </span>
                  </div>

                  <div className="p-2 bg-white rounded border border-slate-200">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block">Congés & Repos</span>
                    <span className="text-sm font-bold text-slate-700 font-mono">
                      {calendarTotals.totalLeave} h <span className="text-[11px] font-normal text-slate-500">({(calendarTotals.totalLeave / 8).toFixed(1)} j)</span>
                    </span>
                  </div>

                  <div className="p-2 bg-white rounded border border-teal-300 col-span-2 sm:col-span-1">
                    <span className="text-[10px] font-bold text-teal-900 uppercase block">Total Général</span>
                    <span className="text-sm font-bold text-teal-950 font-mono">
                      {calendarTotals.grandTotalHours} h / {calendarTotals.expectedHours} h
                    </span>
                  </div>
                </div>

                {/* Rappel en direct du solde annuel LOE de l'agent */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-200 text-[11px]">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-bold text-slate-800">
                      Quota Annuel ({calendarExpertObj?.full_name || 'Agent'}) :
                    </span>
                    <span className="font-mono text-slate-700">
                      Utilisé : <strong>{liveLedger.total_worked_days} j</strong> / {liveLedger.annual_quota_days} j ({liveLedger.total_worked_hours}h / {liveLedger.annual_quota_hours}h)
                    </span>
                  </div>
                  <span className={`font-mono font-bold px-2 py-0.5 rounded border ${
                    liveLedger.total_remaining_days < 0
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  }`}>
                    Reste annuel : {liveLedger.total_remaining_days} j ({liveLedger.total_remaining_hours} h)
                  </span>
                </div>

                {/* Barre d'actions rapides (pré-remplissage par activité budgétaire) */}
                {!isViewOnly && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-slate-600 font-semibold">
                        Pré-remplir les jours ouvrés :
                      </span>
                      <select
                        value={quickFillActivityCode}
                        onChange={(e) => setQuickFillActivityCode(e.target.value)}
                        className="text-[11px] border border-slate-300 rounded px-2 py-1 bg-white font-semibold text-slate-800 outline-none max-w-[230px]"
                      >
                        <option value="">-- Choisir une ligne d&apos;activité --</option>
                        {liveLedger.lines.map(l => (
                          <option key={l.code} value={l.code}>
                            {l.code} (reste {l.remaining_days}j) — {l.title.slice(0, 38)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!quickFillActivityCode}
                        onClick={() => handlePresetActivityOnWeekdays(quickFillActivityCode, 8)}
                        className="px-2.5 py-1 bg-white hover:bg-teal-50 disabled:opacity-40 text-teal-900 border border-teal-300 rounded text-[11px] font-bold transition"
                        title="Affecter 8h/j sur cette activité pour tous les jours ouvrés"
                      >
                        8h/j
                      </button>
                      <button
                        type="button"
                        disabled={!quickFillActivityCode}
                        onClick={() => handlePresetActivityOnWeekdays(quickFillActivityCode, 4)}
                        className="px-2.5 py-1 bg-white hover:bg-teal-50 disabled:opacity-40 text-teal-900 border border-teal-300 rounded text-[11px] font-bold transition"
                        title="Affecter 4h/j sur cette activité pour tous les jours ouvrés"
                      >
                        4h/j
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={!activeDayRecord || activeDayRecord.type !== 'WORK' || activeDayRecord.total_hours === 0}
                        onClick={handleApplyDayToAllWeekdays}
                        className="px-2.5 py-1 bg-teal-50 hover:bg-teal-100 disabled:opacity-40 text-teal-900 border border-teal-300 rounded text-[11px] font-bold transition"
                        title="Copier la répartition du jour sélectionné sur tous les jours ouvrés du mois"
                      >
                        Appliquer ce jour à tous les jours ouvrés
                      </button>
                      <button
                        type="button"
                        onClick={handleResetMonth}
                        className="px-2.5 py-1 bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 rounded text-[11px] font-bold transition"
                        title="Vider toutes les heures travaillées du mois"
                      >
                        Vider le mois (0h)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Corps principal : Grille Calendrier + Tableau temps restant (Gauche) | Volet Édition du Jour (Droite) */}
              <div className="p-4 sm:p-5 flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* COLONNE GAUCHE (7 cols) : GRILLE MENSUELLE + SUIVI LOE PAR ACTIVITÉ */}
                <div className="lg:col-span-7 xl:col-span-8 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-1">
                    <span className="font-bold text-xs uppercase tracking-wide text-slate-700">
                      Calendrier &bull; {FISCAL_MONTHS.find(m => m.id === calendarMonthId)?.label}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Cliquez sur un jour pour répartir vos heures sur vos activités (max 8H/j)
                    </span>
                  </div>

                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[520px] space-y-1.5">
                      {/* Header des jours de la semaine (Lun .. Dim) */}
                      <div className="grid grid-cols-7 gap-1 text-center font-bold text-[11px] text-slate-500 uppercase tracking-wider py-1 bg-slate-100 rounded">
                        {DAY_NAMES_HEADER.map(name => (
                          <div key={name} className="py-1">
                            {name}
                          </div>
                        ))}
                      </div>

                      {/* Cases du Calendrier */}
                      <div className="grid grid-cols-7 gap-1.5">
                    {/* Cases vides pour le décalage du 1er jour du mois */}
                    {Array.from({ length: monthFirstDayOfWeek }).map((_, i) => (
                      <div key={`empty-${i}`} className="min-h-[72px] bg-slate-50/40 rounded border border-dashed border-slate-200" />
                    ))}

                    {/* Jours du mois (1..28/29/30/31) */}
                    {calendarDays.map((rec, idx) => {
                      const isSelected = selectedDayIndex === idx;
                      const is8hComplete = rec.total_hours === 8;
                      const isPartial = rec.total_hours > 0 && rec.total_hours < 8;
                      const actEntries = Object.entries(rec.activity_hours || {}).filter(([, h]) => Number(h) > 0);
                      const actLabel = actEntries.map(([code]) => code).join(', ');

                      return (
                        <div
                          key={rec.day}
                          onClick={() => setSelectedDayIndex(idx)}
                          className={`min-h-[76px] p-1.5 rounded-lg border text-left cursor-pointer transition flex flex-col justify-between ${
                            isSelected
                              ? 'ring-2 ring-teal-700 bg-teal-50/70 border-teal-700 shadow-xs'
                              : rec.is_weekend
                                ? 'bg-slate-50/60 border-slate-200 hover:bg-slate-100'
                                : is8hComplete
                                  ? 'bg-emerald-50/40 border-emerald-300 hover:bg-emerald-50'
                                  : isPartial
                                    ? 'bg-amber-50/40 border-amber-300 hover:bg-amber-50'
                                    : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {/* Numéro du jour */}
                          <div className="flex items-center justify-between">
                            <span className={`font-mono font-bold text-xs ${
                              isSelected ? 'text-teal-950 font-extrabold' : rec.is_weekend ? 'text-slate-400' : 'text-slate-800'
                            }`}>
                              {String(rec.day).padStart(2, '0')}
                            </span>
                          </div>

                          {/* Badge d'heures ou d'état */}
                          <div className="my-1">
                            {rec.type === 'HOLIDAY' ? (
                              <div className="text-[9px] font-bold bg-amber-100 text-amber-900 px-1 py-0.5 rounded border border-amber-300 text-center truncate" title={`${rec.note || 'Jour Férié'} — Non rémunéré (0h)`}>
                                Férié (0h)
                              </div>
                            ) : rec.type === 'ANNUAL_LEAVE' ? (
                              <div className="text-[9px] font-bold bg-blue-100 text-blue-900 px-1 py-0.5 rounded border border-blue-300 text-center truncate">
                                Congé 8h
                              </div>
                            ) : rec.type === 'SICK_LEAVE' ? (
                              <div className="text-[9px] font-bold bg-rose-100 text-rose-900 px-1 py-0.5 rounded border border-rose-300 text-center truncate">
                                Maladie 8h
                              </div>
                            ) : rec.type === 'OTHER_LEAVE' ? (
                              <div className="text-[9px] font-bold bg-slate-200 text-slate-800 px-1 py-0.5 rounded text-center truncate">
                                Abs. 8h
                              </div>
                            ) : rec.is_weekend ? (
                              <div className="text-[9px] font-medium text-slate-400 text-center" title="Week-end non rémunéré (Contrat consultant)">
                                Week-end
                              </div>
                            ) : rec.total_hours === 8 ? (
                              <div
                                className="text-[9px] font-bold bg-emerald-100 text-emerald-900 px-1 py-0.5 rounded border border-emerald-300 text-center truncate"
                                title={actEntries.map(([c, h]) => `${c}: ${h}h`).join(' | ') || `8h (${rec.hours_b09} B09 / ${rec.hours_b13} B13)`}
                              >
                                {actLabel ? `8h · ${actLabel}` : `8h (${rec.hours_b09} / ${rec.hours_b13})`}
                              </div>
                            ) : rec.total_hours > 0 ? (
                              <div
                                className="text-[9px] font-bold bg-amber-100 text-amber-900 px-1 py-0.5 rounded border border-amber-300 text-center truncate"
                                title={actEntries.map(([c, h]) => `${c}: ${h}h`).join(' | ') || `${rec.total_hours}h`}
                              >
                                {actLabel ? `${rec.total_hours}h · ${actLabel}` : `${rec.total_hours}h / 8h`}
                              </div>
                            ) : (
                              <div className="text-[9px] font-medium text-slate-400 text-center">
                                0h
                              </div>
                            )}
                          </div>

                          {/* Petite jauge de progression 8h */}
                          <div className="w-full bg-slate-200 h-1 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${
                                rec.total_hours === 8 ? 'bg-emerald-600' : rec.total_hours > 0 ? 'bg-amber-500' : 'bg-transparent'
                              }`}
                              style={{ width: `${Math.min(100, (rec.total_hours / 8) * 100)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                      </div>
                    </div>
                  </div>

                  {/* Tableau en direct du temps imputé ce mois et du temps restant par activité */}
                  <div className="bg-slate-50 border border-slate-200 rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-800">
                        Temps imputé ce mois &amp; Temps restant sur vos lignes d&apos;activités (FY27)
                      </span>
                      <span className="text-[10px] font-mono text-slate-600">
                        {liveLedger.lines.length} ligne(s)
                      </span>
                    </div>
                    <div className="overflow-x-auto max-h-56 overflow-y-auto">
                      <table className="w-full text-[11px] text-left border-collapse min-w-[540px]">
                        <thead className="sticky top-0 bg-white border-b border-slate-200 text-[10px] uppercase text-slate-500">
                          <tr>
                            <th className="py-1.5 px-2.5">Code</th>
                            <th className="py-1.5 px-2.5">Activité</th>
                            <th className="py-1.5 px-2.5 text-right">Ce mois</th>
                            <th className="py-1.5 px-2.5 text-right">Cumul an</th>
                            <th className="py-1.5 px-2.5 text-right">Quota</th>
                            <th className="py-1.5 px-2.5 text-right">Temps restant</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {liveLedger.lines.map(l => (
                            <tr key={l.code} className={l.used_month_hours > 0 ? 'bg-teal-50/30' : ''}>
                              <td className="py-1.5 px-2.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                {l.code}
                              </td>
                              <td className="py-1.5 px-2.5 text-slate-700 max-w-[210px]">
                                <span className="line-clamp-1" title={l.title}>{l.title}</span>
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono font-bold text-teal-900 whitespace-nowrap">
                                {l.used_month_hours > 0 ? `${l.used_month_hours}h` : '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap">
                                {l.total_used_days}j ({l.total_used_hours}h)
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono text-slate-500 whitespace-nowrap">
                                {l.quota_days}j ({l.quota_hours}h)
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono whitespace-nowrap">
                                <span className={`px-1.5 py-0.5 rounded font-bold border ${
                                  l.is_over_quota
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                }`}>
                                  {l.remaining_days}j ({l.remaining_hours}h)
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* COLONNE DROITE (5 cols) : VOLET D'ÉDITION DU JOUR SÉLECTIONNÉ */}
                <div className="lg:col-span-5 xl:col-span-4 bg-slate-50 p-4 sm:p-5 rounded-lg border border-slate-200 space-y-4">
                  {activeDayRecord ? (
                    <>
                      {/* En-tête du jour sélectionné avec navigation précédent/suivant */}
                      <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                        <div>
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                            Jour sélectionné
                          </span>
                          <h3 className="font-bold text-sm text-slate-900">
                            {activeDayRecord.day_of_week} {activeDayRecord.day} {FISCAL_MONTHS.find(m => m.id === calendarMonthId)?.shortLabel}
                          </h3>
                        </div>

                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            disabled={selectedDayIndex === 0}
                            onClick={() => setSelectedDayIndex(prev => Math.max(0, prev - 1))}
                            className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                            title="Jour précédent"
                          >
                            &larr;
                          </button>
                          <button
                            type="button"
                            disabled={selectedDayIndex === calendarDays.length - 1}
                            onClick={() => setSelectedDayIndex(prev => Math.min(calendarDays.length - 1, prev + 1))}
                            className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                            title="Jour suivant"
                          >
                            &rarr;
                          </button>
                        </div>
                      </div>

                      {/* Indicateur visuel du cumul : Max 8H (ou Non rémunéré 0H pour week-ends & fériés) */}
                      <div className={`p-3 rounded-lg border flex items-center justify-between ${
                        activeDayRecord.is_weekend || activeDayRecord.type === 'HOLIDAY'
                          ? 'bg-amber-50/70 border-amber-300 text-amber-950'
                          : activeDayRecord.total_hours === 8
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : activeDayRecord.total_hours > 0
                              ? 'bg-amber-50 border-amber-300 text-amber-900'
                              : 'bg-white border-slate-200 text-slate-700'
                      }`}>
                        <div>
                          <span className="text-[10px] uppercase font-bold block">Cumul du jour :</span>
                          <span className="text-xl font-bold font-mono">
                            {activeDayRecord.is_weekend || activeDayRecord.type === 'HOLIDAY'
                              ? '0 Heure (Non payé)'
                              : `${activeDayRecord.total_hours} / 8 Heures`}
                          </span>
                        </div>
                        <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                          activeDayRecord.is_weekend || activeDayRecord.type === 'HOLIDAY'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : activeDayRecord.total_hours === 8
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-white text-slate-700 border-slate-200'
                        }`}>
                          {activeDayRecord.type === 'HOLIDAY'
                            ? 'Jour Férié (0H)'
                            : activeDayRecord.is_weekend
                            ? 'Week-end (0H)'
                            : activeDayRecord.total_hours === 8
                            ? 'Complet (8H)'
                            : 'Incomplet'}
                        </span>
                      </div>

                      {/* Choix du type de journée (Travail, Férié 0h, Congé, Repos) */}
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                          Statut de la journée :
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            disabled={isViewOnly || activeDayRecord.is_weekend}
                            onClick={() => handleSetDayType('WORK')}
                            className={`p-2 rounded text-xs font-bold transition border text-left disabled:opacity-40 disabled:cursor-not-allowed ${
                              activeDayRecord.type === 'WORK' && !activeDayRecord.is_weekend
                                ? 'bg-teal-800 text-white border-teal-800 shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            Travail (Activités)
                          </button>

                          <button
                            type="button"
                            disabled={isViewOnly}
                            onClick={() => handleSetDayType('HOLIDAY')}
                            className={`p-2 rounded text-xs font-bold transition border text-left ${
                              activeDayRecord.type === 'HOLIDAY'
                                ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            Jour Férié (0H)
                          </button>

                          <button
                            type="button"
                            disabled={isViewOnly || activeDayRecord.is_weekend}
                            onClick={() => handleSetDayType('ANNUAL_LEAVE')}
                            className={`p-2 rounded text-xs font-bold transition border text-left disabled:opacity-40 disabled:cursor-not-allowed ${
                              activeDayRecord.type === 'ANNUAL_LEAVE'
                                ? 'bg-blue-700 text-white border-blue-700 shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            Congé Annuel (8H)
                          </button>

                          <button
                            type="button"
                            disabled={isViewOnly}
                            onClick={() => handleSetDayType('OFF')}
                            className={`p-2 rounded text-xs font-bold transition border text-left ${
                              activeDayRecord.type === 'OFF'
                                ? 'bg-slate-800 text-white border-slate-800 shadow-2xs'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            Non travaillé (0H)
                          </button>
                        </div>
                      </div>

                      {/* Blocage explicite Week-end ou Jour Férié (Contrat de consultant) */}
                      {(activeDayRecord.is_weekend || activeDayRecord.type === 'HOLIDAY') && (
                        <div className="p-3.5 rounded-lg border-2 border-amber-300 bg-amber-50 text-xs text-amber-950 space-y-1">
                          <span className="font-bold uppercase text-[10px] tracking-wider text-amber-900 block">
                            {activeDayRecord.type === 'HOLIDAY'
                              ? 'Jour Férié coché — Imputation bloquée (0h)'
                              : 'Week-end — Imputation bloquée (0h)'}
                          </span>
                          <p className="text-[11px] leading-relaxed text-amber-900">
                            Les agents étant sous <strong>contrat de consultant</strong>, les week-ends et les jours fériés ne sont pas rémunérés. Aucune heure de travail ne peut être chargée sur cette journée.
                          </p>
                        </div>
                      )}

                      {/* Si Travail (hors week-end et férié) : Répartition sur les lignes d'activités budgétaires */}
                      {activeDayRecord.type === 'WORK' && !activeDayRecord.is_weekend && (() => {
                        const dayActs = activeDayRecord.activity_hours || {};
                        const dayActTotal = Object.values(dayActs).reduce(
                          (s, v) => s + (Number(v) || 0),
                          0
                        );
                        const dayRemainingToAllocate = Math.max(0, 8 - dayActTotal);
                        const hasLegacyGlobalOnly =
                          dayActTotal === 0 &&
                          (activeDayRecord.hours_b09 > 0 || activeDayRecord.hours_b13 > 0);

                        const visibleLines = liveLedger.lines.filter(l => {
                          if (dayActivityFilter === 'PLANNED') {
                            return l.planned_months.includes(calendarMonthId);
                          }
                          if (dayActivityFilter === 'B09') {
                            return l.milestone === 'B09' || l.milestone === 'TRANSVERSAL';
                          }
                          if (dayActivityFilter === 'B13') {
                            return l.milestone === 'B13' || l.milestone === 'TRANSVERSAL';
                          }
                          return true;
                        });

                        return (
                          <div className="space-y-3 pt-2 border-t border-slate-200">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                                Répartir sur vos activités ({dayActTotal}h / 8h)
                              </span>
                              <span className="text-[10px] font-mono font-semibold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200">
                                Dispo ce jour : {dayRemainingToAllocate}h
                              </span>
                            </div>

                            {hasLegacyGlobalOnly && (
                              <div className="p-2 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-900">
                                Ancienne saisie globale ({activeDayRecord.hours_b09}h B09 / {activeDayRecord.hours_b13}h B13). Saisissez des heures sur une ligne ci-dessous pour ventiler ce jour par activité.
                              </div>
                            )}

                            {/* Filtres rapides des lignes d'activités */}
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { id: 'ALL', label: `Toutes (${liveLedger.lines.length})` },
                                  { id: 'PLANNED', label: 'Prévues ce mois' },
                                  { id: 'B09', label: 'B09' },
                                  { id: 'B13', label: 'B13' },
                                ] as const
                              ).map(tab => (
                                <button
                                  key={tab.id}
                                  type="button"
                                  onClick={() => setDayActivityFilter(tab.id)}
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold border transition ${
                                    dayActivityFilter === tab.id
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                  }`}
                                >
                                  {tab.label}
                                </button>
                              ))}
                            </div>

                            {/* Cartes d'activités du jour avec solde restant en direct */}
                            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                              {visibleLines.length === 0 ? (
                                <p className="text-[11px] text-slate-400 italic py-2 text-center">
                                  Aucune activité prévue sur ce filtre. Passez sur &laquo;&nbsp;Toutes&nbsp;&raquo;.
                                </p>
                              ) : (
                                visibleLines.map(line => {
                                  const dayVal = Number(dayActs[line.code] || 0);
                                  const maxForThisActivity = Math.min(8, dayVal + dayRemainingToAllocate);
                                  const isPlannedThisMonth = line.planned_months.includes(calendarMonthId);
                                  const isLowQuota = !line.is_over_quota && line.quota_hours > 0 && line.remaining_hours <= line.quota_hours * 0.25;

                                  return (
                                    <div
                                      key={line.code}
                                      className={`p-2.5 rounded-lg border space-y-1.5 transition ${
                                        dayVal > 0
                                          ? 'bg-teal-50/50 border-teal-300 shadow-2xs'
                                          : 'bg-white border-slate-200'
                                      }`}
                                    >
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                          <div className="flex flex-wrap items-center gap-1">
                                            <span className="font-mono font-bold text-[11px] text-slate-900">
                                              {line.code}
                                            </span>
                                            <span className={`px-1 py-0.2 rounded text-[9px] font-bold ${
                                              line.milestone === 'B09'
                                                ? 'bg-teal-100 text-teal-800'
                                                : line.milestone === 'TRANSVERSAL'
                                                ? 'bg-purple-100 text-purple-800'
                                                : 'bg-indigo-100 text-indigo-800'
                                            }`}>
                                              {line.milestone === 'TRANSVERSAL' ? 'B09/B13' : line.milestone}
                                            </span>
                                            {isPlannedThisMonth && (
                                              <span className="px-1 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800">
                                                Mois prévu
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-[10px] text-slate-600 line-clamp-2 mt-0.5" title={line.title}>
                                            {line.title}
                                          </p>
                                        </div>

                                        <div className="flex items-center space-x-1 shrink-0 font-mono text-xs">
                                          <input
                                            type="number"
                                            min="0"
                                            max={maxForThisActivity}
                                            step="0.5"
                                            disabled={isViewOnly}
                                            value={dayVal}
                                            onChange={(e) =>
                                              handleUpdateDayActivityHours(line.code, parseFloat(e.target.value))
                                            }
                                            className="w-14 text-center border border-slate-300 rounded px-1.5 py-1 font-bold text-slate-900 outline-none focus:border-teal-700 bg-white"
                                          />
                                          <span className="text-slate-500 font-bold">h</span>
                                        </div>
                                      </div>

                                      {/* Boutons rapides du jour */}
                                      {!isViewOnly && (
                                        <div className="flex items-center gap-1">
                                          {[0, 2, 4, 8].map(presetH => {
                                            const disabledPreset =
                                              presetH > 0 && presetH > maxForThisActivity;
                                            return (
                                              <button
                                                key={presetH}
                                                type="button"
                                                disabled={disabledPreset}
                                                onClick={() => handleUpdateDayActivityHours(line.code, presetH)}
                                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                                                  dayVal === presetH && presetH > 0
                                                    ? 'bg-teal-800 text-white border-teal-800'
                                                    : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200 disabled:opacity-30 disabled:cursor-not-allowed'
                                                }`}
                                              >
                                                {presetH}h
                                              </button>
                                            );
                                          })}
                                        </div>
                                      )}

                                      {/* Solde en direct du temps restant sur cette ligne d'activité */}
                                      <div className="pt-1 border-t border-slate-100 space-y-1">
                                        <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono">
                                          <span className="text-slate-500">
                                            Quota : <strong>{line.quota_days}j</strong> &bull; Utilisé : <strong>{line.total_used_days}j</strong>
                                          </span>
                                          <span className={`font-bold px-1.5 py-0.2 rounded ${
                                            line.is_over_quota
                                              ? 'bg-rose-100 text-rose-800'
                                              : isLowQuota
                                              ? 'bg-amber-100 text-amber-900'
                                              : 'bg-emerald-50 text-emerald-800'
                                          }`}>
                                            {line.is_over_quota
                                              ? `Dépassement : ${Math.abs(line.remaining_days)}j (${Math.abs(line.remaining_hours)}h)`
                                              : `Reste : ${line.remaining_days}j (${line.remaining_hours}h)`}
                                          </span>
                                        </div>
                                        <div className="w-full bg-slate-200 h-1 rounded-full overflow-hidden">
                                          <div
                                            className={`h-full transition-all ${
                                              line.is_over_quota
                                                ? 'bg-rose-600'
                                                : isLowQuota
                                                ? 'bg-amber-500'
                                                : 'bg-teal-600'
                                            }`}
                                            style={{ width: `${Math.min(100, line.pct_used)}%` }}
                                          />
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {/* Note / Précisions pour le jour */}
                      <div className="space-y-1">
                        <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wide">
                          {activeDayRecord.type === 'HOLIDAY' ? 'Nom du jour férié :' : 'Activités / Tâches du jour :'}
                        </label>
                        <input
                          type="text"
                          disabled={isViewOnly}
                          placeholder={activeDayRecord.type === 'HOLIDAY' ? 'Ex: Ramadan, Toussaint...' : 'Ex: Validation des rapports SIGL, réunion appro...'}
                          value={activeDayRecord.note || ''}
                          onChange={(e) => handleUpdateDayNote(e.target.value)}
                          className="w-full text-xs border border-slate-300 rounded p-2 bg-white outline-none focus:border-teal-700"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="p-8 text-center text-slate-400 text-xs">
                      Sélectionnez un jour dans le calendrier.
                    </div>
                  )}
                </div>
              </div>

              {/* Commentaires globaux & Footer */}
              <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 shrink-0 space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wide mb-1">
                    Commentaires généraux sur le mois (Optionnel) :
                  </label>
                  <textarea
                    rows={1}
                    disabled={isViewOnly}
                    placeholder=""
                    value={calendarComments}
                    onChange={(e) => setCalendarComments(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded p-2 bg-white outline-none focus:border-teal-700"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <span className="text-[11px] text-slate-500 font-medium">
                    Total validé : <strong className="text-slate-900">{calendarTotals.grandTotalHours} heures ({calendarTotals.totalDaysWorked} jours)</strong> &bull; Limite contractuelle de 8H max par jour ouvré.
                  </span>

                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => setCalendarModalOpen(false)}
                      className="px-3.5 py-1.5 border border-slate-300 rounded text-slate-700 hover:bg-slate-100 text-xs font-bold transition"
                    >
                      {isViewOnly ? 'Fermer' : 'Annuler'}
                    </button>

                    {!isViewOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSaveTimesheet(false)}
                          className="px-3.5 py-1.5 border border-teal-300 text-teal-800 hover:bg-teal-50 rounded text-xs font-bold transition shadow-2xs"
                        >
                          Enregistrer Brouillon
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSaveTimesheet(true)}
                          className="px-4 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded text-xs font-bold shadow-xs transition"
                        >
                          {activeTimesheet?.status === 'REJETE'
                            ? 'Resoumettre pour Validation'
                            : 'Soumettre pour Validation'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: OBSERVATIONS & RENVOI À CORRIGER */}
        {rejectModalOpen && (
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-lg shadow-xl border border-slate-300 w-full max-w-md">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50 rounded-t-lg">
                <h3 className="font-bold text-xs uppercase tracking-wide text-slate-900">Observations &amp; Renvoi à corriger</h3>
                <button
                  onClick={() => setRejectModalOpen(false)}
                  className="text-slate-500 hover:text-slate-800 text-xs font-bold"
                >
                  &times;
                </button>
              </div>

              <form onSubmit={handleConfirmReject} className="p-5 space-y-3 text-xs">
                <p className="text-slate-600">
                  Saisissez vos observations et les corrections attendues. L&apos;intéressé(e) verra directement ce message ainsi que le statut <strong>À corriger</strong> :
                </p>
                <textarea
                  required
                  rows={3}
                  placeholder="Ex. : Merci de préciser la répartition B09 / B13 du 12 au 15 et de compléter les activités..."
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  className="w-full border border-slate-300 rounded p-2.5 outline-none focus:border-rose-600"
                />

                <div className="pt-3 border-t border-slate-100 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setRejectModalOpen(false)}
                    className="px-3 py-1.5 border border-slate-200 rounded text-slate-600 hover:bg-slate-50 font-medium"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-1.5 bg-rose-700 hover:bg-rose-800 text-white rounded font-semibold"
                  >
                    Renvoyer à l&apos;intéressé (À corriger)
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </ModuleGuard>
  );
}
