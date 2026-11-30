import {
  UserProfile,
  WorkPlanActivity,
  WeeklyActivity,
  WeeklySubmission,
  MonthlyTimesheet,
  MonthlyActivityReport,
  ProjectRisk,
  B09MonthlyMetric,
  B13Item,
  BudgetExpenditure,
  FieldMission,
  Training,
  MeetingSession,
  Deliverable,
} from '@/types';
import {
  getCurrentFiscalWeekNum,
  getFiscalWeek,
  normalizeWeekNumber,
} from '@/lib/fiscal-weeks';
import {
  isSoleTimesheetValidator,
  canUserApproveTimesheet,
} from '@/lib/timesheet-export';
import { computePersonnelLoeLedger } from '@/lib/personnel-loe-quotas';

export type AlertSeverity = 'CRITIQUE' | 'ATTENTION' | 'INFO';

export type AlertCategory =
  | 'INSTANCES'
  | 'PLANNING'
  | 'RETARDS'
  | 'MISSIONS'
  | 'B09_B13'
  | 'LOE_BUDGET'
  | 'RISQUES';

export interface AIAssistantAlert {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  summary: string;
  count?: number;
  href: string;
  actionLabel: string;
  detailLines: string[];
  reminderTemplate?: string;
}

export interface HealthPillar {
  id: string;
  label: string;
  score: number;
  detail: string;
}

export interface AIProjectHealth {
  score: number;
  grade: 'EXCELLENT' | 'BON' | 'VIGILANCE' | 'CRITIQUE';
  pillars: HealthPillar[];
}

export interface AIUpcomingItem {
  id: string;
  kind: 'REUNION' | 'FORMATION' | 'MISSION' | 'ECHEANCE';
  title: string;
  date: string;
  subtitle: string;
  href: string;
}

export interface AIQuickSummary {
  greeting: string;
  roleLabel: string;
  isManager: boolean;
  isPartner: boolean;
  currentWeekNum: number;
  currentWeekLabel: string;
  topPriorities: string[];
  upcomingEvents: AIUpcomingItem[];
  executiveDigestText: string;
}

export interface AIAssistantSnapshot {
  generatedAtIso: string;
  alerts: AIAssistantAlert[];
  counts: {
    total: number;
    critical: number;
    warning: number;
    info: number;
  };
  health: AIProjectHealth;
  summary: AIQuickSummary;
}

export interface AIChatLink {
  label: string;
  href: string;
}

export interface AIChatResponse {
  answer: string;
  bullets: string[];
  links: AIChatLink[];
  copyText?: string;
}

export interface AIContextData {
  currentUser: UserProfile;
  users: UserProfile[];
  activities: WorkPlanActivity[];
  weeklyActivities: WeeklyActivity[];
  weeklySubmissions: WeeklySubmission[];
  timesheets: MonthlyTimesheet[];
  monthlyReports: MonthlyActivityReport[];
  projectRisks: ProjectRisk[];
  b09Metrics: B09MonthlyMetric[];
  b13Items: B13Item[];
  expenditures: BudgetExpenditure[];
  missions: FieldMission[];
  trainings: Training[];
  meetings: MeetingSession[];
  deliverables: Deliverable[];
}

const TOTAL_PROJECT_BUDGET_FCFA = 406_958_299;

const MONTHS_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDaysYmd(base: Date, days: number): string {
  const copy = new Date(base);
  copy.setDate(copy.getDate() + days);
  return toYmd(copy);
}

function isValidYmd(val?: string): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val));
}

function formatDateFr(ymd?: string): string {
  if (!isValidYmd(ymd)) return ymd || 'Date N/A';
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

function daysBetweenYmd(fromYmd: string, toDateYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toDateYmd}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / (1000 * 60 * 60 * 24));
}

