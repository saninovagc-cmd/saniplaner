import { ActivityStatus, B13Item, MeetingSession, WorkPlanActivity, WorkPlanSubActivity } from '@/types';

/**
 * Normalise une sous-activité Work Plan pour garantir la cohérence
 * entre le statut (« TERMINEE »), le taux d'avancement (%) et les occurrences.
 */
export function normalizeSubActivityState(sub: WorkPlanSubActivity): WorkPlanSubActivity {
  const totalOcc = Math.max(1, Number(sub.total_occurrences) || 1);
  let pct = Math.max(0, Math.min(100, Number(sub.progress_pct) || 0));
  let status = sub.status;
  let completedOcc = Math.max(0, Math.min(totalOcc, Number(sub.completed_occurrences) || 0));

  if (status === 'TERMINEE' && pct < 100) {
    pct = 100;
    completedOcc = totalOcc;
  } else if (pct >= 100) {
    pct = 100;
    status = 'TERMINEE';
    completedOcc = totalOcc;
  } else if (pct > 0 && status === 'A_VENIR') {
    status = 'EN_COURS';
    completedOcc = Math.round((pct / 100) * totalOcc);
  } else if (pct === 0 && status === 'A_VENIR') {
    completedOcc = 0;
  } else if (sub.total_occurrences) {
    completedOcc = Math.round((pct / 100) * totalOcc);
  }

  return {
    ...sub,
    progress_pct: pct,
    completed_occurrences: completedOcc,
    status,
  };
}

/**
 * Calcule l'avancement pondéré d'une activité à partir de ses sous-activités.
 */
export function computeActivityProgressFromSubs(
  subs: WorkPlanSubActivity[],
  isUnplannedBucket = false
): number {
  if (!subs || subs.length === 0) return 0;
  const totalWeight = subs.reduce((s, sub) => s + (Number(sub.weight_pct) || 0), 0);
  if (totalWeight <= 0) {
    return Math.min(
      100,
      Math.round(subs.reduce((s, sub) => s + (Number(sub.progress_pct) || 0), 0) / subs.length)
    );
  }
  const denominator = isUnplannedBucket ? totalWeight : Math.max(100, totalWeight);
  return Math.min(
    100,
    Math.round(
      subs.reduce(
        (s, sub) => s + ((Number(sub.progress_pct) || 0) * (Number(sub.weight_pct) || 0)) / denominator,
        0
      )
    )
  );
}

/**
 * Identifie la sous-activité Work Plan associée à un élément du module B13.
 * Exemple :
 * - b13-op-01 (Validation ILP S1, B13.1) -> B13.1.1 (50% de B13.1)
 * - b13-unit-s1-2 (Quantification S1, B13.2) -> B13.2.1 (50% de B13.2)
 * - b13-unit-s2-2 (Quantification S2, B13.2) -> B13.2.2 (50% de B13.2)
 * - b13-unit-s1-1 (POA 9 zones S1, B13.7) -> B13.7.1 (50% de B13.7)
 * - b13-unit-s2-1 (POA 9 zones S2, B13.7) -> B13.7.2 (50% de B13.7)
 */
function resolveTargetSubCodeForB13Item(item: B13Item): string | null {
  if (!item) return null;
  const isS2 = item.semester === 'S2_2026_2027';

  if (item.id === 'b13-op-01') return isS2 ? 'B13.1.2' : 'B13.1.1';
  if (item.id === 'b13-unit-s1-2') return 'B13.2.1';
  if (item.id === 'b13-unit-s2-2') return 'B13.2.2';
  if (item.id === 'b13-unit-s1-1') return 'B13.7.1';
  if (item.id === 'b13-unit-s2-1') return 'B13.7.2';

  const haystack = `${item.deliverable_code || ''} ${item.title || ''}`.toUpperCase();
  if (haystack.includes('B13.1') && !haystack.includes('B13.10') && !haystack.includes('B13.11')) {
    return isS2 ? 'B13.1.2' : 'B13.1.1';
  }
  if (haystack.includes('B13.2')) return isS2 ? 'B13.2.2' : 'B13.2.1';
  if (haystack.includes('B13.7')) return isS2 ? 'B13.7.2' : 'B13.7.1';

  return null;
}

