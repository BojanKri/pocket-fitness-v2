import type { CheckinAssignment } from '@pf/contracts';
import { statusKey } from './checkin-utils';
import {
  cellText,
  compare,
  fmtDelta,
  periodLabel,
  type Cell,
  type Grain,
  type Period,
  type ProgressTable,
} from './progress-utils';

/**
 * PDF napretka za trenera: zaglavlje, poređenje dva perioda, tabela po danima/nedeljama/mesecima
 * (hronološki, kolona pitanja se ponavlja na svakoj strani), komentari klijenta i privatne napomene.
 * pdfmake se učitava tek na zahtev iz /vendor/pdfmake (nije u paketu aplikacije ni u prefetch-u service worker-a).
 */
export interface ProgressPdfInput {
  assignment: CheckinAssignment;
  table: ProgressTable;
  grain: Grain;
  compare: { from: string; to: string } | null;
  schedule: string;
  notes: string | null;
  lang: string;
  t: (key: string, params?: Record<string, unknown>) => string;
  /** Danas (za zaglavlje i naziv fajla). */
  today: string;
}

/** Koliko perioda staje u jednu tabelu na A4 položeno. */
export const COLUMNS_PER_PAGE = 8;

type Node = Record<string, unknown> | string | Node[];

const MUTED = '#63636b';
const LINE = '#e4e4e7';

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

const dmy = (d: string) => `${+d.slice(8, 10)}. ${+d.slice(5, 7)}. ${d.slice(0, 4)}.`;

/** Ćelija sa promenom u odnosu na prethodni period (sitno, sivo). */
function cellNode(c: Cell, grain: Grain, lang: string): Node {
  const text = cellText(c, grain, lang);
  if (c.kind === 'num' && c.delta !== null)
    return { text: [text, { text: `\n${fmtDelta(c.delta, lang)}`, fontSize: 7, color: MUTED }] };
  return { text, color: c.kind === 'empty' ? MUTED : undefined };
}

function fillText(p: Period, grain: Grain, t: ProgressPdfInput['t']): string {
  if (grain === 'day') {
    const e = p.entries[0]!;
    return t(statusKey(e.status, e.late));
  }
  const extra = [
    p.late ? `${p.late} ${t('checkins.progress.lateShort')}` : '',
    p.missed ? `${p.missed} ${t('checkins.progress.missedShort')}` : '',
  ].filter(Boolean);
  return [`${p.submitted}/${p.due}`, ...extra].join(' · ');
}

const qLabel = (q: ProgressTable['rows'][number]['q'], t: ProgressPdfInput['t']) =>
  `${q.label}${q.unit ? ` (${q.unit})` : ''}${q.removed ? ` — ${t('checkins.progress.removed')}` : ''}`;

