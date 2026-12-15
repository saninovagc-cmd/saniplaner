import {
  MonthlyActivityReport,
  MonthlyReportB09A7Row,
  MonthlyReportOperationalIndicatorRow,
  UserProfile,
} from '@/types';
import { exportToExcel } from './export-utils';

export const PTA_SUGGESTED_CODES = [
  'B09/B13.1',
  'B09.1',
  'B09.2',
  'B09.3',
  'B09.4',
  'B09.5',
  'B09.6',
  'B13.1',
  'B13.2',
  'B13.3',
  'B13.4',
  'B13.5',
  'B13.6',
  'B13.7',
  'B13.8',
  'B13.9',
  'B13.10',
  'B13.11',
  'COORD',
];

export const DEFAULT_OPERATIONAL_INDICATORS: ReadonlyArray<
  Omit<MonthlyReportOperationalIndicatorRow, 'realized_month' | 'cumulative' | 'comment_proof'>
> = [
  // Suivi B09 (5 indicateurs)
  {
    code: 'B09/B13.1',
    group: 'B09',
    label: 'Migration du eSIGL vers le Data Center : étapes franchies',
    target: 'Migration en déc. 2026 ; fin du cloud de secours en mars 2027',
  },
  {
    code: 'B09.1',
    group: 'B09',
    label: 'IT départementaux formés au support de niveau 1',
    target: '11 IT formés',
  },
  {
    code: 'B09.2',
    group: 'B09',
    label: 'Tickets eSIGL résolus / reçus et délai moyen de résolution (jours)',
    target: 'Suivi mensuel',
  },
  {
    code: 'B09.5',
    group: 'B09',
    label: 'Contrôles qualité des données logistiques réalisés',
    target: '2 contrôles : janv. et juil. 2027',
  },
  {
    code: 'B09.6',
    group: 'B09',
    label: 'Supervisions formatives réalisées',
    target: '1 par trimestre et par département',
  },
  // Suivi B13 (10 indicateurs)
  {
    code: 'B13.1',
    group: 'B13',
    label: 'Phases de validation des données ILP réalisées',
    target: '2 phases (sud, nord) par semestre',
  },
  {
    code: 'B13.2',
    group: 'B13',
    label: 'Revues de quantification réalisées',
    target: 'Févr. 2027 et août 2027',
  },
  {
    code: 'B13.3',
    group: 'B13',
    label: 'Plans soumis dans QAT : drafts / versions finales',
    target: '12 drafts et 4 versions finales',
  },
  {
    code: 'B13.4',
    group: 'B13',
    label: 'Réunions du GTT tenues et recommandations suivies',
    target: '4 GTT ; recommandations suivies',
  },
  {
    code: 'B13.5',
    group: 'B13',
    label: 'Acteurs recyclés sur la soumission et le suivi dans QAT',
    target: 'Formation QAT réalisée',
  },
  {
    code: 'B13.6',
    group: 'B13',
    label: 'GDRZS formés à la gestion des stocks des ILP',
    target: 'Formation GDRZS réalisée',
  },
  {
    code: 'B13.7',
    group: 'B13',
    label: 'POA des zones sanitaires élaborés / actualisés',
    target: '9 POA (déc. 2026, mai 2027)',
  },
  {
    code: 'B13.8',
    group: 'B13',
    label: 'Notes de suivi de la mise en œuvre des POA produites',
    target: '12 notes de suivi',
  },
  {
    code: 'B13.9',
    group: 'B13',
    label: 'Campagne CPS : plan de distribution et rapport',
    target: 'Plan en juin 2027 ; rapport en sept. 2027',
  },
  {
    code: 'B13.10',
    group: 'B13',
    label: 'Dossiers de vérification B13 déposés',
    target: '2 dossiers (mars et sept. 2027)',
  },
  // Autre
  {
    code: 'Autre',
    group: 'AUTRE',
    label: 'Préciser',
    target: '',
  },
];

export function createEmptyOperationalIndicators(): MonthlyReportOperationalIndicatorRow[] {
  return DEFAULT_OPERATIONAL_INDICATORS.map(item => ({
    ...item,
    realized_month: '',
    cumulative: '',
    comment_proof: '',
  }));
}

