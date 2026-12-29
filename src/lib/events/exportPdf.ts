import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type Color } from "pdf-lib";
import { headersFor, rowFor, type ClassBlock, type Variant } from "@/lib/events/exportWorkbook";
import type { Statement, RiderBreakdown } from "@/lib/events/billing";
import type { DayResultClass } from "@/lib/events/dayResults";

const PAGE_W = 612; // US Letter, points
const PAGE_H = 792;
const M = 40;
const ROW = 18;
const SIZE = 8; // list row font (2pt smaller than before)
const MIN_SIZE = 5;

const COLW: Record<Variant, number[]> = {
  impresion: [0.8, 3, 3.5, 2.6, 1.6],
  results: [0.8, 2.8, 3.2, 2.2, 0.8, 3],
  steward: [1, 3, 3.5, 2.6, 0.7, 0.7],
};

type HeaderOpts = {
  eventName: string;
  title?: string;
  subtitle?: string;
  datesText?: string;
  listLabel?: string;
  logo?: string | null;
};

// Center text in a column; shrink the font (to MIN_SIZE) only when needed.
function drawRow(
  page: PDFPage,
  cells: (string | number)[],
  yTop: number,
  font: PDFFont,
  colX: number[],
  colW: number[],
  color: Color,
  rowH: number = ROW
) {
  cells.forEach((t, i) => {
    let s = String(t ?? "");
    const maxW = colW[i] - 4;
    let size = SIZE;
    while (size > MIN_SIZE && font.widthOfTextAtSize(s, size) > maxW) size -= 0.5;
    while (s.length > 1 && font.widthOfTextAtSize(s, size) > maxW) s = s.slice(0, -1);
    const tw = font.widthOfTextAtSize(s, size);
    const baseline = (rowH + size * 0.7) / 2;
    page.drawText(s, { x: colX[i] + (colW[i] - tw) / 2, y: PAGE_H - yTop - baseline, size, font, color });
  });
}

function hline(page: PDFPage, yTop: number, style: "solid" | "dotted", left: number, right: number, color: Color) {
  page.drawLine({
    start: { x: left, y: PAGE_H - yTop },
    end: { x: right, y: PAGE_H - yTop },
    thickness: style === "solid" ? 1 : 0.6,
    color,
    dashArray: style === "dotted" ? [1, 2] : undefined,
  });
}

function colsFromWeights(weights: number[], left: number, right: number) {
  const total = right - left;
  const sum = weights.reduce((a, b) => a + b, 0);
  const colW = weights.map((w) => (w / sum) * total);
  const colX: number[] = [];
  let acc = left;
  for (const w of colW) {
    colX.push(acc);
    acc += w;
  }
  return { colW, colX };
}

// Shared: create the document, fonts, logo and the per-page branded header.
async function createBrandedDoc(h: HeaderOpts) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontB = await pdf.embedFont(StandardFonts.HelveticaBold);
  const black = rgb(0, 0, 0);
  const gray = rgb(0.35, 0.35, 0.35);
  const left = M;
  const right = PAGE_W - M;

  let logoImg: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  let logoDims = { w: 0, h: 0 };
  if (h.logo && h.logo.startsWith("data:image/")) {
    try {
      const base64 = h.logo.slice(h.logo.indexOf(",") + 1);
      const bytes = Buffer.from(base64, "base64");
      logoImg = /^data:image\/png/.test(h.logo) ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const scale = Math.min(44 / logoImg.height, 130 / logoImg.width);
      logoDims = { w: logoImg.width * scale, h: logoImg.height * scale };
    } catch {
      logoImg = null;
    }
  }

  function drawPageHeader(page: PDFPage): number {
    if (logoImg) {
      page.drawImage(logoImg, { x: left, y: PAGE_H - M - logoDims.h, width: logoDims.w, height: logoDims.h });
    }
    const centerX = (left + right) / 2;
    const centered = (text: string, size: number, f: PDFFont, color: Color, ty: number) => {
      const tw = f.widthOfTextAtSize(text, size);
      page.drawText(text, { x: centerX - tw / 2, y: PAGE_H - ty - size + 1, size, font: f, color });
    };
    let ty = M;
    const title = (h.title && h.title.trim()) || h.eventName;
    centered(title, 15, fontB, black, ty);
    ty += 20;
    if (h.subtitle && h.subtitle.trim()) {
      centered(h.subtitle, 10, font, gray, ty);
      ty += 14;
    }
    if (h.datesText && h.datesText.trim()) {
      centered(h.datesText, 10, font, gray, ty);
      ty += 14;
    }
    const headerBottom = Math.max(M + logoDims.h, ty);
    page.drawLine({
      start: { x: left, y: PAGE_H - headerBottom - 4 },
      end: { x: right, y: PAGE_H - headerBottom - 4 },
      thickness: 0.8,
      color: gray,
    });
    return headerBottom + 12;
  }

  return { pdf, font, fontB, black, gray, left, right, drawPageHeader };
}