function normalizeText(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function shortName(fullName?: string): string {
  if (!fullName) return 'Collègue';
  return fullName.split('—')[0].trim();
}

function userNameById(users: UserProfile[], id?: string): string {
  if (!id) return 'Non assigné';
  return users.find(u => u.id === id)?.full_name || id;
}

function isMissionEnded(m: FieldMission, todayStr: string): boolean {
  if (m.status === 'REALISEE' || m.status === 'CLOTUREE') return true;
  if (!isValidYmd(m.return_date)) return false;
  return m.return_date < todayStr;
}

function getMissionMissingTeams(
  m: FieldMission,
  users: UserProfile[]
): { teamId?: string; teamName: string; leadId: string; leadName: string; status: string }[] {
  const teams = m.teams || [];
  if (teams.length > 0) {
    const missing: { teamId?: string; teamName: string; leadId: string; leadName: string; status: string }[] = [];
    for (const tm of teams) {
      const st = tm.report?.report_status || (teams.length === 1 && m.report_status ? m.report_status : 'NON_REMPLI');
      if (st !== 'SOUMIS' && st !== 'VALIDE') {
        missing.push({
          teamId: tm.id,
          teamName: tm.name || 'Équipe',
          leadId: tm.lead_expert_id || m.lead_expert_id,
          leadName: userNameById(users, tm.lead_expert_id || m.lead_expert_id),
          status: st,
        });
      }
    }
    return missing;
  }
  const st = m.report_status || 'NON_REMPLI';
  if (st !== 'SOUMIS' && st !== 'VALIDE') {
    return [
      {
        teamName: m.title,
        leadId: m.lead_expert_id,
        leadName: userNameById(users, m.lead_expert_id),
        status: st,
      },
    ];
  }
  return [];
}

function getLatestB09Period(metrics: B09MonthlyMetric[]): { month: number; year: number; items: B09MonthlyMetric[] } {
  if (!Array.isArray(metrics) || metrics.length === 0) {
    return { month: 11, year: 2026, items: [] };
  }
  let bestKey = -1;
  let bestMonth = 11;
  let bestYear = 2026;
  for (const m of metrics) {
    if (!m) continue;
    const key = m.period_year * 100 + m.period_month;
    if (key > bestKey) {
      bestKey = key;
      bestMonth = m.period_month;
      bestYear = m.period_year;
    }
  }
  return {
    month: bestMonth,
    year: bestYear,
    items: metrics.filter(m => m && m.period_year === bestYear && m.period_month === bestMonth),
  };
}

function severityRank(s: AlertSeverity): number {
  if (s === 'CRITIQUE') return 0;
  if (s === 'ATTENTION') return 1;
  return 2;
}

/**
 * Construit le diagnostic complet de l'Assistant IA à partir de l'état live AppContext.
 */
export function buildAIAssistantSnapshot(
  data: AIContextData,
  nowInput?: Date
): AIAssistantSnapshot {
  const now = nowInput || new Date();
  const todayStr = toYmd(now);
  const in7DaysStr = addDaysYmd(now, 7);
  const in14DaysStr = addDaysYmd(now, 14);
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const currentDay = now.getDate();

  const {
    currentUser,
    users = [],
    activities = [],
    weeklyActivities = [],
    weeklySubmissions = [],
    timesheets = [],
    monthlyReports = [],
    projectRisks = [],
    b09Metrics = [],
    b13Items = [],
    expenditures = [],
    missions = [],
    trainings = [],
    meetings = [],
    deliverables = [],
  } = data;

  const role = currentUser?.role || 'rsco';
  const isPartner = role === 'partenaire';
  const isSoleValidator = isSoleTimesheetValidator(currentUser);
  const isSE = role === 'se_specialist' || currentUser?.id === 'usr-se';
  const isManager =
    !isPartner &&
    (['direction', 'se_specialist', 'senior_advisor'].includes(role) || isSoleValidator);

  const operationalStaff = users.filter(
    u => u && u.is_active && !u.is_hidden && u.role !== 'partenaire' && u.role !== 'driver'
  );
  const isOperationalSelf =
    !isPartner && currentUser?.role !== 'driver' && !currentUser?.is_hidden;

  const currentWeekNum = getCurrentFiscalWeekNum();
  const currentWeekObj = getFiscalWeek(currentWeekNum);

  const alerts: AIAssistantAlert[] = [];

  // =========================================================================
  // 1. INSTANCES DE VALIDATION & CORRECTIONS
  // =========================================================================
  if (!isPartner) {
    // 1A. Timesheets en attente de validation (Dr Hope AKOHOUVI AMOU uniquement)
    if (isSoleValidator) {
      const pendingTs = timesheets.filter(
        t => t && (t.status === 'SOUMIS' || t.status === 'VERIFIE_SE')
      );
      if (pendingTs.length > 0) {
        alerts.push({
          id: `ts-pending-validate-${pendingTs.length}`,
          category: 'INSTANCES',
          severity: 'CRITIQUE',
          title: `${pendingTs.length} timesheet(s) en attente de votre validation`,
          summary: `Des feuilles de temps soumises attendent votre décision (Validation ou Renvoi pour correction).`,
          count: pendingTs.length,
          href: '/timesheets',
          actionLabel: 'Examiner les timesheets',
          detailLines: pendingTs.slice(0, 6).map(t => {
            const name = userNameById(users, t.expert_id);
            return `${name} — ${t.month_name || `${t.period_month}/${t.period_year}`} (${t.total_days_worked} j)`;
          }),
        });
      }
    }

    // 1B. Timesheets renvoyés à corriger pour l'agent connecté
    const myRejectedTs = timesheets.filter(
      t => t && t.expert_id === currentUser?.id && t.status === 'REJETE'
    );
    if (myRejectedTs.length > 0) {
      alerts.push({
        id: `ts-my-rejected-${myRejectedTs.length}`,
        category: 'INSTANCES',
        severity: 'CRITIQUE',
        title: `${myRejectedTs.length} timesheet(s) à corriger`,
        summary: `Dr Hope AKOHOUVI AMOU a renvoyé votre feuille de temps avec des observations.`,
        count: myRejectedTs.length,
        href: '/timesheets',
        actionLabel: 'Corriger et resoumettre',
        detailLines: myRejectedTs.slice(0, 4).map(t => {
          const reason = t.rejection_reason ? `Obs : ${t.rejection_reason}` : 'Vérifier les imputations';
          return `${t.month_name || `${t.period_month}/${t.period_year}`} — ${reason}`;
        }),
      });
    }

    // 1C. Rapports d'activité mensuels en instance de validation
    const pendingReports = monthlyReports.filter(r => {
      if (!r || !r.expert_id || r.expert_id === currentUser?.id || r.status !== 'SOUMIS') return false;
      const canApprove = canUserApproveTimesheet(
        currentUser?.id || '',
        r.expert_id,
        currentUser?.role || '',
        users
      );
      return isSE || role === 'direction' || canApprove;
    });
    if (pendingReports.length > 0) {
      alerts.push({
        id: `rep-pending-validate-${pendingReports.length}`,
        category: 'INSTANCES',
        severity: 'ATTENTION',
        title: `${pendingReports.length} rapport(s) d'activité mensuel(s) à valider`,
        summary: `Des rapports mensuels individuels soumis attendent validation.`,
        count: pendingReports.length,
        href: '/timesheets?tab=rapports',
        actionLabel: 'Valider les rapports',
        detailLines: pendingReports.slice(0, 6).map(r => {
          const name = r.expert_name || userNameById(users, r.expert_id);
          return `${name} — ${r.month_name || `${r.period_month}/${r.period_year}`}`;
        }),
      });
    }

    // 1D. Rapports mensuels personnels renvoyés à corriger
    const myRejectedReports = monthlyReports.filter(
      r => r && r.expert_id === currentUser?.id && r.status === 'REJETE'
    );
    if (myRejectedReports.length > 0) {
      alerts.push({
        id: `rep-my-rejected-${myRejectedReports.length}`,
        category: 'INSTANCES',
        severity: 'CRITIQUE',
        title: `${myRejectedReports.length} rapport(s) mensuel(s) à corriger`,
        summary: `Votre rapport d'activité mensuel nécessite des ajustements avant resoumission.`,
        count: myRejectedReports.length,
        href: '/timesheets?tab=rapports',
        actionLabel: 'Corriger mon rapport',
        detailLines: myRejectedReports.slice(0, 4).map(r =>
          `${r.month_name || `${r.period_month}/${r.period_year}`}${r.rejection_reason ? ` — ${r.rejection_reason}` : ''}`
        ),
      });
    }

    // 1E. Missions en attente de soumission/validation (managers)
    if (isManager) {
      const pendingMissions = missions.filter(
        m => m && (m.status === 'SOUMISE' || m.status === 'BROUILLON')
      );
      if (pendingMissions.length > 0) {
        alerts.push({
          id: `missions-pending-approval-${pendingMissions.length}`,
          category: 'INSTANCES',
          severity: pendingMissions.some(m => m.status === 'SOUMISE') ? 'ATTENTION' : 'INFO',
          title: `${pendingMissions.length} mission(s) en attente de circuit`,
          summary: `Missions en statut Soumise ou Brouillon à examiner/valider avant départ.`,
          count: pendingMissions.length,
          href: '/missions',
          actionLabel: 'Ouvrir les missions',
          detailLines: pendingMissions.slice(0, 5).map(m =>
            `${m.code || 'Mission'} : ${m.title} (${m.status === 'SOUMISE' ? 'À valider' : 'Brouillon'})`
          ),
        });
      }
    }
  }

  // 1F. Livrables PSI en circuit interne (visibles pour managers + lead expert concerné, ou résumé partenaire)
  const pendingDeliverables = deliverables.filter(d => {
    if (!d) return false;
    const inWorkflow = ['SOUMISSION_INTERNE', 'VERIFICATION', 'VALIDATION_DIRECTION'].includes(
      d.validation_status
    );
    if (!inWorkflow) return false;
    if (isManager) return true;
    if (isPartner) return d.validation_status === 'VALIDATION_DIRECTION';
    return d.lead_expert_id === currentUser?.id;
  });
  if (pendingDeliverables.length > 0 && !isPartner) {
    alerts.push({
      id: `deliv-pending-${pendingDeliverables.length}`,
      category: 'INSTANCES',
      severity: 'ATTENTION',
      title: `${pendingDeliverables.length} livrable(s) PSI en cours de validation`,
      summary: `Livrables en attente de vérification S&E ou de validation Direction avant transmission PSI.`,
      count: pendingDeliverables.length,
      href: '/livrables',
      actionLabel: 'Voir les livrables',
      detailLines: pendingDeliverables.slice(0, 5).map(d =>
        `[${d.code}] ${d.title} — ${d.validation_status.replace(/_/g, ' ')}`
      ),
    });
  }

  // =========================================================================
  // 2. PLANNINGS NON SOUMIS (HEBDO + FIN DE MOIS TIMESHEET & RAPPORT)
  // =========================================================================
  const submittedIdsThisWeek = new Set(
    weeklySubmissions
      .filter(s => s && s.is_submitted && normalizeWeekNumber(s.week_number) === currentWeekNum)
      .map(s => s.expert_id)
  );
  const missingPlanningStaff = operationalStaff.filter(u => !submittedIdsThisWeek.has(u.id));

  if (isOperationalSelf && !submittedIdsThisWeek.has(currentUser.id)) {
    const myDraftActivities = weeklyActivities.filter(
      w =>
        w &&
        w.expert_id === currentUser.id &&
        normalizeWeekNumber(w.week_number) === currentWeekNum
    );
    alerts.push({
      id: `my-weekly-planning-missing-s${currentWeekNum}`,
      category: 'PLANNING',
      severity: 'CRITIQUE',
      title: `Planning S${String(currentWeekNum).padStart(2, '0')} non soumis`,
      summary:
        myDraftActivities.length > 0
          ? `Vous avez ${myDraftActivities.length} activité(s) saisie(s) en S${String(currentWeekNum).padStart(2, '0')}, mais votre planning n'est pas encore soumis.`
          : `Aucune activité hebdomadaire soumise pour la semaine en cours (${currentWeekObj.label}).`,
      count: 1,
      href: '/planning-hebdo',
      actionLabel: 'Soumettre mon planning',
      detailLines: [
        `Semaine active : ${currentWeekObj.label}`,
        myDraftActivities.length > 0
          ? `${myDraftActivities.length} activité(s) prête(s) à être soumise(s)`
          : `Pensez à planifier vos tâches et à cliquer sur « Soumettre le planning »`,
      ],
    });
  }

  if (isManager && missingPlanningStaff.length > 0) {
    const missingNames = missingPlanningStaff.map(u => shortName(u.full_name));
    alerts.push({
      id: `team-weekly-planning-missing-s${currentWeekNum}-${missingPlanningStaff.length}`,
      category: 'PLANNING',
      severity: missingPlanningStaff.length >= 3 ? 'CRITIQUE' : 'ATTENTION',
      title: `${missingPlanningStaff.length}/${operationalStaff.length} planning(s) hebdo S${String(currentWeekNum).padStart(2, '0')} non soumis`,
      summary: `Membres de l'équipe n'ayant pas encore soumis leur planning de la semaine en cours.`,
      count: missingPlanningStaff.length,
      href: '/planning-hebdo',
      actionLabel: 'Suivre les soumissions',
      detailLines: missingNames.map(n => `Non soumis : ${n}`),
      reminderTemplate: `Bonjour l'équipe,\nRappel SaniNova Hub — ${currentWeekObj.label} : merci de finaliser et soumettre votre Planning Hebdomadaire dès aujourd'hui.\nAgents concernés (${missingNames.length}) : ${missingNames.join(', ')}.\nMerci !`,
    });
  }

  // Rappel Timesheet & Rapport d'activité en fin de mois (à partir du 24) ou début de mois (<= 5 pour le mois précédent)
  if (!isPartner) {
    const targetPeriod =
      currentDay <= 5
        ? {
            month: currentMonth === 1 ? 12 : currentMonth - 1,
            year: currentMonth === 1 ? currentYear - 1 : currentYear,
            labelPrefix: 'Clôture du mois précédent',
          }
        : currentDay >= 24
        ? {
            month: currentMonth,
            year: currentYear,
            labelPrefix: 'Échéance fin de mois',
          }
        : null;

    if (targetPeriod) {
      const periodLabel = `${MONTHS_FR[targetPeriod.month - 1]} ${targetPeriod.year}`;
      if (isOperationalSelf) {
        const myTs = timesheets.find(
          t =>
            t &&
            t.expert_id === currentUser.id &&
            t.period_month === targetPeriod.month &&
            t.period_year === targetPeriod.year
        );
        if (!myTs || myTs.status === 'BROUILLON') {
          alerts.push({
            id: `my-ts-due-${targetPeriod.year}-${targetPeriod.month}`,
            category: 'PLANNING',
            severity: currentDay <= 5 ? 'CRITIQUE' : 'ATTENTION',
            title: `Timesheet ${periodLabel} à soumettre`,
            summary: `${targetPeriod.labelPrefix} : votre feuille de temps consultant (${periodLabel}) est encore en ${myTs ? 'brouillon' : 'attente de saisie'}.`,
            href: '/timesheets',
            actionLabel: 'Ouvrir mon timesheet',
            detailLines: [
              `Période : ${periodLabel}`,
              `Validateur unique : Dr Hope AKOHOUVI AMOU`,
            ],
          });
        }

        const myRep = monthlyReports.find(
          r =>
            r &&
            r.expert_id === currentUser.id &&
            r.period_month === targetPeriod.month &&
            r.period_year === targetPeriod.year
        );
        if (!myRep || myRep.status === 'BROUILLON') {
          alerts.push({
            id: `my-rep-due-${targetPeriod.year}-${targetPeriod.month}`,
            category: 'PLANNING',
            severity: currentDay <= 5 ? 'CRITIQUE' : 'ATTENTION',
            title: `Rapport d'activité ${periodLabel} à soumettre`,
            summary: `${targetPeriod.labelPrefix} : n'oubliez pas de soumettre votre rapport mensuel individuel (${periodLabel}).`,
            href: '/timesheets?tab=rapports',
            actionLabel: 'Rédiger / Soumettre',
            detailLines: [`Période : ${periodLabel}`],
          });
        }
      }

      if (isManager) {
        const missingTeamTs = operationalStaff.filter(u => {
          const ts = timesheets.find(
            t =>
              t &&
              t.expert_id === u.id &&
              t.period_month === targetPeriod.month &&
              t.period_year === targetPeriod.year
          );
          return !ts || ts.status === 'BROUILLON';
        });
        if (missingTeamTs.length > 0) {
          const names = missingTeamTs.map(u => shortName(u.full_name));
          alerts.push({
            id: `team-ts-due-${targetPeriod.year}-${targetPeriod.month}-${missingTeamTs.length}`,
            category: 'PLANNING',
            severity: currentDay <= 5 ? 'CRITIQUE' : 'ATTENTION',
            title: `${missingTeamTs.length} timesheet(s) ${periodLabel} non soumis`,
            summary: `Consultants n'ayant pas encore soumis leur feuille de temps pour ${periodLabel}.`,
            count: missingTeamTs.length,
            href: '/timesheets',
            actionLabel: 'Voir le suivi timesheets',
            detailLines: names.map(n => `En attente : ${n}`),
            reminderTemplate: `Bonjour l'équipe,\nRappel clôture ${periodLabel} : merci de compléter et soumettre votre Timesheet Mensuel et votre Rapport d'activité sur SaniNova Hub.\nAgents en attente : ${names.join(', ')}.`,
          });
        }
      }
    }
  }

  // =========================================================================
  // 3. RETARDS & ÉCHÉANCES PROCHES
  // =========================================================================
  const overdueWp = activities.filter(
    a =>
      a &&
      a.status !== 'TERMINEE' &&
      (a.status === 'EN_RETARD' || (isValidYmd(a.deadline) && a.deadline < todayStr))
  );
  if (overdueWp.length > 0) {
    alerts.push({
      id: `wp-overdue-${overdueWp.length}`,
      category: 'RETARDS',
      severity: 'CRITIQUE',
      title: `${overdueWp.length} activité(s) Work Plan en retard`,
      summary: `Activités dont l'échéance est dépassée ou le statut est marqué « En retard ».`,
      count: overdueWp.length,
      href: '/work-plan',
      actionLabel: 'Voir le Work Plan',
      detailLines: overdueWp.slice(0, 6).map(a => {
        const delayDays = isValidYmd(a.deadline) ? daysBetweenYmd(a.deadline, todayStr) : 0;
        return `[${a.code}] ${a.title} — ${a.progress_pct}% (${delayDays > 0 ? `+${delayDays}j de retard` : 'En retard'})`;
      }),
    });
  }

  const upcomingWp = activities.filter(
    a =>
      a &&
      a.status !== 'TERMINEE' &&
      a.status !== 'EN_RETARD' &&
      isValidYmd(a.deadline) &&
      a.deadline >= todayStr &&
      a.deadline <= in14DaysStr &&
      a.progress_pct < 75
  );
  if (upcomingWp.length > 0) {
    alerts.push({
      id: `wp-due-soon-${upcomingWp.length}`,
      category: 'RETARDS',
      severity: 'ATTENTION',
      title: `${upcomingWp.length} échéance(s) Work Plan sous 14 jours`,
      summary: `Activités approchant leur date limite avec un avancement inférieur à 75%.`,
      count: upcomingWp.length,
      href: '/work-plan',
      actionLabel: 'Planifier l’accélération',
      detailLines: upcomingWp.slice(0, 5).map(a =>
        `[${a.code}] ${a.title} — Échéance ${formatDateFr(a.deadline)} (${a.progress_pct}%)`
      ),
    });
  }

  if (!isPartner) {
    const blockedOrUnfinishedWeekly = weeklyActivities.filter(w => {
      if (!w) return false;
      const isDelayedStatus =
        w.status === 'BLOQUEE' ||
        w.status === 'NON_REALISE' ||
        w.status === 'REPORTE' ||
        w.status === 'REPORTEE';
      if (!isDelayedStatus) return false;
      return isManager || w.expert_id === currentUser?.id;
    });
    if (blockedOrUnfinishedWeekly.length > 0) {
      alerts.push({
        id: `weekly-blocked-delayed-${blockedOrUnfinishedWeekly.length}`,
        category: 'RETARDS',
        severity: blockedOrUnfinishedWeekly.some(w => w.status === 'BLOQUEE')
          ? 'CRITIQUE'
          : 'ATTENTION',
        title: `${blockedOrUnfinishedWeekly.length} action(s) hebdo bloquée(s) / reportée(s)`,
        summary: isManager
          ? `Activités hebdomadaires nécessitant un déblocage ou une replanification dans l'équipe.`
          : `Vos actions hebdomadaires signalées bloquées, non réalisées ou reportées.`,
        count: blockedOrUnfinishedWeekly.length,
        href: '/planning-hebdo',
        actionLabel: 'Traiter les blocages',
        detailLines: blockedOrUnfinishedWeekly.slice(0, 6).map(w => {
          const owner = w.expert_name || userNameById(users, w.expert_id);
          return `S${String(normalizeWeekNumber(w.week_number)).padStart(2, '0')} (${shortName(owner)}) : ${w.title} [${w.status}]`;
        }),
      });
    }
  }

  const overdueDeliverables = deliverables.filter(
    d =>
      d &&
      d.validation_status !== 'TRANSMISSION_PSI' &&
      d.validation_status !== 'ARCHIVE' &&
      isValidYmd(d.due_date) &&
      d.due_date < todayStr
  );
  if (overdueDeliverables.length > 0) {
    alerts.push({
      id: `deliv-overdue-${overdueDeliverables.length}`,
      category: 'RETARDS',
      severity: 'CRITIQUE',
      title: `${overdueDeliverables.length} livrable(s) PSI en retard`,
      summary: `Date d'échéance contractuelle dépassée sans transmission finale à PSI.`,
      count: overdueDeliverables.length,
      href: '/livrables',
      actionLabel: 'Ouvrir Livrables PSI',
      detailLines: overdueDeliverables.slice(0, 5).map(d =>
        `[${d.code}] ${d.title} — Échéance ${formatDateFr(d.due_date)}`
      ),
    });
  }

  // Décisions de réunions en retard
  if (!isPartner) {
    const overdueDecisions: { sessionTitle: string; text: string; responsible: string; deadline: string }[] = [];
    for (const mt of meetings) {
      if (!mt || !Array.isArray(mt.decisions)) continue;
      for (const dec of mt.decisions) {
        if (dec && dec.status !== 'FAIT' && isValidYmd(dec.deadline) && dec.deadline < todayStr) {
          overdueDecisions.push({
            sessionTitle: mt.title,
            text: dec.description,
            responsible: dec.responsible,
            deadline: dec.deadline,
          });
        }
      }
    }
    if (overdueDecisions.length > 0) {
      alerts.push({
        id: `meeting-decisions-overdue-${overdueDecisions.length}`,
        category: 'RETARDS',
        severity: 'ATTENTION',
        title: `${overdueDecisions.length} décision(s) de séance en retard`,
        summary: `Actions issues de réunions GTT / Coordination dont le délai est dépassé.`,
        count: overdueDecisions.length,
        href: '/seances',
        actionLabel: 'Suivre les décisions',
        detailLines: overdueDecisions.slice(0, 5).map(d =>
          `${d.text} — ${d.responsible} (échéance ${formatDateFr(d.deadline)})`
        ),
      });
    }
  }

  // =========================================================================
  // 4. MISSIONS TERMINÉES SANS RAPPORT & RECOMMANDATIONS EN RETARD
  // =========================================================================
  if (!isPartner) {
    const endedMissionsMissingReports: {
      mission: FieldMission;
      missing: { teamName: string; leadId: string; leadName: string; status: string }[];
    }[] = [];

    for (const m of missions) {
      if (!m || !isMissionEnded(m, todayStr)) continue;
      const missing = getMissionMissingTeams(m, users);
      if (missing.length > 0) {
        endedMissionsMissingReports.push({ mission: m, missing });
      }
    }

    const myMissingMissions = endedMissionsMissingReports.filter(item =>
      item.missing.some(x => x.leadId === currentUser?.id) ||
      item.mission.lead_expert_id === currentUser?.id
    );

    if (myMissingMissions.length > 0) {
      alerts.push({
        id: `my-mission-reports-missing-${myMissingMissions.length}`,
        category: 'MISSIONS',
        severity: 'CRITIQUE',
        title: `${myMissingMissions.length} rapport(s) de mission terminé(s) manquant(s)`,
        summary: `Vous êtes responsable sur une ou plusieurs missions terminées dont le rapport n'est pas encore soumis.`,
        count: myMissingMissions.length,
        href: '/missions',
        actionLabel: 'Rédiger le rapport',
        detailLines: myMissingMissions.slice(0, 5).map(({ mission, missing }) =>
          `${mission.code || 'Mission'} (${formatDateFr(mission.return_date)}) : ${missing.map(x => x.teamName).join(', ')}`
        ),
      });
    } else if (isManager && endedMissionsMissingReports.length > 0) {
      const leadNames = Array.from(
        new Set(endedMissionsMissingReports.flatMap(x => x.missing.map(m => shortName(m.leadName))))
      );
      alerts.push({
        id: `team-mission-reports-missing-${endedMissionsMissingReports.length}`,
        category: 'MISSIONS',
        severity: 'CRITIQUE',
        title: `${endedMissionsMissingReports.length} mission(s) terminée(s) sans rapport complet`,
        summary: `Des missions achevées attendent encore le rapport d'une ou plusieurs équipes.`,
        count: endedMissionsMissingReports.length,
        href: '/missions',
        actionLabel: 'Relancer les chefs d’équipe',
        detailLines: endedMissionsMissingReports.slice(0, 5).map(({ mission, missing }) =>
          `${mission.code || 'Mission'} « ${mission.title} » — En attente : ${missing.map(x => `${x.teamName} (${shortName(x.leadName)})`).join(' ; ')}`
        ),
        reminderTemplate: `Bonjour,\nRappel SaniNova Hub : les missions suivantes sont terminées et leurs rapports restent attendus :\n${endedMissionsMissingReports
          .slice(0, 5)
          .map(
            ({ mission, missing }) =>
              `• ${mission.code || 'Mission'} ${mission.title} (retour ${formatDateFr(mission.return_date)}) : ${missing
                .map(x => `${x.teamName} - ${shortName(x.leadName)}`)
                .join(', ')}`
          )
          .join('\n')}\nMerci de compléter le rapport avec vos pièces justificatives et photos.\nDestinataires : ${leadNames.join(', ')}.`,
      });
    }
  }

  // =========================================================================
  // 5. B09 PROMPTITUDE (< 70% + DEADLINE DU 20) & B13
  // =========================================================================
  const latestB09 = getLatestB09Period(b09Metrics);
  const latestB09Label = `${MONTHS_FR[(latestB09.month || 1) - 1]} ${latestB09.year}`;
  const lowB09Zones = latestB09.items.filter(z => z.promptitude_rate < 70 || !z.target_met);
  if (lowB09Zones.length > 0) {
    const rscoNames = Array.from(
      new Set(lowB09Zones.map(z => z.rsco_name).filter((x): x is string => Boolean(x)))
    );
    alerts.push({
      id: `b09-below-70-${latestB09.year}-${latestB09.month}-${lowB09Zones.length}`,
      category: 'B09_B13',
      severity: 'CRITIQUE',
      title: `${lowB09Zones.length} zone(s) B09 sous le seuil de 70% (${latestB09Label})`,
      summary: `Risque sur le jalon contractuel eSIGL (seuil minimum requis : 70% par zone sanitaire).`,
      count: lowB09Zones.length,
      href: '/b09',
      actionLabel: 'Voir les zones B09',
      detailLines: lowB09Zones.slice(0, 6).map(z =>
        `${z.zone_name} (${z.department}) : ${z.promptitude_rate.toFixed(1)}% (${z.submitted_on_time}/${z.expected_reports} FOSA)${z.rsco_name ? ` — RSCO : ${z.rsco_name}` : ''}`
      ),
      reminderTemplate: !isPartner
        ? `Alerte Promptitude B09 (${latestB09Label}) :\nZones actuellement < 70% :\n${lowB09Zones
            .map(z => `• ${z.zone_name} (${z.promptitude_rate.toFixed(1)}% — ${z.submitted_on_time}/${z.expected_reports})`)
            .join('\n')}\nMerci d'intensifier les relances FOSA avant le 20 à 23h59.${rscoNames.length ? ` (${rscoNames.join(', ')})` : ''}`
        : undefined,
    });
  }

  if (currentDay >= 14 && currentDay <= 20) {
    const daysLeft = 20 - currentDay;
    alerts.push({
      id: `b09-deadline-20-${currentYear}-${currentMonth}`,
      category: 'B09_B13',
      severity: daysLeft <= 2 ? 'CRITIQUE' : 'ATTENTION',
      title:
        daysLeft === 0
          ? `Clôture B09 eSIGL aujourd'hui à 23h59 !`
          : `Clôture B09 eSIGL dans ${daysLeft} jour(s) (le 20 à 23h59)`,
      summary: `Vérifiez l'actualisation des rapports A7 dans toutes les zones avant le verrouillage mensuel.`,
      href: '/b09',
      actionLabel: 'Actualiser B09',
      detailLines: [
        `Période active : ${latestB09Label}`,
        `Cible contractuelle : ≥ 70% de promptitude dans chaque zone`,
      ],
    });
  }

  const overdueB13 = b13Items.filter(
    item =>
      item &&
      item.status !== 'VALIDE' &&
      item.status !== 'TRANSMIS' &&
      isValidYmd(item.execution_date) &&
      item.execution_date < todayStr
  );
  if (overdueB13.length > 0) {
    alerts.push({
      id: `b13-overdue-${overdueB13.length}`,
      category: 'B09_B13',
      severity: 'ATTENTION',
      title: `${overdueB13.length} jalon(s) B13 à finaliser / transmettre`,
      summary: `Éléments de quantification ou d'approvisionnement B13 dont la date cible est dépassée.`,
      count: overdueB13.length,
      href: '/b13',
      actionLabel: 'Ouvrir Suivi B13',
      detailLines: overdueB13.slice(0, 5).map(item =>
        `${item.deliverable_code ? `[${item.deliverable_code}] ` : ''}${item.title} (${formatDateFr(item.execution_date)})`
      ),
    });
  }

  // =========================================================================
  // 6. RADAR LOE CONSULTANT & BUDGET
  // =========================================================================
  if (!isPartner && isOperationalSelf) {
    const myLedger = computePersonnelLoeLedger(currentUser.id, timesheets, currentUser);
    if (myLedger.annual_quota_days > 0) {
      const overLines = myLedger.lines.filter(l => l.is_over_quota);
      const nearLines = myLedger.lines.filter(l => !l.is_over_quota && l.pct_used >= 85);

      if (overLines.length > 0) {
        alerts.push({
          id: `my-loe-over-${overLines.length}`,
          category: 'LOE_BUDGET',
          severity: 'CRITIQUE',
          title: `Dépassement de quota LOE sur ${overLines.length} ligne(s)`,
          summary: `Vos heures imputées dépassent le quota annuel budgété sur certaines activités.`,
          count: overLines.length,
          href: '/timesheets',
          actionLabel: 'Vérifier mes quotas LOE',
          detailLines: overLines.slice(0, 5).map(l =>
            `${l.code} (${l.title}) : ${l.total_used_days.toFixed(1)} j utilisés / ${l.quota_days.toFixed(1)} j budgétés`
          ),
        });
      } else if (nearLines.length > 0) {
        alerts.push({
          id: `my-loe-near-${nearLines.length}`,
          category: 'LOE_BUDGET',
          severity: 'ATTENTION',
          title: `${nearLines.length} ligne(s) LOE proche(s) du plafond (≥ 85%)`,
          summary: `Surveillez la répartition de vos prochains jours travaillés sur votre quota annuel (${myLedger.total_remaining_days.toFixed(1)} j restants).`,
          count: nearLines.length,
          href: '/timesheets',
          actionLabel: 'Consulter mon compteur LOE',
          detailLines: nearLines.slice(0, 5).map(l =>
            `${l.code} : ${l.pct_used.toFixed(0)}% consommé (reste ${l.remaining_days.toFixed(1)} j)`
          ),
        });
      }
    }
  }

  if (isManager || role === 'finance') {
    const overStaffLines: string[] = [];
    for (const u of operationalStaff) {
      const ledger = computePersonnelLoeLedger(u.id, timesheets, u);
      const overs = ledger.lines.filter(l => l.is_over_quota);
      if (overs.length > 0) {
        overStaffLines.push(
          `${shortName(u.full_name)} : dépassement sur ${overs.map(o => o.code).join(', ')}`
        );
      }
    }
    if (overStaffLines.length > 0) {
      alerts.push({
        id: `team-loe-over-${overStaffLines.length}`,
        category: 'LOE_BUDGET',
        severity: 'ATTENTION',
        title: `Alerte LOE : ${overStaffLines.length} agent(s) hors quota budgétaire`,
        summary: `Des imputations dépassent les jours prévus par ligne d'activité dans le budget consultant.`,
        count: overStaffLines.length,
        href: '/timesheets',
        actionLabel: 'Contrôler les LOE',
        detailLines: overStaffLines.slice(0, 5),
      });
    }
  }

  // =========================================================================
  // 7. RISQUES PROJET
  // =========================================================================
  const actionRisks = projectRisks.filter(r => r && r.status === 'ACTION_REQUISE');
  const vigilanceRisks = projectRisks.filter(r => r && r.status === 'VIGILANCE');
  if (actionRisks.length > 0) {
    alerts.push({
      id: `risks-action-${actionRisks.length}`,
      category: 'RISQUES',
      severity: 'CRITIQUE',
      title: `${actionRisks.length} risque(s) majeur(s) : Action requise`,
      summary: `Risques opérationnels nécessitant une mesure de mitigation immédiate.`,
      count: actionRisks.length,
      href: '/work-plan',
      actionLabel: 'Ouvrir Matrice Risques',
      detailLines: actionRisks.slice(0, 4).map(r => `[${r.code}] ${r.description} (${r.owner_name})`),
    });
  } else if (vigilanceRisks.length > 0) {
    alerts.push({
      id: `risks-vigilance-${vigilanceRisks.length}`,
      category: 'RISQUES',
      severity: 'INFO',
      title: `${vigilanceRisks.length} risque(s) sous vigilance`,
      summary: `Points de vigilance actifs suivis dans la matrice des risques du projet.`,
      count: vigilanceRisks.length,
      href: '/work-plan',
      actionLabel: 'Consulter les risques',
      detailLines: vigilanceRisks.slice(0, 4).map(r => `[${r.code}] ${r.description}`),
    });
  }

  // Tri des alertes par criticité décroissante
  alerts.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

  const counts = {
    total: alerts.length,
    critical: alerts.filter(a => a.severity === 'CRITIQUE').length,
    warning: alerts.filter(a => a.severity === 'ATTENTION').length,
    info: alerts.filter(a => a.severity === 'INFO').length,
  };

  // =========================================================================
  // SCORE DE SANTÉ OPÉRATIONNELLE DU PROJET (0 - 100)
  // =========================================================================
  const planningRate =
    operationalStaff.length > 0
      ? Math.round((submittedIdsThisWeek.size / operationalStaff.length) * 100)
      : 100;

  const b09Totals = latestB09.items.reduce(
    (acc, z) => {
      acc.exp += z.expected_reports || 0;
      acc.onTime += z.submitted_on_time || 0;
      return acc;
    },
    { exp: 0, onTime: 0 }
  );
  const b09GlobalRate =
    b09Totals.exp > 0 ? Math.min(100, Math.round((b09Totals.onTime / b09Totals.exp) * 100)) : 85;
  const b09Penalty = lowB09Zones.length * 6;
  const b09Score = Math.max(25, Math.min(100, b09GlobalRate - b09Penalty));

  const wpAvg =
    activities.length > 0
      ? Math.round(activities.reduce((s, a) => s + (a.progress_pct || 0), 0) / activities.length)
      : 0;
  const wpPenalty = Math.min(35, overdueWp.length * 8 + overdueDeliverables.length * 10);
  const wpScore = Math.max(20, Math.min(100, 95 - wpPenalty + Math.round(wpAvg * 0.05)));

  const endedMissionsCount = missions.filter(m => m && isMissionEnded(m, todayStr)).length;
  const missingMissionReportsCount = missions.filter(
    m => m && isMissionEnded(m, todayStr) && getMissionMissingTeams(m, users).length > 0
  ).length;
  const missionScore =
    endedMissionsCount > 0
      ? Math.max(30, Math.round(((endedMissionsCount - missingMissionReportsCount) / endedMissionsCount) * 100))
      : 100;

  const riskScore = Math.max(30, 100 - actionRisks.length * 20 - vigilanceRisks.length * 6);

  const pillars: HealthPillar[] = isPartner
    ? [
        {
          id: 'b09',
          label: 'Complétude B09 (eSIGL)',
          score: b09Score,
          detail: `${b09GlobalRate}% global (${lowB09Zones.length} zone(s) < 70%)`,
        },
        {
          id: 'wp',
          label: 'Work Plan & Livrables PSI',
          score: wpScore,
          detail: `${wpAvg}% moyen • ${overdueWp.length} retard(s)`,
        },
        {
          id: 'risks',
          label: 'Maîtrise des Risques',
          score: riskScore,
          detail: `${actionRisks.length} critique(s) • ${vigilanceRisks.length} vigilance`,
        },
      ]
    : [
        {
          id: 'planning',
          label: `Plannings Hebdo S${String(currentWeekNum).padStart(2, '0')}`,
          score: planningRate,
          detail: `${submittedIdsThisWeek.size}/${operationalStaff.length} soumis`,
        },
        {
          id: 'b09',
          label: 'Complétude B09 (eSIGL)',
          score: b09Score,
          detail: `${b09GlobalRate}% global (${lowB09Zones.length} zone(s) < 70%)`,
        },
        {
          id: 'wp',
          label: 'Work Plan & Livrables',
          score: wpScore,
          detail: `${overdueWp.length} activité(s) et ${overdueDeliverables.length} livrable(s) en retard`,
        },
        {
          id: 'missions',
          label: 'Rapports de Missions',
          score: missionScore,
          detail:
            endedMissionsCount > 0
              ? `${endedMissionsCount - missingMissionReportsCount}/${endedMissionsCount} mission(s) clôturée(s) documentée(s)`
              : 'Aucune mission terminée en retard',
        },
        {
          id: 'risks',
          label: 'Risques & Vigilance',
          score: riskScore,
          detail: `${actionRisks.length} action requise • ${vigilanceRisks.length} vigilance`,
        },
      ];

  const globalScore = Math.round(
    pillars.reduce((sum, p) => sum + p.score, 0) / Math.max(1, pillars.length)
  );
  const grade: AIProjectHealth['grade'] =
    globalScore >= 85
      ? 'EXCELLENT'
      : globalScore >= 70
      ? 'BON'
      : globalScore >= 50
      ? 'VIGILANCE'
      : 'CRITIQUE';

  // =========================================================================
  // ÉVÉNEMENTS À VENIR (7 JOURS) & BRIEFING QUOTIDIEN
  // =========================================================================
  const upcomingEvents: AIUpcomingItem[] = [];

  for (const mt of meetings) {
    if (
      mt &&
      mt.status !== 'ANNULEE' &&
      mt.status !== 'TERMINEE' &&
      isValidYmd(mt.session_date) &&
      mt.session_date >= todayStr &&
      mt.session_date <= in7DaysStr
    ) {
      upcomingEvents.push({
        id: `up-meet-${mt.id}`,
        kind: 'REUNION',
        title: mt.title,
        date: mt.session_date,
        subtitle: `${formatDateFr(mt.session_date)} à ${mt.start_time || '09:00'} • ${mt.meeting_type}`,
        href: '/seances',
      });
    }
  }

  for (const tr of trainings) {
    if (
      tr &&
      tr.status !== 'ANNULEE' &&
      tr.status !== 'REALISEE' &&
      isValidYmd(tr.start_date) &&
      tr.start_date >= todayStr &&
      tr.start_date <= in14DaysStr
    ) {
      upcomingEvents.push({
        id: `up-train-${tr.id}`,
        kind: 'FORMATION',
        title: tr.topic,
        date: tr.start_date,
        subtitle: `${formatDateFr(tr.start_date)} • ${tr.zone_sanitaire || tr.department}`,
        href: '/formations',
      });
    }
  }

  if (!isPartner) {
    for (const ms of missions) {
      if (
        ms &&
        ms.status !== 'CLOTUREE' &&
        ms.status !== 'REALISEE' &&
        isValidYmd(ms.departure_date) &&
        ms.departure_date >= todayStr &&
        ms.departure_date <= in14DaysStr
      ) {
        upcomingEvents.push({
          id: `up-miss-${ms.id}`,
          kind: 'MISSION',
          title: ms.title,
          date: ms.departure_date,
          subtitle: `Départ ${formatDateFr(ms.departure_date)} • ${ms.department || 'Terrain'}`,
          href: '/missions',
        });
      }
    }
  }

  upcomingEvents.sort((a, b) => a.date.localeCompare(b.date));

  const topPriorities =
    alerts.length > 0
      ? alerts.slice(0, 4).map(a => `${a.title} — ${a.summary}`)
      : ['Aucune anomalie bloquante détectée. Les indicateurs opérationnels sont au vert.'];

  const totalSpent = expenditures.reduce((s, e) => s + (e.amount_fcfa || 0), 0);
  const execPct = ((totalSpent / TOTAL_PROJECT_BUDGET_FCFA) * 100).toFixed(1);

  const digestLines = [
    `📌 BRIEFING SANINOVA HUB — ${formatDateFr(todayStr)} (${currentWeekObj.label})`,
    `Score Santé Opérationnelle : ${globalScore}/100 (${grade})`,
    `• Plannings Hebdo S${String(currentWeekNum).padStart(2, '0')} : ${submittedIdsThisWeek.size}/${operationalStaff.length} soumis${missingPlanningStaff.length ? ` (Manquants : ${missingPlanningStaff.map(u => shortName(u.full_name)).join(', ')})` : ''}`,
    `• Complétude B09 (${latestB09Label}) : ${b09GlobalRate}% global (${lowB09Zones.length} zone(s) < 70%)`,
    `• Retards détectés : ${overdueWp.length} activité(s) Work Plan, ${overdueDeliverables.length} livrable(s) PSI`,
    `• Rapports de missions terminées manquants : ${missingMissionReportsCount}`,
    `• Budget exécuté : ${totalSpent.toLocaleString('fr-FR')} FCFA (${execPct}%)`,
  ];

  const firstName = shortName(currentUser?.full_name).split(' ')[0] || 'Collègue';
  const greeting = `Bonjour ${firstName} — voici votre radar IA du ${formatDateFr(todayStr)}`;

  return {
    generatedAtIso: now.toISOString(),
    alerts,
    counts,
    health: {
      score: globalScore,
      grade,
      pillars,
    },
    summary: {
      greeting,
      roleLabel: currentUser?.title?.split('—')[0].trim() || currentUser?.role || 'Équipe',
      isManager,
      isPartner,
      currentWeekNum,
      currentWeekLabel: currentWeekObj.label,
      topPriorities,
      upcomingEvents: upcomingEvents.slice(0, 6),
      executiveDigestText: digestLines.join('\n'),
    },
  };
}

/**
 * Répond aux questions en langage naturel sur l'ensemble des modules SaniPlaner.
 */
export function answerAIAssistantQuestion(
  question: string,
  data: AIContextData,
  snapshot: AIAssistantSnapshot
): AIChatResponse {
  const q = normalizeText(question);
  const {
    currentUser,
    users = [],
    activities = [],
    weeklyActivities = [],
    weeklySubmissions = [],
    timesheets = [],
    monthlyReports = [],
    projectRisks = [],
    b09Metrics = [],
    b13Items = [],
    expenditures = [],
    missions = [],
    deliverables = [],
  } = data;

  const isPartner = snapshot.summary.isPartner;
  const now = new Date();
  const todayStr = toYmd(now);

  // 1. Génération / rédaction de message de relance
  if (
    q.includes('relance') ||
    q.includes('whatsapp') ||
    q.includes('message') ||
    q.includes('mail') ||
    q.includes('redige') ||
    q.includes('rappel equipe')
  ) {
    if (isPartner) {
      return {
        answer: `Les modèles de relance interne sont réservés à l'équipe opérationnelle SaniNova. Voici toutefois le briefing global partageable :`,
        bullets: snapshot.summary.topPriorities,
        links: [{ label: 'Tableau de bord', href: '/' }],
        copyText: snapshot.summary.executiveDigestText,
      };
    }

    const withTemplates = snapshot.alerts.filter(a => a.reminderTemplate);
    if (withTemplates.length === 0) {
      return {
        answer: `Bonne nouvelle : aucune relance d'équipe urgente n'est requise en ce moment ! Voici votre synthèse prête à partager :`,
        bullets: snapshot.summary.topPriorities,
        links: [{ label: 'Tableau de bord', href: '/' }],
        copyText: snapshot.summary.executiveDigestText,
      };
    }

    const chosen =
      q.includes('mission')
        ? withTemplates.find(a => a.category === 'MISSIONS') || withTemplates[0]
        : q.includes('b09') || q.includes('esigl')
        ? withTemplates.find(a => a.category === 'B09_B13') || withTemplates[0]
        : q.includes('timesheet')
        ? withTemplates.find(a => a.id.includes('team-ts')) || withTemplates[0]
        : withTemplates[0];

    return {
      answer: `Voici un message de relance prêt à copier pour : **${chosen.title}**.`,
      bullets: chosen.detailLines.slice(0, 6),
      links: [{ label: chosen.actionLabel, href: chosen.href }],
      copyText: chosen.reminderTemplate,
    };
  }

  // 2. Plannings hebdomadaires non soumis
  if (
    q.includes('planning') ||
    q.includes('hebdo') ||
    q.includes('soumis') ||
    q.includes('semaine')
  ) {
    if (isPartner) {
      return {
        answer: `Les plannings hebdomadaires individuels sont des outils de suivi interne SaniNova.`,
        bullets: [
          `Avancement global du Work Plan : ${activities.length} activités suivies.`,
        ],
        links: [{ label: 'Work Plan', href: '/work-plan' }],
      };
    }
    const wk = snapshot.summary.currentWeekNum;
    const staff = users.filter(
      u => u && u.is_active && !u.is_hidden && u.role !== 'partenaire' && u.role !== 'driver'
    );
    const submittedSet = new Set(
      weeklySubmissions
        .filter(s => s && s.is_submitted && normalizeWeekNumber(s.week_number) === wk)
        .map(s => s.expert_id)
    );
    const missing = staff.filter(u => !submittedSet.has(u.id));
    const submittedCount = staff.length - missing.length;

    if (missing.length === 0) {
      return {
        answer: `Tous les agents opérationnels (${submittedCount}/${staff.length}) ont soumis leur planning pour la **${snapshot.summary.currentWeekLabel}**.`,
        bullets: [`Conformité planning hebdo : 100%`],
        links: [{ label: 'Voir Planning Hebdo', href: '/planning-hebdo' }],
      };
    }

    const template = `Bonjour l'équipe,\nRappel SaniNova Hub — ${snapshot.summary.currentWeekLabel} : merci de soumettre votre Planning Hebdomadaire aujourd'hui.\nEn attente (${missing.length}) : ${missing.map(u => shortName(u.full_name)).join(', ')}.`;
    return {
      answer: `Pour la **${snapshot.summary.currentWeekLabel}**, **${submittedCount}/${staff.length}** agents ont soumis leur planning. Il reste **${missing.length} personne(s)** en attente :`,
      bullets: missing.map(u => `${shortName(u.full_name)} (${u.title.split('—')[0].trim()})`),
      links: [{ label: 'Ouvrir Planning Hebdo', href: '/planning-hebdo' }],
      copyText: template,
    };
  }

  // 3. Instances de validation (Timesheets, Rapports, Livrables, Missions)
  if (
    q.includes('instance') ||
    q.includes('valid') ||
    q.includes('approuv') ||
    q.includes('corriger') ||
    q.includes('rejet')
  ) {
    if (isPartner) {
      return {
        answer: `Côté PSI / ABMS, voici l'état des livrables officiels :`,
        bullets: deliverables.slice(0, 6).map(d => `[${d.code}] ${d.title} — ${d.validation_status}`),
        links: [{ label: 'Livrables PSI', href: '/livrables' }],
      };
    }

    const instanceAlerts = snapshot.alerts.filter(a => a.category === 'INSTANCES');
    if (instanceAlerts.length === 0) {
      return {
        answer: `Aucune instance en attente ni élément renvoyé à corriger pour votre profil actuellement.`,
        bullets: [
          `Timesheets à valider : 0`,
          `Rapports mensuels en attente : 0`,
        ],
        links: [
          { label: 'Timesheet & Rapport', href: '/timesheets' },
          { label: 'Missions', href: '/missions' },
        ],
      };
    }

    return {
      answer: `Voici le récapitulatif de vos **${instanceAlerts.length} catégorie(s) d'instances** en cours :`,
      bullets: instanceAlerts.flatMap(a => [
        `${a.title} : ${a.summary}`,
        ...a.detailLines.slice(0, 3).map(l => `↳ ${l}`),
      ]),
      links: instanceAlerts.map(a => ({ label: a.actionLabel, href: a.href })).slice(0, 3),
    };
  }

  // 4. Retards, blocages, échéances
  if (
    q.includes('retard') ||
    q.includes('bloque') ||
    q.includes('echeance') ||
    q.includes('deadline') ||
    q.includes('urgent')
  ) {
    const delayAlerts = snapshot.alerts.filter(
      a => a.category === 'RETARDS' || a.severity === 'CRITIQUE'
    );
    if (delayAlerts.length === 0) {
      return {
        answer: `Aucun retard critique ou blocage signalé pour le moment sur les activités, livrables et séances.`,
        bullets: [`Score Santé Opérationnelle : ${snapshot.health.score}/100 (${snapshot.health.grade})`],
        links: [{ label: 'Work Plan', href: '/work-plan' }],
      };
    }
    return {
      answer: `J'ai détecté **${delayAlerts.length} point(s) de retard ou d'urgence critique** :`,
      bullets: delayAlerts.flatMap(a => [
        `[${a.severity}] ${a.title}`,
        ...a.detailLines.slice(0, 2).map(l => `↳ ${l}`),
      ]),
      links: delayAlerts.map(a => ({ label: a.actionLabel, href: a.href })).slice(0, 3),
    };
  }

  // 5. Missions & Rapports de mission
  if (q.includes('mission')) {
    if (isPartner) {
      const done = missions.filter(m => isMissionEnded(m, todayStr)).length;
      return {
        answer: `${missions.length} mission(s) terrain répertoriée(s), dont ${done} achevée(s).`,
        bullets: missions.slice(0, 5).map(m => `${m.code || 'Mission'} — ${m.title} (${m.department})`),
        links: [{ label: 'Voir les missions', href: '/missions' }],
      };
    }
    const endedMissing = missions
      .filter(m => m && isMissionEnded(m, todayStr))
      .map(m => ({ m, missing: getMissionMissingTeams(m, users) }))
      .filter(x => x.missing.length > 0);

    if (endedMissing.length === 0) {
      return {
        answer: `Toutes les missions terminées disposent de leurs rapports requis (${missions.length} mission(s) au total).`,
        bullets: missions.slice(0, 4).map(m => `${m.code || 'Mission'} : ${m.title} (${m.status})`),
        links: [{ label: 'Missions de Terrain', href: '/missions' }],
      };
    }
    return {
      answer: `**${endedMissing.length} mission(s) terminée(s)** n'ont pas encore tous leurs rapports d'équipe :`,
      bullets: endedMissing.map(({ m, missing }) =>
        `${m.code || 'Mission'} (${m.title}) — Manquant : ${missing.map(x => `${x.teamName} [${shortName(x.leadName)}]`).join(', ')}`
      ),
      links: [{ label: 'Compléter les rapports', href: '/missions' }],
    };
  }

  // 6. B09 / eSIGL / Promptitude / B13
  if (q.includes('b09') || q.includes('esigl') || q.includes('zone') || q.includes('promptitude')) {
    const latest = getLatestB09Period(b09Metrics);
    const label = `${MONTHS_FR[(latest.month || 1) - 1]} ${latest.year}`;
    const low = latest.items.filter(z => z.promptitude_rate < 70 || !z.target_met);
    const tot = latest.items.reduce(
      (acc, z) => {
        acc.exp += z.expected_reports || 0;
        acc.onTime += z.submitted_on_time || 0;
        return acc;
      },
      { exp: 0, onTime: 0 }
    );
    const rate = tot.exp > 0 ? ((tot.onTime / tot.exp) * 100).toFixed(1) : '0.0';
    return {
      answer: `Complétude **B09 (${label})** : taux global de **${rate}%** (${tot.onTime}/${tot.exp} FOSA à temps). ${
        low.length > 0
          ? `Attention : **${low.length} zone(s)** restent sous l'objectif contractuel de 70%.`
          : `Toutes les zones suivies atteignent ou dépassent l'objectif de 70% !`
      }`,
      bullets:
        low.length > 0
          ? low.map(z => `${z.zone_name} (${z.department}) : ${z.promptitude_rate.toFixed(1)}% (${z.submitted_on_time}/${z.expected_reports})`)
          : latest.items.slice(0, 6).map(z => `${z.zone_name} : ${z.promptitude_rate.toFixed(1)}%`),
      links: [{ label: 'Ouvrir Complétude B09', href: '/b09' }],
    };
  }

  if (q.includes('b13') || q.includes('quantif') || q.includes('qat')) {
    const validated = b13Items.filter(i => i.status === 'VALIDE' || i.status === 'TRANSMIS').length;
    const pending = b13Items.filter(i => i.status !== 'VALIDE' && i.status !== 'TRANSMIS');
    return {
      answer: `Suivi **B13 (Quantification & Approvisionnement)** : **${validated}/${b13Items.length}** éléments validés/transmis.`,
      bullets: pending.slice(0, 6).map(i => `${i.deliverable_code ? `[${i.deliverable_code}] ` : ''}${i.title} — ${i.status} (${i.progress_pct}%)`),
      links: [{ label: 'Ouvrir Suivi B13', href: '/b13' }],
    };
  }

  // 7. LOE / Quota / Timesheet temps restant
  if (
    q.includes('loe') ||
    q.includes('quota') ||
    q.includes('temps restant') ||
    q.includes('heure') ||
    q.includes('timesheet') ||
    q.includes('consultant')
  ) {
    if (isPartner) {
      return {
        answer: `Le suivi des temps et quotas LOE consultants est interne à SaniNova.`,
        bullets: [`Les livrables contractuels B09 et B13 restent consultables dans Livrables PSI.`],
        links: [{ label: 'Livrables PSI', href: '/livrables' }],
      };
    }
    const ledger = computePersonnelLoeLedger(currentUser.id, timesheets, currentUser);
    const activeLines = ledger.lines
      .slice()
      .sort((a, b) => b.pct_used - a.pct_used)
      .slice(0, 6);
    return {
      answer: `Votre compteur annuel **LOE Consultant (${shortName(currentUser.full_name)})** : **${ledger.total_worked_days.toFixed(1)} j** travaillés sur **${ledger.annual_quota_days.toFixed(1)} j** budgétés (**${ledger.total_remaining_days.toFixed(1)} j restants**). Rappel : week-ends et jours fériés sont à 0h non facturable.`,
      bullets:
        activeLines.length > 0
          ? activeLines.map(
              l => `${l.code} : ${l.total_used_days.toFixed(1)} / ${l.quota_days.toFixed(1)} j (reste ${l.remaining_days.toFixed(1)} j • ${l.pct_used.toFixed(0)}%)`
            )
          : [`Aucune ligne d'activité budgétaire spécifique assignée sur votre profil.`],
      links: [{ label: 'Ouvrir Timesheet & LOE', href: '/timesheets' }],
    };
  }

  // 8. Budget & Finances
  if (q.includes('budget') || q.includes('depense') || q.includes('finance') || q.includes('fcfa')) {
    const totalSpent = expenditures.reduce((s, e) => s + (e.amount_fcfa || 0), 0);
    const pct = ((totalSpent / TOTAL_PROJECT_BUDGET_FCFA) * 100).toFixed(1);
    const remaining = Math.max(0, TOTAL_PROJECT_BUDGET_FCFA - totalSpent);
    return {
      answer: `Exécution budgétaire globale : **${totalSpent.toLocaleString('fr-FR')} FCFA** engagés/payés sur **${TOTAL_PROJECT_BUDGET_FCFA.toLocaleString('fr-FR')} FCFA** (**${pct}%**), soit un reliquat théorique de **${remaining.toLocaleString('fr-FR')} FCFA**.`,
      bullets: expenditures.slice(0, 5).map(e =>
        `${e.expense_code} (${e.milestone}) : ${e.description} — ${(e.amount_fcfa || 0).toLocaleString('fr-FR')} FCFA`
      ),
      links: [{ label: 'Budget & Finances PSI', href: '/budget' }],
    };
  }

  // 9. Risques, réunions, agenda ou briefing santé global
  if (
    q.includes('risque') ||
    q.includes('sante') ||
    q.includes('brief') ||
    q.includes('resume') ||
    q.includes('statut') ||
    q.includes('reunion') ||
    q.includes('seance') ||
    q.includes('formation') ||
    q.includes('agenda')
  ) {
    const bullets = [
      `Score Santé Projet : ${snapshot.health.score}/100 (${snapshot.health.grade})`,
      ...snapshot.health.pillars.map(p => `${p.label} : ${p.score}/100 (${p.detail})`),
      ...snapshot.summary.upcomingEvents.slice(0, 3).map(e => `À venir : ${e.title} (${e.subtitle})`),
    ];
    if (projectRisks.some(r => r.status === 'ACTION_REQUISE')) {
      bullets.push(
        `Risques critiques : ${projectRisks.filter(r => r.status === 'ACTION_REQUISE').length}`
      );
    }
    return {
      answer: `Voici le **Briefing de Santé Opérationnelle** instantané de la plateforme :`,
      bullets,
      links: [
        { label: 'Tableau de bord', href: '/' },
        { label: 'Work Plan', href: '/work-plan' },
        { label: 'Séances', href: '/seances' },
      ],
      copyText: snapshot.summary.executiveDigestText,
    };
  }

  // Réponse par défaut guidée
  return {
    answer: `Je suis **SaniBot**, votre assistant IA connecté en direct aux données du projet. Voici un aperçu immédiat (${snapshot.counts.total} alerte(s) active(s), Score Santé ${snapshot.health.score}/100) et les questions que vous pouvez me poser :`,
    bullets: [
      `« Qui n'a pas encore soumis son planning cette semaine ? »`,
      `« Quelles sont mes instances de validation en attente ? »`,
      `« Quels sont les retards et missions sans rapport ? »`,
      `« Quel est l'état B09 (< 70%) et mon compteur LOE restant ? »`,
      `« Rédige un message de relance WhatsApp pour l'équipe »`,
    ],
    links: [
      { label: 'Planning Hebdo', href: '/planning-hebdo' },
      { label: 'Timesheets', href: '/timesheets' },
      { label: 'Complétude B09', href: '/b09' },
    ],
  };
}
