'use client';

import React, { useState, useMemo } from 'react';

export const INTERVENTION_DEPARTMENTS = [
  'Atacora',
  'Donga',
  'Mono',
  'Plateau',
  'Alibori',
  'National',
] as const;

export const INTERVENTION_ZONES_BY_DEPT: Record<string, string[]> = {
  Atacora: [
    'Natitingou-Boukoumbé-Toucountouna (NBT)',
    'Tanguiéta-Matéri-Cobly (TMC)',
    'Kouandé-Péhunco-Kérou (2KP)',
  ],
  Donga: [
    'Djougou-Copargo-Ouaké (DCO)',
    'Bassila',
  ],
  Mono: [
    'Lokossa-Athiémé (LA)',
    'Comé-Grand-Popo-Bopa-Houéyogbé (CBGH)',
  ],
  Plateau: [
    'Pobè-Adja-Ouèrè-Kétou (PAK)',
    'Sakété-Ifangni (SAKIF)',
  ],
  Alibori: [
    'Kandi-Gogounou-Ségbana (KGS)',
    'Malanville-Karimama (MK)',
    'Banikoara',
  ],
  National: [
    'Cotonou / Siège & Partenaires Nationaux',
  ],
};

export const ALL_INTERVENTION_ZONES: { dept: string; zone: string }[] = Object.entries(
  INTERVENTION_ZONES_BY_DEPT
).flatMap(([dept, zones]) => zones.map((zone) => ({ dept, zone })));

export function findDepartmentForZone(zoneName: string): string | undefined {
  const lower = zoneName.trim().toLowerCase();
  return ALL_INTERVENTION_ZONES.find((z) => z.zone.toLowerCase() === lower)?.dept;
}

type SelectorTab = 'DEPARTEMENT' | 'ZONE' | 'AUTRE';

/**
 * Sélecteur unifié pour champs texte (Lieu d'exécution, Zone géographique, Lieu de séance...) :
 * - Onglet « Département » : liste déroulante + cases à cocher des départements d'intervention
 * - Onglet « Zone sanitaire » : liste déroulante + cases à cocher des zones sanitaires d'intervention
 * - Onglet « Autre » : saisie libre personnalisée
 */
export interface InterventionZoneSelectorProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  required?: boolean;
  compact?: boolean;
  placeholder?: string;
}