export function buildProgressDoc(i: ProgressPdfInput): Record<string, unknown> {
  const { assignment: a, table, grain, lang, t } = i;
  const chrono = [...table.periods].reverse();
  const first = chrono[0]?.start;
  const last = table.periods[0]?.end;
  const content: Node[] = [
    { text: t('checkins.progress.pdfTitle'), style: 'eyebrow' },
    { text: `${a.client.name} — ${a.name}`, style: 'title' },
    {
      text: [
        `${i.schedule} · ${t('checkins.progress.coach')}: ${a.coach.name}`,
        first && last ? ` · ${dmy(first)} – ${dmy(last > i.today ? i.today : last)}` : '',
        ` · ${t('checkins.progress.view')}: ${t(`checkins.progress.grain.${grain}`).toLowerCase()}`,
      ].join(''),
      style: 'meta',
    },
  ];

  // Poređenje
  if (i.compare) {
    const from = table.periods.find((p) => p.key === i.compare!.from)!;
    const to = table.periods.find((p) => p.key === i.compare!.to)!;
    const rows = compare(table, from.key, to.key);
    content.push({ text: t('checkins.progress.compare'), style: 'h2' });
    content.push({
      table: {
        headerRows: 1,
        widths: [170, 150, 150, 70],
        body: [
          [
            { text: t('checkins.progress.question'), style: 'th' },
            { text: periodLabel(from, grain, lang), style: 'th' },
            { text: periodLabel(to, grain, lang), style: 'th' },
            { text: t('checkins.progress.diff'), style: 'th', alignment: 'right' },
          ],
          ...rows.map((r) => [
            qLabel(r.q, t),
            cellText(r.from, grain, lang, 2),
            cellText(r.to, grain, lang, 2),
            { text: r.diff === null ? '' : fmtDelta(r.diff, lang), alignment: 'right', bold: true },
          ]),
          [
            { text: t('checkins.progress.filled'), color: MUTED },
            { text: fillText(from, grain, t), color: MUTED },
            { text: fillText(to, grain, t), color: MUTED },
            '',
          ],
        ],
      },
      layout: 'pf',
    });
  }

  // Tabela (hronološki; promena je prema prethodnom periodu)
  const parts = chunk(chrono, COLUMNS_PER_PAGE);
  parts.forEach((ps, idx) => {
    const offset = idx * COLUMNS_PER_PAGE;
    const at = (k: number) => table.periods.length - 1 - (offset + k); // indeks u tabeli (najnoviji prvi)
    content.push({
      text: `${t(`checkins.progress.by.${grain}`)}${parts.length > 1 ? ` (${idx + 1}/${parts.length})` : ''}`,
      style: 'h2',
      pageBreak: idx > 0 || i.compare ? 'before' : undefined,
    });
    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: [140, ...ps.map(() => '*')],
        body: [
          [
            { text: t('checkins.progress.question'), style: 'th' },
            ...ps.map((p) => ({ text: periodLabel(p, grain, lang), style: 'th' })),
          ],
          ...table.rows.map((r) => [
            qLabel(r.q, t),
            ...ps.map((_, k) => cellNode(r.cells[at(k)]!, grain, lang)),
          ]),
          [
            { text: t('checkins.progress.filled'), color: MUTED },
            ...ps.map((p) => ({ text: fillText(p, grain, t), color: MUTED })),
          ],
        ],
      },
      layout: 'pf',
    });
  });

  // Komentari klijenta (tekstualni odgovori)
  const texts = table.rows
    .filter((r) => r.q.type === 'TEXT')
    .flatMap((r) =>
      r.cells.flatMap((c) => (c.kind === 'text' ? c.texts.map((x) => ({ ...x, q: r.q.label })) : [])),
    )
    .sort((x, y) => x.date.localeCompare(y.date));
  if (texts.length) {
    content.push({ text: t('checkins.progress.comments'), style: 'h2', pageBreak: 'before' });
    content.push({
      table: {
        widths: [70, 130, '*'],
        body: texts.map((x) => [{ text: dmy(x.date), color: MUTED }, { text: x.q, color: MUTED }, x.text]),
      },
      layout: 'pf',
    });
  }

  if (i.notes?.trim()) {
    content.push({
      text: t('checkins.progress.notes'),
      style: 'h2',
      pageBreak: texts.length ? undefined : 'before',
    });
    content.push({ text: i.notes.trim(), style: 'notes' });
  }

  return {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [36, 36, 36, 40],
    info: { title: `${a.client.name} — ${a.name}`, creator: 'Pocket Fitness' },
    defaultStyle: { font: 'Roboto', fontSize: 9, lineHeight: 1.15 },
    styles: {
      eyebrow: { fontSize: 8, color: MUTED, bold: true, characterSpacing: 0.6 },
      title: { fontSize: 16, bold: true, margin: [0, 2, 0, 2] },
      meta: { fontSize: 9, color: MUTED, margin: [0, 0, 0, 10] },
      h2: { fontSize: 11, bold: true, margin: [0, 12, 0, 6] },
      th: { bold: true, color: MUTED, fontSize: 8 },
      notes: { fontSize: 10 },
    },
    content,
    footer: (page: number, pages: number) => ({
      columns: [
        {
          text: `Pocket Fitness · ${t('checkins.progress.generated', { date: dmy(i.today) })}`,
          color: MUTED,
        },
        { text: `${page}/${pages}`, alignment: 'right', color: MUTED },
      ],
      fontSize: 7,
      margin: [36, 12, 36, 0],
    }),
  };
}

/** "napredak-mina-markovic-dnevni-check-in-2026-12-05.pdf" */
export function pdfFileName(prefix: string, i: Pick<ProgressPdfInput, 'assignment' | 'today'>): string {
  const slug = `${prefix} ${i.assignment.client.name} ${i.assignment.name}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'dj')
    .replace(/Đ/g, 'Dj')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${slug}-${i.today}.pdf`;
}

// ---------- Učitavanje biblioteke i izlaz ----------

interface PdfMake {
  fonts: Record<string, Record<string, string>>;
  tableLayouts: Record<string, unknown>;
  createPdf(doc: Record<string, unknown>): { getBlob(): Promise<Blob> };
}

let loading: Promise<PdfMake> | null = null;

function loadPdfMake(): Promise<PdfMake> {
  loading ??= new Promise<PdfMake>((resolve, reject) => {
    const w = window as unknown as { pdfMake?: PdfMake };
    if (w.pdfMake) return resolve(w.pdfMake);
    const s = document.createElement('script');
    s.src = '/vendor/pdfmake/pdfmake.min.js';
    s.async = true;
    s.onload = () => (w.pdfMake ? resolve(w.pdfMake) : reject(new Error('pdfmake not loaded')));
    s.onerror = () => reject(new Error('pdfmake not loaded'));
    document.head.appendChild(s);
  }).then((pdf) => {
    const font = (f: string) => new URL(`/vendor/pdfmake/fonts/${f}`, location.origin).href;
    pdf.fonts = {
      Roboto: {
        normal: font('Roboto-Regular.ttf'),
        bold: font('Roboto-Medium.ttf'),
        italics: font('Roboto-Regular.ttf'),
        bolditalics: font('Roboto-Medium.ttf'),
      },
    };
    pdf.tableLayouts = {
      ...pdf.tableLayouts,
      pf: {
        hLineWidth: (i: number) => (i === 0 ? 0 : 0.5),
        vLineWidth: () => 0,
        hLineColor: () => LINE,
        paddingLeft: () => 4,
        paddingRight: () => 4,
        paddingTop: () => 4,
        paddingBottom: () => 4,
      },
    };
    return pdf;
  });
  loading.catch(() => (loading = null));
  return loading;
}

/** Pravi PDF; na telefonu ga nudi za deljenje, inače preuzima. */
export async function exportProgressPdf(
  input: ProgressPdfInput,
  fileName: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const pdf = await loadPdfMake();
  const blob = await pdf.createPdf(buildProgressDoc(input)).getBlob();
  const file = new File([blob], fileName, { type: 'application/pdf' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return 'shared';
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return 'cancelled';
      // Deljenje nije uspelo – preuzmi.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return 'downloaded';
}
