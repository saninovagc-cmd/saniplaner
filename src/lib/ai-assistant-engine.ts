import {
  AppModuleId,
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
  matchesFiscalWeek,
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

export interface AIDataStats {
  activitiesCount: number;
  weeklySubmittedCount: number;
  operationalStaffCount: number;
  b09PeriodLabel: string;
  b09GlobalRate: number;
  missionsCount: number;
  timesheetsCount: number;
  reportsCount: number;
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
  dataStats: AIDataStats;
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

// Somme exacte des 5 rubriques contractuelles (mock-data.ts total_award_fcfa & budget/page.tsx)
const TOTAL_PROJECT_BUDGET_FCFA = 406_958_726;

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

/**
 * Aligné exactement sur Sidebar.tsx pour garantir que l'utilisateur n'est alerté
 * et redirigé que vers les modules auxquels il a réellement accès.
 */
function hasModuleAccess(user: UserProfile | undefined, moduleId: AppModuleId): boolean {
  if (!user) return false;
  if (user.role === 'direction' || user.role === 'conseil_admin' || user.is_super_admin === true) return true;
  if (Array.isArray(user.allowed_modules)) {
    return user.allowed_modules.includes(moduleId);
  }
  return moduleId !== 'administration';
}

function moduleIdFromHref(href: string): AppModuleId | null {
  const clean = href.split('?')[0];
  switch (clean) {
    case '/':
      return 'dashboard';
    case '/work-plan':
      return 'work_plan';
    case '/planning-hebdo':
      return 'planning_hebdo';
    case '/timesheets':
      return 'timesheets';
    case '/budget':
      return 'budget';
    case '/b09':
      return 'b09';
    case '/b13':
      return 'b13';
    case '/missions':
      return 'missions';
    case '/formations':
      return 'formations';
    case '/seances':
      return 'seances';
    case '/galerie':
      return 'galerie';
    case '/livrables':
      return 'livrables';
    case '/documentation':
      return 'documentation';
    case '/rapports':
      return 'rapports';
    case '/administration':
      return 'administration';
    default:
      return null;
  }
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

/**
 * Sélectionne le dernier mois B09 réellement évalué :
 * - Possède déjà des saisies/actualisations réelles (submitted_on_time + submitted_late > 0, update_count > 0 ou is_locked),
 * - OU sa fenêtre de rapportage eSIGL (du 1er au 20 du mois M+1) est déjà ouverte à la date `todayStr`.
 * Évite les faux positifs sur un mois courant/futur pré-initialisé à 0% avant ouverture de la fenêtre.
 */
function getLatestEvaluatedB09Period(
  metrics: B09MonthlyMetric[],
  todayStr: string
): { month: number; year: number; items: B09MonthlyMetric[]; hasReportedData: boolean } {
  if (!Array.isArray(metrics) || metrics.length === 0) {
    return { month: 10, year: 2026, items: [], hasReportedData: false };
  }

  const byKey = new Map<number, { month: number; year: number; items: B09MonthlyMetric[] }>();
  for (const m of metrics) {
    if (!m || !m.period_year || !m.period_month) continue;
    const key = m.period_year * 100 + m.period_month;
    const group = byKey.get(key);
    if (group) {
      group.items.push(m);
    } else {
      byKey.set(key, { month: m.period_month, year: m.period_year, items: [m] });
    }
  }

  const sortedGroups = Array.from(byKey.entries())
    .sort((a, b) => b[0] - a[0])
    .map(entry => entry[1]);

  const hasData = (items: B09MonthlyMetric[]) =>
    items.some(
      z =>
        (Number(z.submitted_on_time) || 0) + (Number(z.submitted_late) || 0) > 0 ||
        (Number(z.update_count) || 0) > 0 ||
        z.is_locked === true
    );

  // Priorité 1 : dernier mois avec données réelles ou fenêtre ouverte (>= 1er du mois suivant)
  for (const grp of sortedGroups) {
    const nextM = grp.month === 12 ? 1 : grp.month + 1;
    const nextY = grp.month === 12 ? grp.year + 1 : grp.year;
    const windowStartYmd = `${nextY}-${String(nextM).padStart(2, '0')}-01`;
    const reported = hasData(grp.items);
    if (reported || todayStr >= windowStartYmd) {
      return {
        month: grp.month,
        year: grp.year,
        items: grp.items,
        hasReportedData: reported,
      };
    }
  }

  const fallback = sortedGroups[0];
  return {
    month: fallback.month,
    year: fallback.year,
    items: fallback.items,
    hasReportedData: hasData(fallback.items),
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
  const isPartner = role === 'partenaire' || currentUser?.username === 'psiabms';
  const isBoard = role === 'conseil_admin';
  const isSoleValidator = isSoleTimesheetValidator(currentUser);
  const isDirection =
    role === 'direction' ||
    currentUser?.id === 'usr-dir' ||
    currentUser?.is_super_admin === true;
  const isSE = role === 'se_specialist' || currentUser?.id === 'usr-se';
  const isManager =
    !isPartner &&
    (isDirection || isBoard || isSE || role === 'senior_advisor' || isSoleValidator);

  // Aligné exactement sur planning-hebdo/page.tsx et timesheets/page.tsx
  const operationalStaff = users.filter(
    u =>
      u &&
      u.is_active !== false &&
      u.role !== 'partenaire' &&
      u.role !== 'conseil_admin' &&
      !u.is_hidden &&
      u.id !== 'usr-superadmin'
  );
  const isOperationalSelf =
    !isPartner &&
    !isBoard &&
    currentUser?.is_active !== false &&
    !currentUser?.is_hidden &&
    currentUser?.id !== 'usr-superadmin';

  const currentWeekNum = getCurrentFiscalWeekNum();
  const currentWeekObj = getFiscalWeek(currentWeekNum);

  const rawAlerts: AIAssistantAlert[] = [];
  const pushAlert = (alert: AIAssistantAlert) => {
    const modId = moduleIdFromHref(alert.href);
    if (modId && !hasModuleAccess(currentUser, modId)) return;
    rawAlerts.push(alert);
  };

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
        pushAlert({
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
      pushAlert({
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

    // 1C. Rapports d'activité mensuels en instance de validation (aligné sur MonthlyActivityReportSection.tsx)
    const pendingReports = monthlyReports.filter(r => {
      if (!r || !r.expert_id || r.status !== 'SOUMIS') return false;
      if (r.expert_id === currentUser?.id && !isDirection) return false;
      if (isDirection || isSE) return true;
      return canUserApproveTimesheet(
        currentUser?.id || '',
        r.expert_id,
        currentUser?.role || '',
        users
      );
    });
    if (pendingReports.length > 0) {
      pushAlert({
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
      pushAlert({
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
        pushAlert({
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

  // 1F. Livrables PSI en circuit interne
  const pendingDeliverables = deliverables.filter(d => {
    if (!d) return false;
    const inWorkflow = ['SOUMISSION_INTERNE', 'VERIFICATION', 'VALIDATION_DIRECTION'].includes(
      d.validation_status
    );
    if (!inWorkflow) return false;
    if (isManager) return true;
    return !isPartner && d.lead_expert_id === currentUser?.id;
  });
  if (pendingDeliverables.length > 0 && !isPartner) {
    pushAlert({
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
      .filter(s => s && s.is_submitted && matchesFiscalWeek(s.week_number, currentWeekNum))
      .map(s => s.expert_id)
  );
  const missingPlanningStaff = operationalStaff.filter(u => !submittedIdsThisWeek.has(u.id));

  const countWeekActsFor = (expertId: string) =>
    weeklyActivities.filter(
      w => w && w.expert_id === expertId && matchesFiscalWeek(w.week_number, currentWeekNum)
    ).length;

  if (isOperationalSelf && !submittedIdsThisWeek.has(currentUser.id)) {
    const myDraftCount = countWeekActsFor(currentUser.id);
    pushAlert({
      id: `my-weekly-planning-missing-s${currentWeekNum}`,
      category: 'PLANNING',
      severity: 'CRITIQUE',
      title: `Planning S${String(currentWeekNum).padStart(2, '0')} non soumis`,
      summary:
        myDraftCount > 0
          ? `Vous avez ${myDraftCount} activité(s) saisie(s) en S${String(currentWeekNum).padStart(2, '0')}, mais votre statut reste « Non Soumis ».`
          : `Aucune activité hebdomadaire soumise pour la semaine en cours (${currentWeekObj.label}).`,
      count: 1,
      href: '/planning-hebdo',
      actionLabel: 'Soumettre mon planning',
      detailLines: [
        `Semaine active : ${currentWeekObj.label}`,
        myDraftCount > 0
          ? `${myDraftCount} activité(s) prête(s) — cliquez sur « Valider & Passer au Vert »`
          : `Saisissez vos activités puis cliquez sur « Valider & Passer au Vert »`,
      ],
    });
  }

  if (isManager && missingPlanningStaff.length > 0) {
    const missingNames = missingPlanningStaff.map(u => shortName(u.full_name));
    pushAlert({
      id: `team-weekly-planning-missing-s${currentWeekNum}-${missingPlanningStaff.length}`,
      category: 'PLANNING',
      severity: missingPlanningStaff.length >= 3 ? 'CRITIQUE' : 'ATTENTION',
      title: `${missingPlanningStaff.length}/${operationalStaff.length} planning(s) hebdo S${String(currentWeekNum).padStart(2, '0')} non soumis`,
      summary: `Membres de l'équipe n'ayant pas encore validé leur soumission pour la semaine en cours.`,
      count: missingPlanningStaff.length,
      href: '/planning-hebdo',
      actionLabel: 'Suivre les soumissions',
      detailLines: missingPlanningStaff.map(u => {
        const cnt = countWeekActsFor(u.id);
        return cnt > 0
          ? `${shortName(u.full_name)} — ${cnt} activité(s) saisie(s), bouton vert non validé`
          : `${shortName(u.full_name)} — 0 activité saisie`;
      }),
      reminderTemplate: `Bonjour l'équipe,\nRappel SaniNova Hub — ${currentWeekObj.label} : merci de finaliser et cliquer sur « Valider & Passer au Vert » dans votre Planning Hebdomadaire dès aujourd'hui.\nAgents concernés (${missingNames.length}) : ${missingNames.join(', ')}.\nMerci !`,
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
          pushAlert({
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
          pushAlert({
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
          pushAlert({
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
  const wpScope = (a: WorkPlanActivity) =>
    isManager ||
    isPartner ||
    a.lead_expert_id === currentUser?.id ||
    Boolean(a.collaborators_ids?.includes(currentUser?.id || ''));

  const overdueWp = activities.filter(
    a =>
      a &&
      a.status !== 'TERMINEE' &&
      (a.progress_pct || 0) < 100 &&
      wpScope(a) &&
      (a.status === 'EN_RETARD' || (isValidYmd(a.deadline) && a.deadline < todayStr))
  );
  if (overdueWp.length > 0) {
    pushAlert({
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
      wpScope(a) &&
      isValidYmd(a.deadline) &&
      a.deadline >= todayStr &&
      a.deadline <= in14DaysStr &&
      a.progress_pct < 75
  );
  if (upcomingWp.length > 0) {
    pushAlert({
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
    const blockedOrUnfinishedWeekly = weeklyActivities
      .filter(w => {
        if (!w) return false;
        const isDelayedStatus =
          w.status === 'BLOQUEE' ||
          w.status === 'NON_REALISE' ||
          w.status === 'REPORTE' ||
          w.status === 'REPORTEE';
        if (!isDelayedStatus) return false;
        return isManager || w.expert_id === currentUser?.id;
      })
      .sort((a, b) => normalizeWeekNumber(b.week_number) - normalizeWeekNumber(a.week_number));

    if (blockedOrUnfinishedWeekly.length > 0) {
      pushAlert({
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

  const delivScope = (d: Deliverable) =>
    isManager || isPartner || d.lead_expert_id === currentUser?.id;

  const overdueDeliverables = deliverables.filter(
    d =>
      d &&
      delivScope(d) &&
      d.validation_status !== 'TRANSMISSION_PSI' &&
      d.validation_status !== 'ARCHIVE' &&
      isValidYmd(d.due_date) &&
      d.due_date < todayStr
  );
  if (overdueDeliverables.length > 0) {
    pushAlert({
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
      pushAlert({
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
  // 4. MISSIONS TERMINÉES SANS RAPPORT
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

    const myMissingMissions = endedMissionsMissingReports.filter(
      item =>
        item.missing.some(x => x.leadId === currentUser?.id) ||
        item.mission.lead_expert_id === currentUser?.id
    );

    if (myMissingMissions.length > 0) {
      pushAlert({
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
      pushAlert({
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
  // 5. B09 PROMPTITUDE (< 70% sur mois évalué + fenêtre réelle du 20) & B13
  // =========================================================================
  const latestB09 = getLatestEvaluatedB09Period(b09Metrics, todayStr);
  const latestB09Label = `${MONTHS_FR[(latestB09.month || 1) - 1]} ${latestB09.year}`;
  const lowB09Zones = latestB09.hasReportedData
    ? latestB09.items.filter(z => z.promptitude_rate < 70 || !z.target_met)
    : [];

  if (lowB09Zones.length > 0) {
    const rscoNames = Array.from(
      new Set(lowB09Zones.map(z => z.rsco_name).filter((x): x is string => Boolean(x)))
    );
    pushAlert({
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

  // Le 20 du mois M clôture les rapports du mois M-1 (ex: le 20 Novembre clôture Octobre)
  if (currentDay >= 10 && currentDay <= 20) {
    const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
    const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear;
    const prevItems = b09Metrics.filter(
      m => m && m.period_year === prevYear && m.period_month === prevMonth
    );
    if (prevItems.length > 0) {
      const allLocked = prevItems.every(m => m.is_locked === true);
      const prevSubmitted = prevItems.reduce(
        (s, m) => s + (Number(m.submitted_on_time) || 0) + (Number(m.submitted_late) || 0),
        0
      );
      const prevLowCount = prevItems.filter(m => m.promptitude_rate < 70 || !m.target_met).length;

      if (!allLocked && (prevSubmitted === 0 || prevLowCount > 0)) {
        const daysLeft = 20 - currentDay;
        const prevLabel = `${MONTHS_FR[prevMonth - 1]} ${prevYear}`;
        pushAlert({
          id: `b09-deadline-20-${prevYear}-${prevMonth}`,
          category: 'B09_B13',
          severity: daysLeft <= 2 ? 'CRITIQUE' : 'ATTENTION',
          title:
            daysLeft === 0
              ? `Clôture B09 (${prevLabel}) aujourd'hui à 23h59 !`
              : `Clôture B09 (${prevLabel}) dans ${daysLeft} jour(s) (le 20 à 23h59)`,
          summary:
            prevSubmitted === 0
              ? `Aucune donnée actualisée détectée pour ${prevLabel} avant la fermeture eSIGL du 20/${String(currentMonth).padStart(2, '0')}.`
              : `${prevLowCount} zone(s) de ${prevLabel} restent à consolider avant verrouillage le 20 à 23h59.`,
          href: '/b09',
          actionLabel: 'Actualiser B09',
          detailLines: [
            `Mois en cours de clôture : ${prevLabel}`,
            `Échéance légale : 20/${String(currentMonth).padStart(2, '0')}/${currentYear} à 23h59`,
          ],
        });
      }
    }
  }

  // B13 : séparation exacte entre retards stricts (< todayStr) et échéances imminentes (0..7j)
  const pendingB13 = b13Items.filter(
    item =>
      item &&
      item.status !== 'VALIDE' &&
      item.status !== 'TRANSMIS' &&
      (item.progress_pct || 0) < 100 &&
      isValidYmd(item.execution_date)
  );
  const overdueB13 = pendingB13.filter(item => item.execution_date < todayStr);
  const dueSoonB13 = pendingB13.filter(
    item => item.execution_date >= todayStr && item.execution_date <= in7DaysStr
  );

  if (overdueB13.length > 0) {
    pushAlert({
      id: `b13-overdue-${overdueB13.length}`,
      category: 'B09_B13',
      severity: 'CRITIQUE',
      title: `${overdueB13.length} jalon(s) B13 en retard`,
      summary: `Éléments B13 dont la date cible est dépassée sans validation ni transmission.`,
      count: overdueB13.length,
      href: '/b13',
      actionLabel: 'Ouvrir Suivi B13',
      detailLines: overdueB13.slice(0, 5).map(item =>
        `${item.deliverable_code ? `[${item.deliverable_code}] ` : ''}${item.title} (${formatDateFr(item.execution_date)} • ${item.progress_pct}%)`
      ),
    });
  } else if (dueSoonB13.length > 0) {
    pushAlert({
      id: `b13-due-soon-${dueSoonB13.length}`,
      category: 'B09_B13',
      severity: 'ATTENTION',
      title: `${dueSoonB13.length} jalon(s) B13 à finaliser sous 7 jours`,
      summary: `Livrables ou étapes B13 arrivant à échéance cette semaine.`,
      count: dueSoonB13.length,
      href: '/b13',
      actionLabel: 'Voir Suivi B13',
      detailLines: dueSoonB13.slice(0, 5).map(item =>
        `${item.deliverable_code ? `[${item.deliverable_code}] ` : ''}${item.title} (échéance ${formatDateFr(item.execution_date)} • ${item.progress_pct}%)`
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
        pushAlert({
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
        pushAlert({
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
      pushAlert({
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
    pushAlert({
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
    pushAlert({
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
  const alerts = rawAlerts.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));

  const counts = {
    total: alerts.length,
    critical: alerts.filter(a => a.severity === 'CRITIQUE').length,
    warning: alerts.filter(a => a.severity === 'ATTENTION').length,
    info: alerts.filter(a => a.severity === 'INFO').length,
  };

  // =========================================================================
  // SCORE DE SANTÉ OPÉRATIONNELLE DU PROJET (0 - 100) — BASÉ SUR LE RÉEL
  // =========================================================================
  const planningRate =
    operationalStaff.length > 0
      ? Math.round((submittedIdsThisWeek.size / operationalStaff.length) * 100)
      : 100;

  const b09Totals = latestB09.items.reduce(
    (acc, z) => {
      acc.exp += Number(z.expected_reports) || 0;
      acc.onTime += Number(z.submitted_on_time) || 0;
      return acc;
    },
    { exp: 0, onTime: 0 }
  );
  const b09GlobalRate =
    b09Totals.exp > 0 ? Number(((b09Totals.onTime / b09Totals.exp) * 100).toFixed(1)) : 0;
  const b09Penalty = lowB09Zones.length * 6;
  const b09Score = latestB09.hasReportedData
    ? Math.max(25, Math.min(100, Math.round(b09GlobalRate) - b09Penalty))
    : 85;

  const allOverdueWpCount = activities.filter(
    a =>
      a &&
      a.status !== 'TERMINEE' &&
      (a.progress_pct || 0) < 100 &&
      (a.status === 'EN_RETARD' || (isValidYmd(a.deadline) && a.deadline < todayStr))
  ).length;
  const allOverdueDelivCount = deliverables.filter(
    d =>
      d &&
      d.validation_status !== 'TRANSMISSION_PSI' &&
      d.validation_status !== 'ARCHIVE' &&
      isValidYmd(d.due_date) &&
      d.due_date < todayStr
  ).length;

  const wpAvg =
    activities.length > 0
      ? Math.round(activities.reduce((s, a) => s + (a.progress_pct || 0), 0) / activities.length)
      : 0;
  const wpPenalty = Math.min(35, allOverdueWpCount * 8 + allOverdueDelivCount * 10);
  const wpScore = Math.max(20, Math.min(100, 95 - wpPenalty + Math.round(wpAvg * 0.05)));

  const endedMissionsCount = missions.filter(m => m && isMissionEnded(m, todayStr)).length;
  const missingMissionReportsCount = missions.filter(
    m => m && isMissionEnded(m, todayStr) && getMissionMissingTeams(m, users).length > 0
  ).length;
  const missionScore =
    endedMissionsCount > 0
      ? Math.max(
          30,
          Math.round(((endedMissionsCount - missingMissionReportsCount) / endedMissionsCount) * 100)
        )
      : 100;

  const riskScore = Math.max(30, 100 - actionRisks.length * 20 - vigilanceRisks.length * 6);

  const pillars: HealthPillar[] = isPartner
    ? [
        {
          id: 'b09',
          label: `Complétude B09 (${latestB09Label})`,
          score: b09Score,
          detail: `${b09GlobalRate}% global (${lowB09Zones.length} zone(s) < 70%)`,
        },
        {
          id: 'wp',
          label: 'Work Plan & Livrables PSI',
          score: wpScore,
          detail: `${wpAvg}% moyen • ${allOverdueWpCount} retard(s)`,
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
          label: `Complétude B09 (${latestB09Label})`,
          score: b09Score,
          detail: latestB09.hasReportedData
            ? `${b09GlobalRate}% global (${b09Totals.onTime}/${b09Totals.exp} FOSA)`
            : `${latestB09Label} non encore saisi`,
        },
        {
          id: 'wp',
          label: 'Work Plan & Livrables',
          score: wpScore,
          detail: `${allOverdueWpCount} activité(s) et ${allOverdueDelivCount} livrable(s) en retard`,
        },
        {
          id: 'missions',
          label: 'Rapports de Missions',
          score: missionScore,
          detail:
            endedMissionsCount > 0
              ? `${endedMissionsCount - missingMissionReportsCount}/${endedMissionsCount} mission(s) terminée(s) documentée(s)`
              : 'Aucune mission terminée sans rapport',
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
  // ÉVÉNEMENTS À VENIR & BRIEFING QUOTIDIEN
  // =========================================================================
  const upcomingEvents: AIUpcomingItem[] = [];

  if (hasModuleAccess(currentUser, 'seances')) {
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
  }

  if (hasModuleAccess(currentUser, 'formations')) {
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
  }

  if (!isPartner && hasModuleAccess(currentUser, 'missions')) {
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
      : ['Aucune anomalie bloquante détectée pour votre périmètre. Les indicateurs suivis sont conformes.'];

  const totalSpent = expenditures.reduce((s, e) => s + (e.amount_fcfa || 0), 0);
  const execPct = ((totalSpent / TOTAL_PROJECT_BUDGET_FCFA) * 100).toFixed(1);

  const digestLines = isPartner
    ? [
        `📌 BRIEFING PARTENAIRE SANINOVA — ${formatDateFr(todayStr)}`,
        `Score Santé Projet : ${globalScore}/100 (${grade})`,
        `• Complétude B09 (${latestB09Label}) : ${b09GlobalRate}% (${b09Totals.onTime}/${b09Totals.exp} FOSA à temps • ${lowB09Zones.length} zone(s) < 70%)`,
        `• Work Plan : ${activities.length} activités (${wpAvg}% d'avancement moyen • ${allOverdueWpCount} retard(s))`,
        `• Livrables PSI en retard : ${allOverdueDelivCount}`,
      ]
    : [
        `📌 BRIEFING SANINOVA HUB — ${formatDateFr(todayStr)} (${currentWeekObj.label})`,
        `Score Santé Opérationnelle : ${globalScore}/100 (${grade})`,
        `• Plannings Hebdo S${String(currentWeekNum).padStart(2, '0')} : ${submittedIdsThisWeek.size}/${operationalStaff.length} soumis${missingPlanningStaff.length ? ` (Manquants : ${missingPlanningStaff.map(u => shortName(u.full_name)).join(', ')})` : ''}`,
        `• Complétude B09 (${latestB09Label}) : ${b09GlobalRate}% (${b09Totals.onTime}/${b09Totals.exp} FOSA à temps • ${lowB09Zones.length} zone(s) < 70%)`,
        `• Retards détectés : ${allOverdueWpCount} activité(s) Work Plan, ${allOverdueDelivCount} livrable(s) PSI`,
        `• Rapports de missions terminées manquants : ${missingMissionReportsCount}`,
        ...(hasModuleAccess(currentUser, 'budget')
          ? [`• Budget exécuté : ${totalSpent.toLocaleString('fr-FR')} FCFA / ${TOTAL_PROJECT_BUDGET_FCFA.toLocaleString('fr-FR')} FCFA (${execPct}%)`]
          : []),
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
    dataStats: {
      activitiesCount: activities.length,
      weeklySubmittedCount: submittedIdsThisWeek.size,
      operationalStaffCount: operationalStaff.length,
      b09PeriodLabel: latestB09Label,
      b09GlobalRate,
      missionsCount: missions.length,
      timesheetsCount: timesheets.length,
      reportsCount: monthlyReports.length,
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
    weeklySubmissions = [],
    timesheets = [],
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

  const filterLinks = (links: AIChatLink[]) =>
    links.filter(lnk => {
      const modId = moduleIdFromHref(lnk.href);
      return !modId || hasModuleAccess(currentUser, modId);
    });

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
        links: filterLinks([{ label: 'Work Plan', href: '/work-plan' }]),
        copyText: snapshot.summary.executiveDigestText,
      };
    }

    const withTemplates = snapshot.alerts.filter(a => a.reminderTemplate);
    if (withTemplates.length === 0) {
      return {
        answer: `Bonne nouvelle : aucune relance d'équipe urgente n'est requise en ce moment ! Voici votre synthèse prête à partager :`,
        bullets: snapshot.summary.topPriorities,
        links: filterLinks([{ label: 'Tableau de bord', href: '/' }]),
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
      links: filterLinks([{ label: chosen.actionLabel, href: chosen.href }]),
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
    if (isPartner || !hasModuleAccess(currentUser, 'planning_hebdo')) {
      return {
        answer: `Les plannings hebdomadaires individuels sont des outils de suivi interne SaniNova.`,
        bullets: [
          `Avancement global du Work Plan : ${activities.length} activités suivies.`,
        ],
        links: filterLinks([{ label: 'Work Plan', href: '/work-plan' }]),
      };
    }
    const wk = snapshot.summary.currentWeekNum;
    const staff = users.filter(
      u =>
        u &&
        u.is_active !== false &&
        u.role !== 'partenaire' &&
        u.role !== 'conseil_admin' &&
        !u.is_hidden &&
        u.id !== 'usr-superadmin'
    );
    const submittedSet = new Set(
      weeklySubmissions
        .filter(s => s && s.is_submitted && matchesFiscalWeek(s.week_number, wk))
        .map(s => s.expert_id)
    );
    const missing = staff.filter(u => !submittedSet.has(u.id));
    const submittedCount = staff.length - missing.length;

    if (missing.length === 0) {
      return {
        answer: `Tous les agents opérationnels (${submittedCount}/${staff.length}) ont validé leur soumission pour la **${snapshot.summary.currentWeekLabel}**.`,
        bullets: [`Conformité planning hebdo : 100%`],
        links: filterLinks([{ label: 'Voir Planning Hebdo', href: '/planning-hebdo' }]),
      };
    }

    const template = `Bonjour l'équipe,\nRappel SaniNova Hub — ${snapshot.summary.currentWeekLabel} : merci de finaliser et cliquer sur « Valider & Passer au Vert » dans votre Planning Hebdomadaire aujourd'hui.\nEn attente (${missing.length}) : ${missing.map(u => shortName(u.full_name)).join(', ')}.`;
    return {
      answer: `Pour la **${snapshot.summary.currentWeekLabel}**, **${submittedCount}/${staff.length}** agents ont soumis leur planning. Il reste **${missing.length} personne(s)** en attente :`,
      bullets: missing.map(u => `${shortName(u.full_name)} (${u.title.split('—')[0].trim()})`),
      links: filterLinks([{ label: 'Ouvrir Planning Hebdo', href: '/planning-hebdo' }]),
      copyText: template,
    };
  }

  // 3. Instances de validation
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
        links: filterLinks([{ label: 'Livrables PSI', href: '/livrables' }]),
      };
    }

    const instanceAlerts = snapshot.alerts.filter(a => a.category === 'INSTANCES');
    if (instanceAlerts.length === 0) {
      return {
        answer: `Aucune instance en attente ni élément renvoyé à corriger pour votre profil actuellement.`,
        bullets: [
          `Timesheets en instance pour votre profil : 0`,
          `Rapports mensuels en attente : 0`,
        ],
        links: filterLinks([
          { label: 'Timesheet & Rapport', href: '/timesheets' },
          { label: 'Missions', href: '/missions' },
        ]),
      };
    }

    return {
      answer: `Voici le récapitulatif réel de vos **${instanceAlerts.length} catégorie(s) d'instances** en cours :`,
      bullets: instanceAlerts.flatMap(a => [
        `${a.title} : ${a.summary}`,
        ...a.detailLines.slice(0, 3).map(l => `↳ ${l}`),
      ]),
      links: filterLinks(instanceAlerts.map(a => ({ label: a.actionLabel, href: a.href }))).slice(0, 3),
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
        answer: `Aucun retard critique ou blocage signalé pour votre périmètre sur les données actuelles.`,
        bullets: [`Score Santé Opérationnelle : ${snapshot.health.score}/100 (${snapshot.health.grade})`],
        links: filterLinks([{ label: 'Work Plan', href: '/work-plan' }]),
      };
    }
    return {
      answer: `J'ai détecté **${delayAlerts.length} point(s) de retard ou d'urgence critique** :`,
      bullets: delayAlerts.flatMap(a => [
        `[${a.severity}] ${a.title}`,
        ...a.detailLines.slice(0, 2).map(l => `↳ ${l}`),
      ]),
      links: filterLinks(delayAlerts.map(a => ({ label: a.actionLabel, href: a.href }))).slice(0, 3),
    };
  }

  // 5. Missions & Rapports de mission
  if (q.includes('mission')) {
    if (isPartner || !hasModuleAccess(currentUser, 'missions')) {
      return {
        answer: `Le suivi détaillé des missions terrain est accessible aux équipes habilitées dans le module Missions de Terrain.`,
        bullets: [`${activities.length} activités Work Plan suivies sur la plateforme.`],
        links: filterLinks([{ label: 'Work Plan', href: '/work-plan' }]),
      };
    }
    const endedMissing = missions
      .filter(m => m && isMissionEnded(m, todayStr))
      .map(m => ({ m, missing: getMissionMissingTeams(m, users) }))
      .filter(x => x.missing.length > 0);

    if (endedMissing.length === 0) {
      return {
        answer: `Toutes les missions terminées disposent de leurs rapports requis (${missions.length} mission(s) enregistrée(s) au total).`,
        bullets:
          missions.length > 0
            ? missions.slice(0, 4).map(m => `${m.code || 'Mission'} : ${m.title} (${m.status})`)
            : ['Aucune mission planifiée pour le moment.'],
        links: filterLinks([{ label: 'Missions de Terrain', href: '/missions' }]),
      };
    }
    return {
      answer: `**${endedMissing.length} mission(s) terminée(s)** n'ont pas encore tous leurs rapports d'équipe :`,
      bullets: endedMissing.map(({ m, missing }) =>
        `${m.code || 'Mission'} (${m.title}) — Manquant : ${missing.map(x => `${x.teamName} [${shortName(x.leadName)}]`).join(', ')}`
      ),
      links: filterLinks([{ label: 'Compléter les rapports', href: '/missions' }]),
    };
  }

  // 6. B09 / eSIGL / Promptitude
  if (q.includes('b09') || q.includes('esigl') || q.includes('zone') || q.includes('promptitude')) {
    const latest = getLatestEvaluatedB09Period(b09Metrics, todayStr);
    const label = `${MONTHS_FR[(latest.month || 1) - 1]} ${latest.year}`;
    const low = latest.hasReportedData
      ? latest.items.filter(z => z.promptitude_rate < 70 || !z.target_met)
      : [];
    const tot = latest.items.reduce(
      (acc, z) => {
        acc.exp += Number(z.expected_reports) || 0;
        acc.onTime += Number(z.submitted_on_time) || 0;
        return acc;
      },
      { exp: 0, onTime: 0 }
    );
    const rate = tot.exp > 0 ? ((tot.onTime / tot.exp) * 100).toFixed(1) : '0.0';
    return {
      answer: `Complétude **B09 (${label})** : taux global réel de **${rate}%** (${tot.onTime}/${tot.exp} FOSA à temps). ${
        !latest.hasReportedData
          ? `Aucune actualisation encore enregistrée pour cette période.`
          : low.length > 0
          ? `Attention : **${low.length} zone(s)** restent sous l'objectif contractuel de 70%.`
          : `Toutes les 9 zones suivies atteignent ou dépassent l'objectif de 70% !`
      }`,
      bullets:
        low.length > 0
          ? low.map(z => `${z.zone_name} (${z.department}) : ${z.promptitude_rate.toFixed(1)}% (${z.submitted_on_time}/${z.expected_reports})`)
          : latest.items.slice(0, 9).map(z => `${z.zone_name} : ${z.promptitude_rate.toFixed(1)}% (${z.submitted_on_time}/${z.expected_reports})`),
      links: filterLinks([{ label: 'Ouvrir Complétude B09', href: '/b09' }]),
    };
  }

  if (q.includes('b13') || q.includes('quantif') || q.includes('qat')) {
    const validated = b13Items.filter(i => i.status === 'VALIDE' || i.status === 'TRANSMIS').length;
    const pending = b13Items.filter(i => i.status !== 'VALIDE' && i.status !== 'TRANSMIS');
    return {
      answer: `Suivi **B13 (Quantification & Approvisionnement)** : **${validated}/${b13Items.length}** éléments validés/transmis.`,
      bullets: pending.slice(0, 6).map(i => `${i.deliverable_code ? `[${i.deliverable_code}] ` : ''}${i.title} — ${i.status} (${i.progress_pct}%)`),
      links: filterLinks([{ label: 'Ouvrir Suivi B13', href: '/b13' }]),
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
    if (isPartner || !hasModuleAccess(currentUser, 'timesheets')) {
      return {
        answer: `Le suivi des temps et quotas LOE consultants est interne à l'équipe SaniNova.`,
        bullets: [`Les livrables contractuels B09 et B13 restent consultables dans Livrables PSI.`],
        links: filterLinks([{ label: 'Livrables PSI', href: '/livrables' }]),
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
      links: filterLinks([{ label: 'Ouvrir Timesheet & LOE', href: '/timesheets' }]),
    };
  }

  // 8. Budget & Finances
  if (q.includes('budget') || q.includes('depense') || q.includes('finance') || q.includes('fcfa')) {
    if (isPartner || !hasModuleAccess(currentUser, 'budget')) {
      return {
        answer: `Le journal détaillé des dépenses et finances est réservé aux profils habilités au module Budget.`,
        bullets: [`Le suivi technique du Work Plan et des livrables reste accessible selon vos droits.`],
        links: filterLinks([{ label: 'Work Plan', href: '/work-plan' }]),
      };
    }
    const totalSpent = expenditures.reduce((s, e) => s + (e.amount_fcfa || 0), 0);
    const pct = ((totalSpent / TOTAL_PROJECT_BUDGET_FCFA) * 100).toFixed(1);
    const remaining = Math.max(0, TOTAL_PROJECT_BUDGET_FCFA - totalSpent);
    return {
      answer: `Exécution budgétaire réelle : **${totalSpent.toLocaleString('fr-FR')} FCFA** enregistrés sur **${TOTAL_PROJECT_BUDGET_FCFA.toLocaleString('fr-FR')} FCFA** (**${pct}%**), soit un reliquat de **${remaining.toLocaleString('fr-FR')} FCFA**.`,
      bullets:
        expenditures.length > 0
          ? expenditures.slice(0, 5).map(e =>
              `${e.expense_code} (${e.milestone}) : ${e.description} — ${(e.amount_fcfa || 0).toLocaleString('fr-FR')} FCFA`
            )
          : [`Aucune dépense encore enregistrée dans le journal budgétaire.`],
      links: filterLinks([{ label: 'Budget & Finances PSI', href: '/budget' }]),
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
      answer: `Voici le **Briefing de Santé Opérationnelle** calculé sur vos données réelles :`,
      bullets,
      links: filterLinks([
        { label: 'Tableau de bord', href: '/' },
        { label: 'Work Plan', href: '/work-plan' },
        { label: 'Séances', href: '/seances' },
      ]),
      copyText: snapshot.summary.executiveDigestText,
    };
  }

  // Réponse par défaut guidée
  return {
    answer: `Je suis **SaniBot**, votre assistant IA branché en direct sur les données réelles de la plateforme (${snapshot.counts.total} alerte(s) active(s), Score Santé ${snapshot.health.score}/100). Exemples de questions :`,
    bullets: isPartner
      ? [
          `« Quel est le taux B09 actuel (< 70%) ? »`,
          `« Quel est le statut du suivi B13 et des livrables PSI ? »`,
          `« Résumé de la santé opérationnelle du projet »`,
        ]
      : [
          `« Qui n'a pas encore soumis son planning cette semaine ? »`,
          `« Quelles sont mes instances de validation en attente ? »`,
          `« Quels sont les retards et missions sans rapport ? »`,
          `« Quel est l'état B09 (${snapshot.dataStats.b09PeriodLabel}) et mon compteur LOE restant ? »`,
          `« Rédige un message de relance WhatsApp pour l'équipe »`,
        ],
    links: filterLinks([
      { label: 'Planning Hebdo', href: '/planning-hebdo' },
      { label: 'Timesheets', href: '/timesheets' },
      { label: 'Complétude B09', href: '/b09' },
      { label: 'Work Plan', href: '/work-plan' },
    ]),
  };
}