export function InterventionZoneSelector({
  value,
  onChange,
  label,
  required = false,
  compact = false,
  placeholder = 'Saisir un autre lieu (ex: Bohicon, Parakou, Ministère de la Santé...)',
}: InterventionZoneSelectorProps) {
  const tokens = useMemo(() => {
    if (!value || !value.trim()) return [];
    return value
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [value]);

  const deptSet = useMemo(() => new Set<string>(INTERVENTION_DEPARTMENTS), []);
  const zoneSet = useMemo(() => new Set<string>(ALL_INTERVENTION_ZONES.map((z) => z.zone)), []);

  const initialTab: SelectorTab = useMemo(() => {
    if (tokens.some((t) => zoneSet.has(t))) return 'ZONE';
    if (tokens.some((t) => deptSet.has(t))) return 'DEPARTEMENT';
    if (tokens.length > 0) return 'AUTRE';
    return 'DEPARTEMENT';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [activeTab, setActiveTab] = useState<SelectorTab>(initialTab);
  const [otherInput, setOtherInput] = useState<string>('');
  const [deptDropdownVal, setDeptDropdownVal] = useState<string>('');
  const [zoneDropdownVal, setZoneDropdownVal] = useState<string>('');

  const commitTokens = (nextTokens: string[]) => {
    const deduped: string[] = [];
    const seen = new Set<string>();
    for (const raw of nextTokens) {
      const clean = raw.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      deduped.push(clean);
    }
    onChange(deduped.join(', '));
  };

  const toggleToken = (token: string) => {
    const exists = tokens.some((t) => t.toLowerCase() === token.toLowerCase());
    if (exists) {
      commitTokens(tokens.filter((t) => t.toLowerCase() !== token.toLowerCase()));
    } else {
      commitTokens([...tokens, token]);
    }
  };

  const handleAddOther = () => {
    const trimmed = otherInput.trim();
    if (!trimmed) return;
    commitTokens([...tokens, trimmed]);
    setOtherInput('');
  };

  const isSelected = (token: string) => tokens.some((t) => t.toLowerCase() === token.toLowerCase());

  return (
    <div className={`rounded-xl border border-slate-200 bg-slate-50/70 ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {label && (
          <label className="block font-semibold text-slate-800 text-xs">
            {label}
            {required ? ' *' : ''}
          </label>
        )}

        {/* Sélecteur de mode : Département / Zone sanitaire / Autre */}
        <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5 text-[10.5px] font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('DEPARTEMENT')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              activeTab === 'DEPARTEMENT'
                ? 'bg-teal-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Département
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ZONE')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              activeTab === 'ZONE'
                ? 'bg-teal-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Zone sanitaire
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('AUTRE')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              activeTab === 'AUTRE'
                ? 'bg-teal-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Autre
          </button>
        </div>
      </div>

      {/* MODE DÉPARTEMENT : liste déroulante + cases à cocher */}
      {activeTab === 'DEPARTEMENT' && (
        <div className="space-y-2">
          <select
            value={deptDropdownVal}
            onChange={(e) => {
              const v = e.target.value;
              if (v) {
                if (!isSelected(v)) commitTokens([...tokens, v]);
                setDeptDropdownVal('');
              }
            }}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-800 font-medium outline-none focus:border-teal-700"
          >
            <option value="">-- Choisir un département d&apos;intervention dans la liste --</option>
            {INTERVENTION_DEPARTMENTS.map((dept) => (
              <option key={dept} value={dept}>
                {dept} {isSelected(dept) ? '✓' : ''}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-1.5">
            {INTERVENTION_DEPARTMENTS.map((dept) => {
              const checked = isSelected(dept);
              return (
                <label
                  key={dept}
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer select-none transition ${
                    checked
                      ? 'bg-teal-800 text-white border-teal-800 font-bold shadow-2xs'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 font-medium'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleToken(dept)}
                    className="rounded h-3 w-3 text-teal-600 focus:ring-0"
                  />
                  <span>{dept}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* MODE ZONE SANITAIRE : liste déroulante + cases à cocher */}
      {activeTab === 'ZONE' && (
        <div className="space-y-2">
          <select
            value={zoneDropdownVal}
            onChange={(e) => {
              const v = e.target.value;
              if (v) {
                if (!isSelected(v)) commitTokens([...tokens, v]);
                setZoneDropdownVal('');
              }
            }}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-800 font-medium outline-none focus:border-teal-700"
          >
            <option value="">-- Choisir une zone sanitaire d&apos;intervention dans la liste --</option>
            {Object.entries(INTERVENTION_ZONES_BY_DEPT).map(([dept, zList]) => (
              <optgroup key={dept} label={`Département : ${dept}`}>
                {zList.map((z) => (
                  <option key={z} value={z}>
                    {z} {isSelected(z) ? '✓' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <div className="max-h-36 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-0.5">
            {ALL_INTERVENTION_ZONES.map(({ dept, zone }) => {
              const checked = isSelected(zone);
              return (
                <label
                  key={zone}
                  className={`flex items-center space-x-1.5 px-2 py-1 rounded-lg border text-[11px] cursor-pointer select-none transition ${
                    checked
                      ? 'bg-teal-50 border-teal-400 text-teal-900 font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleToken(zone)}
                    className="rounded h-3 w-3 text-teal-700 focus:ring-0 shrink-0"
                  />
                  <span className="truncate" title={`${zone} (${dept})`}>
                    {zone}
                    <span className="text-[9.5px] text-slate-400 ml-1">({dept})</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* MODE AUTRE : saisie libre */}
      {activeTab === 'AUTRE' && (
        <div className="flex gap-1.5">
          <input
            type="text"
            value={otherInput}
            onChange={(e) => setOtherInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddOther();
              }
            }}
            placeholder={placeholder}
            className="flex-1 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-white text-slate-800 outline-none focus:border-teal-700"
          />
          <button
            type="button"
            onClick={handleAddOther}
            className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition shrink-0 cursor-pointer"
          >
            + Ajouter
          </button>
        </div>
      )}

      {/* Résumé des lieux sélectionnés */}
      <div className="pt-1 border-t border-slate-200/70">
        {tokens.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Sélection :</span>
            {tokens.map((tok) => (
              <span
                key={tok}
                className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-teal-50 text-teal-900 border border-teal-200 text-[10.5px] font-semibold"
              >
                <span>{tok}</span>
                <button
                  type="button"
                  onClick={() => toggleToken(tok)}
                  className="text-teal-600 hover:text-rose-700 font-bold ml-0.5 cursor-pointer"
                  title="Retirer"
                >
                  &times;
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[10.5px] text-slate-400 italic">
            Aucun lieu sélectionné — choisissez un département, une zone sanitaire ou saisissez « Autre ».
          </p>
        )}
      </div>

      {/* Champ caché natif si requis pour validation HTML5 */}
      {required && (
        <input
          type="text"
          value={value}
          onChange={() => {}}
          required
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
        />
      )}
    </div>
  );
}

/**
 * Sélecteur structuré (Départements[] + Zones Sanitaires[] + Autre)
 * utilisé dans Missions de Terrain (équipes) et Formations.
 */
export interface StructuredMissionZoneSelectorProps {
  departments: string[];
  zones: string[];
  onChange: (nextDepartments: string[], nextZones: string[]) => void;
  singleSelection?: boolean;
  title?: string;
}

export function StructuredMissionZoneSelector({
  departments,
  zones,
  onChange,
  singleSelection = false,
  title = "Zone d'intervention (Département / Zone sanitaire / Autre)",
}: StructuredMissionZoneSelectorProps) {
  const [activeTab, setActiveTab] = useState<SelectorTab>('DEPARTEMENT');
  const [otherInput, setOtherInput] = useState('');
  const [deptSelectVal, setDeptSelectVal] = useState('');
  const [zoneSelectVal, setZoneSelectVal] = useState('');

  const standardDeptSet = useMemo(() => new Set<string>(INTERVENTION_DEPARTMENTS), []);
  const standardZoneSet = useMemo(() => new Set<string>(ALL_INTERVENTION_ZONES.map((z) => z.zone)), []);

  const customZones = useMemo(
    () => zones.filter((z) => !standardZoneSet.has(z)),
    [zones, standardZoneSet]
  );

  const toggleDepartment = (dept: string) => {
    if (singleSelection) {
      const nextZones = zones.filter((z) => {
        const zDept = findDepartmentForZone(z);
        return !zDept || zDept === dept;
      });
      onChange([dept], nextZones);
      return;
    }

    const exists = departments.includes(dept);
    if (exists) {
      const nextDepts = departments.filter((d) => d !== dept);
      const deptZones = new Set(INTERVENTION_ZONES_BY_DEPT[dept] || []);
      const nextZones = zones.filter((z) => !deptZones.has(z));
      onChange(nextDepts, nextZones);
    } else {
      onChange([...departments, dept], zones);
    }
  };

  const toggleZone = (zone: string) => {
    const parentDept = findDepartmentForZone(zone);
    if (singleSelection) {
      const nextDepts = parentDept ? [parentDept] : departments;
      onChange(nextDepts, [zone]);
      return;
    }

    const exists = zones.includes(zone);
    if (exists) {
      onChange(departments, zones.filter((z) => z !== zone));
    } else {
      const nextDepts =
        parentDept && !departments.includes(parentDept)
          ? [...departments, parentDept]
          : departments;
      onChange(nextDepts, [...zones, zone]);
    }
  };

  const selectAllZonesForDept = (dept: string) => {
    const deptZones = INTERVENTION_ZONES_BY_DEPT[dept] || [];
    const nextZones = Array.from(new Set([...zones, ...deptZones]));
    const nextDepts = departments.includes(dept) ? departments : [...departments, dept];
    onChange(nextDepts, nextZones);
  };

  const deselectAllZonesForDept = (dept: string) => {
    const deptZoneSet = new Set(INTERVENTION_ZONES_BY_DEPT[dept] || []);
    onChange(departments, zones.filter((z) => !deptZoneSet.has(z)));
  };

  const handleAddOther = () => {
    const clean = otherInput.trim();
    if (!clean) return;
    if (singleSelection) {
      onChange(['Autre'], [clean]);
    } else {
      const nextZones = zones.includes(clean) ? zones : [...zones, clean];
      const nextDepts = departments.length === 0 ? ['Autre'] : departments;
      onChange(nextDepts, nextZones);
    }
    setOtherInput('');
  };

  const handleRemoveCustomZone = (custom: string) => {
    const nextZones = zones.filter((z) => z !== custom);
    const hasRemainingCustom = nextZones.some((z) => !standardZoneSet.has(z));
    const nextDepts = !hasRemainingCustom
      ? departments.filter((d) => d !== 'Autre')
      : departments;
    onChange(nextDepts, nextZones);
  };

  const activeStandardDepts = departments.filter((d) => standardDeptSet.has(d));

  return (
    <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
        <div>
          <label className="block font-bold text-slate-800 text-xs">{title}</label>
          <span className="text-[10px] text-slate-500">
            {departments.length} département(s) &bull; {zones.length} zone(s) sélectionnée(s)
          </span>
        </div>

        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[10.5px] font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('DEPARTEMENT')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              activeTab === 'DEPARTEMENT'
                ? 'bg-teal-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Département
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ZONE')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              activeTab === 'ZONE'
                ? 'bg-teal-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Zone sanitaire
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('AUTRE')}
            className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
              activeTab === 'AUTRE'
                ? 'bg-teal-900 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Autre
          </button>
        </div>
      </div>

      {/* ONGLET 1 : DÉPARTEMENTS D'INTERVENTION */}
      {activeTab === 'DEPARTEMENT' && (
        <div className="space-y-2.5">
          <select
            value={deptSelectVal}
            onChange={(e) => {
              const v = e.target.value;
              if (v) {
                if (singleSelection || !departments.includes(v)) {
                  toggleDepartment(v);
                }
                setDeptSelectVal('');
              }
            }}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-slate-50/70 focus:bg-white text-slate-800 font-medium outline-none focus:border-teal-700"
          >
            <option value="">-- Liste déroulante des départements d&apos;intervention --</option>
            {INTERVENTION_DEPARTMENTS.map((dept) => (
              <option key={dept} value={dept}>
                {dept} {departments.includes(dept) ? '✓' : ''}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap gap-1.5">
            {INTERVENTION_DEPARTMENTS.map((dept) => {
              const isChecked = departments.includes(dept);
              return (
                <label
                  key={dept}
                  className={`inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer select-none transition ${
                    isChecked
                      ? 'bg-teal-800 text-white border-teal-800 font-bold shadow-xs'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 font-medium'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggleDepartment(dept)}
                    className="rounded h-3 w-3 text-teal-600 focus:ring-0"
                  />
                  <span>{dept}</span>
                </label>
              );
            })}
          </div>

          {/* Zones sanitaires en cascade des départements cochés */}
          {activeStandardDepts.length > 0 && (
            <div className="pt-2 space-y-2 border-t border-slate-100">
              <span className="block font-bold text-slate-700 text-[10.5px] uppercase tracking-wider">
                Zones sanitaires des départements sélectionnés
              </span>
              {activeStandardDepts.map((dept) => {
                const deptZones = INTERVENTION_ZONES_BY_DEPT[dept] || [];
                const checkedCount = deptZones.filter((z) => zones.includes(z)).length;
                return (
                  <div key={dept} className="p-2 bg-slate-50 rounded-lg border border-slate-200 space-y-1.5">
                    <div className="flex justify-between items-center pb-1 border-b border-slate-200">
                      <span className="font-bold text-slate-800 text-[11px] flex items-center space-x-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-teal-600 inline-block" />
                        <span>{dept}</span>
                        <span className="text-[10px] text-slate-500 font-normal">
                          ({checkedCount}/{deptZones.length})
                        </span>
                      </span>
                      {!singleSelection && (
                        <div className="flex items-center space-x-1.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => selectAllZonesForDept(dept)}
                            className="text-teal-800 hover:underline font-semibold cursor-pointer"
                          >
                            Tout cocher
                          </button>
                          <span className="text-slate-300">|</span>
                          <button
                            type="button"
                            onClick={() => deselectAllZonesForDept(dept)}
                            className="text-slate-500 hover:underline cursor-pointer"
                          >
                            Tout décocher
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                      {deptZones.map((zone) => {
                        const isZoneChecked = zones.includes(zone);
                        return (
                          <label
                            key={zone}
                            className={`flex items-center space-x-1.5 p-1 rounded cursor-pointer transition select-none text-[11px] border ${
                              isZoneChecked
                                ? 'bg-teal-50 border-teal-200 text-teal-900 font-semibold'
                                : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isZoneChecked}
                              onChange={() => toggleZone(zone)}
                              className="rounded text-teal-800 focus:ring-0 h-3 w-3"
                            />
                            <span className="truncate">{zone}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ONGLET 2 : ZONES SANITAIRES D'INTERVENTION (TOUTES) */}
      {activeTab === 'ZONE' && (
        <div className="space-y-2.5">
          <select
            value={zoneSelectVal}
            onChange={(e) => {
              const v = e.target.value;
              if (v) {
                if (singleSelection || !zones.includes(v)) {
                  toggleZone(v);
                }
                setZoneSelectVal('');
              }
            }}
            className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs bg-slate-50/70 focus:bg-white text-slate-800 font-medium outline-none focus:border-teal-700"
          >
            <option value="">-- Liste déroulante des zones sanitaires d&apos;intervention --</option>
            {Object.entries(INTERVENTION_ZONES_BY_DEPT).map(([dept, zList]) => (
              <optgroup key={dept} label={`Département : ${dept}`}>
                {zList.map((z) => (
                  <option key={z} value={z}>
                    {z} {zones.includes(z) ? '✓' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
            {ALL_INTERVENTION_ZONES.map(({ dept, zone }) => {
              const isZoneChecked = zones.includes(zone);
              return (
                <label
                  key={zone}
                  className={`flex items-center space-x-1.5 p-1.5 rounded-lg cursor-pointer transition select-none text-[11px] border ${
                    isZoneChecked
                      ? 'bg-teal-50 border-teal-300 text-teal-900 font-semibold'
                      : 'bg-slate-50/60 border-slate-200 hover:bg-white text-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isZoneChecked}
                    onChange={() => toggleZone(zone)}
                    className="rounded text-teal-800 focus:ring-0 h-3 w-3 shrink-0"
                  />
                  <span className="truncate" title={`${zone} (${dept})`}>
                    {zone}
                    <span className="text-[9.5px] text-slate-400 ml-1">({dept})</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* ONGLET 3 : AUTRE (SAISIE LIBRE) */}
      {activeTab === 'AUTRE' && (
        <div className="space-y-2">
          <p className="text-[11px] text-slate-500">
            Saisissez un autre département, une autre zone sanitaire, une ville ou un lieu hors zone habituelle :
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={otherInput}
              onChange={(e) => setOtherInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddOther();
                }
              }}
              placeholder="Ex: Bohicon (Zou), Parakou (Borgou), Ministère de la Santé..."
              className="flex-1 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white outline-none focus:border-teal-700"
            />
            <button
              type="button"
              onClick={handleAddOther}
              className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-bold transition shrink-0 cursor-pointer"
            >
              + Ajouter
            </button>
          </div>
        </div>
      )}

      {/* Affichage des lieux personnalisés ("Autre") ajoutés */}
      {customZones.length > 0 && (
        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Autre(s) lieu(x) :</span>
          {customZones.map((cz) => (
            <span
              key={cz}
              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-semibold"
            >
              <span>{cz}</span>
              <button
                type="button"
                onClick={() => handleRemoveCustomZone(cz)}
                className="text-amber-700 hover:text-rose-700 font-bold ml-0.5 cursor-pointer"
                title="Retirer"
              >
                &times;
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
