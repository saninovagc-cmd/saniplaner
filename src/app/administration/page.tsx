'use client';

import React, { useState, useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { GEOGRAPHIC_ZONES } from '@/lib/mock-data';
import { ALL_MODULES, UserProfile, UserRole, isOperationalStaff } from '@/types';
import ModuleGuard from '@/components/ModuleGuard';
import { exportToExcel, exportTableToPdf } from '@/lib/export-utils';
import {
  Search,
  Filter,
  RefreshCw,
  FileSpreadsheet,
  FileText,
  LogIn,
  LogOut,
  CheckCircle2,
  Trash2,
  Edit3,
  PlusCircle,
  Shield,
  Activity,
  UserCheck,
  MapPin,
  Settings,
  ShieldAlert,
  Info
} from 'lucide-react';

export default function AdministrationPage() {
  const { users, auditLogs, currentUser, updateUser, syncNow, resetDemoData } = useApp();

  const [activeTab, setActiveTab] = useState<'users' | 'zones' | 'settings' | 'audit'>('users');
  const [b09Threshold, setB09Threshold] = useState<number>(70);
  const [b09DeadlineDay, setB09DeadlineDay] = useState<number>(20);
  const [successToast, setSuccessToast] = useState<string>('');

  // États pour les filtres et recherche du Journal d'Audit
  const [auditSearch, setAuditSearch] = useState('');
  const [auditModuleFilter, setAuditModuleFilter] = useState('ALL');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');
  const [isRefreshingAudit, setIsRefreshingAudit] = useState(false);

  // Editing state for roles and modules
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [editRole, setEditRole] = useState<UserRole>('rsco');
  const [editModules, setEditModules] = useState<string[]>([]);
  const [editIsFirstLogin, setEditIsFirstLogin] = useState<boolean>(true);
  const [editPassword, setEditPassword] = useState<string>('sani2026');

  const isDirection = currentUser?.role === 'direction';

  const handleOpenEditUser = (u: UserProfile) => {
    setEditingUser(u);
    setEditRole(u.role);
    setEditModules(u.allowed_modules && u.allowed_modules.length > 0 
      ? [...u.allowed_modules] 
      : ALL_MODULES.map(m => m.id)
    );
    setEditIsFirstLogin(Boolean(u.is_first_login));
    setEditPassword(u.password || 'sani2026');
  };

  const handleToggleModule = (modId: string) => {
    setEditModules(prev => 
      prev.includes(modId) ? prev.filter(m => m !== modId) : [...prev, modId]
    );
  };

  const handleSaveUser = () => {
    if (!editingUser) return;
    updateUser({
      ...editingUser,
      role: editRole,
      allowed_modules: editModules,
      is_first_login: editIsFirstLogin,
      password: editPassword,
    });
    setEditingUser(null);
    setSuccessToast(`Permissions et profil de ${editingUser.full_name} mis à jour avec succès.`);
    setTimeout(() => setSuccessToast(''), 4000);
  };

  // Actualisation manuelle du flux d'audit
  const handleManualAuditRefresh = async () => {
    setIsRefreshingAudit(true);
    await syncNow();
    setIsRefreshingAudit(false);
  };

  // Liste des modules disponibles dans les logs
  const availableLogModules = useMemo(() => {
    const set = new Set<string>();
    (auditLogs || []).forEach(l => {
      if (l && l.module) set.add(l.module);
    });
    return Array.from(set).sort();
  }, [auditLogs]);

  // Filtrage intelligent du Journal d'Audit
  const filteredAuditLogs = useMemo(() => {
    return (auditLogs || []).filter(log => {
      if (!log) return false;

      // Filtre module
      if (auditModuleFilter !== 'ALL' && log.module !== auditModuleFilter) {
        return false;
      }

      // Filtre catégorie d'action
      if (auditActionFilter !== 'ALL') {
        if (auditActionFilter === 'AUTH' && log.action !== 'CONNEXION' && log.action !== 'DECONNEXION') return false;
        if (auditActionFilter === 'CREATE' && !log.action.includes('CREATION') && !log.action.includes('NOUVELLE') && !log.action.includes('AJOUT')) return false;
        if (auditActionFilter === 'UPDATE' && !log.action.includes('MODIFICATION') && !log.action.includes('MISE_A_JOUR') && !log.action.includes('EDITION') && !log.action.includes('SAISIE') && !log.action.includes('AVANCEMENT')) return false;
        if (auditActionFilter === 'VALIDATE' && !log.action.includes('VALIDATION') && !log.action.includes('SOUMISSION') && !log.action.includes('VISA')) return false;
        if (auditActionFilter === 'DELETE' && !log.action.includes('SUPPRESSION') && !log.action.includes('REJET')) return false;
      }

      // Recherche textuelle
      if (auditSearch.trim()) {
        const q = auditSearch.toLowerCase();
        const matchUser = log.user_name?.toLowerCase().includes(q);
        const matchRole = log.user_role?.toLowerCase().includes(q);
        const matchAction = log.action?.toLowerCase().includes(q);
        const matchEntity = log.entity_ref?.toLowerCase().includes(q);
        const matchDetails = log.details?.toLowerCase().includes(q);
        if (!matchUser && !matchRole && !matchAction && !matchEntity && !matchDetails) return false;
      }

      return true;
    });
  }, [auditLogs, auditModuleFilter, auditActionFilter, auditSearch]);

  // Badge d'action stylisé et expressif
  const renderActionBadge = (action: string) => {
    if (action === 'CONNEXION') {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
          <LogIn className="w-3 h-3 text-emerald-600" />
          <span>Connexion</span>
        </span>
      );
    }
    if (action === 'DECONNEXION') {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300">
          <LogOut className="w-3 h-3 text-slate-500" />
          <span>Déconnexion</span>
        </span>
      );
    }
    if (action.includes('SUPPRESSION') || action.includes('REJET')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
          <Trash2 className="w-3 h-3 text-rose-600" />
          <span>{action}</span>
        </span>
      );
    }
    if (action.includes('VALIDATION') || action.includes('SOUMISSION') || action.includes('VISA')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-300">
          <CheckCircle2 className="w-3 h-3 text-purple-600" />
          <span>{action}</span>
        </span>
      );
    }
    if (action.includes('CREATION') || action.includes('NOUVELLE') || action.includes('AJOUT')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-300">
          <PlusCircle className="w-3 h-3 text-blue-600" />
          <span>{action}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
        <Edit3 className="w-3 h-3 text-amber-600" />
        <span>{action}</span>
      </span>
    );
  };

  // Export Excel
  const handleExportAuditExcel = () => {
    const data = filteredAuditLogs.map(l => ({
      'Date & Heure': l.timestamp,
      'Utilisateur': l.user_name,
      'Rôle': l.user_role,
      'Action': l.action,
      'Module': l.module,
      'Entité / Référence': l.entity_ref,
      'Détails': l.details || '',
    }));
    exportToExcel(data, `Journal_Audit_SaniPlaner_${new Date().toISOString().substring(0, 10)}`);
  };

  // Export PDF officiel
  const handleExportAuditPdf = () => {
    const headers = ['Horodatage', 'Utilisateur', 'Rôle', 'Action', 'Module', 'Entité / Détails'];
    const rows = filteredAuditLogs.map(l => [
      l.timestamp,
      l.user_name,
      l.user_role,
      l.action,
      l.module,
      l.details ? `${l.entity_ref} - ${l.details}` : l.entity_ref,
    ]);
    exportTableToPdf(
      'Journal d’Audit & Traçabilité des Opérations (Audit Trail)',
      headers,
      rows,
      `Journal_Audit_SaniPlaner_${new Date().toISOString().substring(0, 10)}`,
      `Extrait officiel des logs de sécurité • Filtré : ${filteredAuditLogs.length} événements • Émis par ${currentUser?.full_name}`
    );
  };

  return (
    <ModuleGuard moduleId="administration">
      <div className="space-y-6">
        {/* En-tête du module Administration */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center space-x-2">
              <Shield className="w-5 h-5 text-teal-700" />
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Administration &amp; Gouvernance
              </h1>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Gestion des comptes utilisateurs, habilitations par module, paramétrages cibles et surveillance en direct de l'activité.
            </p>
          </div>

          {/* Onglets de navigation */}
          <div className="flex bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs overflow-x-auto">
            <button
              onClick={() => setActiveTab('users')}
              className={`px-3 py-1.5 rounded font-semibold transition whitespace-nowrap flex items-center space-x-1.5 ${
                activeTab === 'users' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Comptes ({users.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('zones')}
              className={`px-3 py-1.5 rounded font-semibold transition whitespace-nowrap flex items-center space-x-1.5 ${
                activeTab === 'zones' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Territoires ({GEOGRAPHIC_ZONES.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className={`px-3 py-1.5 rounded font-semibold transition whitespace-nowrap flex items-center space-x-1.5 ${
                activeTab === 'settings' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Paramètres Cibles</span>
            </button>
            <button
              onClick={() => setActiveTab('audit')}
              className={`px-3 py-1.5 rounded font-semibold transition whitespace-nowrap flex items-center space-x-1.5 ${
                activeTab === 'audit' ? 'bg-teal-800 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Journal d’Audit ({auditLogs.length})</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse ml-0.5"></span>
            </button>
          </div>
        </div>

        {/* Toast confirmation */}
        {successToast && (
          <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-lg text-xs font-semibold text-emerald-800 flex items-center justify-between shadow-xs animate-in fade-in">
            <span>{successToast}</span>
            <button onClick={() => setSuccessToast('')} className="text-emerald-700 hover:text-emerald-900 font-bold">&times;</button>
          </div>
        )}

        {/* Security alert for non-direction */}
        {!isDirection && (
          <div className="bg-blue-50 border border-blue-200 p-4 rounded text-xs text-blue-900 flex items-center space-x-2">
            <Info className="w-4 h-4 text-blue-700 shrink-0" />
            <span>Mode consultation active. La modification des paramètres et des droits utilisateurs est réservée à la <strong>Direction Générale</strong>.</span>
          </div>
        )}

        {/* TAB 1: USERS */}
        {activeTab === 'users' && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div>
                <h3 className="font-bold text-xs uppercase tracking-wider text-slate-900">
                  Comptes Utilisateurs &amp; Droits d&apos;Accès par Module
                </h3>
                <p className="text-xs text-slate-500">
                  Attribuez individuellement l&apos;accès aux modules de la plateforme pour chaque membre de l&apos;équipe.
                </p>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700">
                {users.length} comptes actifs
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3.5">Nom &amp; Prénoms</th>
                    <th className="p-3.5">Identifiant</th>
                    <th className="p-3.5">Rôle</th>
                    <th className="p-3.5">Titre / Fonction</th>
                    <th className="p-3.5">Modules Autorisés</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => {
                    const mods = u.allowed_modules && u.allowed_modules.length > 0
                      ? u.allowed_modules
                      : ALL_MODULES.map(m => m.id);
                    return (
                      <tr key={u.id} className="hover:bg-slate-50 transition">
                        <td className="p-3.5 font-bold text-slate-800">
                          {u.full_name}
                          {u.id === currentUser?.id && (
                            <span className="ml-2 text-[10px] font-mono bg-teal-100 text-teal-800 px-1.5 py-0.2 rounded font-normal">
                              Vous
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 font-mono text-slate-600">@{u.username || '—'}</td>
                        <td className="p-3.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            u.role === 'conseil_admin'
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : u.role === 'direction'
                              ? 'bg-teal-100 text-teal-900 border border-teal-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            {u.role === 'conseil_admin' ? "Conseil d'Admin" : u.role}
                          </span>
                        </td>
                        <td className="p-3.5 text-slate-600 max-w-xs truncate" title={u.title}>
                          {u.title}
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center space-x-1">
                            <span className="font-bold text-slate-800 font-mono">
                              {mods.length}
                            </span>
                            <span className="text-slate-400 font-mono">/ {ALL_MODULES.length}</span>
                          </div>
                        </td>
                        <td className="p-3.5 text-right">
                          {isDirection ? (
                            <button
                              type="button"
                              onClick={() => handleOpenEditUser(u)}
                              className="px-2.5 py-1 text-xs font-semibold bg-teal-50 hover:bg-teal-100 text-teal-800 rounded border border-teal-200 transition"
                            >
                              Gérer Droits
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Lecture seule</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* MODAL EDIT USER */}
        {editingUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <div className="bg-white rounded-xl shadow-xl border border-slate-200 max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden">
              <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                <div>
                  <h3 className="font-bold text-sm text-slate-900">
                    Habilitations : {editingUser.full_name}
                  </h3>
                  <p className="text-xs text-slate-500 font-mono">@{editingUser.username}</p>
                </div>
                <button
                  onClick={() => setEditingUser(null)}
                  className="text-slate-400 hover:text-slate-700 font-bold text-lg p-1"
                >
                  &times;
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Rôle Système</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="w-full border border-slate-200 rounded p-2 text-xs font-medium text-slate-800"
                  >
                    <option value="direction">Direction (Accès total)</option>
                    <option value="conseil_admin">Conseil d&apos;Administration (Supervision globale)</option>
                    <option value="coord_adj">Coordonnateur Adjoint</option>
                    <option value="se_specialist">Spécialiste S&amp;E</option>
                    <option value="finance">Responsable Finance &amp; Comptabilité</option>
                    <option value="admin_assistant">Assistant(e) de Direction</option>
                    <option value="sis">Spécialiste SIS / Logistique</option>
                    <option value="rsco">Responsable Suivi Communautaire</option>
                    <option value="expert">Consultant / Expert Technique</option>
                    <option value="partenaire">Partenaire Externe / Observateur</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Mot de passe initial / de secours
                  </label>
                  <input
                    type="text"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                    className="w-full border border-slate-200 rounded p-2 text-xs font-mono text-slate-800"
                    placeholder="sani2026"
                  />
                  <div className="flex items-center space-x-2 mt-2">
                    <input
                      type="checkbox"
                      id="editFirstLogin"
                      checked={editIsFirstLogin}
                      onChange={(e) => setEditIsFirstLogin(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <label htmlFor="editFirstLogin" className="text-slate-700 text-xs cursor-pointer">
                      Exiger la modification du mot de passe à la prochaine connexion
                    </label>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="block font-semibold text-slate-700">
                      Modules Autorisés ({editModules.length}/{ALL_MODULES.length})
                    </label>
                    <div className="space-x-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setEditModules(ALL_MODULES.map(m => m.id))}
                        className="text-teal-700 hover:underline"
                      >
                        Tout cocher
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => setEditModules([])}
                        className="text-slate-500 hover:underline"
                      >
                        Tout décocher
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 border border-slate-200 rounded p-3 max-h-48 overflow-y-auto bg-slate-50/50">
                    {ALL_MODULES.map((m) => {
                      const checked = editModules.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className={`flex items-center space-x-2 p-1.5 rounded transition cursor-pointer text-xs ${
                            checked ? 'bg-teal-50 border border-teal-200 text-teal-900 font-semibold' : 'text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleModule(m.id)}
                            className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                          />
                          <span className="truncate">{m.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="p-4 border-t border-slate-100 flex justify-end space-x-2 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200 rounded transition"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleSaveUser}
                  className="px-4 py-1.5 text-xs font-bold bg-teal-800 hover:bg-teal-900 text-white rounded transition shadow-xs"
                >
                  Enregistrer les Modifications
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ZONES */}
        {activeTab === 'zones' && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div>
                <h3 className="font-bold text-xs uppercase tracking-wider text-slate-900">
                  Découpage Territorial et Zones d&apos;Intervention AFGHS-PSI
                </h3>
                <p className="text-xs text-slate-500">
                  9 zones sanitaires prioritaires réparties sur 4 départements du Bénin.
                </p>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 bg-white border border-slate-200 rounded text-slate-700">
                {GEOGRAPHIC_ZONES.length} zones enregistrées
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3.5">Département</th>
                    <th className="p-3.5">Zone Sanitaire (Communes)</th>
                    <th className="p-3.5">Personnel Affecté</th>
                    <th className="p-3.5">Statut Terrain</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {GEOGRAPHIC_ZONES.map((z) => (
                    <tr key={z.id} className="hover:bg-slate-50 transition">
                      <td className="p-3.5 font-bold text-slate-800">{z.department}</td>
                      <td className="p-3.5 font-medium text-slate-700">{z.zone_name}</td>
                      <td className="p-3.5 text-slate-600">
                        {users.filter(u => isOperationalStaff(u) && u.assigned_departments?.includes(z.department)).map(u => u.full_name).join(', ') || 'Équipe zonale'}
                      </td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Opérationnelle
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: SETTINGS */}
        {activeTab === 'settings' && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-xs p-6 space-y-6">
            <h3 className="font-bold text-xs uppercase tracking-wider text-slate-900 border-b border-slate-100 pb-3">
              Paramètres Opérationnels &amp; Seuils Contractuels
            </h3>

            <div className="max-w-xl space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-800 mb-1">
                  Seuil minimal de complétude mensuelle eSIGL (Milestone B09)
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={b09Threshold}
                    onChange={(e) => setB09Threshold(Number(e.target.value))}
                    disabled={!isDirection}
                    className="w-24 border border-slate-200 rounded p-2 font-bold text-slate-900 outline-none"
                  />
                  <span className="font-semibold text-slate-700">% ou plus (Seuil officiel fixé à 70%)</span>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-800 mb-1">
                  Jour limite de transmission mensuelle nationale eSIGL
                </label>
                <div className="flex items-center space-x-2">
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={b09DeadlineDay}
                    onChange={(e) => setB09DeadlineDay(Number(e.target.value))}
                    disabled={!isDirection}
                    className="w-24 border border-slate-200 rounded p-2 font-bold text-slate-900 outline-none"
                  />
                  <span className="font-semibold text-slate-700">du mois suivant (Horodatage eSIGL officiel)</span>
                </div>
              </div>

              {isDirection && (
                <button
                  onClick={() => alert('Paramètres cibles enregistrés avec succès.')}
                  className="px-4 py-2 bg-teal-800 hover:bg-teal-900 text-white rounded font-semibold text-xs transition cursor-pointer"
                >
                  Mettre à jour les paramètres
                </button>
              )}

              {isDirection && (
                <div className="pt-6 border-t border-slate-200 mt-6">
                  <div className="bg-rose-50 border border-rose-200 rounded-lg p-4 space-y-2">
                    <div className="flex items-center space-x-2">
                      <ShieldAlert className="w-4 h-4 text-rose-700" />
                      <h4 className="font-bold text-xs uppercase tracking-wide text-rose-900">
                        Purge des Données de Démonstration (Démarrage Officiel)
                      </h4>
                    </div>
                    <p className="text-xs text-rose-700">
                      Cette action vide toutes les missions de test, feuilles de temps de démonstration et saisies d’essai en local pour vous permettre de démarrer sur une plateforme propre et prête pour l’exploitation réelle.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('Confirmez-vous la suppression de toutes les données de démonstration (missions de test, feuilles de temps fictives) ?')) {
                          resetDemoData();
                          alert('Données de démonstration supprimées avec succès. La plateforme est prête pour les saisies officielles.');
                        }
                      }}
                      className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded text-xs font-bold shadow-xs transition cursor-pointer"
                    >
                      Supprimer les données de démonstration
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: AUDIT TRAIL TEMPS RÉEL */}
        {activeTab === 'audit' && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden space-y-0">
            {/* Header du Journal d'Audit avec indicateur live & exports */}
            <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center space-x-2.5">
                  <h3 className="font-bold text-sm uppercase tracking-wider text-slate-900">
                    Journal d’Audit &amp; Traçabilité en Temps Réel
                  </h3>
                  <span className="inline-flex items-center space-x-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>Flux en direct</span>
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Surveillance en direct des connexions, déconnexions, modifications et opérations effectuées par l&apos;ensemble du personnel.
                </p>
              </div>

              {/* Boutons d'export & actualisation */}
              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={handleManualAuditRefresh}
                  disabled={isRefreshingAudit}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center space-x-1.5 transition cursor-pointer disabled:opacity-50"
                  title="Actualiser les logs depuis le cloud"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingAudit ? 'animate-spin text-teal-700' : ''}`} />
                  <span className="hidden sm:inline">Actualiser</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAuditExcel}
                  className="px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer shadow-2xs"
                  title="Exporter le journal sous format Excel"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAuditPdf}
                  className="px-3 py-1.5 rounded-lg bg-teal-800 hover:bg-teal-900 text-white text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer shadow-2xs"
                  title="Exporter le journal sous format PDF officiel"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            {/* Barre de recherche et filtres multicritères */}
            <div className="p-4 border-b border-slate-200 bg-white grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Recherche textuelle */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Rechercher un agent, action, référence..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-700 transition"
                />
              </div>

              {/* Filtre par Type d'action */}
              <div className="flex items-center space-x-1.5">
                <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  className="w-full py-2 px-2.5 text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-700 transition text-slate-700 font-medium"
                >
                  <option value="ALL">Toutes les actions</option>
                  <option value="AUTH">Connexions &amp; Déconnexions</option>
                  <option value="CREATE">Créations &amp; Ajouts</option>
                  <option value="UPDATE">Modifications &amp; Mises à jour</option>
                  <option value="VALIDATE">Validations &amp; Soumissions</option>
                  <option value="DELETE">Suppressions &amp; Rejets</option>
                </select>
              </div>

              {/* Filtre par Module */}
              <div className="flex items-center space-x-1.5">
                <Activity className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <select
                  value={auditModuleFilter}
                  onChange={(e) => setAuditModuleFilter(e.target.value)}
                  className="w-full py-2 px-2.5 text-xs bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-teal-700 transition text-slate-700 font-medium"
                >
                  <option value="ALL">Tous les modules</option>
                  {availableLogModules.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Tableau du Journal d'Audit */}
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3.5">Horodatage</th>
                    <th className="p-3.5">Agent / Utilisateur</th>
                    <th className="p-3.5">Rôle</th>
                    <th className="p-3.5">Action Réalisée</th>
                    <th className="p-3.5">Module</th>
                    <th className="p-3.5">Entité / Détails de l&apos;Opération</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAuditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/80 transition font-sans">
                      <td className="p-3.5 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                        {log.timestamp}
                      </td>
                      <td className="p-3.5 font-bold text-slate-900 whitespace-nowrap">
                        {log.user_name}
                      </td>
                      <td className="p-3.5 text-slate-500 whitespace-nowrap">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-700 border border-slate-200">
                          {log.user_role || 'Agent'}
                        </span>
                      </td>
                      <td className="p-3.5 whitespace-nowrap">
                        {renderActionBadge(log.action)}
                      </td>
                      <td className="p-3.5 font-bold text-slate-700 whitespace-nowrap">
                        <span className="font-mono text-[10.5px] px-1.5 py-0.5 bg-slate-100 rounded text-slate-800">
                          {log.module}
                        </span>
                      </td>
                      <td className="p-3.5 text-slate-700 max-w-md">
                        <div className="font-medium text-slate-800 break-words">{log.entity_ref}</div>
                        {log.details && log.details !== log.entity_ref && (
                          <div className="text-[10px] text-slate-500 mt-0.5 break-words">{log.details}</div>
                        )}
                      </td>
                    </tr>
                  ))}

                  {filteredAuditLogs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400 text-xs italic">
                        Aucun événement d&apos;audit ne correspond aux filtres sélectionnés.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pied de tableau avec synthèse */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between text-xs text-slate-500 font-medium px-4">
              <span>
                Affichage de <strong className="text-slate-800">{filteredAuditLogs.length}</strong> événement(s) sur <strong className="text-slate-800">{auditLogs.length}</strong> au total
              </span>
              <span className="text-[11px] text-slate-400 mt-1 sm:mt-0">
                Horodatage synchronisé en temps réel sur le serveur central
              </span>
            </div>
          </div>
        )}
      </div>
    </ModuleGuard>
  );
}