// Per-class lists (Resultados / Steward / Público). pageBreaks=false flows
// classes continuously (saves paper); true puts each class on its own page.
export async function buildDayPdf(opts: {
  eventName: string;
  day: string;
  classes: ClassBlock[];
  variant: Variant;
  pageBreaks?: boolean;
  title?: string;
  subtitle?: string;
  datesText?: string;
  listLabel?: string;
  logo?: string | null;
}): Promise<Buffer> {
  const { classes, variant } = opts;
  const pageBreaks = opts.pageBreaks ?? true;
  const headers = headersFor(variant);
  const isWrite = variant !== "impresion";

  const d = await createBrandedDoc(opts);
  const { colW, colX } = colsFromWeights(COLW[variant], d.left, d.right);

  // Compact per-class layout: a single small title line + tighter rows. Write
  // variants (results/steward) keep a touch more row height for handwriting.
  const TITLE_SIZE = 9;
  const TITLE_ADV = 14;
  const ROWH = isWrite ? 15 : 13;

  let page!: PDFPage;
  let yTop = 0;
  const newPage = () => {
    page = d.pdf.addPage([PAGE_W, PAGE_H]);
    yTop = d.drawPageHeader(page);
  };
  newPage();

  const drawHeaderRow = () => {
    drawRow(page, headers, yTop, d.fontB, colX, colW, d.black, ROWH);
    hline(page, yTop + ROWH, "solid", d.left, d.right, d.black);
    yTop += ROWH;
  };

  classes.forEach((cb, ci) => {
    if (ci > 0) {
      if (pageBreaks) {
        newPage();
      } else {
        const needed = TITLE_ADV + ROWH + ROWH + 4;
        if (yTop + needed > PAGE_H - M) newPage();
        else yTop += 8;
      }
    }

    page.drawText(`Prueba ${cb.index} · ${cb.height}`, { x: d.left, y: PAGE_H - yTop - TITLE_SIZE, size: TITLE_SIZE, font: d.fontB, color: d.black });
    yTop += TITLE_ADV;

    drawHeaderRow();

    cb.order.forEach((e, i) => {
      if (yTop + ROWH > PAGE_H - M) {
        newPage();
        page.drawText(`Prueba ${cb.index} (cont.) · ${cb.height}`, { x: d.left, y: PAGE_H - yTop - TITLE_SIZE, size: TITLE_SIZE, font: d.fontB, color: d.black });
        yTop += TITLE_ADV;
        drawHeaderRow();
      }
      drawRow(page, rowFor(variant, e.startNo ?? i + 1, e), yTop, d.font, colX, colW, d.black, ROWH);
      if (isWrite) hline(page, yTop + ROWH, "dotted", d.left, d.right, d.gray);
      yTop += ROWH;
    });
  });

  return Buffer.from(await d.pdf.save());
}

// Per-club billing statement (Estado de Cuenta): each rider's participations
// with the amount owed, a per-rider total, then the club's charges breakdown.
// Paginates within a club so long lists never clip.
export type StatementClub = {
  clubName: string;
  contact?: string;
  riders: RiderBreakdown[];
  stmt: Statement;
};

