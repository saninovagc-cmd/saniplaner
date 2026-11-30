import { MonthlyTimesheet, TimesheetDayRecord, UserProfile } from '@/types';

/**
 * Ratio officiel issu du Budget Saninova PSI v14 (Hypothèses!B60) :
 * Part de l'activité transversale B09/B13.1 imputée à B09 (le reste sur B13).
 */
export const B09_TRANSVERSAL_RATIO = 0.0292882379;

export type BudgetActivityMilestone = 'B09' | 'B13' | 'TRANSVERSAL';

export interface BudgetActivityCatalogItem {
  code: string;
  milestone: BudgetActivityMilestone;
  title: string;
  planned_months: string[];
}

const ALL_FY27_MONTHS = [
  '2026-10', '2026-11', '2026-12',
  '2027-01', '2027-02', '2027-03',
  '2027-04', '2027-05', '2027-06',
  '2027-07', '2027-08', '2027-09',
];

/**
 * Référentiel des 19 activités du Budget v14 (feuille « Plan activités »)
 * + 2 lignes d'appui pour les fonctions administratives/financières/logistique.
 */
export const BUDGET_ACTIVITY_CATALOG: BudgetActivityCatalogItem[] = [
  {
    code: 'B09.1',
    milestone: 'B09',
    title: 'Renforcer les capacités des IT départementaux sur l’administration et le support du eSIGL',
    planned_months: ['2026-12'],
  },
  {
    code: 'B09.2',
    milestone: 'B09',
    title: 'Assurer le support et la maintenance continus du eSIGL',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B09.3',
    milestone: 'B09',
    title: 'Prise de contact et état des lieux de la chaîne d’approvisionnement (niveaux intermédiaire et opérationnel)',
    planned_months: ['2026-10', '2026-11'],
  },
  {
    code: 'B09.4',
    milestone: 'B09',
    title: 'Suivi continu du rapportage des données logistiques (A7)',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B09.5',
    milestone: 'B09',
    title: 'Contrôle qualité semestriel des données logistiques dans les zones sanitaires',
    planned_months: ['2027-01', '2027-07'],
  },
  {
    code: 'B09.6',
    milestone: 'B09',
    title: 'Supervisions formatives intégrées (FOSA, DRZ, zones sanitaires)',
    planned_months: ['2026-11', '2027-02', '2027-05', '2027-08'],
  },
  {
    code: 'B09.7',
    milestone: 'B09',
    title: 'Coordination, rapportage à PSI et preuves de vérification B09',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B13.1',
    milestone: 'B13',
    title: 'Validation semestrielle des données logistiques des ILP (phase sud et phase nord)',
    planned_months: ['2026-11', '2026-12', '2027-05', '2027-06'],
  },
  {
    code: 'B13.2',
    milestone: 'B13',
    title: 'Revue semestrielle des plans d’approvisionnement (quantification)',
    planned_months: ['2027-02', '2027-08'],
  },
  {
    code: 'B13.3',
    milestone: 'B13',
    title: 'Soumission mensuelle des drafts et trimestrielle des versions finales des plans d’approvisionnement dans QAT',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B13.4',
    milestone: 'B13',
    title: 'Réunion trimestrielle du Groupe Technique de Travail (GTT)',
    planned_months: ['2026-12', '2027-03', '2027-06', '2027-09'],
  },
  {
    code: 'B13.5',
    milestone: 'B13',
    title: 'Recyclage des acteurs chargés de la soumission et du suivi des plans d’approvisionnement dans QAT',
    planned_months: ['2027-01'],
  },
  {
    code: 'B13.6',
    milestone: 'B13',
    title: 'Renforcement des capacités des GDRZS sur la gestion des stocks des ILP',
    planned_months: ['2027-05', '2027-08'],
  },
  {
    code: 'B13.7',
    milestone: 'B13',
    title: 'Élaboration et actualisation des Plannings Optimisés d’Approvisionnement (POA) des zones sanitaires',
    planned_months: ['2026-11', '2027-05'],
  },
  {
    code: 'B13.8',
    milestone: 'B13',
    title: 'Suivi continu de la mise en œuvre des POA',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B13.9',
    milestone: 'B13',
    title: 'Participation à la campagne de CPS (plan de distribution SPAQ)',
    planned_months: ['2027-06', '2027-07', '2027-08', '2027-09'],
  },
  {
    code: 'B13.10',
    milestone: 'B13',
    title: 'Coordination, rapportage à PSI et preuves de vérification B13',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B13.11',
    milestone: 'B13',
    title: 'Renforcer les capacités des acteurs des FS et DRZS sur la saisie et l’analyse des données dans le eSIGL',
    planned_months: ['2027-01', '2027-02', '2027-03'],
  },
  {
    code: 'B09/B13.1',
    milestone: 'TRANSVERSAL',
    title: 'Consolider la migration du eSIGL vers le Data Center du Gouvernement',
    planned_months: ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'],
  },
  {
    code: 'B09-APPUI',
    milestone: 'B09',
    title: 'Appui administratif, financier et logistique — Jalon B09 (eSIGL & Supervision)',
    planned_months: ALL_FY27_MONTHS,
  },
  {
    code: 'B13-APPUI',
    milestone: 'B13',
    title: 'Appui administratif, financier et logistique — Jalon B13 (Quantification & POA)',
    planned_months: ALL_FY27_MONTHS,
  },
];

