import { UserProfile, WeeklyActivity, WeeklySubmission, isOperationalStaff } from '@/types';
import { getFiscalWeek, matchesFiscalWeek } from '@/lib/fiscal-weeks';

export interface AdminWeeklyActivityTemplate {
  title: string;
  location: string;
  expected_output: string;
  execution_notes: string;
}

const WORK_DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi'];

/**
 * Détermine si un membre du personnel relève des fonctions administratives / d'appui
 * bénéficiant d'une activité hebdomadaire systématique rattachée au Jalon TRANSVERSAL.
 */
export function isAdministrativeSupportRole(user?: UserProfile | null): boolean {
  if (!user || !isOperationalStaff(user)) return false;
  return user.role === 'administrative' || user.role === 'finance' || user.role === 'driver';
}

/**
 * Retourne le modèle d'activité hebdomadaire systématique selon le rôle administratif.
 */
export function getAdminWeeklyActivityTemplate(user: UserProfile): AdminWeeklyActivityTemplate | null {
  if (!isAdministrativeSupportRole(user)) return null;

  switch (user.role) {
    case 'administrative':
      return {
        title: 'Assistance dans les activités administratives',
        location: 'Siège Projet AFGHS / Cotonou',
        expected_output: 'Appui administratif continu, gestion du secrétariat, courriers, classement et logistique de bureau',
        execution_notes: 'Activité hebdomadaire systématique selon le rôle — comptabilisée dans le Jalon Transversal.',
      };
    case 'finance':
      return {
        title: 'Assistance dans les activités Financières et Comptables',
        location: 'Siège Projet AFGHS / Cotonou',
        expected_output: 'Suivi comptable et budgétaire, traitement des paiements, pièces justificatives et reporting financier',
        execution_notes: 'Activité hebdomadaire systématique selon le rôle — comptabilisée dans le Jalon Transversal.',
      };
    case 'driver':
      return {
        title: 'Assistance logistique et conduite du véhicule administratif',
        location: 'Cotonou & Déplacements Projet AFGHS',
        expected_output: 'Appui aux déplacements de l’équipe, tenue du carnet de bord, entretien et disponibilité du véhicule',
        execution_notes: 'Activité hebdomadaire systématique selon le rôle — comptabilisée dans le Jalon Transversal.',
      };
    default:
      return null;
  }
}

/**
 * Génère un identifiant déterministe pour éviter tout doublon lors des synchronisations multi-postes.
 */
export function getAutoAdminActivityId(weekNumber: number, userId: string): string {
  return `auto-admin-w${String(weekNumber).padStart(2, '0')}-${userId}`;
}

/**
 * Indique si une activité hebdomadaire est une activité systématique récurrente du personnel administratif.
 */
export function isAutoAdminActivity(act?: WeeklyActivity | null): boolean {
  if (!act) return false;
  return Boolean(act.is_auto_recurring || (act.id && act.id.startsWith('auto-admin-w')));
}

/**
 * Construit uniquement les activités systématiques manquantes pour le personnel administratif
 * sur les semaines fiscales demandées (en respectant les éventuels retraits manuels).
 */
export function buildMissingAdminWeeklyActivities(
  users: UserProfile[],
  existingActivities: WeeklyActivity[],
  weekNumbers: number[],
  dismissedIds: Set<string> = new Set()
): WeeklyActivity[] {
  const adminUsers = users.filter(isAdministrativeSupportRole);
  if (adminUsers.length === 0 || weekNumbers.length === 0) return [];

  const existingIds = new Set(existingActivities.map(a => a.id));
  const uniqueWeeks = Array.from(
    new Set(weekNumbers.filter(w => Number.isFinite(w) && w >= 1 && w <= 53))
  );
  const created: WeeklyActivity[] = [];

  for (const weekNum of uniqueWeeks) {
    const weekInfo = getFiscalWeek(weekNum);
    for (const user of adminUsers) {
      const tpl = getAdminWeeklyActivityTemplate(user);
      if (!tpl) continue;

      const deterministicId = getAutoAdminActivityId(weekNum, user.id);
      if (existingIds.has(deterministicId) || dismissedIds.has(deterministicId)) continue;

      // Éviter un doublon si le même intitulé existe déjà pour cet agent sur cette semaine
      const alreadyExists = existingActivities.some(
        a =>
          a.expert_id === user.id &&
          matchesFiscalWeek(a.week_number, weekNum) &&
          (a.title || '').trim().toLowerCase() === tpl.title.trim().toLowerCase()
      );
      if (alreadyExists) continue;

      existingIds.add(deterministicId);
      created.push({
        id: deterministicId,
        expert_id: user.id,
        expert_name: user.full_name,
        week_number: weekInfo.num,
        week_label: weekInfo.label,
        start_date: weekInfo.start,
        end_date: weekInfo.end,
        day_of_week: 'Toute la semaine',
        days: [...WORK_DAYS],
        title: tpl.title,
        milestone: 'TRANSVERSAL',
        location: tpl.location,
        expected_output: tpl.expected_output,
        progress_pct: 0,
        status: 'EN_COURS',
        execution_notes: tpl.execution_notes,
        collaborators_ids: [],
        external_participants: [],
        created_at: new Date().toISOString(),
        is_auto_recurring: true,
      });
    }
  }

  return created;
}

/**
 * Génère l'identifiant standard de soumission hebdomadaire pour un agent et une semaine donnés.
 */
export function getAdminWeeklySubmissionId(weekNumber: number, userId: string): string {
  return `sub-w${weekNumber}-${userId}`;
}

/**
 * Construit les soumissions hebdomadaires systématiques (`is_submitted: true`)
 * pour le personnel administratif sur les semaines demandées, afin qu'ils ne restent pas « En attente ».
 * Respecte les éventuelles annulations manuelles explicites via `dismissedSubIds`.
 */
export function buildMissingAdminWeeklySubmissions(
  users: UserProfile[],
  existingSubmissions: WeeklySubmission[],
  weekNumbers: number[],
  dismissedSubIds: Set<string> = new Set()
): WeeklySubmission[] {
  const adminUsers = users.filter(isAdministrativeSupportRole);
  if (adminUsers.length === 0 || weekNumbers.length === 0) return [];

  const uniqueWeeks = Array.from(
    new Set(weekNumbers.filter(w => Number.isFinite(w) && w >= 1 && w <= 53))
  );
  const toUpsert: WeeklySubmission[] = [];

  for (const weekNum of uniqueWeeks) {
    const weekInfo = getFiscalWeek(weekNum);
    for (const user of adminUsers) {
      const subId = getAdminWeeklySubmissionId(weekInfo.num, user.id);
      if (dismissedSubIds.has(subId)) continue;

      const existing = existingSubmissions.find(
        s => s && s.expert_id === user.id && matchesFiscalWeek(s.week_number, weekInfo.num)
      );
      if (existing && existing.is_submitted) continue;

      toUpsert.push({
        id: existing?.id || subId,
        expert_id: user.id,
        week_number: weekInfo.num,
        is_submitted: true,
        submission_date: existing?.submission_date || `${weekInfo.start} 08:00`,
        comments:
          existing?.comments ||
          'Soumission hebdomadaire systématique (personnel administratif — Jalon Transversal)',
      });
    }
  }

  return toUpsert;
}