export async function buildStatementsPdf(opts: {
  eventName: string;
  title?: string;
  subtitle?: string;
  datesText?: string;
  logo?: string | null;
  clubs: StatementClub[];
}): Promise<Buffer> {
  const d = await createBrandedDoc(opts);
  const money = (n: number) => `$${Number(n || 0).toLocaleString("es-MX")}`;
  const bottom = PAGE_H - M;

  opts.clubs.forEach((club) => {
    let page = d.pdf.addPage([PAGE_W, PAGE_H]);
    let yTop = d.drawPageHeader(page);

    const drawClubTitle = (cont: boolean) => {
      page.drawText(club.clubName + (cont ? " (cont.)" : ""), { x: d.left, y: PAGE_H - yTop - 14, size: 14, font: d.fontB, color: d.black });
      const lbl = "Estado de Cuenta";
      const lblW = d.fontB.widthOfTextAtSize(lbl, 11);
      page.drawText(lbl, { x: d.right - lblW, y: PAGE_H - yTop - 13, size: 11, font: d.fontB, color: d.gray });
      yTop += 20;
    };

    drawClubTitle(false);
    if (club.contact) {
      page.drawText(club.contact, { x: d.left, y: PAGE_H - yTop - 11, size: 9, font: d.font, color: d.gray });
      yTop += 16;
    }
    yTop += 8;

    const newPage = (cont: boolean) => {
      page = d.pdf.addPage([PAGE_W, PAGE_H]);
      yTop = d.drawPageHeader(page);
      drawClubTitle(cont);
      yTop += 4;
    };
    const flow = (needed: number) => { if (yTop + needed > bottom) newPage(true); };

    // A label on the left and a right-aligned amount, advancing yTop.
    const pairRow = (leftText: string, rightText: string, size: number, font: typeof d.font, color: Color, indent = 0) => {
      page.drawText(leftText, { x: d.left + indent, y: PAGE_H - yTop - size, size, font, color });
      const vw = font.widthOfTextAtSize(rightText, size);
      page.drawText(rightText, { x: d.right - vw, y: PAGE_H - yTop - size, size, font, color });
      yTop += size + 4;
    };

    // Per-rider blocks.
    club.riders.forEach((r) => {
      const blockH = 16 + r.lines.length * 13 + (r.nomination > 0 ? 13 : 0) + 6;
      flow(blockH);
      pairRow(r.rider.toUpperCase(), money(r.total), 11, d.fontB, d.black);
      for (const l of r.lines) {
        const tags = [l.discount ? "desc." : "", l.isExtemp ? "EXT" : "", l.cancelled ? "CANCELADA" : ""].filter(Boolean).join(" · ");
        const detail = `${l.horse} · ${l.height} ${l.section} · ${(l.days ?? []).join("+") || "—"}${tags ? " · " + tags : ""}`;
        pairRow(detail, l.cancelled && l.amount === 0 ? "—" : money(l.amount), 9, d.font, d.gray, 14);
      }
      if (r.nomination > 0) pairRow("Nominación", money(r.nomination), 9, d.font, d.gray, 14);
      hline(page, yTop + 2, "dotted", d.left, d.right, d.gray);
      yTop += 8;
    });

    // Charges breakdown (kept together on one page).
    const lineItem = (labelText: string, value: string, bold = false, sizeOverride?: number) => {
      const f = bold ? d.fontB : d.font;
      const size = sizeOverride ?? (bold ? 12 : 10);
      page.drawText(labelText, { x: d.left, y: PAGE_H - yTop - size, size, font: f, color: d.black });
      const vw = f.widthOfTextAtSize(value, size);
      page.drawText(value, { x: d.right - vw, y: PAGE_H - yTop - size, size, font: f, color: d.black });
      yTop += size + 8;
    };
    const s = club.stmt;
    flow(24 + 6 * 18 + 20);
    yTop += 12;
    hline(page, yTop, "solid", d.left, d.right, d.gray);
    yTop += 8;
    lineItem(`Inscripciones (${s.starts} salida${s.starts === 1 ? "" : "s"})`, money(s.entryFeesFull));
    if (s.entryDiscount > 0) lineItem(`Descuento Instructor (${s.discountStarts})`, "-" + money(s.entryDiscount));
    lineItem("Total pruebas", money(s.entryFeesFull - s.entryDiscount), true, 10);
    lineItem(`Total Nominaciones (${s.nominationRiders})`, money(s.nominationFees), true, 10);
    yTop += 2;
    hline(page, yTop, "solid", d.left, d.right, d.black);
    yTop += 8;
    lineItem("Total", money(s.total), true);
  });

  return Buffer.from(await d.pdf.save());
}

// Public results sheet: per class, the computed ranking (place, club, rider,
// horse, section, result). Flows across pages; repeats the class header.
export type ResultsClass = {
  index: number;
  height: string;
  note?: string; // e.g. ideal-time window shown under the class title
  rows: Array<{ place: number | null; club: string; rider: string; horse: string; section: string; resultado: string }>;
};