export const BUDGET_ACTIVITY_BY_CODE: Record<string, BudgetActivityCatalogItem> = Object.fromEntries(
  BUDGET_ACTIVITY_CATALOG.map(item => [item.code, item])
);

/**
 * Quotas LOE annuels officiels (en jours, total = 264 j/an) par personnel et ligne d'activité,
 * extraits exactement de Budget_Saninova_PSI_B09_B13_v14_01 NOVEMBRE 2026 (1).xlsx (Plan activités).
 */
export const PERSONNEL_ACTIVITY_DAYS: Record<string, Record<string, number>> = {
  'usr-dir': {
    'B09.1': 5,
    'B09.2': 9,
    'B09.4': 9,
    'B09.6': 5,
    'B09.7': 77,
    'B13.1': 14,
    'B13.2': 23,
    'B13.3': 9,
    'B13.4': 19,
    'B13.7': 9,
    'B13.9': 13,
    'B13.10': 36,
    'B13.11': 19,
    'B09/B13.1': 17,
  },
  'usr-sis-1': {
    'B09.1': 27,
    'B09.2': 65,
    'B09.4': 15,
    'B09.5': 8,
    'B13.1': 31,
    'B13.3': 15,
    'B13.8': 11,
    'B13.11': 31,
    'B09/B13.1': 61,
  },
  'usr-sis-2': {
    'B09.1': 30,
    'B09.2': 64,
    'B09.4': 17,
    'B09.5': 9,
    'B09.6': 9,
    'B13.1': 34,
    'B13.8': 20,
    'B13.11': 43,
    'B09/B13.1': 38,
  },
  'usr-cs': {
    'B13.1': 45,
    'B13.2': 45,
    'B13.3': 60,
    'B13.4': 20,
    'B13.5': 24,
    'B13.6': 18,
    'B13.7': 14,
    'B13.9': 28,
    'B13.10': 10,
  },
  'usr-se': {
    'B09.4': 40,
    'B09.5': 25,
    'B09.6': 15,
    'B09.7': 45,
    'B13.1': 30,
    'B13.7': 20,
    'B13.8': 20,
    'B13.10': 25,
    'B13.11': 44,
  },
  'usr-rsco-3': {
    'B09.3': 15,
    'B09.4': 38,
    'B09.5': 10,
    'B09.6': 15,
    'B13.1': 15,
    'B13.6': 10,
    'B13.7': 45,
    'B13.8': 37,
    'B13.9': 56,
    'B13.11': 23,
  },
  'usr-rsco-2': {
    'B09.3': 12,
    'B09.4': 41,
    'B09.5': 10,
    'B09.6': 15,
    'B13.1': 15,
    'B13.6': 14,
    'B13.7': 65,
    'B13.8': 57,
    'B13.11': 35,
  },
  'usr-rsco-1': {
    'B09.3': 12,
    'B09.4': 41,
    'B09.5': 10,
    'B09.6': 15,
    'B13.1': 15,
    'B13.6': 12,
    'B13.7': 55,
    'B13.8': 47,
    'B13.9': 22,
    'B13.11': 35,
  },
};