export function mergeOperationalIndicators(
  existing?: MonthlyReportOperationalIndicatorRow[]
): MonthlyReportOperationalIndicatorRow[] {
  if (!existing || existing.length === 0) return createEmptyOperationalIndicators();
  const byCode = new Map<string, MonthlyReportOperationalIndicatorRow>();
  existing.forEach(row => {
    if (row && row.code) byCode.set(row.code, row);
  });

  const merged = DEFAULT_OPERATIONAL_INDICATORS.map(def => {
    const saved = byCode.get(def.code);
    if (!saved) {
      return {
        ...def,
        realized_month: '',
        cumulative: '',
        comment_proof: '',
      };
    }
    return {
      code: def.code,
      group: def.group,
      label: def.code === 'Autre' && saved.label ? saved.label : def.label,
      target: def.code === 'Autre' && saved.target ? saved.target : def.target,
      realized_month: saved.realized_month || '',
      cumulative: saved.cumulative || '',
      comment_proof: saved.comment_proof || '',
    };
  });

  return merged;
}

export function getFiscalQuarterFromMonth(month: number): 'T1' | 'T2' | 'T3' | 'T4' {
  if (month >= 10 && month <= 12) return 'T1';
  if (month >= 1 && month <= 3) return 'T2';
  if (month >= 4 && month <= 6) return 'T3';
  return 'T4';
}

export function computeB09RowRate(expected: number | '', onTime: number | ''): string {
  const exp = typeof expected === 'number' ? expected : Number(expected);
  const ont = typeof onTime === 'number' ? onTime : Number(onTime);
  if (!Number.isFinite(exp) || exp <= 0 || !Number.isFinite(ont)) return '—';
  const pct = Math.round((ont / exp) * 1000) / 10;
  return `${pct} %`;
}

export function computeB09Totals(rows: MonthlyReportB09A7Row[]): {
  expected: number;
  onTime: number;
  rateLabel: string;
} {
  let expected = 0;
  let onTime = 0;
  rows.forEach(r => {
    const e = Number(r.expected_reports);
    const o = Number(r.on_time_reports);
    if (Number.isFinite(e) && e > 0) expected += e;
    if (Number.isFinite(o) && o > 0) onTime += o;
  });
  const rateLabel = expected > 0 ? `${Math.round((onTime / expected) * 1000) / 10} %` : '—';
  return { expected, onTime, rateLabel };
}

const REPORT_STATUS_LABELS: Record<MonthlyActivityReport['status'], string> = {
  BROUILLON: 'Brouillon',
  SOUMIS: 'Soumis (En attente de validation)',
  VALIDE: 'Validé',
  REJETE: 'Rejeté / À corriger',
};

/**
 * Exporte un Rapport Mensuel Individuel au format PDF conforme au modèle Word Saninova_AFGHS_v2.
 */
