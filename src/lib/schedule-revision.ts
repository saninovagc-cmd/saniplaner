import { B13Item, WorkPlanActivity, WorkPlanSubActivity } from '@/types';

/**
 * Calendrier officiel révisé de réalisation des activités (FY2026-2027)
 * Source : « Planning de réalisation des activités.docx »
 */
export const REVISED_SCHEDULE_MONTH_KEYS: Record<string, string[]> = {
  'B09/B13.1': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar'],
  'B09.1': ['jan', 'jun'],
  'B09.2': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep'],
  'B09.3': ['oct', 'nov'],
  'B09.4': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep'],
  'B09.5': ['jan', 'jul'],
  'B09.6': ['jan', 'mar', 'may', 'aug'],
  'B09.7': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep'],
  'B13.1': ['dec', 'jun'],
  'B13.2': ['feb', 'aug'],
  'B13.3': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep'],
  'B13.4': ['dec', 'mar', 'jun', 'sep'],
  'B13.5': ['jan'],
  'B13.6': ['jan', 'may'],
  'B13.7': ['dec', 'may'],
  'B13.8': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep'],
  'B13.9': ['jun', 'jul', 'aug', 'sep'],
  'B13.10': ['oct', 'nov', 'dec', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep'],
  'B13.11': ['feb', 'mar', 'apr', 'may'],
};

interface ActivitySchedulePatch {
  start_date: string;
  end_date: string;
  deadline: string;
  active_months: string[];
  subMonths: Record<string, string[]>;
  subTitleFixes?: Record<string, [string, string]>;
  textFixes?: [string, string][];
}

const REVISED_ACTIVITY_PATCHES: Record<string, ActivitySchedulePatch> = {
  'B09.1': {
    start_date: '2027-01-01',
    end_date: '2027-06-30',
    deadline: '2027-06-30',
    active_months: ['Jan-27', 'Juin-27'],
    subMonths: {
      'B09.1.1': ['Jan-27'],
      'B09.1.2': ['Juin-27'],
    },
    subTitleFixes: {
      'B09.1.1': ['(Décembre 2026)', '(Janvier 2027)'],
    },
    textFixes: [
      ['décembre 2026 et juin 2027', 'janvier 2027 et juin 2027'],
      ['Déc. 2026', 'Janv. 2027'],
    ],
  },
  'B09.6': {
    start_date: '2027-01-01',
    end_date: '2027-08-31',
    deadline: '2027-08-31',
    active_months: ['Jan-27', 'Mar-27', 'Mai-27', 'Aout-27'],
    subMonths: {
      'B09.6.1': ['Jan-27'],
      'B09.6.2': ['Mar-27'],
      'B09.6.3': ['Mai-27'],
      'B09.6.4': ['Aout-27'],
    },
    subTitleFixes: {
      'B09.6.1': ['(Novembre 2026)', '(Janvier 2027)'],
      'B09.6.2': ['(Février 2027)', '(Mars 2027)'],
    },
    textFixes: [
      ['novembre, février, mai, août', 'janvier, mars, mai, août'],
      ['Novembre 2026', 'Janvier 2027'],
    ],
  },
  'B13.1': {
    start_date: '2026-12-01',
    end_date: '2027-06-30',
    deadline: '2027-06-30',
    active_months: ['Dec-26', 'Juin-27'],
    subMonths: {
      'B13.1.1': ['Dec-26'],
      'B13.1.2': ['Juin-27'],
    },
    subTitleFixes: {
      'B13.1.2': ['(Mai-Juin 2027)', '(Juin 2027)'],
    },
    textFixes: [
      ['Nov-Déc 2026', 'Décembre 2026'],
    ],
  },
  'B13.6': {
    start_date: '2027-01-01',
    end_date: '2027-05-31',
    deadline: '2027-05-31',
    active_months: ['Jan-27', 'Mai-27'],
    subMonths: {
      'B13.6.1': ['Jan-27'],
      'B13.6.2': ['Mai-27'],
    },
    subTitleFixes: {
      'B13.6.1': ['(Mai 2027)', '(Janvier 2027)'],
      'B13.6.2': ['(Août 2027)', '(Mai 2027)'],
    },
    textFixes: [
      ['mai et août 2027', 'janvier et mai 2027'],
      ['Session 1 en Mai 2027 ; Session 2 en Août 2027.', 'Session 1 en Janvier 2027 ; Session 2 en Mai 2027.'],
      ['juin 2027 et septembre 2027', 'février 2027 et juin 2027'],
    ],
  },
  'B13.7': {
    start_date: '2026-12-01',
    end_date: '2027-05-31',
    deadline: '2027-05-31',
    active_months: ['Dec-26', 'Mai-27'],
    subMonths: {
      'B13.7.1': ['Dec-26'],
      'B13.7.2': ['Mai-27'],
    },
    textFixes: [
      ['en novembre 2026 puis actualisation en mai 2027', 'en décembre 2026 puis actualisation en mai 2027'],
      ['30 Avril 2026', '30 Avril 2027'],
    ],
  },
  'B13.11': {
    start_date: '2027-02-01',
    end_date: '2027-05-31',
    deadline: '2027-05-31',
    active_months: ['Fev-27', 'Mar-27', 'Avr-27', 'Mai-27'],
    subMonths: {
      'B13.11.1': ['Fev-27', 'Mar-27'],
      'B13.11.2': ['Avr-27', 'Mai-27'],
    },
    textFixes: [
      ['de janvier à mars 2027 (2 sessions par département). Rapports consolidés en avril 2027.', 'de février à mai 2027 (2 sessions par département). Rapports consolidés en juin 2027.'],
    ],
  },
};

function arraysEqual(a?: string[], b?: string[]): boolean {
  if (!a && !b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

function applyTextFixes(text: string | undefined, fixes?: [string, string][]): string | undefined {
  if (!text || !fixes || fixes.length === 0) return text;
  let out = text;
  for (const [from, to] of fixes) {
    if (out.includes(from)) {
      out = out.split(from).join(to);
    }
  }
  return out;
}

/**
 * Aligne les activités Work Plan (locales ou cloud) sur le planning révisé
 * sans jamais écraser l'avancement réel ni les sous-activités personnalisées.
 * Retire également tout statut « EN_RETARD » devenu caduc lorsque l'échéance révisée est à venir.
 */
export function reconcileRevisedWorkPlanActivities(
  activities: WorkPlanActivity[]
): { list: WorkPlanActivity[]; changed: boolean } {
  if (!Array.isArray(activities)) return { list: [], changed: false };
  const todayStr = new Date().toISOString().substring(0, 10);
  let changed = false;

  const list = activities.map((act) => {
    if (!act) return act;
    const patch = REVISED_ACTIVITY_PATCHES[act.code];
    let updated = act;
    let actChanged = false;

    if (patch) {
      if (
        act.start_date !== patch.start_date ||
        act.end_date !== patch.end_date ||
        act.deadline !== patch.deadline ||
        !arraysEqual(act.active_months, patch.active_months)
      ) {
        actChanged = true;
      }

      const nextDesc = applyTextFixes(act.description, patch.textFixes);
      const nextMeth = applyTextFixes(act.methodology, patch.textFixes);
      const nextExp = applyTextFixes(act.expected_result, patch.textFixes);
      const nextObs = applyTextFixes(act.observations, patch.textFixes);
      if (
        nextDesc !== act.description ||
        nextMeth !== act.methodology ||
        nextExp !== act.expected_result ||
        nextObs !== act.observations
      ) {
        actChanged = true;
      }

      let nextSubs: WorkPlanSubActivity[] | undefined = act.sub_activities;
      if (Array.isArray(act.sub_activities) && act.sub_activities.length > 0) {
        nextSubs = act.sub_activities.map((sub) => {
          if (!sub) return sub;
          const targetMonths = patch.subMonths[sub.code];
          const titleFix = patch.subTitleFixes?.[sub.code];
          let subChanged = false;
          let nextTitle = sub.title;
          if (titleFix && nextTitle.includes(titleFix[0])) {
            nextTitle = nextTitle.split(titleFix[0]).join(titleFix[1]);
            subChanged = true;
          }
          const nextCal = targetMonths || sub.calendar_months;
          if (targetMonths && !arraysEqual(sub.calendar_months, targetMonths)) {
            subChanged = true;
          }
          let nextSubStatus = sub.status;
          if (sub.status === 'EN_RETARD' && patch.deadline >= todayStr) {
            nextSubStatus = sub.progress_pct > 0 ? 'EN_COURS' : 'A_VENIR';
            subChanged = true;
          }
          if (!subChanged) return sub;
          actChanged = true;
          return {
            ...sub,
            title: nextTitle,
            calendar_months: nextCal,
            status: nextSubStatus,
          };
        });
      }

      let nextStatus = act.status;
      if (act.status === 'EN_RETARD' && patch.deadline >= todayStr) {
        nextStatus = act.progress_pct > 0 ? 'EN_COURS' : 'A_VENIR';
        actChanged = true;
      }

      if (actChanged) {
        changed = true;
        updated = {
          ...act,
          start_date: patch.start_date,
          end_date: patch.end_date,
          deadline: patch.deadline,
          active_months: [...patch.active_months],
          description: nextDesc ?? act.description,
          methodology: nextMeth ?? act.methodology,
          expected_result: nextExp ?? act.expected_result,
          observations: nextObs,
          status: nextStatus,
          sub_activities: nextSubs,
        };
      }
    }

    return updated;
  });

  return { list, changed };
}

/**
 * Réconcilie les dates d'échéance des items B13 prédéfinis (héritées de l'ancien calendrier)
 * avec le planning révisé afin d'éviter les faux statuts « Échu ».
 */
const REVISED_B13_LEGACY_DATES: Record<string, { legacyDates: string[]; newDate: string }> = {
  'b13-unit-s1-1': { legacyDates: ['2026-11-30'], newDate: '2026-12-31' },
  'b13-op-01': { legacyDates: ['2026-12-15', '2026-11-30'], newDate: '2026-12-31' },
  'b13-op-02': { legacyDates: ['2026-11-30'], newDate: '2026-12-31' },
  'b13-op-03': { legacyDates: ['2026-12-20'], newDate: '2026-12-31' },
};

export function reconcileRevisedB13Items(
  items: B13Item[]
): { list: B13Item[]; changed: boolean } {
  if (!Array.isArray(items)) return { list: [], changed: false };
  let changed = false;

  const list = items.map((item) => {
    if (!item) return item;
    if (item.status === 'VALIDE' || item.status === 'TRANSMIS') return item;
    const rule = REVISED_B13_LEGACY_DATES[item.id];
    if (rule && rule.legacyDates.includes(item.execution_date)) {
      changed = true;
      return {
        ...item,
        execution_date: rule.newDate,
      };
    }
    return item;
  });

  return { list, changed };
}