export interface PersonnelActivityQuota {
  code: string;
  milestone: BudgetActivityMilestone;
  title: string;
  planned_months: string[];
  quota_days: number;
  quota_hours: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Retourne les lignes d'activités budgétaires et leurs quotas annuels (jours et heures) pour un membre du personnel.
 */
export function getPersonnelActivityQuotas(
  expertId: string,
  user?: UserProfile
): PersonnelActivityQuota[] {
  const assignedMap = PERSONNEL_ACTIVITY_DAYS[expertId];

  if (assignedMap) {
    return BUDGET_ACTIVITY_CATALOG.filter(item => (assignedMap[item.code] || 0) > 0).map(item => {
      const days = assignedMap[item.code] || 0;
      return {
        code: item.code,
        milestone: item.milestone,
        title: item.title,
        planned_months: item.planned_months,
        quota_days: days,
        quota_hours: round2(days * 8),
      };
    });
  }

  // Fallback pour les postes d'appui (Finance, Administration, Conducteur) selon leurs quotas LOE B09 / B13
  const b09Days = user?.loe_b09 ?? 132;
  const b13Days = user?.loe_b13 ?? 132;
  const fallback: PersonnelActivityQuota[] = [];
  if (b09Days > 0) {
    const cat = BUDGET_ACTIVITY_BY_CODE['B09-APPUI'];
    fallback.push({
      code: cat.code,
      milestone: cat.milestone,
      title: cat.title,
      planned_months: cat.planned_months,
      quota_days: b09Days,
      quota_hours: round2(b09Days * 8),
    });
  }
  if (b13Days > 0) {
    const cat = BUDGET_ACTIVITY_BY_CODE['B13-APPUI'];
    fallback.push({
      code: cat.code,
      milestone: cat.milestone,
      title: cat.title,
      planned_months: cat.planned_months,
      quota_days: b13Days,
      quota_hours: round2(b13Days * 8),
    });
  }
  return fallback;
}

/**
 * Dérive les heures B09 et B13 d'une journée à partir de la ventilation par activité.
 * Respecte la clé budgétaire officielle pour l'activité transversale B09/B13.1.
 */
export function computeMilestoneHoursFromActivities(
  activityHours: Record<string, number>
): { hours_b09: number; hours_b13: number; total_hours: number } {
  let b09 = 0;
  let b13 = 0;
  let total = 0;

  for (const [code, raw] of Object.entries(activityHours || {})) {
    const val = Number(raw);
    if (!Number.isFinite(val) || val <= 0) continue;
    total += val;
    const info = BUDGET_ACTIVITY_BY_CODE[code];
    if (info?.milestone === 'B09' || code.startsWith('B09.')) {
      b09 += val;
    } else if (info?.milestone === 'TRANSVERSAL' || code === 'B09/B13.1') {
      const partB09 = round2(val * B09_TRANSVERSAL_RATIO);
      b09 += partB09;
      b13 += round2(val - partB09);
    } else {
      b13 += val;
    }
  }

  const roundedTotal = round2(total);
  const roundedB09 = Math.min(roundedTotal, round2(b09));
  const roundedB13 = round2(roundedTotal - roundedB09);
  return {
    hours_b09: roundedB09,
    hours_b13: roundedB13,
    total_hours: roundedTotal,
  };
}

/**
 * Agrège toutes les heures d'un mois par code d'activité à partir de la grille journalière.
 */
export function aggregateMonthActivityHours(
  days: TimesheetDayRecord[]
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const d of days || []) {
    if (!d || d.type !== 'WORK' || !d.activity_hours) continue;
    for (const [code, raw] of Object.entries(d.activity_hours)) {
      const h = Number(raw);
      if (Number.isFinite(h) && h > 0) {
        totals[code] = round2((totals[code] || 0) + h);
      }
    }
  }
  return totals;
}

