import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ClassSummary, Exam, GradedPaper, Student } from '../types';
import { PKR_PER_USD } from './grading';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildExamResultsCsv(
  exam: Exam,
  papers: GradedPaper[],
  studentsByRoll: Record<string, Student>
): string {
  const headers = [
    'Roll Number',
    'Student Name',
    'Class',
    'Subject',
    'Exam',
    'Criteria Version',
    'Section A (OMR)',
    'AI Original Total',
    'Teacher Final Total',
    'Max Marks',
    'Percentage',
    'Teacher Overrides',
    'Flagged Questions',
    'Status',
    'AI Cost (USD)',
    'AI Cost (PKR)',
  ];

  const rows = papers.map((p) => {
    const student = studentsByRoll[p.rollNumber];
    const pct = p.maxMarks > 0 ? ((p.teacherTotal / p.maxMarks) * 100).toFixed(1) : '0.0';
    const pkr = (p.estimatedCostUsd * PKR_PER_USD).toFixed(2);
    return [
      p.rollNumber,
      student?.fullName || 'Unregistered Student',
      student?.className || '-',
      exam.subjectName,
      exam.title,
      `v${p.criteriaVersionNumber}`,
      `${p.omrMarks}/${p.omrTotal}`,
      p.aiTotal,
      p.teacherTotal,
      p.maxMarks,
      `${pct}%`,
      p.overrideCount,
      p.flaggedCount,
      p.status,
      p.estimatedCostUsd.toFixed(5),
      pkr,
    ].map(escapeCsvCell);
  });

  return [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export function downloadCsvFile(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportExamResultsPdf(
  exam: Exam,
  papers: GradedPaper[],
  studentsByRoll: Record<string, Student>,
  summary: ClassSummary
): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Teach Matric — Sindh Board Exam Result Sheet', 40, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(80);
  doc.text(
    `${exam.title}  |  Subject: ${exam.subjectName}  |  Term: ${exam.term}  |  Criteria: v${exam.criteriaVersionNumber}`,
    40,
    62
  );
  doc.text(
    `Papers: ${summary.paperCount}  |  Average: ${summary.average}/${exam.totalMarks}  |  Highest: ${summary.highest}  |  Lowest: ${summary.lowest}  |  Flagged: ${summary.flaggedPapers}  |  AI Agreement: ${summary.aiAgreementRate}%  |  Est. AI Cost: $${summary.totalCostUsd.toFixed(4)} (PKR ${summary.totalCostPkr.toFixed(2)})`,
    40,
    78
  );

  const tableRows = papers.map((p) => {
    const student = studentsByRoll[p.rollNumber];
    const pct = p.maxMarks > 0 ? `${((p.teacherTotal / p.maxMarks) * 100).toFixed(1)}%` : '0%';
    return [
      p.rollNumber,
      student?.fullName || 'Unregistered',
      student?.className || '-',
      `${p.omrMarks}/${p.omrTotal}`,
      String(p.aiTotal),
      String(p.teacherTotal),
      String(p.maxMarks),
      pct,
      String(p.overrideCount),
      p.flaggedCount > 0 ? `${p.flaggedCount} flagged` : 'Clear',
      `v${p.criteriaVersionNumber}`,
    ];
  });

  autoTable(doc, {
    startY: 96,
    head: [
      [
        'Roll No',
        'Student Name',
        'Class',
        'Sec A (OMR)',
        'AI Total',
        'Final Total',
        'Max',
        '%',
        'Overrides',
        'Review',
        'Criteria',
      ],
    ],
    body: tableRows,
    theme: 'grid',
    styles: {
      fontSize: 9,
      textColor: [15, 15, 15],
      lineColor: [215, 215, 215],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [15, 15, 15],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
  });

  const safeName = exam.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`teach-matric-${safeName}-results.pdf`);
}

export function exportStudentMarksheetPdf(
  exam: Exam,
  paper: GradedPaper,
  student?: Student
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('Teach Matric — Individual Checked Paper Report', 40, 46);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(70);
  doc.text(`Exam: ${exam.title} (${exam.subjectName} — ${exam.term})`, 40, 66);
  doc.text(
    `Roll No: ${paper.rollNumber}   |   Student: ${student?.fullName || 'Unregistered'}   |   Class: ${student?.className || '-'}`,
    40,
    82
  );
  doc.text(
    `Final Total: ${paper.teacherTotal} / ${paper.maxMarks}   |   AI Original Total: ${paper.aiTotal}   |   Section A OMR: ${paper.omrMarks}/${paper.omrTotal}   |   Criteria: v${paper.criteriaVersionNumber}`,
    40,
    98
  );

  const rows = paper.questions.map((q) => [
    `Sec ${q.section} - ${q.questionNumber}`,
    String(q.totalMarks),
    String(q.aiMarks),
    String(q.teacherMarks),
    q.needsReview ? 'Flagged' : q.aiMarks !== q.teacherMarks ? 'Edited' : 'Verified',
    q.teacherRemark,
  ]);

  autoTable(doc, {
    startY: 118,
    head: [['Question', 'Max', 'AI Marks', 'Final Marks', 'Status', 'Remark']],
    body: rows,
    theme: 'grid',
    styles: {
      fontSize: 9,
      textColor: [15, 15, 15],
      lineColor: [215, 215, 215],
      lineWidth: 0.5,
      cellPadding: 6,
    },
    headStyles: {
      fillColor: [15, 15, 15],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      5: { cellWidth: 220 },
    },
  });

  doc.save(`teach-matric-roll-${paper.rollNumber}-${exam.subjectId}.pdf`);
}
