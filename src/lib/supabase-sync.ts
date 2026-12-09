import { supabase, isSupabaseConfigured } from './supabase';
import { WeeklyActivity, WeeklySubmission, MonthlyTimesheet, WorkPlanActivity, AuditLogItem, UserProfile } from '@/types';

export interface SupabaseStatus {
  isConfigured: boolean;
  isConnected: boolean;
  url: string;
  tables: {
    activities: boolean;
    audit_logs: boolean;
    weekly_activities: boolean;
    weekly_submissions: boolean;
    timesheets: boolean;
  };
  errorMessage?: string;
}

export async function checkSupabaseStatus(): Promise<SupabaseStatus> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  if (!isSupabaseConfigured) {
    return {
      isConfigured: false,
      isConnected: false,
      url,
      tables: {
        activities: false,
        audit_logs: false,
        weekly_activities: false,
        weekly_submissions: false,
        timesheets: false,
      }
    };
  }

  try {
    const [actRes, logRes, weeklyRes, subRes, tsRes] = await Promise.allSettled([
      supabase.from('activities').select('id').limit(1),
      supabase.from('audit_logs').select('id').limit(1),
      supabase.from('weekly_activities').select('id').limit(1),
      supabase.from('weekly_submissions').select('id').limit(1),
      supabase.from('timesheets').select('id').limit(1),
    ]);

    const isConnected = actRes.status === 'fulfilled' && !actRes.value.error;

    return {
      isConfigured: true,
      isConnected,
      url,
      tables: {
        activities: actRes.status === 'fulfilled' && !actRes.value.error,
        audit_logs: logRes.status === 'fulfilled' && !logRes.value.error,
        weekly_activities: weeklyRes.status === 'fulfilled' && !weeklyRes.value.error,
        weekly_submissions: subRes.status === 'fulfilled' && !subRes.value.error,
        timesheets: tsRes.status === 'fulfilled' && !tsRes.value.error,
      }
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      isConfigured: true,
      isConnected: false,
      url,
      tables: {
        activities: false,
        audit_logs: false,
        weekly_activities: false,
        weekly_submissions: false,
        timesheets: false,
      },
      errorMessage: msg
    };
  }
}

// ====================================================================
// PLANNING HEBDOMADAIRE PERSISTENCE
// ====================================================================

export async function syncWeeklyActivitiesToCloud(acts: WeeklyActivity[]): Promise<void> {
  if (!isSupabaseConfigured || acts.length === 0) return;
  try {
    // Try primary table first (weekly_activities or sani_weekly_activities)
    const rows = acts.map(a => ({
      id: a.id,
      expert_id: a.expert_id,
      expert_name: a.expert_id,
      expert_role: 'Expert',
      week_number: a.week_number,
      week_label: a.week_label,
      day_of_week: a.day_of_week || null,
      milestone: a.milestone,
      work_plan_ref: a.work_plan_code || null,
      title: a.title,
      location: a.location,
      expected_output: a.expected_output,
      status: a.status,
      progress_pct: a.progress_pct,
      notes: a.execution_notes || null,
      observations: a.execution_notes || null,
      updated_at: new Date().toISOString()
    }));

    const { error } = await supabase.from('weekly_activities').upsert(rows);
    if (error) {
      // Try fallback to sani_weekly_activities
      await supabase.from('sani_weekly_activities').upsert(rows);
    }
  } catch {
    // Non-blocking for offline / local-first resilience
  }
}

export async function syncWeeklySubmissionToCloud(sub: WeeklySubmission): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const row = {
      id: sub.id,
      expert_id: sub.expert_id,
      week_number: sub.week_number,
      is_submitted: sub.is_submitted,
      submission_date: sub.submission_date || null,
      comments: sub.comments || null,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from('weekly_submissions').upsert(row);
    if (error) {
      await supabase.from('sani_weekly_submissions').upsert(row);
    }
  } catch {
    // Non-blocking
  }
}

// ====================================================================
// TIMESHEETS PERSISTENCE
// ====================================================================

export async function syncTimesheetToCloud(ts: MonthlyTimesheet): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const row = {
      id: ts.id,
      expert_id: ts.expert_id,
      month: ts.period_month,
      year: ts.period_year,
      month_name: ts.month_name,
      status: ts.status,
      submission_date: ts.submission_date || null,
      verified_by: ts.verified_by || null,
      verification_date: ts.verification_date || null,
      validated_by: ts.validated_by || null,
      validation_date: ts.validation_date || null,
      rejection_reason: ts.rejection_reason || null,
      total_days_worked: ts.total_days_worked,
      comments: ts.comments || null,
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from('timesheets').upsert(row);
    if (error) {
      await supabase.from('sani_timesheets').upsert(row);
    }
  } catch {
    // Non-blocking
  }
}

// ====================================================================
// AUDIT LOG PERSISTENCE
// ====================================================================

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function syncAuditLogToCloud(log: AuditLogItem, userId?: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const mappedUuid = userId ? (USER_UUID_MAP[userId] || (UUID_REGEX.test(userId) ? userId : null)) : null;
    await supabase.from('audit_logs').insert({
      user_id: mappedUuid,
      user_name: log.user_name,
      user_role: log.user_role,
      action: log.action,
      module: log.module,
      entity_type: log.module,
      entity_id: log.entity_ref,
      entity_name: log.entity_ref,
      details: log.details || `${log.action} sur ${log.module} (${log.entity_ref})`,
      created_at: new Date().toISOString()
    });
  } catch {
    // Non-blocking
  }
}

export async function fetchAuditLogsFromCloud(limit = 200): Promise<AuditLogItem[]> {
  if (!isSupabaseConfigured) return [];
  try {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !data) return [];
    return data.map((r: any) => ({
      id: r.id,
      user_name: r.user_name || 'Utilisateur',
      user_role: r.user_role || 'Agent',
      action: r.action || 'OPERATION',
      module: r.module || r.entity_type || 'SYSTEME',
      entity_ref: r.entity_name || r.entity_id || '',
      timestamp: r.created_at ? r.created_at.replace('T', ' ').substring(0, 19) : '',
      details: r.details || undefined,
    }));
  } catch {
    return [];
  }
}

// ====================================================================
// USER CREDENTIALS & PERMISSIONS PERSISTENCE (PROFILES)
// ====================================================================

export const USER_UUID_MAP: Record<string, string> = {
  'usr-dir': '11111111-0000-0000-0000-000000000001',
  'usr-cs': '11111111-0000-0000-0000-000000000002',
  'usr-sis-1': '11111111-0000-0000-0000-000000000003',
  'usr-sis-2': '11111111-0000-0000-0000-000000000004',
  'usr-se': '11111111-0000-0000-0000-000000000005',
  'usr-rsco-1': '11111111-0000-0000-0000-000000000006',
  'usr-rsco-2': '11111111-0000-0000-0000-000000000007',
  'usr-rsco-3': '11111111-0000-0000-0000-000000000008',
  'usr-fin': '11111111-0000-0000-0000-000000000009',
  'usr-admin-1': '11111111-0000-0000-0000-000000000010',
  'usr-driver-1': '11111111-0000-0000-0000-000000000011',
  'usr-ca-1': '11111111-0000-0000-0000-000000000012',
  'usr-psi-abms': '11111111-0000-0000-0000-000000000088',
  'usr-superadmin': '11111111-0000-0000-0000-000000000099',
};