/**
 * Extrait la ventilation par activité d'un timesheet enregistré (via `activity_totals` ou `daily_records`).
 */
export function getTimesheetActivityHoursMap(ts: MonthlyTimesheet): Record<string, number> {
  if (ts.daily_records && ts.daily_records.length > 0) {
    const fromDays = aggregateMonthActivityHours(ts.daily_records);
    if (Object.keys(fromDays).length > 0) return fromDays;
  }
  if (ts.activity_totals && Object.keys(ts.activity_totals).length > 0) {
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(ts.activity_totals)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) clean[k] = round2(n);
    }
    return clean;
  }
  return {};
}

export interface ActivityLoeLedgerLine {
  code: string;
  milestone: BudgetActivityMilestone;
  title: string;
  planned_months: string[];
  quota_days: number;
  quota_hours: number;
  used_other_hours: number;
  used_month_hours: number;
  total_used_hours: number;
  total_used_days: number;
  remaining_hours: number;
  remaining_days: number;
  pct_used: number;
  is_over_quota: boolean;
}

export interface PersonnelLoeLedger {
  expert_id: string;
  annual_quota_days: number;
  annual_quota_hours: number;
  total_worked_hours: number;
  total_worked_days: number;
  total_remaining_days: number;
  total_remaining_hours: number;
  unattributed_legacy_hours: number;
  b09: { quota_days: number; used_days: number; remaining_days: number };
  b13: { quota_days: number; used_days: number; remaining_days: number };
  lines: ActivityLoeLedgerLine[];
}

/**
 * Calcule le grand livre temps (LOE consommé + temps restant par ligne d'activité) d'un agent sur FY27.
 * Si `draftOverride` est fourni, les heures du mois en cours d'édition remplacent la version enregistrée pour un suivi en direct.
 */