async function buildMonthlyActivityReportPdf(
  report: MonthlyActivityReport,
  expert?: UserProfile
) {
  const [{ default: jsPDF }, autoTableModule] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const autoTable = (autoTableModule as any).default || autoTableModule;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;

  const drawRunningChrome = (pageNum: number) => {
    // En-tête documentaire fidèle au Word
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 118, 110);
    doc.text(
      'SANINOVA GLOBAL CONSULTING   |   Rapport mensuel individuel – AFGHS B09/B13',
      marginX,
      10
    );
    doc.setDrawColor(203, 213, 225);
    doc.line(marginX, 12, pageWidth - marginX, 12);

    // Pied de page fidèle au Word
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);
    doc.text(
      `Saninova Global Consulting – Usage interne – page ${pageNum}`,
      marginX,
      pageHeight - 8
    );
    doc.text(
      `Généré le ${new Date().toLocaleDateString('fr-FR')}`,
      pageWidth - marginX,
      pageHeight - 8,
      { align: 'right' }
    );
  };

  let curY = 18;

  // Titre principal
  doc.setFillColor(15, 118, 110);
  doc.rect(marginX, curY, contentWidth, 16, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text('RAPPORT MENSUEL D’ACTIVITÉS INDIVIDUEL', marginX + 4, curY + 7);
  doc.setFontSize(8.2);
  doc.setFont('helvetica', 'normal');
  doc.text(
    'Projet AFGHS – Bénin · Appui technique aux jalons B09 (rapportage LMIS) et B13 (quantification / plans de distribution)',
    marginX + 4,
    curY + 12.5
  );
  curY += 20;

  // Bloc d'identification Agent & Période
  const fullName = expert?.full_name || report.expert_name || 'Agent SaniNova';
  const title = expert?.title || report.expert_title || '';
  const zone = report.zone_or_department || expert?.base_location || expert?.assigned_departments?.join(', ') || 'National';

  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2, textColor: [30, 41, 59] },
    body: [
      [
        { content: 'Personnel :', styles: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 28 } },
        fullName,
        { content: 'Période :', styles: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 26 } },
        `${report.month_name} (${report.quarter || getFiscalQuarterFromMonth(report.period_month)})`,
      ],
      [
        { content: 'Fonction :', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        title || 'Consultant / Expert AFGHS',
        { content: 'Zone / Base :', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        zone,
      ],
      [
        { content: 'Statut :', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        REPORT_STATUS_LABELS[report.status] || report.status,
        { content: 'Soumission :', styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
        report.submission_date || 'Non soumis',
      ],
    ],
  });

  curY = ((doc as any).lastAutoTable?.finalY || curY + 25) + 6;

  const ensureSpace = (neededMm: number) => {
    if (curY + neededMm > pageHeight - 20) {
      doc.addPage();
      curY = 18;
    }
  };

  const drawSectionTitle = (label: string, subtitle?: string) => {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 118, 110);
    doc.text(label, marginX, curY);
    curY += 4.5;
    if (subtitle) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.8);
      doc.setTextColor(100, 116, 139);
      const splitSub = doc.splitTextToSize(subtitle, contentWidth);
      doc.text(splitSub, marginX, curY);
      curY += splitSub.length * 3.6 + 1;
    }
  };

  // 1. Faits marquants du mois
  drawSectionTitle(
    '1. Faits marquants du mois',
    'Ce qui a avancé, le principal résultat obtenu, le point qui mérite l’attention de la coordination.'
  );
  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 3, textColor: [15, 23, 42] },
    body: [[report.highlights?.trim() || 'Aucun fait marquant saisi.']],
  });
  curY = ((doc as any).lastAutoTable?.finalY || curY + 14) + 6;

  // 2. Activités réalisées
  drawSectionTitle('2. Activités réalisées');
  const activityRows = (report.activities || []).filter(
    a => a.code_pta || a.activity || a.location_zone || a.dates || a.result_output
  );
  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    head: [['Code PTA', 'Activité réalisée', 'Lieu / zone', 'Date(s)', 'Résultat ou produit obtenu']],
    body:
      activityRows.length > 0
        ? activityRows.map(a => [
            a.code_pta || '—',
            a.activity || '—',
            a.location_zone || '—',
            a.dates || '—',
            a.result_output || '—',
          ])
        : [['—', 'Aucune activité renseignée pour cette période.', '—', '—', '—']],
    headStyles: { fillColor: [15, 118, 110], textColor: 255, fontSize: 8, fontStyle: 'bold' },
    styles: { fontSize: 8, cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 20, fontStyle: 'bold' },
      2: { cellWidth: 32 },
      3: { cellWidth: 22 },
    },
  });
  curY = ((doc as any).lastAutoTable?.finalY || curY + 20) + 6;

  // 3. Contribution aux indicateurs
  drawSectionTitle(
    '3. Contribution aux indicateurs',
    'Ne renseigner que les indicateurs sur lesquels vous avez travaillé ce mois-ci. Sources : extraction eSIGL, historique QAT, document signé.'
  );

  // 3.1 B09
  drawSectionTitle(
    '3.1 Indicateur de milestone B09 – Rapports A7 transmis à temps (trimestriel)',
    'Calcul : rapports A7 transmis à temps / rapports attendus. Cible : >= 70 % par trimestre. Source : extraction eSIGL horodatée.'
  );
  const b09Rows = (report.b09_a7_rows || []).filter(
    r => r.department || r.health_zone || r.structure || r.expected_reports !== '' || r.on_time_reports !== '' || r.comment
  );
  const b09Totals = computeB09Totals(b09Rows);
  const b09Body =
    b09Rows.length > 0
      ? [
          ...b09Rows.map(r => [
            r.department || '—',
            r.health_zone || '—',
            r.structure || '—',
            r.expected_reports === '' ? '—' : String(r.expected_reports),
            r.on_time_reports === '' ? '—' : String(r.on_time_reports),
            computeB09RowRate(r.expected_reports, r.on_time_reports),
            r.comment || '—',
          ]),
          [
            { content: 'Sous-total de la zone / du département', colSpan: 3, styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
            { content: String(b09Totals.expected), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
            { content: String(b09Totals.onTime), styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
            { content: b09Totals.rateLabel, styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } },
            { content: '', styles: { fillColor: [241, 245, 249] } },
          ],
        ]
      : [['—', 'Non renseigné ce mois-ci', '—', '—', '—', '—', '—']];

  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    head: [['Département', 'Zone sanitaire', 'Structure (FOSA / DRZ / BZS)', 'Attendus', 'À temps', 'Taux (%)', 'Commentaire']],
    body: b09Body as any,
    headStyles: { fillColor: [17, 94, 89], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
    styles: { fontSize: 7.5, cellPadding: 2 },
  });
  curY = ((doc as any).lastAutoTable?.finalY || curY + 20) + 6;

  // 3.2 B13
  drawSectionTitle(
    '3.2 Indicateur de milestone B13 – Livrables soumis dans les délais (semestriel)',
    'Cible : 2 livrables soumis dans les délais par semestre. Sources : historique QAT, POA signés.'
  );
  const b13Rows = (report.b13_deliverable_rows || []).filter(
    r => r.deliverable || r.planned_date || r.actual_date || r.timeliness_status || r.proof
  );
  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    head: [['Livrable', 'Date prévue', 'Date réelle', 'Statut', 'Preuve (réf. QAT, POA signé...)']],
    body:
      b13Rows.length > 0
        ? b13Rows.map(r => [
            r.deliverable || '—',
            r.planned_date || '—',
            r.actual_date || '—',
            r.timeliness_status === 'A_TEMPS'
              ? 'À temps'
              : r.timeliness_status === 'EN_RETARD'
              ? 'En retard'
              : '—',
            r.proof || '—',
          ])
        : [['Non renseigné ce mois-ci', '—', '—', '—', '—']],
    headStyles: { fillColor: [55, 48, 163], textColor: 255, fontSize: 7.5, fontStyle: 'bold' },
    styles: { fontSize: 7.5, cellPadding: 2 },
  });
  curY = ((doc as any).lastAutoTable?.finalY || curY + 20) + 6;

  // 3.3 Indicateurs de suivi opérationnel
  drawSectionTitle(
    '3.3 Indicateurs de suivi opérationnel (5 pour B09, 10 pour B13)',
    '« Réalisé ce mois » : fait pendant le mois. « Cumul » : total depuis le 1er octobre 2026. « – » si non concerné.'
  );
  const opRows = mergeOperationalIndicators(report.operational_indicators);
  const opB09 = opRows.filter(i => i.group === 'B09');
  const opB13 = opRows.filter(i => i.group === 'B13');
  const opAutre = opRows.filter(i => i.group === 'AUTRE');

  const opBody: any[] = [
    [{ content: 'Suivi B09 (5 indicateurs)', colSpan: 6, styles: { fontStyle: 'bold', fillColor: [240, 253, 250], textColor: [15, 118, 110] } }],
    ...opB09.map(i => [i.code, i.label, i.target, i.realized_month || '–', i.cumulative || '–', i.comment_proof || '']),
    [{ content: 'Suivi B13 (10 indicateurs)', colSpan: 6, styles: { fontStyle: 'bold', fillColor: [238, 242, 255], textColor: [55, 48, 163] } }],
    ...opB13.map(i => [i.code, i.label, i.target, i.realized_month || '–', i.cumulative || '–', i.comment_proof || '']),
    ...opAutre.map(i => [i.code, i.label || 'Préciser', i.target || '—', i.realized_month || '–', i.cumulative || '–', i.comment_proof || '']),
  ];

  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    head: [['Code', 'Indicateur de suivi', 'Cible / échéance', 'Réalisé ce mois', 'Cumul', 'Commentaire / preuve']],
    body: opBody,
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 7.3, fontStyle: 'bold' },
    styles: { fontSize: 7.2, cellPadding: 1.8 },
    columnStyles: {
      0: { cellWidth: 18, fontStyle: 'bold' },
      3: { cellWidth: 22 },
      4: { cellWidth: 18 },
    },
  });
  curY = ((doc as any).lastAutoTable?.finalY || curY + 25) + 6;

  // 4. Difficultés rencontrées et appuis nécessaires
  drawSectionTitle('4. Difficultés rencontrées et appuis nécessaires');
  const diffRows = (report.difficulties || []).filter(
    d => d.difficulty || d.effect || d.solution || d.support_needed
  );
  autoTable(doc, {
    startY: curY,
    margin: { top: 18, right: marginX, bottom: 18, left: marginX },
    theme: 'grid',
    head: [['Difficulté', 'Effet sur les activités', 'Solution apportée ou proposée', 'Appui attendu (de qui)']],
    body:
      diffRows.length > 0
        ? diffRows.map(d => [d.difficulty || '—', d.effect || '—', d.solution || '—', d.support_needed || '—'])
        : [['Aucune difficulté signalée ce mois-ci.', '—', '—', '—']],
    headStyles: { fillColor: [180, 83, 9], textColor: 255, fontSize: 7.8, fontStyle: 'bold' },
    styles: { fontSize: 7.8, cellPadding: 2.2 },
  });
  curY = ((doc as any).lastAutoTable?.finalY || curY + 18) + 8;

  // Bloc signatures
  ensureSpace(26);
  const sigBoxW = (contentWidth - 6) / 2;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(marginX, curY, sigBoxW, 22, 1.5, 1.5, 'FD');
  doc.roundedRect(marginX + sigBoxW + 6, curY, sigBoxW, 22, 1.5, 1.5, 'FD');

  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('RÉDIGÉ ET SOUMIS PAR', marginX + 4, curY + 5);
  doc.text('VALIDATION DIRECTION / CHEF DE PROJET', marginX + sigBoxW + 10, curY + 5);

  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(fullName, marginX + 4, curY + 11.5);
  doc.text(report.validated_by || 'En attente de validation', marginX + sigBoxW + 10, curY + 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Date : ${report.submission_date || 'Brouillon'}`, marginX + 4, curY + 17.5);
  doc.text(`Date : ${report.validation_date || '—'}`, marginX + sigBoxW + 10, curY + 17.5);

  // Appliquer en-tête et pied de page sur toutes les pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawRunningChrome(p);
  }

  const safeName = fullName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const safePeriod = `${report.period_year}-${String(report.period_month).padStart(2, '0')}`;
  return {
    doc,
    fileName: `Rapport_Mensuel_${safePeriod}_${safeName}.pdf`,
  };
}

export async function exportMonthlyActivityReportToPdf(
  report: MonthlyActivityReport,
  expert?: UserProfile
) {
  const { doc, fileName } = await buildMonthlyActivityReportPdf(report, expert);
  doc.save(fileName);
}

export async function generateMonthlyActivityReportPdfBlob(
  report: MonthlyActivityReport,
  expert?: UserProfile
): Promise<Blob> {
  const { doc } = await buildMonthlyActivityReportPdf(report, expert);
  return doc.output('blob');
}

/**
 * Exporte une synthèse multi-agents des rapports mensuels vers Excel.
 */
export function exportMonthlyReportsListToExcel(
  reports: MonthlyActivityReport[],
  users: UserProfile[],
  fileLabel: string
) {
  const rows = reports.map(r => {
    const expert = users.find(u => u.id === r.expert_id);
    const activeOps = (r.operational_indicators || []).filter(
      i => (i.realized_month && i.realized_month.trim() !== '' && i.realized_month.trim() !== '–' && i.realized_month.trim() !== '-') ||
           (i.cumulative && i.cumulative.trim() !== '' && i.cumulative.trim() !== '–' && i.cumulative.trim() !== '-')
    ).length;
    const b09Totals = computeB09Totals(r.b09_a7_rows || []);
    return {
      Période: r.month_name,
      Trimestre: r.quarter || getFiscalQuarterFromMonth(r.period_month),
      Personnel: expert?.full_name || r.expert_name || r.expert_id,
      Fonction: expert?.title || r.expert_title || '',
      'Zone / Base': r.zone_or_department || expert?.base_location || '',
      Statut: REPORT_STATUS_LABELS[r.status] || r.status,
      'Date Soumission': r.submission_date || 'Non soumis',
      'Validé par': r.validated_by || '',
      'Faits marquants': r.highlights || '',
      'Nb Activités': (r.activities || []).filter(a => a.activity || a.code_pta).length,
      'A7 B09 Taux (%)': b09Totals.rateLabel,
      'Nb Livrables B13': (r.b13_deliverable_rows || []).filter(d => d.deliverable).length,
      'Indicateurs 3.3 renseignés': activeOps,
      'Nb Difficultés': (r.difficulties || []).filter(d => d.difficulty).length,
    };
  });

  exportToExcel(rows, `SANINOVA_Rapports_Activite_${fileLabel}`);
}