export async function buildResultsPdf(opts: {
  eventName: string;
  day: string;
  classes: ResultsClass[];
  title?: string;
  subtitle?: string;
  datesText?: string;
  logo?: string | null;
}): Promise<Buffer> {
  const d = await createBrandedDoc(opts);
  const headers = ["Lugar", "Club", "Jinete", "Caballo", "Secc.", "Resultado"];
  const { colW, colX } = colsFromWeights([0.9, 3, 3, 2.6, 1.4, 2.4], d.left, d.right);
  const bottom = PAGE_H - M;

  let page!: PDFPage;
  let yTop = 0;
  const newPage = () => {
    page = d.pdf.addPage([PAGE_W, PAGE_H]);
    yTop = d.drawPageHeader(page);
    page.drawText(`Resultados · ${opts.day}`, { x: d.left, y: PAGE_H - yTop - 12, size: 11, font: d.fontB, color: d.gray });
    yTop += 20;
  };
  newPage();

  opts.classes.forEach((cb, ci) => {
    if (ci > 0) yTop += 10;
    if (yTop + 22 + (cb.note ? 14 : 0) + ROW + ROW > bottom) newPage();
    page.drawText(`Prueba ${cb.index} · ${cb.height}`, { x: d.left, y: PAGE_H - yTop - 12, size: 11, font: d.fontB, color: d.black });
    yTop += 18;
    if (cb.note) {
      page.drawText(cb.note, { x: d.left, y: PAGE_H - yTop - 10, size: 9, font: d.font, color: d.gray });
      yTop += 14;
    }
    yTop += 2;
    drawRow(page, headers, yTop, d.fontB, colX, colW, d.black);
    hline(page, yTop + ROW, "solid", d.left, d.right, d.black);
    yTop += ROW;

    cb.rows.forEach((r) => {
      if (yTop + ROW > bottom) {
        newPage();
        page.drawText(`Prueba ${cb.index} (cont.) · ${cb.height}`, { x: d.left, y: PAGE_H - yTop - 12, size: 11, font: d.fontB, color: d.black });
        yTop += 20;
        drawRow(page, headers, yTop, d.fontB, colX, colW, d.black);
        hline(page, yTop + ROW, "solid", d.left, d.right, d.black);
        yTop += ROW;
      }
      const color = r.place == null ? d.gray : d.black;
      drawRow(page, [r.place ?? "—", r.club, r.rider, r.horse, r.section, r.resultado], yTop, d.font, colX, colW, color);
      hline(page, yTop + ROW, "dotted", d.left, d.right, d.gray);
      yTop += ROW;
    });
  });

  return Buffer.from(await d.pdf.save());
}

// Flat overview: one continuous table, one row per entry for the whole day in
// running order. Columns: #, Altura, Sección, Jinete, Caballo, Club.
export async function buildMasterListPdf(opts: {
  eventName: string;
  day: string;
  classes: ClassBlock[];
  title?: string;
  subtitle?: string;
  datesText?: string;
  listLabel?: string;
  logo?: string | null;
}): Promise<Buffer> {
  const d = await createBrandedDoc(opts);
  const headers = ["#", "Altura", "Sección", "Jinete", "Caballo", "Club"];
  const { colW, colX } = colsFromWeights([0.7, 1.4, 1.6, 3, 2.6, 3.2], d.left, d.right);

  let page!: PDFPage;
  let yTop = 0;
  const startPage = () => {
    page = d.pdf.addPage([PAGE_W, PAGE_H]);
    yTop = d.drawPageHeader(page);
    drawRow(page, headers, yTop, d.fontB, colX, colW, d.black);
    hline(page, yTop + ROW, "solid", d.left, d.right, d.black);
    yTop += ROW;
  };
  startPage();

  for (const cb of opts.classes) {
    for (const e of cb.order) {
      if (yTop + ROW > PAGE_H - M) startPage();
      drawRow(page, [cb.index, cb.height, e.section || "", e.rider, e.horse, e.club], yTop, d.font, colX, colW, d.black);
      hline(page, yTop + ROW, "dotted", d.left, d.right, d.gray);
      yTop += ROW;
    }
  }

  return Buffer.from(await d.pdf.save());
}