export function computePersonnelLoeLedger(
  expertId: string,
  allTimesheets: MonthlyTimesheet[],
  user?: UserProfile,
  draftOverride?: { year: number; month: number; days: TimesheetDayRecord[] }
): PersonnelLoeLedger {
  const baseQuotas = getPersonnelActivityQuotas(expertId, user);
  const quotaByCode = new Map<string, PersonnelActivityQuota>();
  baseQuotas.forEach(q => quotaByCode.set(q.code, q));

  const otherMonthsHours: Record<string, number> = {};
  const draftMonthHours: Record<string, number> = {};
  let legacyB09Hours = 0;
  let legacyB13Hours = 0;
  let totalB09Hours = 0;
  let totalB13Hours = 0;

  for (const ts of allTimesheets || []) {
    if (!ts || ts.expert_id !== expertId) continue;
    const isOverriddenMonth =
      draftOverride &&
      ts.period_year === draftOverride.year &&
      ts.period_month === draftOverride.month;
    if (isOverriddenMonth) continue;

    const actMap = getTimesheetActivityHoursMap(ts);
    const actKeys = Object.keys(actMap);
    if (actKeys.length > 0) {
      actKeys.forEach(code => {
        const h = actMap[code];
        otherMonthsHours[code] = round2((otherMonthsHours[code] || 0) + h);
      });
      const derived = computeMilestoneHoursFromActivities(actMap);
      totalB09Hours += derived.hours_b09;
      totalB13Hours += derived.hours_b13;
    } else {
      const b09 = Number(ts.total_hours_b09 || 0);
      const b13 = Number(ts.total_hours_b13 || 0);
      legacyB09Hours += b09;
      legacyB13Hours += b13;
      totalB09Hours += b09;
      totalB13Hours += b13;
    }
  }

  if (draftOverride) {
    const draftActMap = aggregateMonthActivityHours(draftOverride.days);
    const draftKeys = Object.keys(draftActMap);
    if (draftKeys.length > 0) {
      draftKeys.forEach(code => {
        draftMonthHours[code] = draftActMap[code];
      });
      const derived = computeMilestoneHoursFromActivities(draftActMap);
      totalB09Hours += derived.hours_b09;
      totalB13Hours += derived.hours_b13;
    } else {
      const dayB09 = draftOverride.days.reduce((s, d) => s + (d.hours_b09 || 0), 0);
      const dayB13 = draftOverride.days.reduce((s, d) => s + (d.hours_b13 || 0), 0);
      legacyB09Hours += dayB09;
      legacyB13Hours += dayB13;
      totalB09Hours += dayB09;
      totalB13Hours += dayB13;
    }
  }

  // Inclure d'éventuelles activités hors quota initial déjà saisies pour n'en perdre aucune
  const allCodes = new Set<string>([
    ...baseQuotas.map(q => q.code),
    ...Object.keys(otherMonthsHours),
    ...Object.keys(draftMonthHours),
  ]);

  const lines: ActivityLoeLedgerLine[] = Array.from(allCodes).map(code => {
    const q = quotaByCode.get(code);
    const cat = BUDGET_ACTIVITY_BY_CODE[code];
    const quotaDays = q?.quota_days ?? 0;
    const quotaHours = round2(quotaDays * 8);
    const usedOther = round2(otherMonthsHours[code] || 0);
    const usedMonth = round2(draftMonthHours[code] || 0);
    const totalUsedHours = round2(usedOther + usedMonth);
    const totalUsedDays = round2(totalUsedHours / 8);
    const remainingHours = round2(quotaHours - totalUsedHours);
    const remainingDays = round2(remainingHours / 8);
    const pctUsed =
      quotaHours > 0 ? Math.round((totalUsedHours / quotaHours) * 100) : totalUsedHours > 0 ? 100 : 0;

    return {
      code,
      milestone: q?.milestone || cat?.milestone || (code.startsWith('B09') ? 'B09' : 'B13'),
      title: q?.title || cat?.title || code,
      planned_months: q?.planned_months || cat?.planned_months || [],
      quota_days: quotaDays,
      quota_hours: quotaHours,
      used_other_hours: usedOther,
      used_month_hours: usedMonth,
      total_used_hours: totalUsedHours,
      total_used_days: totalUsedDays,
      remaining_hours: remainingHours,
      remaining_days: remainingDays,
      pct_used: pctUsed,
      is_over_quota: totalUsedHours > quotaHours + 0.01,
    };
  });

  const annualQuotaDays = round2(
    user?.loe_total ?? baseQuotas.reduce((s, q) => s + q.quota_days, 0)
  );
  const annualQuotaHours = round2(annualQuotaDays * 8);
  const totalWorkedHours = round2(totalB09Hours + totalB13Hours);
  const totalWorkedDays = round2(totalWorkedHours / 8);
  const totalRemainingHours = round2(annualQuotaHours - totalWorkedHours);
  const totalRemainingDays = round2(totalRemainingHours / 8);

  const b09QuotaDays = round2(
    user?.loe_b09 ??
      baseQuotas.reduce((s, q) => {
        if (q.milestone === 'B09') return s + q.quota_days;
        if (q.milestone === 'TRANSVERSAL') return s + q.quota_days * B09_TRANSVERSAL_RATIO;
        return s;
      }, 0)
  );
  const b13QuotaDays = round2(
    user?.loe_b13 ?? Math.max(0, annualQuotaDays - b09QuotaDays)
  );
  const b09UsedDays = round2(totalB09Hours / 8);
  const b13UsedDays = round2(totalB13Hours / 8);

  return {
    expert_id: expertId,
    annual_quota_days: annualQuotaDays,
    annual_quota_hours: annualQuotaHours,
    total_worked_hours: totalWorkedHours,
    total_worked_days: totalWorkedDays,
    total_remaining_days: totalRemainingDays,
    total_remaining_hours: totalRemainingHours,
    unattributed_legacy_hours: round2(legacyB09Hours + legacyB13Hours),
    b09: {
      quota_days: b09QuotaDays,
      used_days: b09UsedDays,
      remaining_days: round2(b09QuotaDays - b09UsedDays),
    },
    b13: {
      quota_days: b13QuotaDays,
      used_days: b13UsedDays,
      remaining_days: round2(b13QuotaDays - b13UsedDays),
    },
    lines,
  };
}