export async function syncUserCredentialsToCloud(u: UserProfile): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  try {
    const uuid = USER_UUID_MAP[u.id] || `11111111-0000-0000-0000-${u.id.replace(/\D/g, '').padStart(12, '0')}`;
    const row = {
      id: uuid,
      email: u.email,
      full_name: u.full_name,
      department: u.assigned_departments?.[0] || 'SaniNova AFGHS',
      role: u.role,
      role_label: u.title,
      title: u.title,
      post: JSON.stringify({
        user_id: u.id,
        username: u.username,
        password: u.password,
        is_first_login: u.is_first_login === false ? false : Boolean(u.is_first_login),
        role: u.role,
        allowed_modules: u.allowed_modules,
        updated_at: new Date().toISOString()
      }),
      updated_at: new Date().toISOString()
    };
    const { error } = await supabase.from('profiles').upsert(row);
    return !error;
  } catch {
    return false;
  }
}

export async function fetchUsersFromCloud(): Promise<Partial<UserProfile>[]> {
  if (!isSupabaseConfigured) return [];
  try {
    // Ne sélectionne que les vrais profils utilisateurs (exclut les 12 slots volumineux du Cloud Store)
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role, post')
      .neq('role', 'system');
    if (error || !data) return [];
    
    const results: Partial<UserProfile>[] = [];
    for (const p of data) {
      if (p.id && (p.id.startsWith('11111111-9999') || p.role === 'system')) {
        continue; // Skip shared data store rows
      }
      if (p.post && typeof p.post === 'string') {
        try {
          const parsed = JSON.parse(p.post);
          if (parsed && parsed.user_id) {
            results.push({
              id: parsed.user_id,
              username: parsed.username,
              password: parsed.password,
              is_first_login: parsed.is_first_login !== undefined ? Boolean(parsed.is_first_login) : false,
              role: parsed.role,
              allowed_modules: parsed.allowed_modules,
            });
          }
        } catch { /* ignore non-json post */ }
      }
    }
    return results;
  } catch {
    return [];
  }
}

// ====================================================================
// REAL-TIME UNIFIED CLOUD STORE (SHARED ACROSS ALL DEVICES & USERS)
// ====================================================================

export const CLOUD_MODULE_KEYS = {
  MEETINGS: '11111111-9999-0000-0000-000000000001',
  TIMESHEETS: '11111111-9999-0000-0000-000000000002',
  B13: '11111111-9999-0000-0000-000000000003',
  B09: '11111111-9999-0000-0000-000000000004',
  BUDGET: '11111111-9999-0000-0000-000000000005',
  MISSIONS: '11111111-9999-0000-0000-000000000006',
  FORMATIONS: '11111111-9999-0000-0000-000000000007',
  WORK_PLAN: '11111111-9999-0000-0000-000000000008',
  PLANNING_HEBDO: '11111111-9999-0000-0000-000000000099',
  DELIVERABLES: '11111111-9999-0000-0000-000000000010',
  DOCUMENTS: '11111111-9999-0000-0000-000000000011',
  AUDIT_LOGS: '11111111-9999-0000-0000-000000000012',
  GALERIE: '11111111-9999-0000-0000-000000000013',
  // Registre partagé des suppressions définitives (tombstones) commun à tous les postes
  TOMBSTONES: '11111111-9999-0000-0000-000000000014',
  MONTHLY_REPORTS: '11111111-9999-0000-0000-000000000015',
  CHAT: '11111111-9999-0000-0000-000000000016',
  PERIODIC_REPORTS: '11111111-9999-0000-0000-000000000017',
} as const;

// Modules volumineux (missions avec pièces jointes base64 ~4.6 Mo) synchronisés en tâche de fond séparée
export const HEAVY_MODULE_KEYS = new Set<string>([
  CLOUD_MODULE_KEYS.MISSIONS,
]);

// Modules légers synchronisés en < 1 seconde à chaque ouverture, focus, heartbeat et événement temps réel
export const FAST_MODULE_KEYS: string[] = Object.values(CLOUD_MODULE_KEYS).filter(
  (k) => !HEAVY_MODULE_KEYS.has(k)
);