export async function buildDetailedResultsPdf(opts: {
  eventName: string;
  days: { day: string; classes: DayResultClass[] }[];
  title?: string;
  subtitle?: string;
  datesText?: string;
  logo?: string | null;
}): Promise<Buffer> {
  const d = await createBrandedDoc(opts);
  const bottom = PAGE_H - M - 14;
  const LINE = 15;
  const band = rgb(0.93, 0.95, 0.97);

  let page!: PDFPage;
  let yTop = 0;
  let currentDay = "";

  const text = (value: string, x: number, size: number, font: PDFFont, color: Color) =>
    page.drawText(value, { x, y: PAGE_H - yTop - size, size, font, color });

  const newPage = () => {
    page = d.pdf.addPage([PAGE_W, PAGE_H]);
    yTop = d.drawPageHeader(page);
    text(`Resultados · ${currentDay}`, d.left, 11, d.fontB, d.gray);
    yTop += 20;
    page.drawText("Faltas con penalización de tiempo: total (obstáculo+tiempo). RM suma 6 s al tiempo.", {
      x: d.left,
      y: M - 12,
      size: 7,
      font: d.font,
      color: d.gray,
    });
  };

  for (const { day, classes } of opts.days) {
    currentDay = day;
    newPage();

    classes.forEach((c, ci) => {
      const base = c.combined ? ["Lugar", "Club", "Jinete", "Caballo", "Secc."] : ["Lugar", "Club", "Jinete", "Caballo"];
      const baseWeights = c.combined ? [30, 88, 118, 88, 34] : [30, 98, 128, 98];
      const detailWeights = c.detailColumns.map((col) => (col.label === "Faltas" ? 40 : 38));
      const { colW, colX } = colsFromWeights([...baseWeights, ...detailWeights], d.left, d.right);
      const grouped = c.detailColumns.some((col) => col.group);

      const drawTitle = (cont: boolean) => {
        const suffix = cont ? " (cont.)" : c.finished ? "" : " (en progreso)";
        text(`Prueba ${c.index} · ${c.height}${suffix}`, d.left, 11, d.fontB, d.black);
        yTop += 16;
        if (!cont && c.detailNote) {
          text(c.detailNote, d.left, 8, d.font, d.gray);
          yTop += 13;
        }
      };

      const drawHead = () => {
        if (grouped) {
          let i = 0;
          while (i < c.detailColumns.length) {
            const group = c.detailColumns[i].group;
            let end = i;
            while (end + 1 < c.detailColumns.length && c.detailColumns[end + 1].group === group) end += 1;
            const from = colX[base.length + i];
            const to = colX[base.length + end] + colW[base.length + end];
            const w = d.fontB.widthOfTextAtSize(group, 7.5);
            text(group, from + (to - from - w) / 2, 7.5, d.fontB, d.gray);
            page.drawLine({
              start: { x: from + 3, y: PAGE_H - yTop - 10 },
              end: { x: to - 3, y: PAGE_H - yTop - 10 },
              thickness: 0.5,
              color: d.gray,
            });
            i = end + 1;
          }
          yTop += 11;
        }
        drawRow(page, [...base, ...c.detailColumns.map((col) => col.label)], yTop, d.fontB, colX, colW, d.black, LINE);
        hline(page, yTop + LINE, "solid", d.left, d.right, d.black);
        yTop += LINE;
      };

      const drawSection = (section: string) => {
        page.drawRectangle({ x: d.left, y: PAGE_H - yTop - LINE, width: d.right - d.left, height: LINE, color: band });
        page.drawText(section, { x: d.left + 5, y: PAGE_H - yTop - 10.5, size: 8, font: d.fontB, color: d.black });
        yTop += LINE;
      };

      const opening = 16 + (c.detailNote ? 13 : 0) + (grouped ? 11 : 0) + LINE * 3;
      if (ci > 0) yTop += 14;
      if (yTop + opening > bottom) newPage();
      drawTitle(false);
      drawHead();

      let section: string | null = null;
      for (const r of c.rows) {
        const opensSection = !c.combined && r.section !== section;
        if (yTop + LINE * (opensSection ? 2 : 1) > bottom) {
          newPage();
          drawTitle(true);
          drawHead();
          if (!c.combined && !opensSection && r.section) drawSection(`${r.section} (cont.)`);
        }
        if (opensSection) {
          section = r.section;
          if (r.section) drawSection(r.section);
        }
        const place = r.place ?? (r.status !== "OK" ? r.status : "—");
        const color = r.place == null ? d.gray : d.black;
        const cells = c.combined
          ? [place, r.club, r.rider, r.horse, r.section, ...r.detail]
          : [place, r.club, r.rider, r.horse, ...r.detail];
        drawRow(page, cells.slice(0, 1), yTop, d.fontB, colX, colW, color, LINE);
        drawRow(page, cells.slice(1), yTop, d.font, colX.slice(1), colW.slice(1), color, LINE);
        hline(page, yTop + LINE, "dotted", d.left, d.right, d.gray);
        yTop += LINE;
      }
    });
  }

  return Buffer.from(await d.pdf.save());
}