/**
 * Réconcilie automatiquement l'avancement des activités/sous-activités du Work Plan
 * avec les réalisations enregistrées dans le module B13 et les Séances achevées (ex. ateliers ILP Nord & Sud pour B13.1).
 *
 * Règle monotone : n'écrase jamais un avancement supérieur déjà saisi dans le Work Plan.
 */
export function reconcileWorkPlanWithB13AndMeetings(
  activities: WorkPlanActivity[],
  b13Items: B13Item[],
  meetings: MeetingSession[] = []
): { list: WorkPlanActivity[]; changed: boolean } {
  if (!Array.isArray(activities) || activities.length === 0) {
    return { list: activities || [], changed: false };
  }

  // 1. Calcul des cibles d'avancement par code de sous-activité depuis le module B13
  const targetSubProgress = new Map<string, number>();

  for (const item of b13Items || []) {
    if (!item) continue;

    // Cas spécifique QAT (B13.3 : 12 soumissions mensuelles Oct 2026 – Sept 2027)
    if (
      item.category === 'QAT_TRACKING' ||
      item.id === 'b13-op-02' ||
      /\bB13\.3\b/i.test(item.title || '')
    ) {
      const monthlySubs = (item.qat_monthly_submissions || []).filter(Boolean);
      if (monthlySubs.length > 0) {
        const achievedDrafts = monthlySubs.filter(
          (m) => m.is_completed && Array.isArray(m.files) && m.files.length > 0
        ).length;
        const monthlyPct = Math.min(100, Math.round((achievedDrafts / 12) * 100));
        if (monthlyPct > (targetSubProgress.get('B13.3.1') || 0)) {
          targetSubProgress.set('B13.3.1', monthlyPct);
        }
        const achievedQuarterFinals = monthlySubs.filter(
          (m) =>
            ['2026-12', '2027-03', '2027-06', '2027-09'].includes(m.month_key) &&
            m.is_completed &&
            Array.isArray(m.quarter_final_files) &&
            m.quarter_final_files.length > 0
        ).length;
        if (achievedQuarterFinals > 0) {
          const quarterPct = Math.min(100, Math.round((achievedQuarterFinals / 4) * 100));
          if (quarterPct > (targetSubProgress.get('B13.3.2') || 0)) {
            targetSubProgress.set('B13.3.2', quarterPct);
          }
        }
        continue;
      }

      const files = (item.evidence_files || []).filter(Boolean);
      if (files.length > 0) {
        const draftsCount = files.filter(
          (f) => (f.submission_kind || 'DRAFT_MENSUEL') === 'DRAFT_MENSUEL'
        ).length;
        const quartersCount = files.filter(
          (f) => f.submission_kind === 'VERSION_TRIMESTRIELLE'
        ).length;
        if (draftsCount > 0) {
          const dPct = Math.min(100, Math.round((draftsCount / 12) * 100));
          if (dPct > (targetSubProgress.get('B13.3.1') || 0)) {
            targetSubProgress.set('B13.3.1', dPct);
          }
        }
        if (quartersCount > 0) {
          const qPct = Math.min(100, Math.round((quartersCount / 4) * 100));
          if (qPct > (targetSubProgress.get('B13.3.2') || 0)) {
            targetSubProgress.set('B13.3.2', qPct);
          }
        }
      }
      continue;
    }

    // Cas spécifique Réunions GTT (B13.4 : T1 -> B13.4.1, T2 -> B13.4.2, T3 -> B13.4.3, T4 -> B13.4.4)
    if (
      item.category === 'GTT_MEETING' ||
      item.id === 'b13-op-03' ||
      /\bB13\.4\b/i.test(item.title || '')
    ) {
      const qSubs = (item.gtt_quarterly_submissions || []).filter(Boolean);
      const quarterToCode: Record<string, string> = {
        T1: 'B13.4.1',
        T2: 'B13.4.2',
        T3: 'B13.4.3',
        T4: 'B13.4.4',
      };
      for (const qSub of qSubs) {
        const subCode = quarterToCode[qSub.quarter];
        if (!subCode) continue;
        const hasProof =
          (Array.isArray(qSub.files) && qSub.files.length > 0) ||
          Boolean(qSub.linked_meeting_id);
        if (qSub.is_validated && hasProof) {
          targetSubProgress.set(subCode, 100);
        }
      }
      continue;
    }

    const subCode = resolveTargetSubCodeForB13Item(item);
    if (!subCode) continue;
    const itemPct =
      item.status === 'VALIDE' || item.status === 'TRANSMIS'
        ? 100
        : Math.max(0, Math.min(100, Number(item.progress_pct) || 0));
    const prev = targetSubProgress.get(subCode) || 0;
    if (itemPct > prev) {
      targetSubProgress.set(subCode, itemPct);
    }
  }

  // 2. Prise en compte des ateliers/séances achevés liés à B13.1 (2 sessions par semestre : Nord & Sud)
  const completedB131Meetings = (meetings || []).filter(
    (m) => m && m.status === 'TERMINEE' && m.work_plan_code === 'B13.1'
  );
  if (completedB131Meetings.length > 0) {
    const s1Sessions = completedB131Meetings.filter(
      (m) => !m.session_date || m.session_date < '2027-04-01'
    ).length;
    const s2Sessions = completedB131Meetings.filter(
      (m) => Boolean(m.session_date) && m.session_date >= '2027-04-01'
    ).length;

    if (s1Sessions > 0) {
      // 2 sous-sessions au S1 (Nord + Sud) -> chaque session vaut 50% de B13.1.1 (= 25% de B13.1)
      const s1Pct = Math.min(100, s1Sessions * 50);
      if (s1Pct > (targetSubProgress.get('B13.1.1') || 0)) {
        targetSubProgress.set('B13.1.1', s1Pct);
      }
    }
    if (s2Sessions > 0) {
      const s2Pct = Math.min(100, s2Sessions * 50);
      if (s2Pct > (targetSubProgress.get('B13.1.2') || 0)) {
        targetSubProgress.set('B13.1.2', s2Pct);
      }
    }
  }

  if (targetSubProgress.size === 0) {
    return { list: activities, changed: false };
  }

  let changed = false;

  const list = activities.map((act) => {
    if (!act || !Array.isArray(act.sub_activities) || act.sub_activities.length === 0) {
      return act;
    }

    let actChanged = false;
    const nextSubs = act.sub_activities.map((rawSub) => {
      if (!rawSub) return rawSub;
      const sub = normalizeSubActivityState(rawSub);
      const targetPct = targetSubProgress.get(sub.code);
      if (targetPct !== undefined && targetPct > sub.progress_pct) {
        actChanged = true;
        const totalOcc = Math.max(1, Number(sub.total_occurrences) || 1);
        return normalizeSubActivityState({
          ...sub,
          progress_pct: targetPct,
          completed_occurrences: targetPct >= 100 ? totalOcc : Math.round((targetPct / 100) * totalOcc),
          status: targetPct >= 100 ? 'TERMINEE' : 'EN_COURS',
        });
      }
      return sub;
    });

    if (!actChanged) return act;

    changed = true;
    const computedProg = computeActivityProgressFromSubs(
      nextSubs,
      act.id === 'act-trans-coord-02'
    );
    const nextStatus: ActivityStatus =
      computedProg >= 100 ? 'TERMINEE' : computedProg > 0 ? 'EN_COURS' : act.status;

    return {
      ...act,
      sub_activities: nextSubs,
      progress_pct: computedProg,
      status: nextStatus,
    };
  });

  return { list, changed };
}
