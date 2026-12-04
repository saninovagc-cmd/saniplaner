'use client';

import React, { useState, useMemo } from 'react';
import { useApp } from '@/context/AppContext';
import { isOperationalStaff } from '@/types';
import { MOCK_BUDGET_METRICS } from '@/lib/mock-data';
import { exportToExcel, exportTableToPdf } from '@/lib/export-utils';
import {
  FileSpreadsheet,
  FileText,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Clock,
  BarChart3,
  Target,
} from 'lucide-react';

interface IndicatorRow {
  code: string;
  milestone: 'B09' | 'B13' | 'TRANSVERSAL';
  domain: string;
  label: string;
  target: string;
  achieved: string;
  progressPct: number;
  status: 'ATTEINT' | 'EN_COURS' | 'VIGILANCE';
}

interface ReportTemplate {
  id: string;
  title: string;
  category: 'PERIODIQUE' | 'MILESTONE' | 'OPERATIONNEL' | 'PERFORMANCE';
  description: string;
}

const TEMPLATES: ReportTemplate[] = [
  {
    id: 'rpt-workplan-consolide',
    title: 'Rapport Consolidé du Plan de Travail',
    category: 'PERIODIQUE',
    description: 'Consolidation des activités du Work Plan, responsables, échéances et taux d’avancement.',
  },
  {
    id: 'rpt-b09',
    title: 'Rapport Spécifique B09 — Promptitude eSIGL',
    category: 'MILESTONE',
    description: 'Relevé exhaustif des taux de promptitude des 9 zones sanitaires par période et respect du seuil 70%.',
  },
  {
    id: 'rpt-b13',
    title: 'Rapport Spécifique B13 — Quantification & QAT',
    category: 'MILESTONE',
    description: 'Validation ILP, plans d’approvisionnement et suivi des livrables semestriels.',
  },
  {
    id: 'rpt-sous-activites-workplan',
    title: 'Suivi des Sous-Activités du Work Plan',
    category: 'OPERATIONNEL',
    description: 'Cartographie détaillée de toutes les actions hebdomadaires rattachées aux activités du Work Plan.',
  },
  {
    id: 'rpt-missions',
    title: 'Rapport Consolidé des Missions de Terrain',
    category: 'OPERATIONNEL',
    description: 'Synthèse des supervisions départementales, déploiements d’équipes, périodes et statut des rapports.',
  },
  {
    id: 'rpt-formations',
    title: 'Rapport d’Évaluation des Formations',
    category: 'OPERATIONNEL',
    description: 'Sessions animées, zones couvertes, effectifs formés et évolution moyenne pré/post-test.',
  },
  {
    id: 'rpt-perf-expert',
    title: 'Performance par Membre de l’Équipe',
    category: 'PERFORMANCE',
    description: 'Volume d’activités conduites, taux d’avancement et engagements attribués par profil opérationnel.',
  },
  {
    id: 'rpt-perf-dept',
    title: 'Performance par Département',
    category: 'PERFORMANCE',
    description: 'Indicateurs comparatifs (promptitude B09, missions et formations) sur les 5 départements.',
  },
  {
    id: 'rpt-preuves',
    title: 'Dossier de Preuves & Livrables (Audit Ready)',
    category: 'OPERATIONNEL',
    description: 'Indexation des livrables contractuels, documents GED et rapports périodiques archivés.',
  },
];

const DEPARTMENTS = ['Atacora', 'Donga', 'Mono', 'Plateau', 'Alibori'];