// Identifiant unique de l'onglet courant pour ignorer ses propres échos Realtime sans bloquer les autres postes
export const SYNC_CLIENT_ID: string =
  typeof window !== 'undefined'
    ? (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`)
    : 'server';

// File de sérialisation des écritures par module : empêche les courses lors d'ajouts/suppressions rapides
const moduleWriteQueues = new Map<string, Promise<unknown>>();
function enqueueModuleWrite<R>(key: string, task: () => Promise<R>): Promise<R> {
  const prev = moduleWriteQueues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(task);
  moduleWriteQueues.set(key, next);
  next.finally(() => {
    if (moduleWriteQueues.get(key) === next) moduleWriteQueues.delete(key);
  });
  return next;
}

// Séances de démonstration supprimées définitivement par la Direction (26/11/2026)
export const MOCK_MEETING_IDS = new Set([
  'meet-2026-gtt-01',
  'meet-2026-gtt-02',
  'meet-2026-coord-01',
  'meet-2026-atelier-01',
]);

export function filterOutMockMeetings(meetings: any[]): any[] {
  if (!Array.isArray(meetings)) return [];
  return meetings.filter(m => m && m.id && !MOCK_MEETING_IDS.has(m.id));
}

function itemTimestamp(item: any): number {
  const raw = item?.updated_at || item?.created_at || '';
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? t : 0;
}

/** Lit le registre partagé des suppressions pour un module (ex: 'meetings'). */
export async function fetchCloudTombstones(moduleName: string): Promise<Set<string>> {
  if (!isSupabaseConfigured) return new Set();
  try {
    const { data } = await supabase.from('profiles').select('post').eq('id', CLOUD_MODULE_KEYS.TOMBSTONES);
    const row = data && data[0];
    if (row && row.post) {
      const parsed = JSON.parse(row.post);
      if (parsed && Array.isArray(parsed[moduleName])) return new Set(parsed[moduleName]);
    }
  } catch { /* non-blocking */ }
  return new Set();
}

/** Ajoute des identifiants supprimés au registre partagé : la suppression s'applique alors sur TOUS les postes. */
export async function addCloudTombstones(moduleName: string, ids: string[]): Promise<boolean> {
  if (!isSupabaseConfigured || ids.length === 0) return false;
  return enqueueModuleWrite(CLOUD_MODULE_KEYS.TOMBSTONES, async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { data, error: selectErr } = await supabase.from('profiles').select('post').eq('id', CLOUD_MODULE_KEYS.TOMBSTONES);
        if (selectErr) throw selectErr;
        let registry: Record<string, string[]> = {};
        if (data && data[0] && data[0].post) {
          try { registry = JSON.parse(data[0].post) || {}; } catch { registry = {}; }
        }
        const current = new Set(Array.isArray(registry[moduleName]) ? registry[moduleName] : []);
        ids.forEach(id => current.add(id));
        registry[moduleName] = Array.from(current);
        const { error } = await supabase.from('profiles').upsert({
          id: CLOUD_MODULE_KEYS.TOMBSTONES,
          email: 'store.tombstones@saninovagc.com',
          full_name: 'Cloud Store [tombstones]',
          department: 'SaniNova Cloud',
          role: 'system',
          role_label: 'Registre des suppressions',
          title: 'tombstones',
          post: JSON.stringify(registry),
          updated_at: new Date().toISOString(),
        });
        if (!error) {
          broadcastModuleUpdate(CLOUD_MODULE_KEYS.TOMBSTONES, 'tombstones');
          return true;
        }
      } catch { /* retry */ }
      await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
    }
    return false;
  });
}

export const FICTITIOUS_ACTIVITY_IDS = new Set([
  'act-hope-w07-01', 'act-hope-w07-02', 'act-hope-w06-01',
  'act-edith-w07-01', 'act-edith-w07-02', 'act-edith-w07-03', 'act-edith-w06-01',
  'act-mylene-w07-01', 'act-mylene-w07-02', 'act-mylene-w06-01',
  'act-tosse-w07-02',
  'act-amegan-w07-01', 'act-amegan-w07-02', 'act-amegan-w06-01',
  'act-djeriwo-w07-01', 'act-djeriwo-w07-02', 'act-djeriwo-w06-01',
  'act-soumari-w07-01', 'act-soumari-w07-02', 'act-soumari-w06-01',
  'act-arafath-w07-01', 'act-arafath-w07-02',
  'act-koussahoue-w07-01', 'act-koussahoue-w07-02', 'act-koussahoue-w06-01',
  'act-eddeh-w07-01', 'act-eddeh-w07-02', 'act-eddeh-w06-01',
  'act-bolaro-w07-01', 'act-bolaro-w06-01',
]);

export const FICTITIOUS_SUBMISSION_IDS = new Set([
  'sub-hope-w07', 'sub-hope-w06',
  'sub-edith-w07', 'sub-edith-w06',
  'sub-mylene-w07', 'sub-mylene-w06',
  'sub-amegan-w07', 'sub-amegan-w06',
  'sub-djeriwo-w07', 'sub-djeriwo-w06',
  'sub-soumari-w07', 'sub-soumari-w06',
  'sub-arafath-w07',
  'sub-koussahoue-w07', 'sub-koussahoue-w06',
  'sub-eddeh-w07', 'sub-eddeh-w06',
  'sub-bolaro-w07', 'sub-bolaro-w06',
]);

export const MOCK_MISSION_IDS = new Set([
  'mis-afghs-2026-001'
]);

export const MOCK_DELIVERABLE_IDS = new Set([
  'del-01', 'del-02', 'del-03', 'del-04', 'del-05', 'del-06', 'del-07'
]);

export function filterOutFictitiousActivities(acts: any[]): any[] {
  if (!Array.isArray(acts)) return [];
  return acts.filter(a => a && a.id && !FICTITIOUS_ACTIVITY_IDS.has(a.id));
}

export function filterOutFictitiousSubmissions(subs: any[]): any[] {
  if (!Array.isArray(subs)) return [];
  return subs.filter(s => s && s.id && !FICTITIOUS_SUBMISSION_IDS.has(s.id));
}

// ====================================================================
// REAL-TIME BROADCAST & WEBSOCKET ENGINE (ALL CONNECTED COMPUTERS)
// ====================================================================

let globalLiveChannel: ReturnType<typeof supabase.channel> | null = null;

export function getGlobalLiveChannel() {
  if (!isSupabaseConfigured || typeof window === 'undefined') return null;
  if (!globalLiveChannel) {
    try {
      globalLiveChannel = supabase.channel('saniplaner_live_sync', {
        config: {
          broadcast: { self: false },
          presence: { key: SYNC_CLIENT_ID },
        },
      });
      globalLiveChannel.subscribe((status, err) => {
        if (err) {
          console.warn('[SaniNova LiveSync] Canal temps réel indisponible, repli sur polling HTTPS :', err);
        }
      });
    } catch {
      return null;
    }
  }
  return globalLiveChannel;
}

export function disconnectGlobalLiveChannel() {
  if (!globalLiveChannel) return;
  try {
    supabase.removeChannel(globalLiveChannel);
  } catch {
    // ignore cleanup error
  }
  globalLiveChannel = null;
}

export function broadcastModuleUpdate(key: string, moduleName: string) {
  if (typeof window === 'undefined') return;
  try {
    const ch = getGlobalLiveChannel();
    if (ch) {
      ch.send({
        type: 'broadcast',
        event: 'MODULE_UPDATED',
        payload: { key, moduleName, timestamp: Date.now(), senderId: SYNC_CLIENT_ID },
      }).catch(() => { /* silent safe fallback */ });
    }
  } catch {}
}

export function broadcastChatMessage(chatMessage: any) {
  if (typeof window === 'undefined') return;
  try {
    const ch = getGlobalLiveChannel();
    if (ch) {
      ch.send({
        type: 'broadcast',
        event: 'CHAT_MESSAGE',
        payload: { message: chatMessage, timestamp: Date.now(), senderClientId: SYNC_CLIENT_ID },
      }).catch(() => { /* silent safe fallback */ });
    }
  } catch {}
}

export function broadcastAuditLog(log: AuditLogItem) {
  if (typeof window === 'undefined') return;
  try {
    const ch = getGlobalLiveChannel();
    if (ch) {
      ch.send({
        type: 'broadcast',
        event: 'AUDIT_LOG_ENTRY',
        payload: { log, timestamp: Date.now(), senderClientId: SYNC_CLIENT_ID },
      }).catch(() => { /* silent safe fallback */ });
    }
  } catch {}
}

export async function checkModulesLastUpdated(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured) return {};
  try {
    const keys = Object.values(CLOUD_MODULE_KEYS);
    const { data } = await supabase.from('profiles').select('id, updated_at').in('id', keys);
    const res: Record<string, string> = {};
    if (data && Array.isArray(data)) {
      data.forEach((r: any) => {
        if (r.id && r.updated_at) res[r.id] = r.updated_at;
      });
    }
    return res;
  } catch {
    return {};
  }
}

export function filterOutMockMissions(missions: any[]): any[] {
  if (!Array.isArray(missions)) return [];
  return missions.filter(m => m && m.id && !MOCK_MISSION_IDS.has(m.id));
}

/**
 * Déduplique les pièces jointes Base64 (TDR et Ordres de Mission) répétées jusqu'à 3 fois
 * dans un même objet FieldMission (tdr_file, person_orders, teams[].person_orders, iov_items).
 * Réduit typiquement la taille du store Missions de ~60% sans aucune perte de fichier.
 */
export function deduplicateMissionPayloads(missions: any[]): any[] {
  if (!Array.isArray(missions)) return [];
  return missions.map(m => {
    if (!m || typeof m !== 'object') return m;
    const teams: any[] = Array.isArray(m.teams) ? m.teams : [];
    const teamOrderIdsWithData = new Set<string>();
    const teamOrderNamesWithData = new Set<string>();

    teams.forEach(t => {
      (t?.person_orders || []).forEach((po: any) => {
        if (po?.data_url) {
          if (po.id) teamOrderIdsWithData.add(po.id);
          if (po.file_name) teamOrderNamesWithData.add(po.file_name);
        }
      });
    });

    // Conserver data_url dans teams[].person_orders ; alléger la copie redondante au niveau mission.person_orders
    const cleanTopOrders = Array.isArray(m.person_orders)
      ? m.person_orders.map((po: any) => {
          if (po?.data_url && ((po.id && teamOrderIdsWithData.has(po.id)) || (po.file_name && teamOrderNamesWithData.has(po.file_name)))) {
            const { data_url: _drop, ...rest } = po;
            return rest;
          }
          return po;
        })
      : m.person_orders;

    const allOrderIdsWithData = new Set<string>(teamOrderIdsWithData);
    const allOrderNamesWithData = new Set<string>(teamOrderNamesWithData);
    (cleanTopOrders || []).forEach((po: any) => {
      if (po?.data_url) {
        if (po.id) allOrderIdsWithData.add(po.id);
        if (po.file_name) allOrderNamesWithData.add(po.file_name);
      }
    });

    const hasCanonicalTdr = Boolean(m.tdr_file?.data_url);

    // Alléger uniquement les copies redondantes iov-tdr* et iov-om-* dans iov_items
    // (les rapports d'équipe iov-doc-* et photos iov-pho-* sont TOUJOURS préservés intacts)
    const cleanIovItems = Array.isArray(m.iov_items)
      ? m.iov_items.map((iov: any) => {
          if (!iov || !iov.data_url) return iov;
          const idStr = String(iov.id || '');
          if ((idStr === 'iov-tdr' || idStr.startsWith('iov-tdr-')) && hasCanonicalTdr) {
            const { data_url: _drop, ...rest } = iov;
            return rest;
          }
          if (idStr.startsWith('iov-om-')) {
            const omId = idStr.slice('iov-om-'.length);
            if (allOrderIdsWithData.has(omId) || (iov.file_name && allOrderNamesWithData.has(iov.file_name))) {
              const { data_url: _drop, ...rest } = iov;
              return rest;
            }
          }
          return iov;
        })
      : m.iov_items;

    return {
      ...m,
      person_orders: cleanTopOrders,
      iov_items: cleanIovItems,
    };
  });
}

/**
 * Réhydrate en mémoire les data_url dédupliqués sur person_orders et iov_items (TDR/OM)
 * afin que tous les boutons de consultation/téléchargement fonctionnent de façon transparente.
 */
export function hydrateMissionPayloads(missions: any[]): any[] {
  if (!Array.isArray(missions)) return [];
  return missions.map(m => {
    if (!m || typeof m !== 'object') return m;
    const orderDataById = new Map<string, string>();
    const orderDataByName = new Map<string, string>();

    const collectOrder = (po: any) => {
      if (po?.data_url) {
        if (po.id) orderDataById.set(po.id, po.data_url);
        if (po.file_name) orderDataByName.set(po.file_name, po.data_url);
      }
    };
    (m.teams || []).forEach((t: any) => (t?.person_orders || []).forEach(collectOrder));
    (m.person_orders || []).forEach(collectOrder);

    const hydratedTopOrders = Array.isArray(m.person_orders)
      ? m.person_orders.map((po: any) => {
          if (!po || po.data_url) return po;
          const found = (po.id && orderDataById.get(po.id)) || (po.file_name && orderDataByName.get(po.file_name));
          return found ? { ...po, data_url: found } : po;
        })
      : m.person_orders;

    const tdrDataUrl: string | undefined = m.tdr_file?.data_url;
    const hydratedIovItems = Array.isArray(m.iov_items)
      ? m.iov_items.map((iov: any) => {
          if (!iov || iov.data_url) return iov;
          const idStr = String(iov.id || '');
          if ((idStr === 'iov-tdr' || idStr.startsWith('iov-tdr-')) && tdrDataUrl) {
            return { ...iov, data_url: tdrDataUrl };
          }
          if (idStr.startsWith('iov-om-')) {
            const omId = idStr.slice('iov-om-'.length);
            const found = orderDataById.get(omId) || (iov.file_name && orderDataByName.get(iov.file_name));
            if (found) return { ...iov, data_url: found };
          }
          return iov;
        })
      : m.iov_items;

    return {
      ...m,
      person_orders: hydratedTopOrders,
      iov_items: hydratedIovItems,
    };
  });
}

/**
 * Fusionne intelligemment une mission existante dans le cloud et une mise à jour entrante
 * sans jamais écraser les rapports d'équipe ni les pièces jointes soumis par d'autres équipes.
 */
export function mergeMissionRecords(existing: any, incoming: any): any {
  if (!existing) return incoming;
  if (!incoming) return existing;

  const exTeams: any[] = Array.isArray(existing.teams) ? existing.teams : [];
  const inTeams: any[] = Array.isArray(incoming.teams) ? incoming.teams : [];

  // Index de secours des data_url non vides depuis `existing` pour ne jamais écraser
  // un fichier/photo réel par une chaîne vide issue d'un cache localStorage allégé
  const exIovDataById = new Map<string, string>();
  (existing.iov_items || []).forEach((item: any) => {
    if (item?.id && item?.data_url) exIovDataById.set(item.id, item.data_url);
  });
  const exOrderDataById = new Map<string, string>();
  const exOrderDataByName = new Map<string, string>();
  const indexOrder = (po: any) => {
    if (po?.data_url) {
      if (po.id) exOrderDataById.set(po.id, po.data_url);
      if (po.file_name) exOrderDataByName.set(po.file_name, po.data_url);
    }
  };
  (existing.person_orders || []).forEach(indexOrder);
  exTeams.forEach(t => (t?.person_orders || []).forEach(indexOrder));

  const restoreOrderData = (orders: any) =>
    Array.isArray(orders)
      ? orders.map((po: any) => {
          if (!po || po.data_url) return po;
          const fallback = (po.id && exOrderDataById.get(po.id)) || (po.file_name && exOrderDataByName.get(po.file_name));
          return fallback ? { ...po, data_url: fallback } : po;
        })
      : orders;

  const restoredTdrFile =
    incoming.tdr_file && !incoming.tdr_file.data_url && existing.tdr_file?.data_url
      ? { ...incoming.tdr_file, data_url: existing.tdr_file.data_url }
      : incoming.tdr_file || existing.tdr_file;

  const restoreIovList = (items: any[]) =>
    items.map((item: any) => {
      if (!item || item.data_url) return item;
      const fallback = item.id ? exIovDataById.get(item.id) : undefined;
      return fallback ? { ...item, data_url: fallback } : item;
    });

  if (inTeams.length === 0 && exTeams.length === 0) {
    return {
      ...incoming,
      tdr_file: restoredTdrFile,
      person_orders: restoreOrderData(incoming.person_orders),
      iov_items: Array.isArray(incoming.iov_items) ? restoreIovList(incoming.iov_items) : incoming.iov_items,
    };
  }

  const reportTime = (rep: any): number => {
    if (!rep) return 0;
    const raw = rep.updated_at || rep.report_date;
    if (!raw) return 1;
    const t = Date.parse(raw);
    return isNaN(t) ? 1 : t;
  };

  const hasContent = (rep: any): boolean =>
    Boolean(rep && ((rep.report_status && rep.report_status !== 'NON_REMPLI') || (rep.mission_report_summary || '').trim().length > 0));

  const preservedExistingTeamIds = new Set<string>();
  const exTeamById = new Map<string, any>();
  exTeams.forEach(t => { if (t?.id) exTeamById.set(t.id, t); });

  const mergedTeams = (inTeams.length > 0 ? inTeams : exTeams).map(inT => {
    const exT = exTeamById.get(inT.id);
    const mergedPersonOrders = restoreOrderData(inT.person_orders);
    if (!exT) return { ...inT, person_orders: mergedPersonOrders };

    const exRep = exT.report;
    const inRep = inT.report;
    const exHas = hasContent(exRep);
    const inHas = hasContent(inRep);

    let chosenReport = inRep;
    if (exHas && !inHas) {
      // L'équipe a déjà un rapport dans le cloud que le poste entrant n'avait pas encore chargé
      chosenReport = exRep;
      preservedExistingTeamIds.add(inT.id);
    } else if (exHas && inHas) {
      if (reportTime(exRep) > reportTime(inRep)) {
        chosenReport = exRep;
        preservedExistingTeamIds.add(inT.id);
      }
    }

    return {
      ...inT,
      person_orders: mergedPersonOrders,
      report: chosenReport,
    };
  });

  // Fusion des iov_items : préserver les documents/photos des équipes dont le rapport a été conservé
  // et restaurer tout data_url non vide s'il avait été allégé côté localStorage
  const mergedIovMap = new Map<string, any>();
  (incoming.iov_items || []).forEach((item: any) => {
    if (!item?.id) return;
    if (!item.data_url && exIovDataById.has(item.id)) {
      mergedIovMap.set(item.id, { ...item, data_url: exIovDataById.get(item.id) });
    } else {
      mergedIovMap.set(item.id, item);
    }
  });
  (existing.iov_items || []).forEach((item: any) => {
    if (!item?.id || mergedIovMap.has(item.id)) return;
    if (item.team_id && preservedExistingTeamIds.has(item.team_id)) {
      mergedIovMap.set(item.id, item);
    }
  });
  const mergedIovs = Array.from(mergedIovMap.values());

  // Recalcul cohérent du statut global des rapports d'équipes
  const statuses = mergedTeams.map(t => t?.report?.report_status || 'NON_REMPLI');
  const doneCount = statuses.filter(s => s === 'SOUMIS' || s === 'VALIDE').length;
  const draftCount = statuses.filter(s => s === 'BROUILLON').length;
  const overallReportStatus =
    mergedTeams.length > 0 && statuses.every(s => s === 'VALIDE')
      ? 'VALIDE'
      : mergedTeams.length > 0 && doneCount === mergedTeams.length
      ? 'SOUMIS'
      : doneCount > 0 || draftCount > 0
      ? 'BROUILLON'
      : (incoming.report_status || existing.report_status || 'NON_REMPLI');

  const photosCount = mergedIovs.filter((i: any) => i?.type === 'PHOTO').length;

  return {
    ...incoming,
    tdr_file: restoredTdrFile,
    person_orders: restoreOrderData(incoming.person_orders),
    teams: mergedTeams,
    iov_items: mergedIovs,
    photos_count: photosCount,
    report_status: overallReportStatus,
    status:
      overallReportStatus === 'VALIDE'
        ? 'CLOTUREE'
        : overallReportStatus === 'SOUMIS'
        ? 'REALISEE'
        : incoming.status,
  };
}

export function filterOutMockDeliverables(deliverables: any[]): any[] {
  if (!Array.isArray(deliverables)) return [];
  return deliverables.filter(d => d && d.id && !MOCK_DELIVERABLE_IDS.has(d.id));
}

export async function saveModuleToCloud<T>(
  key: string, 
  moduleName: string, 
  data: T,
  options?: { deletedId?: string; isDeleteAction?: boolean }
): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  return enqueueModuleWrite(key, async () => {
    try {
      let finalData = data;
      const deletedId = options?.deletedId;
      const backupId = key.replace('9999', '8888');
      const needsTombstones =
        key === CLOUD_MODULE_KEYS.MEETINGS ||
        key === CLOUD_MODULE_KEYS.BUDGET ||
        key === CLOUD_MODULE_KEYS.MONTHLY_REPORTS ||
        key === CLOUD_MODULE_KEYS.DOCUMENTS ||
        key === CLOUD_MODULE_KEYS.PERIODIC_REPORTS;
      const idsToRead = needsTombstones ? [key, CLOUD_MODULE_KEYS.TOMBSTONES] : [key];

      // 1. Lire uniquement le slot live (et tombstones si nécessaire) — n'interroge le slot backup 8888 qu'en secours
      let readRows: any[] | null = null;
      let selectError: any = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await supabase.from('profiles').select('id, post').in('id', idsToRead);
        if (!res.error) {
          readRows = res.data || [];
          selectError = null;
          break;
        }
        selectError = res.error;
        if (attempt === 0) await new Promise(r => setTimeout(r, 500));
      }

      if (selectError && !options?.isDeleteAction) {
        console.error('[SupabaseSync] Select error before save:', moduleName, selectError);
        return false;
      }

      const existingRow = readRows?.find((r: any) => r.id === key) || null;
      const tombstonesRow = needsTombstones
        ? readRows?.find((r: any) => r.id === CLOUD_MODULE_KEYS.TOMBSTONES) || null
        : null;

      // PROTECTION UNIVERSELLE : Ne JAMAIS écraser un tableau existant par un tableau vide (sauf si action de vidage explicite)
      if (Array.isArray(data) && data.length === 0 && !options?.isDeleteAction) {
        let existingHasData = false;
        if (existingRow && existingRow.post) {
          try {
            const existingList = JSON.parse(existingRow.post);
            if (Array.isArray(existingList) && existingList.length > 0) existingHasData = true;
          } catch { /* non-blocking */ }
        }
        if (!existingHasData) {
          try {
            const { data: backupRows } = await supabase
              .from('profiles')
              .select('id, post')
              .eq('id', backupId);
            const backupRow = backupRows?.[0] || null;
            if (backupRow && backupRow.post) {
              const backupList = JSON.parse(backupRow.post);
              if (Array.isArray(backupList) && backupList.length > 0) existingHasData = true;
            }
          } catch { /* non-blocking */ }
        }
        if (existingHasData) {
          // Rejeter l'écrasement à vide accidentel et conserver les données existantes
          console.warn(`[SupabaseSync] Protection anti-écrasement activée pour ${moduleName}: écrasement par tableau vide bloqué.`);
          return true;
        }
      }

      // 2. Protection anti-écrasement et fusion automatique pour PLANNING_HEBDO
      if (key === CLOUD_MODULE_KEYS.PLANNING_HEBDO && typeof data === 'object' && data !== null) {
        const planData = data as any;
        if (existingRow && existingRow.post) {
          try {
            const existingPlan = JSON.parse(existingRow.post);
            let rawExistingActs: any[] = Array.isArray(existingPlan.activities) ? existingPlan.activities : [];
            let existingActs = filterOutFictitiousActivities(rawExistingActs);
            let rawExistingSubs: any[] = Array.isArray(existingPlan.submissions) ? existingPlan.submissions : [];
            let existingSubs = filterOutFictitiousSubmissions(rawExistingSubs);

            if (deletedId) {
              existingActs = existingActs.filter(a => a.id !== deletedId);
              existingSubs = existingSubs.filter(s => s.id !== deletedId);
            }

            // Fusion des activités par identifiant
            let incomingActs: any[] = filterOutFictitiousActivities(Array.isArray(planData.activities) ? planData.activities : []);
            if (deletedId) {
              incomingActs = incomingActs.filter(a => a.id !== deletedId);
            }
            const actMap = new Map<string, any>();
            existingActs.forEach(a => { if (a && a.id && !FICTITIOUS_ACTIVITY_IDS.has(a.id)) actMap.set(a.id, a); });
            incomingActs.forEach(a => { if (a && a.id && !FICTITIOUS_ACTIVITY_IDS.has(a.id)) actMap.set(a.id, a); });

            const mergedActs = Array.from(actMap.values());

            // Fusion des soumissions par identifiant
            let incomingSubs: any[] = filterOutFictitiousSubmissions(Array.isArray(planData.submissions) ? planData.submissions : []);
            if (deletedId) {
              incomingSubs = incomingSubs.filter(s => s.id !== deletedId);
            }
            const subMap = new Map<string, any>();
            existingSubs.forEach(s => { if (s && s.id && !FICTITIOUS_SUBMISSION_IDS.has(s.id)) subMap.set(s.id, s); });
            incomingSubs.forEach(s => { if (s && s.id && !FICTITIOUS_SUBMISSION_IDS.has(s.id)) subMap.set(s.id, s); });
            const mergedSubs = Array.from(subMap.values());

            finalData = {
              activities: mergedActs,
              submissions: mergedSubs,
            } as T;
          } catch { /* use raw data */ }
        }
      }

      // 3. Protection anti-écrasement et préservation des saisies réelles pour B09
      if (key === CLOUD_MODULE_KEYS.B09 && typeof data === 'object' && data !== null) {
        const b09Payload = { ...(data as any) };
        if (existingRow && existingRow.post) {
          try {
            const existingB09 = JSON.parse(existingRow.post);
            const existingMetrics: any[] = Array.isArray(existingB09.metrics) ? existingB09.metrics : [];
            const incomingMetrics: any[] = Array.isArray(b09Payload.metrics) ? b09Payload.metrics : [];

            const existingHasData = existingMetrics.some(m => (m.submitted_on_time || 0) > 0);
            const incomingHasData = incomingMetrics.some(m => (m.submitted_on_time || 0) > 0);

            if (existingHasData && !incomingHasData) {
              b09Payload.metrics = existingMetrics;
            } else if (existingHasData && incomingHasData) {
              b09Payload.metrics = incomingMetrics.map(inc => {
                const exist = existingMetrics.find(e => e.id === inc.id || (e.period_month === inc.period_month && e.period_year === inc.period_year && e.zone_name === inc.zone_name));
                if (exist && (exist.submitted_on_time || 0) > 0 && (inc.submitted_on_time || 0) === 0 && (!inc.update_history || inc.update_history.length === 0)) {
                  return exist;
                }
                return inc;
              });
            }

            if ((!b09Payload.reminders || b09Payload.reminders.length === 0) && Array.isArray(existingB09.reminders) && existingB09.reminders.length > 0) {
              b09Payload.reminders = existingB09.reminders;
            }
            if ((!b09Payload.dossiers || b09Payload.dossiers.length === 0) && Array.isArray(existingB09.dossiers) && existingB09.dossiers.length > 0) {
              b09Payload.dossiers = existingB09.dossiers;
            }
            finalData = b09Payload as T;
          } catch { /* use raw data */ }
        }
      }

      // 4. Fusion intelligente par ID pour les listes (MEETINGS, TIMESHEETS, MISSIONS, FORMATIONS, BUDGET, WORK_PLAN)
      if (Array.isArray(data) && key !== CLOUD_MODULE_KEYS.PLANNING_HEBDO && existingRow && existingRow.post) {
        try {
          const existingList = JSON.parse(existingRow.post);
          if (Array.isArray(existingList) && existingList.length > 0) {
            let cleanIncoming = data as any[];
            if (key === CLOUD_MODULE_KEYS.MISSIONS) cleanIncoming = filterOutMockMissions(cleanIncoming);
            if (key === CLOUD_MODULE_KEYS.DELIVERABLES) cleanIncoming = filterOutMockDeliverables(cleanIncoming);

            const itemMap = new Map<string, any>();
            existingList.forEach(item => {
              if (item && item.id && item.id !== deletedId) itemMap.set(item.id, item);
            });
            const useNewestWins =
              key === CLOUD_MODULE_KEYS.MEETINGS ||
              key === CLOUD_MODULE_KEYS.BUDGET ||
              key === CLOUD_MODULE_KEYS.MONTHLY_REPORTS;
            cleanIncoming.forEach(item => {
              if (item && item.id && item.id !== deletedId) {
                if (useNewestWins) {
                  // Séances & Budget : la version la plus récente (updated_at) gagne — un poste en retard ne peut plus écraser une saisie récente
                  const current = itemMap.get(item.id);
                  if (!current || itemTimestamp(item) >= itemTimestamp(current)) itemMap.set(item.id, item);
                } else if (key === CLOUD_MODULE_KEYS.MISSIONS) {
                  // Missions multi-équipes : fusionner par équipe afin qu'une équipe n'écrase jamais le rapport d'une autre
                  const current = itemMap.get(item.id);
                  itemMap.set(item.id, current ? mergeMissionRecords(current, item) : item);
                } else {
                  // L'élément entrant le plus récent prend le dessus
                  itemMap.set(item.id, item);
                }
              }
            });
            finalData = Array.from(itemMap.values()) as T;
          }
        } catch { /* use payload */ }
      }

      // Helper local pour réutiliser les tombstones déjà chargés dans readRows sans refaire une requête réseau
      const getTombstoneSet = async (tombName: string): Promise<Set<string>> => {
        if (tombstonesRow && tombstonesRow.post) {
          try {
            const parsed = JSON.parse(tombstonesRow.post);
            if (parsed && Array.isArray(parsed[tombName])) {
              return new Set<string>(parsed[tombName]);
            }
            return new Set<string>();
          } catch { /* fallback */ }
        }
        return readRows ? new Set<string>() : fetchCloudTombstones(tombName);
      };

      // Séances : appliquer les suppressions partagées (tombstones) et exclure définitivement les séances de démonstration
      if (key === CLOUD_MODULE_KEYS.MEETINGS && Array.isArray(finalData)) {
        const tombstones = await getTombstoneSet('meetings');
        if (deletedId) tombstones.add(deletedId);
        finalData = filterOutMockMeetings(finalData as any[]).filter((m: any) => !tombstones.has(m.id)) as T;
      }

      // Budget / Comptabilité : appliquer les suppressions partagées (tombstones)
      if (key === CLOUD_MODULE_KEYS.BUDGET && Array.isArray(finalData)) {
        const tombstones = await getTombstoneSet('budget');
        if (deletedId) tombstones.add(deletedId);
        finalData = (finalData as any[]).filter((e: any) => e && e.id && !tombstones.has(e.id)) as T;
      }

      // Rapports d'activité mensuels : appliquer les suppressions partagées (tombstones)
      if (key === CLOUD_MODULE_KEYS.MONTHLY_REPORTS && Array.isArray(finalData)) {
        const tombstones = await getTombstoneSet('monthly_reports');
        if (deletedId) tombstones.add(deletedId);
        finalData = (finalData as any[]).filter((r: any) => r && r.id && !tombstones.has(r.id)) as T;
      }

      // Documentation & GED : appliquer les suppressions partagées (tombstones)
      if (key === CLOUD_MODULE_KEYS.DOCUMENTS && Array.isArray(finalData)) {
        const tombstones = await getTombstoneSet('documents');
        if (deletedId) tombstones.add(deletedId);
        finalData = (finalData as any[]).filter((d: any) => d && d.id && !tombstones.has(d.id)) as T;
      }

      // Rapports périodiques : appliquer les suppressions partagées (tombstones)
      if (key === CLOUD_MODULE_KEYS.PERIODIC_REPORTS && Array.isArray(finalData)) {
        const tombstones = await getTombstoneSet('periodic_reports');
        if (deletedId) tombstones.add(deletedId);
        finalData = (finalData as any[]).filter((r: any) => r && r.id && !tombstones.has(r.id)) as T;
      }

      // Sauvegarde assainie et dédupliquée pour MISSIONS et DELIVERABLES (exclut les mocks tests)
      if (key === CLOUD_MODULE_KEYS.MISSIONS && Array.isArray(finalData)) {
        finalData = deduplicateMissionPayloads(filterOutMockMissions(finalData as any[])) as T;
      }
      if (key === CLOUD_MODULE_KEYS.DELIVERABLES && Array.isArray(finalData)) {
        finalData = filterOutMockDeliverables(finalData as any[]) as T;
      }

      const serialized = JSON.stringify(finalData);
      const nowIso = new Date().toISOString();
      const row = {
        id: key,
        email: `store.${moduleName.toLowerCase()}@saninovagc.com`,
        full_name: `Cloud Store [${moduleName}]`,
        department: 'SaniNova Cloud',
        role: 'system',
        role_label: 'Store Synchronisé',
        title: moduleName,
        post: serialized,
        updated_at: nowIso
      };

      // Réessais automatiques avec backoff en cas de micro-coupure réseau
      let upsertErr: any = null;
      const retryDelays = [500, 1200];
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await supabase.from('profiles').upsert(row);
        upsertErr = res.error;
        if (!upsertErr) break;
        if (attempt < retryDelays.length) {
          await new Promise(r => setTimeout(r, retryDelays[attempt]));
        }
      }

      if (upsertErr) {
        console.error('[SupabaseSync] Upsert error:', moduleName, upsertErr);
        return false;
      }

      // DUAL-WRITE : Synchroniser le slot miroir 8888 (y compris si suppression complète des séances ou du budget)
      const shouldSyncBackup =
        (finalData && (!Array.isArray(finalData) || finalData.length > 0)) ||
        ((key === CLOUD_MODULE_KEYS.MEETINGS ||
          key === CLOUD_MODULE_KEYS.BUDGET ||
          key === CLOUD_MODULE_KEYS.MONTHLY_REPORTS ||
          key === CLOUD_MODULE_KEYS.DOCUMENTS ||
          key === CLOUD_MODULE_KEYS.PERIODIC_REPORTS) &&
          options?.isDeleteAction);
      if (shouldSyncBackup) {
        try {
          await supabase.from('profiles').upsert({
            id: backupId,
            email: `backup.${moduleName.toLowerCase()}@saninovagc.com`,
            full_name: `Cloud Backup [${moduleName}]`,
            department: 'SaniNova Cloud',
            role: 'system',
            role_label: 'Sauvegarde Permanente',
            title: moduleName,
            post: serialized,
            updated_at: nowIso
          });
        } catch { /* non-blocking */ }
      }

      // 5. NOTIFICATION TEMPS RÉEL (BROADCAST EN DIRECT VERS TOUS LES POSTES CONNECTÉS)
      broadcastModuleUpdate(key, moduleName);
      return true;
    } catch (err) {
      console.error('[SupabaseSync] Unexpected save error:', moduleName, err);
      return false;
    }
  });
}

export async function deleteWeeklyActivityFromCloud(id: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const { data: existingRow } = await supabase.from('profiles').select('post').eq('id', CLOUD_MODULE_KEYS.PLANNING_HEBDO).single();
    if (existingRow && existingRow.post) {
      const existingPlan = JSON.parse(existingRow.post);
      if (Array.isArray(existingPlan.activities)) {
        const remaining = existingPlan.activities.filter((a: any) => a.id !== id);
        await supabase.from('profiles').update({
          post: JSON.stringify({ ...existingPlan, activities: remaining }),
          updated_at: new Date().toISOString()
        }).eq('id', CLOUD_MODULE_KEYS.PLANNING_HEBDO);
      }
    }
  } catch {}
}

export async function deleteMissionFromCloud(id: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  try {
    const { data: existingRow } = await supabase.from('profiles').select('post').eq('id', CLOUD_MODULE_KEYS.MISSIONS).single();
    if (existingRow && existingRow.post) {
      const existingList = JSON.parse(existingRow.post);
      if (Array.isArray(existingList)) {
        const remaining = existingList.filter((m: any) => m && m.id !== id);
        await supabase.from('profiles').update({
          post: JSON.stringify(remaining),
          updated_at: new Date().toISOString()
        }).eq('id', CLOUD_MODULE_KEYS.MISSIONS);
      }
    }
  } catch {}
}

export interface CloudModulesFetchResult {
  modules: Record<string, any>;
  timestamps: Record<string, string>;
}

export async function fetchCloudModulesWithMeta(keys: string[]): Promise<CloudModulesFetchResult> {
  if (!isSupabaseConfigured || !keys || keys.length === 0) {
    return { modules: {}, timestamps: {} };
  }
  try {
    const storeIdSet = new Set(keys);
    // Toujours inclure TOMBSTONES lors de lectures ciblées de MEETINGS, BUDGET ou MONTHLY_REPORTS pour filtrer les suppressions
    if (
      storeIdSet.has(CLOUD_MODULE_KEYS.MEETINGS) ||
      storeIdSet.has(CLOUD_MODULE_KEYS.BUDGET) ||
      storeIdSet.has(CLOUD_MODULE_KEYS.MONTHLY_REPORTS) ||
      storeIdSet.has(CLOUD_MODULE_KEYS.DOCUMENTS) ||
      storeIdSet.has(CLOUD_MODULE_KEYS.PERIODIC_REPORTS)
    ) {
      storeIdSet.add(CLOUD_MODULE_KEYS.TOMBSTONES);
    }
    const storeIds = Array.from(storeIdSet);

    // Tentative de lecture avec retry automatique si erreur réseau
    let data: any[] | null = null;
    let attempts = 0;
    while (attempts < 3) {
      attempts++;
      const res = await supabase
        .from('profiles')
        .select('id, updated_at, post')
        .in('id', storeIds);
      if (!res.error && res.data && res.data.length > 0) {
        data = res.data;
        break;
      }
      if (attempts < 3) {
        await new Promise(r => setTimeout(r, 600));
      }
    }

    if (!data || data.length === 0) {
      // Secours de redondance : interroger les slots miroirs de sauvegarde (8888)
      const backupIds = storeIds.map(id => id.replace('9999', '8888'));
      const { data: backupData } = await supabase
        .from('profiles')
        .select('id, updated_at, post')
        .in('id', backupIds);
      if (backupData && backupData.length > 0) {
        data = backupData.map(r => ({ ...r, id: r.id.replace('8888', '9999') }));
      }
    }

    if (!data) return { modules: {}, timestamps: {} };

    const map: Record<string, any> = {};
    const timestamps: Record<string, string> = {};
    for (const row of data) {
      if (row.id && row.updated_at) {
        timestamps[row.id] = row.updated_at;
      }
      if (row.post && typeof row.post === 'string') {
        try {
          const parsed = JSON.parse(row.post);
          if (row.id === CLOUD_MODULE_KEYS.PLANNING_HEBDO && parsed) {
            map[row.id] = {
              activities: filterOutFictitiousActivities(parsed.activities),
              submissions: filterOutFictitiousSubmissions(parsed.submissions),
            };
          } else if (row.id === CLOUD_MODULE_KEYS.MISSIONS && Array.isArray(parsed)) {
            map[row.id] = hydrateMissionPayloads(filterOutMockMissions(parsed));
          } else if (row.id === CLOUD_MODULE_KEYS.DELIVERABLES && Array.isArray(parsed)) {
            map[row.id] = filterOutMockDeliverables(parsed);
          } else if (row.id === CLOUD_MODULE_KEYS.MEETINGS && Array.isArray(parsed)) {
            map[row.id] = filterOutMockMeetings(parsed);
          } else {
            map[row.id] = parsed;
          }
        } catch {}
      }
    }
    // Appliquer le registre partagé des suppressions aux séances et au budget
    const tomb = map[CLOUD_MODULE_KEYS.TOMBSTONES];
    if (tomb && Array.isArray(tomb.meetings) && Array.isArray(map[CLOUD_MODULE_KEYS.MEETINGS])) {
      const dead = new Set<string>(tomb.meetings);
      map[CLOUD_MODULE_KEYS.MEETINGS] = map[CLOUD_MODULE_KEYS.MEETINGS].filter((m: any) => m && !dead.has(m.id));
    }
    if (tomb && Array.isArray(tomb.budget) && Array.isArray(map[CLOUD_MODULE_KEYS.BUDGET])) {
      const deadBudget = new Set<string>(tomb.budget);
      map[CLOUD_MODULE_KEYS.BUDGET] = map[CLOUD_MODULE_KEYS.BUDGET].filter((e: any) => e && !deadBudget.has(e.id));
    }
    if (tomb && Array.isArray(tomb.monthly_reports) && Array.isArray(map[CLOUD_MODULE_KEYS.MONTHLY_REPORTS])) {
      const deadReports = new Set<string>(tomb.monthly_reports);
      map[CLOUD_MODULE_KEYS.MONTHLY_REPORTS] = map[CLOUD_MODULE_KEYS.MONTHLY_REPORTS].filter((r: any) => r && !deadReports.has(r.id));
    }
    if (tomb && Array.isArray(tomb.timesheets) && Array.isArray(map[CLOUD_MODULE_KEYS.TIMESHEETS])) {
      const deadTimesheets = new Set<string>(tomb.timesheets);
      map[CLOUD_MODULE_KEYS.TIMESHEETS] = map[CLOUD_MODULE_KEYS.TIMESHEETS].filter((t: any) => t && !deadTimesheets.has(t.id));
    }
    if (tomb && Array.isArray(tomb.documents) && Array.isArray(map[CLOUD_MODULE_KEYS.DOCUMENTS])) {
      const deadDocs = new Set<string>(tomb.documents);
      map[CLOUD_MODULE_KEYS.DOCUMENTS] = map[CLOUD_MODULE_KEYS.DOCUMENTS].filter((d: any) => d && !deadDocs.has(d.id));
    }
    if (tomb && Array.isArray(tomb.periodic_reports) && Array.isArray(map[CLOUD_MODULE_KEYS.PERIODIC_REPORTS])) {
      const deadPeriodic = new Set<string>(tomb.periodic_reports);
      map[CLOUD_MODULE_KEYS.PERIODIC_REPORTS] = map[CLOUD_MODULE_KEYS.PERIODIC_REPORTS].filter((r: any) => r && !deadPeriodic.has(r.id));
    }
    // Auto-récupération par module : uniquement pour les modules critiques inclus dans cette requête
    const criticalKeys = [
      CLOUD_MODULE_KEYS.BUDGET,
      CLOUD_MODULE_KEYS.MISSIONS,
      CLOUD_MODULE_KEYS.WORK_PLAN,
      CLOUD_MODULE_KEYS.TIMESHEETS,
    ].filter(k => storeIdSet.has(k));
    const emptyKeys = criticalKeys.filter(k => !map[k] || (Array.isArray(map[k]) && map[k].length === 0));
    if (emptyKeys.length > 0) {
      const backupIds = emptyKeys.map(k => k.replace('9999', '8888'));
      try {
        const { data: bRows } = await supabase.from('profiles').select('id, updated_at, post').in('id', backupIds);
        if (bRows && bRows.length > 0) {
          for (const bRow of bRows) {
            if (bRow.post) {
              try {
                const bParsed = JSON.parse(bRow.post);
                if (Array.isArray(bParsed) && bParsed.length > 0) {
                  const liveId = bRow.id.replace('8888', '9999');
                  map[liveId] = bRow.id.endsWith('0006')
                    ? hydrateMissionPayloads(filterOutMockMissions(bParsed))
                    : bParsed;
                  if (bRow.updated_at && !timestamps[liveId]) {
                    timestamps[liveId] = bRow.updated_at;
                  }
                  // Restauration automatique asynchrone non-bloquante dans le slot live
                  supabase.from('profiles').update({
                    post: bRow.post,
                    updated_at: new Date().toISOString()
                  }).eq('id', liveId).then(() => {});
                }
              } catch {}
            }
          }
        }
      } catch { /* non-blocking */ }
    }

    return { modules: map, timestamps };
  } catch {
    return { modules: {}, timestamps: {} };
  }
}

export async function fetchFastCloudModules(): Promise<CloudModulesFetchResult> {
  return fetchCloudModulesWithMeta(FAST_MODULE_KEYS);
}

export async function fetchMissionsCloudModule(): Promise<CloudModulesFetchResult> {
  return fetchCloudModulesWithMeta([CLOUD_MODULE_KEYS.MISSIONS]);
}

export async function fetchAllCloudModules(): Promise<Record<string, any>> {
  const { modules } = await fetchCloudModulesWithMeta(Object.values(CLOUD_MODULE_KEYS));
  return modules;
}