export default function IndicatorsReportSection() {
  const {
    activities,
    weeklyActivities,
    b09Metrics,
    b09Reminders,
    b09Dossiers,
    b13Items,
    missions,
    trainings,
    meetings,
    documents,
    periodicReports,
    deliverables,
    expenditures,
    users,
  } = useApp();

  const [filterMilestone, setFilterMilestone] = useState<'ALL' | 'B09' | 'B13' | 'TRANSVERSAL'>('ALL');
  const [filterDept, setFilterDept] = useState<string>('ALL');
  const [selectedTemplateCat, setSelectedTemplateCat] = useState<string>('ALL');

  // Calculs consolidés en temps réel
  const metrics = useMemo(() => {
    const scopedB09 = (b09Metrics || []).filter(
      (m) =>
        m &&
        ((m.submitted_on_time || 0) + (m.submitted_late || 0) > 0) &&
        (filterDept === 'ALL' || m.department === filterDept)
    );
    const b09Expected = scopedB09.reduce((s, m) => s + (m.expected_reports || 0), 0);
    const b09OnTime = scopedB09.reduce((s, m) => s + (m.submitted_on_time || 0), 0);
    const b09AvgRate = b09Expected > 0 ? Number(((b09OnTime / b09Expected) * 100).toFixed(1)) : 0;
    const b09CompliantCount = scopedB09.filter((m) => m.target_met || (m.promptitude_rate || 0) >= 70).length;
    const b09ZoneComplianceRate =
      scopedB09.length > 0 ? Math.round((b09CompliantCount / scopedB09.length) * 100) : 0;

    const b09DossiersDone = (b09Dossiers || []).filter((d) => d && (d.status === 'VALIDE_GOR' || d.status === 'SOUMIS_PSI')).length;
    const b09DossiersTotal = (b09Dossiers || []).length || 4;

    // B13
    const b13Deliverables = (b13Items || []).filter((b) => b && b.is_predefined_deliverable);
    const b13Operational = (b13Items || []).filter((b) => b && !b.is_predefined_deliverable);
    const b13DelivAvg =
      b13Deliverables.length > 0
        ? Math.round(b13Deliverables.reduce((s, b) => s + (b.progress_pct || 0), 0) / b13Deliverables.length)
        : 0;
    const b13OpAvg =
      b13Operational.length > 0
        ? Math.round(b13Operational.reduce((s, b) => s + (b.progress_pct || 0), 0) / b13Operational.length)
        : 0;
    const b13GlobalAvg =
      (b13Items || []).length > 0
        ? Math.round((b13Items || []).reduce((s, b) => s + (b.progress_pct || 0), 0) / (b13Items || []).length)
        : 0;

    // Work Plan
    const wpTotal = (activities || []).length;
    const wpDone = (activities || []).filter((a) => a && a.status === 'TERMINEE').length;
    const wpInProgress = (activities || []).filter((a) => a && a.status === 'EN_COURS').length;
    const wpAvg =
      wpTotal > 0 ? Math.round((activities || []).reduce((s, a) => s + (a.progress_pct || 0), 0) / wpTotal) : 0;

    // Weekly activities
    const wkTotal = (weeklyActivities || []).length;
    const wkDone = (weeklyActivities || []).filter(
      (w) => w && (w.status === 'REALISE' || w.status === 'TERMINEE' || (w.progress_pct || 0) >= 100)
    ).length;
    const wkRate = wkTotal > 0 ? Math.round((wkDone / wkTotal) * 100) : 0;

    // Missions
    const scopedMissions = (missions || []).filter(
      (m) =>
        m &&
        (filterDept === 'ALL' ||
          m.department === filterDept ||
          (Array.isArray(m.departments) && m.departments.includes(filterDept)))
    );
    const missionsWithReport = scopedMissions.filter((m) => {
      if (m.teams && m.teams.length > 0) {
        return m.teams.every((t) => t.report?.report_status === 'SOUMIS' || t.report?.report_status === 'VALIDE');
      }
      return m.report_status === 'SOUMIS' || m.report_status === 'VALIDE';
    }).length;
    const missionReportRate =
      scopedMissions.length > 0 ? Math.round((missionsWithReport / scopedMissions.length) * 100) : 0;

    // Formations
    const scopedTrainings = (trainings || []).filter(
      (t) => t && (filterDept === 'ALL' || t.department === filterDept)
    );
    const totalTrained = scopedTrainings.reduce((s, t) => s + (t.participants_count || 0), 0);
    const trainingsDone = scopedTrainings.filter(
      (t) => t.status === 'REALISEE' || t.status === 'EVALUEE'
    ).length;
    const avgPreTest =
      scopedTrainings.length > 0
        ? Math.round(scopedTrainings.reduce((s, t) => s + (t.pre_test_avg || 0), 0) / scopedTrainings.length)
        : 0;
    const avgPostTest =
      scopedTrainings.length > 0
        ? Math.round(scopedTrainings.reduce((s, t) => s + (t.post_test_avg || 0), 0) / scopedTrainings.length)
        : 0;

    // Séances & GTT
    const totalMeetings = (meetings || []).length;
    const doneMeetings = (meetings || []).filter((m) => m && m.status === 'TERMINEE').length;
    const meetingsWithPv = (meetings || []).filter(
      (m) => m && Boolean(m.report_attachment_name || m.pv_attachment_name || (m.summary_report || '').trim())
    ).length;
    const meetingsPvRate = totalMeetings > 0 ? Math.round((meetingsWithPv / totalMeetings) * 100) : 0;

    // Livrables
    const delivTotal = (deliverables || []).length;
    const delivTransmitted = (deliverables || []).filter(
      (d) =>
        d &&
        (d.validation_status === 'VALIDATION_DIRECTION' ||
          d.validation_status === 'TRANSMISSION_PSI' ||
          d.validation_status === 'ARCHIVE')
    ).length;
    const delivRate = delivTotal > 0 ? Math.round((delivTransmitted / delivTotal) * 100) : 0;

    // Budget
    const totalSpent = (expenditures || []).reduce((s, e) => s + (e?.amount_fcfa || 0), 0);
    const budgetTotal = MOCK_BUDGET_METRICS.total_award_fcfa;
    const budgetExecPct = budgetTotal > 0 ? Number(((totalSpent / budgetTotal) * 100).toFixed(1)) : 0;

    // Archives GED + Rapports Périodiques
    const totalArchivedDocs = (documents || []).length + (periodicReports || []).length;

    return {
      b09AvgRate,
      b09CompliantCount,
      b09TotalActive: scopedB09.length,
      b09ZoneComplianceRate,
      b09RemindersCount: (b09Reminders || []).length,
      b09DossiersDone,
      b09DossiersTotal,
      b13DelivAvg,
      b13OpAvg,
      b13GlobalAvg,
      b13DeliverablesCount: b13Deliverables.length,
      b13OpCount: b13Operational.length,
      wpTotal,
      wpDone,
      wpInProgress,
      wpAvg,
      wkTotal,
      wkDone,
      wkRate,
      missionsCount: scopedMissions.length,
      missionsWithReport,
      missionReportRate,
      trainingsCount: scopedTrainings.length,
      trainingsDone,
      totalTrained,
      avgPreTest,
      avgPostTest,
      totalMeetings,
      doneMeetings,
      meetingsWithPv,
      meetingsPvRate,
      delivTotal,
      delivTransmitted,
      delivRate,
      totalSpent,
      budgetTotal,
      budgetExecPct,
      totalArchivedDocs,
    };
  }, [
    activities,
    weeklyActivities,
    b09Metrics,
    b09Reminders,
    b09Dossiers,
    b13Items,
    missions,
    trainings,
    meetings,
    deliverables,
    expenditures,
    documents,
    periodicReports,
    filterDept,
  ]);

  // Matrice complète des indicateurs clés
  const indicatorRows: IndicatorRow[] = useMemo(() => {
    const rows: IndicatorRow[] = [
      {
        code: 'IND-B09-01',
        milestone: 'B09',
        domain: 'Promptitude eSIGL',
        label: 'Taux moyen de promptitude du rapportage eSIGL avant le 20 du mois',
        target: '>= 70 %',
        achieved: metrics.b09TotalActive > 0 ? `${metrics.b09AvgRate} %` : 'En attente de saisie',
        progressPct: Math.min(100, Math.round(metrics.b09AvgRate)),
        status: metrics.b09AvgRate >= 70 ? 'ATTEINT' : metrics.b09TotalActive > 0 ? 'VIGILANCE' : 'EN_COURS',
      },
      {
        code: 'IND-B09-02',
        milestone: 'B09',
        domain: 'Couverture Zones B09',
        label: 'Proportion des relevés de zones sanitaires atteignant le seuil >= 70 %',
        target: '100 % des 9 ZS',
        achieved: `${metrics.b09CompliantCount} / ${metrics.b09TotalActive} relevés conformes (${metrics.b09ZoneComplianceRate} %)`,
        progressPct: metrics.b09ZoneComplianceRate,
        status: metrics.b09ZoneComplianceRate >= 80 ? 'ATTEINT' : metrics.b09TotalActive > 0 ? 'EN_COURS' : 'EN_COURS',
      },
      {
        code: 'IND-B09-03',
        milestone: 'B09',
        domain: 'Relances & Coaching',
        label: 'Relances eSIGL documentées auprès des FOSA et zones sanitaires',
        target: 'Suivi mensuel continu',
        achieved: `${metrics.b09RemindersCount} relance(s) enregistrée(s)`,
        progressPct: Math.min(100, metrics.b09RemindersCount > 0 ? Math.min(100, metrics.b09RemindersCount * 10) : 0),
        status: metrics.b09RemindersCount > 0 ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-B09-04',
        milestone: 'B09',
        domain: 'Dossiers Trimestriels',
        label: 'Dossiers trimestriels de vérification B09 soumis / validés (T1–T4)',
        target: `${metrics.b09DossiersTotal} dossiers`,
        achieved: `${metrics.b09DossiersDone} / ${metrics.b09DossiersTotal} validés`,
        progressPct: Math.round((metrics.b09DossiersDone / metrics.b09DossiersTotal) * 100),
        status: metrics.b09DossiersDone === metrics.b09DossiersTotal ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-B13-01',
        milestone: 'B13',
        domain: 'Livrables Semestriels B13',
        label: 'Avancement moyen des unités contractuelles B13 (9 POA & Quantification)',
        target: '100 % (4 unités S1/S2)',
        achieved: `${metrics.b13DelivAvg} % (${metrics.b13DeliverablesCount} unités suivies)`,
        progressPct: metrics.b13DelivAvg,
        status: metrics.b13DelivAvg >= 100 ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-B13-02',
        milestone: 'B13',
        domain: 'Activités Opérationnelles B13',
        label: 'Avancement des activités ILP (Sud/Nord), QAT, GTT et CPS Alibori',
        target: '100 %',
        achieved: `${metrics.b13OpAvg} % (${metrics.b13OpCount} composantes)`,
        progressPct: metrics.b13OpAvg,
        status: metrics.b13OpAvg >= 100 ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-WP-01',
        milestone: 'TRANSVERSAL',
        domain: 'Exécution Work Plan',
        label: 'Taux d’avancement physique moyen des activités du Plan de Travail Annuel',
        target: '100 % FY26-27',
        achieved: `${metrics.wpAvg} % (${metrics.wpDone} terminées, ${metrics.wpInProgress} en cours / ${metrics.wpTotal})`,
        progressPct: metrics.wpAvg,
        status: metrics.wpAvg >= 80 ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-WP-02',
        milestone: 'TRANSVERSAL',
        domain: 'Planning Hebdomadaire',
        label: 'Taux de réalisation des actions hebdomadaires planifiées par l’équipe',
        target: '>= 85 %',
        achieved: `${metrics.wkDone} / ${metrics.wkTotal} réalisées (${metrics.wkRate} %)`,
        progressPct: metrics.wkRate,
        status: metrics.wkRate >= 85 ? 'ATTEINT' : metrics.wkTotal > 0 ? 'EN_COURS' : 'VIGILANCE',
      },
      {
        code: 'IND-MIS-01',
        milestone: 'TRANSVERSAL',
        domain: 'Missions de Terrain',
        label: 'Missions de supervision terrain avec rapports d’équipes complets soumis',
        target: '100 % des missions',
        achieved: `${metrics.missionsWithReport} / ${metrics.missionsCount} mission(s) (${metrics.missionReportRate} %)`,
        progressPct: metrics.missionReportRate,
        status: metrics.missionsCount > 0 && metrics.missionReportRate === 100 ? 'ATTEINT' : metrics.missionsCount > 0 ? 'VIGILANCE' : 'EN_COURS',
      },
      {
        code: 'IND-FRM-01',
        milestone: 'TRANSVERSAL',
        domain: 'Renforcement Capacités',
        label: 'Formations réalisées, acteurs formés et progression Pré/Post-test',
        target: 'Sessions planifiées',
        achieved: `${metrics.trainingsDone}/${metrics.trainingsCount} sessions • ${metrics.totalTrained} formés (${metrics.avgPreTest}% -> ${metrics.avgPostTest}%)`,
        progressPct: metrics.trainingsCount > 0 ? Math.round((metrics.trainingsDone / metrics.trainingsCount) * 100) : 0,
        status: metrics.trainingsCount > 0 && metrics.trainingsDone === metrics.trainingsCount ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-SEA-01',
        milestone: 'TRANSVERSAL',
        domain: 'Gouvernance & GTT',
        label: 'Séances, Ateliers & Réunions GTT documentés avec PV / compte-rendu',
        target: '100 % avec PV',
        achieved: `${metrics.meetingsWithPv} / ${metrics.totalMeetings} séance(s) (${metrics.meetingsPvRate} %)`,
        progressPct: metrics.meetingsPvRate,
        status: metrics.totalMeetings > 0 && metrics.meetingsPvRate >= 80 ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-LIV-01',
        milestone: 'TRANSVERSAL',
        domain: 'Livrables PSI',
        label: 'Livrables contractuels validés ou transmis à PSI / ABMS',
        target: `${metrics.delivTotal} livrables`,
        achieved: `${metrics.delivTransmitted} / ${metrics.delivTotal} (${metrics.delivRate} %)`,
        progressPct: metrics.delivRate,
        status: metrics.delivTotal > 0 && metrics.delivRate >= 80 ? 'ATTEINT' : 'EN_COURS',
      },
      {
        code: 'IND-FIN-01',
        milestone: 'TRANSVERSAL',
        domain: 'Exécution Financière',
        label: 'Taux d’absorption budgétaire globale du contrat FAA (406,96M FCFA)',
        target: 'Suivi trimestriel FAA',
        achieved: `${Math.round(metrics.totalSpent).toLocaleString('fr-FR')} FCFA (${metrics.budgetExecPct} %)`,
        progressPct: Math.min(100, Math.round(metrics.budgetExecPct)),
        status: 'EN_COURS',
      },
      {
        code: 'IND-GED-01',
        milestone: 'TRANSVERSAL',
        domain: 'Archivage & Preuves',
        label: 'Documents GED & Rapports périodiques (M/T/S/A) archivés et auditables',
        target: 'Archivage continu',
        achieved: `${(documents || []).length} pièce(s) GED + ${(periodicReports || []).length} rapport(s) périodique(s)`,
        progressPct: Math.min(100, metrics.totalArchivedDocs > 0 ? Math.min(100, metrics.totalArchivedDocs * 10) : 0),
        status: metrics.totalArchivedDocs > 0 ? 'ATTEINT' : 'EN_COURS',
      },
    ];

    if (filterMilestone === 'ALL') return rows;
    return rows.filter((r) => r.milestone === filterMilestone);
  }, [metrics, filterMilestone, documents, periodicReports]);

  // Comparatif par département
  const deptRows = useMemo(() => {
    const targetDepts = filterDept === 'ALL' ? DEPARTMENTS : [filterDept];
    return targetDepts.map((dept) => {
      const deptB09 = (b09Metrics || []).filter(
        (m) => m && m.department === dept && ((m.submitted_on_time || 0) + (m.submitted_late || 0) > 0)
      );
      const exp = deptB09.reduce((s, m) => s + (m.expected_reports || 0), 0);
      const onTime = deptB09.reduce((s, m) => s + (m.submitted_on_time || 0), 0);
      const rate = exp > 0 ? Number(((onTime / exp) * 100).toFixed(1)) : null;
      const compliant = deptB09.filter((m) => m.target_met || (m.promptitude_rate || 0) >= 70).length;
      const deptMissions = (missions || []).filter(
        (m) => m && (m.department === dept || (Array.isArray(m.departments) && m.departments.includes(dept)))
      ).length;
      const deptTrainings = (trainings || []).filter((t) => t && t.department === dept);
      const trained = deptTrainings.reduce((s, t) => s + (t.participants_count || 0), 0);
      return {
        dept,
        b09Count: deptB09.length,
        rate,
        compliant,
        missions: deptMissions,
        trainings: deptTrainings.length,
        trained,
      };
    });
  }, [b09Metrics, missions, trainings, filterDept]);

  // Exports officiels du Rapport des Indicateurs
  const handleExportIndicatorsExcel = () => {
    const data = indicatorRows.map((r) => ({
      Code: r.code,
      Jalon: r.milestone,
      Domaine: r.domain,
      Indicateur: r.label,
      Cible: r.target,
      'Réalisé (Temps Réel)': r.achieved,
      'Progression (%)': `${r.progressPct}%`,
      Statut: r.status === 'ATTEINT' ? 'Atteint' : r.status === 'VIGILANCE' ? 'Vigilance' : 'En cours',
    }));
    exportToExcel(data, `SANINOVA_Rapport_Indicateurs_${new Date().toISOString().substring(0, 10)}`);
  };

  const handleExportIndicatorsPdf = () => {
    const headers = ['Code', 'Jalon', 'Indicateur', 'Cible', 'Réalisé', 'Avanc.', 'Statut'];
    const rows = indicatorRows.map((r) => [
      r.code,
      r.milestone,
      r.label,
      r.target,
      r.achieved,
      `${r.progressPct}%`,
      r.status === 'ATTEINT' ? 'ATTEINT' : r.status === 'VIGILANCE' ? 'VIGILANCE' : 'EN COURS',
    ]);
    exportTableToPdf(
      'Rapport Officiel des Indicateurs de Performance — Projet AFGHS-PSI Bénin',
      headers,
      rows,
      `SANINOVA_Rapport_Indicateurs_${new Date().toISOString().substring(0, 10)}`,
      `Périmètre : Jalon ${filterMilestone} • Département : ${filterDept} • Édité le ${new Date().toLocaleDateString('fr-FR')}`
    );
  };

  // Générateur des 9 exports thématiques rapides
  const handleGenerateTemplate = (templateId: string, format: 'PDF' | 'EXCEL') => {
    if (templateId === 'rpt-sous-activites-workplan') {
      if (format === 'EXCEL') {
        const data = weeklyActivities.map((w) => {
          const parentAct = activities.find((a) => a.code === w.work_plan_code);
          const expert = users.find((u) => u.id === w.expert_id);
          return {
            Semaine: `Semaine ${w.week_number}`,
            Jalon: w.milestone,
            'Code Work Plan': w.work_plan_code || 'Non rattaché',
            'Grande Activité Work Plan': parentAct ? parentAct.title : '-',
            'Sous-activité spécifique': w.title,
            Responsable: expert ? expert.full_name : w.expert_id,
            'Jours d’exécution': w.day_of_week,
            Lieu: w.location,
            Statut: w.status,
            'Avancement (%)': `${w.progress_pct}%`,
          };
        });
        exportToExcel(data, 'SANINOVA_Sous_Activites_Work_Plan');
      } else {
        exportTableToPdf(
          'Rapport de Suivi des Sous-Activités par Activité du Work Plan',
          ['Semaine', 'Jalon', 'Work Plan', 'Sous-Activité Menée', 'Responsable', 'Statut', 'Avanc.'],
          weeklyActivities.map((w) => [
            `S${w.week_number}`,
            w.milestone,
            w.work_plan_code || '-',
            w.title.length > 35 ? `${w.title.substring(0, 35)}...` : w.title,
            users.find((u) => u.id === w.expert_id)?.full_name || 'Non assigné',
            w.status,
            `${w.progress_pct}%`,
          ]),
          'SANINOVA_Sous_Activites_Work_Plan',
          'Actions hebdomadaires rattachées aux grandes activités du Work Plan'
        );
      }
    } else if (templateId === 'rpt-b09') {
      if (format === 'EXCEL') {
        exportToExcel(
          b09Metrics.map((m) => ({
            Période: `${String(m.period_month).padStart(2, '0')}/${m.period_year}`,
            Département: m.department,
            Zone: m.zone_name,
            Attendus: m.expected_reports,
            'À Temps': m.submitted_on_time,
            Retard: m.submitted_late,
            'Promptitude (%)': `${m.promptitude_rate}%`,
            'Cible >= 70%': m.target_met ? 'OUI' : 'NON',
          })),
          'SANINOVA_Rapport_B09_eSIGL'
        );
      } else {
        exportTableToPdf(
          'Rapport Officiel B09 — Promptitude du Rapportage eSIGL',
          ['Période', 'Département', 'Zone Sanitaire', 'Attendus', 'À Temps', 'Retard', 'Taux %', 'Conformité'],
          b09Metrics.map((m) => [
            `${String(m.period_month).padStart(2, '0')}/${m.period_year}`,
            m.department,
            m.zone_name,
            m.expected_reports,
            m.submitted_on_time,
            m.submitted_late,
            `${m.promptitude_rate}%`,
            m.target_met ? 'CONFORME (>= 70%)' : 'SOUS SEUIL',
          ]),
          'SANINOVA_Rapport_B09_eSIGL',
          'Toutes périodes enregistrées | Seuil contractuel >= 70%'
        );
      }
    } else if (templateId === 'rpt-b13') {
      if (format === 'EXCEL') {
        exportToExcel(
          b13Items.map((b) => ({
            Titre: b.title,
            Semestre: b.semester,
            Type: b.is_predefined_deliverable ? 'Livrable Semestriel' : 'Opérationnel',
            Responsable: users.find((u) => u.id === b.lead_expert_id)?.full_name || 'Non assigné',
            Avancement: `${b.progress_pct}%`,
            Statut: b.status,
          })),
          'SANINOVA_Rapport_B13_Quantification'
        );
      } else {
        exportTableToPdf(
          'Rapport Officiel B13 — Quantification et Approvisionnements',
          ['Composante B13', 'Semestre', 'Type', 'Responsable', 'Avancement', 'Statut'],
          b13Items.map((b) => [
            b.title.substring(0, 45) + (b.title.length > 45 ? '...' : ''),
            b.semester,
            b.is_predefined_deliverable ? 'LIVRABLE OFFICIEL' : 'OPÉRATIONNEL',
            users.find((u) => u.id === b.lead_expert_id)?.full_name || 'Non assigné',
            `${b.progress_pct}%`,
            b.status,
          ]),
          'SANINOVA_Rapport_B13_Quantification',
          'Suivi des Livrables Semestriels et Plans QAT'
        );
      }
    } else if (templateId === 'rpt-missions') {
      if (format === 'EXCEL') {
        exportToExcel(
          missions.map((m) => ({
            Code: m.code || m.id,
            Titre: m.title,
            Départements: m.departments?.length ? m.departments.join(', ') : m.department,
            'Date Départ': m.departure_date,
            'Date Retour': m.return_date,
            Responsable: users.find((u) => u.id === m.lead_expert_id)?.full_name || 'Non assigné',
            Statut: m.status,
            'Statut Rapport': m.report_status || 'NON_REMPLI',
          })),
          'SANINOVA_Rapport_Missions_Terrain'
        );
      } else {
        exportTableToPdf(
          'Rapport Consolidé des Missions de Terrain',
          ['Code', 'Mission', 'Départements', 'Période', 'Statut', 'Rapport'],
          missions.map((m) => [
            m.code || '-',
            m.title.length > 38 ? `${m.title.substring(0, 38)}...` : m.title,
            m.departments?.length ? m.departments.join(', ') : m.department,
            `${m.departure_date} -> ${m.return_date}`,
            m.status,
            m.report_status || 'NON_REMPLI',
          ]),
          'SANINOVA_Rapport_Missions_Terrain',
          'Synthèse des déploiements terrain et état des comptes-rendus'
        );
      }
    } else if (templateId === 'rpt-formations') {
      if (format === 'EXCEL') {
        exportToExcel(
          trainings.map((t) => ({
            Code: t.code || t.id,
            Thématique: t.topic,
            Département: t.department,
            Zone: t.zone_sanitaire,
            Début: t.start_date,
            Fin: t.end_date,
            Participants: t.participants_count,
            'Pré-Test': `${t.pre_test_avg}%`,
            'Post-Test': `${t.post_test_avg}%`,
            Statut: t.status,
          })),
          'SANINOVA_Rapport_Formations'
        );
      } else {
        exportTableToPdf(
          'Rapport d’Évaluation des Formations',
          ['Code', 'Thématique', 'Zone', 'Période', 'Effectif', 'Pré/Post', 'Statut'],
          trainings.map((t) => [
            t.code || '-',
            t.topic.length > 36 ? `${t.topic.substring(0, 36)}...` : t.topic,
            `${t.department} - ${t.zone_sanitaire}`,
            `${t.start_date} -> ${t.end_date}`,
            t.participants_count,
            `${t.pre_test_avg}% -> ${t.post_test_avg}%`,
            t.status,
          ]),
          'SANINOVA_Rapport_Formations',
          'Suivi des sessions, participants formés et progression pré/post-test'
        );
      }
    } else if (templateId === 'rpt-perf-expert') {
      const data = users.filter((u) => isOperationalStaff(u)).map((u) => {
        const userActs = activities.filter((a) => a.lead_expert_id === u.id);
        const avgUserProg =
          userActs.length > 0
            ? Math.round(userActs.reduce((s, a) => s + a.progress_pct, 0) / userActs.length)
            : 0;
        return {
          Expert: u.full_name,
          Rôle: u.title,
          'Activités Attribuées': userActs.length,
          'Taux Avancement Moyen': `${avgUserProg}%`,
        };
      });
      if (format === 'EXCEL') {
        exportToExcel(data, 'SANINOVA_Performance_Par_Expert');
      } else {
        exportTableToPdf(
          'Rapport de Performance par Membre de l’Équipe',
          ['Membre de l’Équipe', 'Titre / Profil', 'Activités', 'Taux d’Avancement'],
          data.map((d) => [d.Expert, d.Rôle, d['Activités Attribuées'], d['Taux Avancement Moyen']]),
          'SANINOVA_Performance_Par_Expert',
          'Revue des engagements de l’équipe AFGHS'
        );
      }
    } else if (templateId === 'rpt-perf-dept') {
      const data = deptRows.map((d) => ({
        Département: d.dept,
        'Relevés B09 Actifs': d.b09Count,
        'Promptitude Moy. B09': d.rate !== null ? `${d.rate}%` : 'N/A',
        'Missions Terrain': d.missions,
        Formations: d.trainings,
        'Acteurs Formés': d.trained,
      }));
      if (format === 'EXCEL') {
        exportToExcel(data, 'SANINOVA_Performance_Par_Departement');
      } else {
        exportTableToPdf(
          'Rapport de Performance par Département',
          ['Département', 'B09 Actifs', 'Promptitude Moy.', 'Missions', 'Formations', 'Formés'],
          data.map((d) => [
            d.Département,
            d['Relevés B09 Actifs'],
            d['Promptitude Moy. B09'],
            d['Missions Terrain'],
            d.Formations,
            d['Acteurs Formés'],
          ]),
          'SANINOVA_Performance_Par_Departement',
          'Comparatif départemental (B09, Missions de terrain et Formations)'
        );
      }
    } else if (templateId === 'rpt-preuves') {
      const combined = [
        ...deliverables.map((d) => ({
          Source: 'Livrable Contractuel',
          Référence: d.code,
          Titre: d.title,
          Jalon: d.milestone,
          Statut: d.validation_status,
          Fichier: d.final_file_name || '-',
          Date: d.actual_submission_date || d.due_date,
        })),
        ...documents.map((doc) => ({
          Source: 'Document GED',
          Référence: doc.category,
          Titre: doc.title,
          Jalon: doc.milestone,
          Statut: doc.file_type,
          Fichier: doc.file_name,
          Date: doc.upload_date,
        })),
        ...(periodicReports || []).map((rep) => ({
          Source: `Rapport ${rep.periodicity}`,
          Référence: rep.period_label,
          Titre: rep.title,
          Jalon: rep.milestone,
          Statut: rep.status,
          Fichier: rep.main_report?.file_name || '-',
          Date: rep.upload_date,
        })),
      ];
      if (format === 'EXCEL') {
        exportToExcel(combined, 'SANINOVA_Dossier_Preuves_Audit');
      } else {
        exportTableToPdf(
          'Dossier de Preuves de Vérification & Livrables (Audit Ready)',
          ['Source', 'Référence', 'Titre', 'Jalon', 'Statut / Type', 'Date'],
          combined.map((item) => [
            item.Source,
            item.Référence,
            item.Titre.length > 38 ? `${item.Titre.substring(0, 38)}...` : item.Titre,
            item.Jalon,
            item.Statut,
            item.Date,
          ]),
          'SANINOVA_Dossier_Preuves_Audit',
          'Inventaire consolidé des livrables, documents GED et rapports périodiques'
        );
      }
    } else {
      const data = activities.map((a) => ({
        Code: a.code,
        Titre: a.title,
        Milestone: a.milestone,
        Responsable: users.find((u) => u.id === a.lead_expert_id)?.full_name || '',
        Échéance: a.deadline,
        Avancement: `${a.progress_pct}%`,
        Statut: a.status,
      }));
      if (format === 'EXCEL') {
        exportToExcel(data, 'SANINOVA_WorkPlan_Consolide');
      } else {
        exportTableToPdf(
          'Rapport Consolidé du Plan de Travail',
          ['Code', 'Intitulé', 'Milestone', 'Responsable', 'Échéance', 'Statut'],
          activities.map((a) => [
            a.code,
            a.title.substring(0, 40) + (a.title.length > 40 ? '...' : ''),
            a.milestone,
            users.find((u) => u.id === a.lead_expert_id)?.full_name || 'Non assigné',
            a.deadline,
            a.status,
          ]),
          'SANINOVA_WorkPlan_Consolide',
          'État consolidé des activités contractuelles du Work Plan AFGHS'
        );
      }
    }
  };

  const filteredTemplates = TEMPLATES.filter(
    (t) => selectedTemplateCat === 'ALL' || t.category === selectedTemplateCat
  );

  return (
    <div className="space-y-6">
      {/* Control & Export Bar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-600 mr-1">
            <Target className="w-4 h-4 text-teal-700" />
            <span>Filtres :</span>
          </div>
          <select
            value={filterMilestone}
            onChange={(e) => setFilterMilestone(e.target.value as any)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/70 focus:bg-white font-semibold text-slate-700 outline-none focus:border-teal-600 transition"
          >
            <option value="ALL">Tous les jalons</option>
            <option value="B09">Jalon B09 (eSIGL)</option>
            <option value="B13">Jalon B13 (Quantification)</option>
            <option value="TRANSVERSAL">Transversal / Projet</option>
          </select>

          <select
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-slate-50/70 focus:bg-white font-semibold text-slate-700 outline-none focus:border-teal-600 transition"
          >
            <option value="ALL">Tous les départements (National)</option>
            {DEPARTMENTS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportIndicatorsExcel}
            className="px-3.5 py-2 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 hover:border-emerald-300 rounded-xl text-xs font-bold transition inline-flex items-center space-x-1.5 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportIndicatorsPdf}
            className="px-3.5 py-2 bg-teal-900 hover:bg-teal-950 text-white rounded-xl text-xs font-bold shadow-xs transition inline-flex items-center space-x-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Rapport PDF</span>
          </button>
        </div>
      </div>

      {/* 5 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">Promptitude B09</p>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              Cible ≥ 70%
            </span>
          </div>
          <div className={`text-2xl font-extrabold tracking-tight ${metrics.b09AvgRate >= 70 ? 'text-emerald-700' : 'text-amber-700'}`}>
            {metrics.b09AvgRate}%
          </div>
          <p className="text-[11px] text-slate-500">
            {metrics.b09CompliantCount}/{metrics.b09TotalActive} relevés conformes
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">Work Plan</p>
            <span className="text-[10px] font-mono font-semibold text-slate-500">
              {metrics.wpDone}/{metrics.wpTotal}
            </span>
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-teal-800">{metrics.wpAvg}%</div>
          <p className="text-[11px] text-slate-500">{metrics.wpInProgress} activité(s) en cours</p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">Suivi B13</p>
            <span className="text-[10px] font-mono font-semibold text-indigo-700">
              {metrics.delivTransmitted}/{metrics.delivTotal} livr.
            </span>
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-indigo-800">{metrics.b13GlobalAvg}%</div>
          <p className="text-[11px] text-slate-500">
            Unités {metrics.b13DelivAvg}% &bull; Opér. {metrics.b13OpAvg}%
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">Activités Terrain</p>
            <span className="text-[10px] font-semibold text-emerald-700">{metrics.totalTrained} formés</span>
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-slate-900">
            {metrics.missionsCount + metrics.trainingsCount + metrics.totalMeetings}
          </div>
          <p className="text-[11px] text-slate-500">
            {metrics.missionsCount} miss. &bull; {metrics.trainingsCount} form. &bull; {metrics.totalMeetings} séan.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider">Budget FAA</p>
            <span className="text-[10px] font-semibold text-slate-400">Exécution</span>
          </div>
          <div className="text-2xl font-extrabold tracking-tight text-amber-800">{metrics.budgetExecPct}%</div>
          <p className="text-[11px] text-slate-500 truncate">
            {Math.round(metrics.totalSpent).toLocaleString('fr-FR')} FCFA
          </p>
        </div>
      </div>

      {/* Main Indicators Matrix Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 bg-white border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 text-teal-800 flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">
                Matrice des Indicateurs Clés ({indicatorRows.length})
              </h2>
              <p className="text-[11px] text-slate-400">Calculé en temps réel sur les données de la plateforme</p>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[760px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px] tracking-wider">
                <th className="py-3.5 px-5">Code</th>
                <th className="py-3.5 px-3">Jalon</th>
                <th className="py-3.5 px-3">Domaine &amp; Indicateur</th>
                <th className="py-3.5 px-3">Cible</th>
                <th className="py-3.5 px-3">Réalisé</th>
                <th className="py-3.5 px-3 w-36">Progression</th>
                <th className="py-3.5 px-5 text-right">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {indicatorRows.map((row) => (
                <tr key={row.code} className="hover:bg-slate-50/70 transition">
                  <td className="py-3.5 px-5 font-mono font-bold text-slate-700 whitespace-nowrap">
                    {row.code}
                  </td>
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        row.milestone === 'B09'
                          ? 'bg-teal-50 text-teal-800'
                          : row.milestone === 'B13'
                          ? 'bg-indigo-50 text-indigo-800'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {row.milestone}
                    </span>
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="font-bold text-slate-900">{row.domain}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{row.label}</div>
                  </td>
                  <td className="py-3.5 px-3 font-medium text-slate-600 whitespace-nowrap">
                    {row.target}
                  </td>
                  <td className="py-3.5 px-3 font-bold text-slate-900">{row.achieved}</td>
                  <td className="py-3.5 px-3">
                    <div className="flex items-center space-x-2">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            row.status === 'ATTEINT'
                              ? 'bg-emerald-500'
                              : row.status === 'VIGILANCE'
                              ? 'bg-amber-500'
                              : 'bg-teal-700'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, row.progressPct))}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] font-bold text-slate-700 w-9 text-right">
                        {row.progressPct}%
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-right whitespace-nowrap">
                    {row.status === 'ATTEINT' ? (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Atteint</span>
                      </span>
                    ) : row.status === 'VIGILANCE' ? (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                        <AlertTriangle className="w-3 h-3" />
                        <span>Vigilance</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/80">
                        <Clock className="w-3 h-3" />
                        <span>En cours</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Departmental Breakdown */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-6 py-4 bg-white border-b border-slate-100 flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
            <TrendingUp className="w-4 h-4" />
          </div>
          <h2 className="text-sm font-extrabold text-slate-900">
            Synthèse Comparative par Département
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[600px]">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100 text-slate-500 font-bold uppercase text-[10px] tracking-wider">
                <th className="py-3 px-5">Département</th>
                <th className="py-3 px-3 text-center">Relevés B09</th>
                <th className="py-3 px-3 text-center">Promptitude Moy.</th>
                <th className="py-3 px-3 text-center">Conformité ≥ 70%</th>
                <th className="py-3 px-3 text-center">Missions</th>
                <th className="py-3 px-3 text-center">Formations</th>
                <th className="py-3 px-5 text-right">Acteurs Formés</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deptRows.map((d) => (
                <tr key={d.dept} className="hover:bg-slate-50/70 transition">
                  <td className="py-3.5 px-5 font-bold text-slate-900">{d.dept}</td>
                  <td className="py-3.5 px-3 text-center font-mono text-slate-600">{d.b09Count}</td>
                  <td className="py-3.5 px-3 text-center">
                    {d.rate !== null ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-mono font-bold text-[11px] ${
                          d.rate >= 70
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {d.rate}%
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono text-slate-600">
                    {d.compliant} / {d.b09Count}
                  </td>
                  <td className="py-3.5 px-3 text-center font-mono font-semibold text-slate-800">{d.missions}</td>
                  <td className="py-3.5 px-3 text-center font-mono text-slate-700">{d.trainings}</td>
                  <td className="py-3.5 px-5 text-right font-mono font-bold text-teal-800">{d.trained}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Thematic Quick Exports (PDF & Excel) */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900">
              Exports Thématiques Rapides
            </h2>
            <p className="text-xs text-slate-500">
              Extractions prêtes à l&apos;emploi en Excel et PDF pour vos revues et audits.
            </p>
          </div>
          <select
            value={selectedTemplateCat}
            onChange={(e) => setSelectedTemplateCat(e.target.value)}
            className="text-xs border border-slate-200 rounded-xl px-3 py-2 bg-white font-semibold text-slate-700 outline-none focus:border-teal-600 self-start sm:self-auto"
          >
            <option value="ALL">Toutes catégories ({TEMPLATES.length})</option>
            <option value="PERIODIQUE">Plan de Travail</option>
            <option value="MILESTONE">Milestones (B09 &amp; B13)</option>
            <option value="OPERATIONNEL">Opérationnels &amp; Preuves</option>
            <option value="PERFORMANCE">Performance</option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTemplates.map((template) => (
            <div
              key={template.id}
              className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 flex flex-col justify-between hover:border-teal-300/80 hover:shadow-sm transition"
            >
              <div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 uppercase tracking-wide">
                  {template.category}
                </span>
                <h3 className="font-bold text-slate-900 text-sm mt-2.5 leading-snug">{template.title}</h3>
                <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">{template.description}</p>
              </div>
              <div className="mt-4 pt-3.5 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[11px] text-slate-400 font-medium">Télécharger</span>
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleGenerateTemplate(template.id, 'EXCEL')}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 rounded-lg text-xs font-semibold border border-slate-200 hover:border-emerald-300 transition cursor-pointer"
                  >
                    Excel
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGenerateTemplate(template.id, 'PDF')}
                    className="px-3 py-1.5 bg-teal-800 hover:bg-teal-900 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
                  >
                    PDF
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
