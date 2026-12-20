"use server";

import { revalidatePath } from "next/cache";
import { PDFDocument } from "pdf-lib";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ocrSpacePdf } from "@/lib/ocr/ocrspace";
import { extractFechaResultadoYYYYMMDD, extractOrdenServicio, parseSenasicaCoggins } from "@/lib/labs/cogginsSenasica";
import { matchCoggins, type Candidate, type HorseLite } from "@/lib/labs/cogginsMatch";
import { fetchAllPages } from "@/lib/db/fetchAllPages";

const BUCKET = "lab-pdfs";
const TEST_TYPE = "AIE";
const VALID_DAYS = 180;
const MAX_BYTES = 10 * 1024 * 1024;

const ROW_COLS =
  "id,batch_id,club_id,storage_path,orden_servicio,raw_horse_name,chip,reg_number,result,test_date,horse_id,match_kind,candidates,flags,sex,age,breed,created_at";

export type ImportRow = {
  id: string;
  batch_id: string;
  club_id: string;
  storage_path: string | null;
  orden_servicio: string | null;
  raw_horse_name: string | null;
  chip: string | null;
  reg_number: string | null;
  result: string | null;
  test_date: string | null;
  horse_id: string | null;
  match_kind: "matched" | "ambiguous" | "unmatched";
  candidates: Candidate[] | null;
  flags: string[];
  sex: string | null;
  age: number | null;
  breed: string | null;
};

export type ImportBatch = {
  batchId: string;
  clubId: string;
  testDate: string | null;
  ordenServicio: string | null;
  pagesTotal: number | null;
  pagesRead: number;
  alreadyImported: boolean;
  rows: ImportRow[];
  horses: ClubHorse[];
};

export type ClubHorse = HorseLite & { club_id: string };

export type CommitSummary = { saved: number; positives: number; skipped: number; renewed: number; older: number };

type Res<T> = { ok: true; data: T } | { ok: false; message: string };

const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function titleCase(name: string) {
  return name
    .toLowerCase()
    .split(/\s+/)
    .map((w) => (w.length <= 4 && !/[aeiouáéíóú]/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

const PAGES_PER_CHUNK = 3;
const PARALLEL = 3;

async function splitPdf(source: PDFDocument): Promise<Buffer[]> {
  const total = source.getPageCount();
  if (total <= PAGES_PER_CHUNK) return [Buffer.from(await source.save())];
  const chunks: Buffer[] = [];
  for (let start = 0; start < total; start += PAGES_PER_CHUNK) {
    const doc = await PDFDocument.create();
    const idx = Array.from({ length: Math.min(PAGES_PER_CHUNK, total - start) }, (_, i) => start + i);
    for (const page of await doc.copyPages(source, idx)) doc.addPage(page);
    chunks.push(Buffer.from(await doc.save()));
  }
  return chunks;
}

async function ocrInChunks(buffer: Buffer, source: PDFDocument | null, filename: string, apiKey: string) {
  const chunks = source ? await splitPdf(source).catch(() => [buffer]) : [buffer];
  const results: { text: string; pagesRead: number }[] = new Array(chunks.length);
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const batch = chunks.slice(i, i + PARALLEL);
    const out = await Promise.all(
      batch.map((pdfBuffer, j) =>
        ocrSpacePdf({ pdfBuffer, filename: chunks.length > 1 ? `p${i + j + 1}-${filename}` : filename, apiKey }).catch((e) => {
          throw new Error(`No se pudo leer la parte ${i + j + 1} de ${chunks.length}: ${e instanceof Error ? e.message : "error"}`);
        })
      )
    );
    out.forEach((r, j) => (results[i + j] = r));
  }
  return { text: results.map((r) => r.text).join("\n"), pagesRead: results.reduce((n, r) => n + r.pagesRead, 0) };
}

async function ctx() {
  const c = await requireClubAdmin();
  return c;
}

async function loadRow(rowId: string) {
  const c = await ctx();
  const { data, error } = await supabaseAdmin.from("horse_tests_ocr_staging").select(ROW_COLS).eq("id", rowId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Renglón no encontrado.");
  if (!c.isAdmin && data.club_id !== c.clubId) throw new Error("Sin acceso a este renglón.");
  return { c, row: data as ImportRow };
}

async function loadBatch(batchId: string) {
  const c = await ctx();
  const { data, error } = await supabaseAdmin
    .from("horse_tests_ocr_staging")
    .select(ROW_COLS)
    .eq("batch_id", batchId)
    .is("committed_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as ImportRow[];
  if (!rows.length) throw new Error("Importación no encontrada o ya guardada.");
  if (rows.some((r) => !r.club_id || (!c.isAdmin && r.club_id !== c.clubId))) throw new Error("Sin acceso a esta importación.");
  return { c, rows };
}

export async function previewCogginsAction(formData: FormData): Promise<Res<ImportBatch>> {
  try {
    const c = await ctx();
    const clubId = c.isAdmin ? String(formData.get("club_id") ?? "") || null : c.clubId;
    if (!clubId) return fail("Seleccione un club.");

    const file = formData.get("file");
    if (!(file instanceof File) || !file.size) return fail("Seleccione el PDF de SENASICA.");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return fail("El archivo debe ser PDF.");
    if (file.size > MAX_BYTES) return fail("El PDF pesa más de 10 MB.");

    const apiKey = process.env.OCR_SPACE_API_KEY;
    if (!apiKey) return fail("Falta OCR_SPACE_API_KEY en el servidor.");

    const buffer = Buffer.from(await file.arrayBuffer());

    let source: PDFDocument | null = null;
    try {
      source = await PDFDocument.load(buffer, { ignoreEncryption: true });
    } catch {
      source = null;
    }
    const pagesTotal = source ? source.getPageCount() : null;

    const safeName = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
    const storagePath = `${clubId}/${Date.now()}-${safeName}`;
    const up = await supabaseAdmin.storage.from(BUCKET).upload(storagePath, buffer, { contentType: "application/pdf", upsert: false });
    if (up.error)
      return fail(
        /exceeded the maximum allowed size/i.test(up.error.message)
          ? "El PDF es más grande que el límite del almacenamiento. Suba el límite del bucket lab-pdfs en Supabase (Storage)."
          : `No se pudo guardar el PDF: ${up.error.message}`
      );

    const { text, pagesRead } = await ocrInChunks(buffer, source, safeName, apiKey);
    const parsed = parseSenasicaCoggins(text);

    if (!parsed.length) {
      await supabaseAdmin.storage.from(BUCKET).remove([storagePath]);
      return fail(
        text.length < 200
          ? "No se pudo leer texto del PDF. Intente con un escaneo más nítido."
          : "No se encontraron caballos en el PDF. ¿Es un informe de resultados de AIE de SENASICA?"
      );
    }

    const testDate = extractFechaResultadoYYYYMMDD(text);
    const ordenServicio = extractOrdenServicio(text);

    const horses = await fetchAllPages<ClubHorse>((from, to) =>
      supabaseAdmin.from("horses").select("id,name,microchip,status,club_id").eq("club_id", clubId).order("id", { ascending: true }).range(from, to)
    );

    const claves = parsed.map((p) => p.clave_interna).filter(Boolean) as string[];
    const existing = new Set<string>();
    if (claves.length) {
      const { data: ex } = await supabaseAdmin.from("horse_tests").select("reg_number").in("reg_number", claves);
      for (const e of ex ?? []) if (e.reg_number) existing.add(String(e.reg_number));
    }

    const inserts = parsed.map((p) => {
      const m = matchCoggins(p, horses);
      const flags: string[] = [...m.flags];
      if (p.result === "POSITIVO") flags.push("positivo");
      if (!p.result) flags.push("sin_resultado");
      if (p.clave_interna && existing.has(p.clave_interna)) flags.push("ya_registrado");
      return {
        batch_id: "",
        club_id: clubId,
        created_by: c.user.id,
        storage_path: storagePath,
        source_file: safeName,
        orden_servicio: ordenServicio,
        raw_horse_name: p.name,
        chip: p.chip,
        reg_number: p.clave_interna,
        result: p.result,
        test_type: TEST_TYPE,
        test_date: testDate,
        horse_id: m.horse_id,
        match_kind: m.match_kind,
        candidates: m.candidates,
        flags,
        sex: p.sex,
        age: p.age,
        breed: p.breed,
      };
    });

    const batchId = crypto.randomUUID();
    for (const i of inserts) i.batch_id = batchId;

    const ins = await supabaseAdmin.from("horse_tests_ocr_staging").insert(inserts).select(ROW_COLS);
    if (ins.error) return fail(ins.error.message);

    const rows = ((ins.data ?? []) as ImportRow[]).sort(
      (a, b) => parsed.findIndex((p) => p.clave_interna === a.reg_number && p.name === a.raw_horse_name) - parsed.findIndex((p) => p.clave_interna === b.reg_number && p.name === b.raw_horse_name)
    );

    return {
      ok: true,
      data: {
        batchId,
        clubId,
        testDate,
        ordenServicio,
        pagesTotal,
        pagesRead,
        alreadyImported: rows.length > 0 && rows.every((r) => r.flags.includes("ya_registrado")),
        rows,
        horses: horses.slice().sort((a, b) => a.name.localeCompare(b.name)),
      },
    };
  } catch (e: any) {
    return fail(e?.message ?? "Error al leer el PDF.");
  }
}

export async function setRowHorseAction(rowId: string, horseId: string | null): Promise<Res<ImportRow>> {
  try {
    const { row } = await loadRow(rowId);
    if (horseId) {
      const { data: h } = await supabaseAdmin.from("horses").select("id,club_id").eq("id", horseId).maybeSingle();
      if (!h || h.club_id !== row.club_id) return fail("El caballo no pertenece al club de esta importación.");
    }
    const flags = (row.flags ?? []).filter((f) => !["chip_aprox", "nombre_aprox", "chip_distinto"].includes(f));
    const { data, error } = await supabaseAdmin
      .from("horse_tests_ocr_staging")
      .update({ horse_id: horseId, match_kind: horseId ? "matched" : "unmatched", flags })
      .eq("id", rowId)
      .select(ROW_COLS)
      .single();
    if (error) return fail(error.message);
    return { ok: true, data: data as ImportRow };
  } catch (e: any) {
    return fail(e?.message ?? "Error");
  }
}

export async function createHorseFromRowAction(rowId: string): Promise<Res<{ row: ImportRow; horse: HorseLite }>> {
  try {
    const { row } = await loadRow(rowId);
    if (!row.raw_horse_name) return fail("El renglón no tiene nombre de caballo.");
    const year = Number((row.test_date ?? new Date().toISOString()).slice(0, 4));
    const { data: horse, error } = await supabaseAdmin
      .from("horses")
      .insert({
        club_id: row.club_id,
        name: titleCase(row.raw_horse_name),
        sex: row.sex,
        birth_year: row.age != null ? year - row.age : null,
        microchip: row.chip,
        notes: row.breed ? `Raza: ${row.breed}` : null,
        status: "active",
      })
      .select("id,name,microchip,status")
      .single();
    if (error) return fail(error.message);

    const res = await setRowHorseAction(rowId, horse.id);
    if (!res.ok) return res;
    revalidatePath("/club/horses");
    revalidatePath("/club/tests");
    return { ok: true, data: { row: res.data, horse: horse as HorseLite } };
  } catch (e: any) {
    return fail(e?.message ?? "Error");
  }
}

export async function setBatchDateAction(batchId: string, date: string): Promise<Res<null>> {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Fecha inválida.");
    await loadBatch(batchId);
    const { error } = await supabaseAdmin.from("horse_tests_ocr_staging").update({ test_date: date }).eq("batch_id", batchId);
    if (error) return fail(error.message);
    return { ok: true, data: null };
  } catch (e: any) {
    return fail(e?.message ?? "Error");
  }
}

export async function discardBatchAction(batchId: string): Promise<Res<null>> {
  try {
    const { rows } = await loadBatch(batchId);
    await supabaseAdmin.from("horse_tests_ocr_staging").delete().eq("batch_id", batchId);
    const paths = [...new Set(rows.map((r) => r.storage_path).filter(Boolean))] as string[];
    if (paths.length) await supabaseAdmin.storage.from(BUCKET).remove(paths);
    return { ok: true, data: null };
  } catch (e: any) {
    return fail(e?.message ?? "Error");
  }
}

export async function commitCogginsAction(batchId: string): Promise<Res<CommitSummary>> {
  try {
    const { rows } = await loadBatch(batchId);
    const ready = rows.filter((r) => r.horse_id && r.test_date);
    if (!ready.length) return fail("No hay renglones listos: asigne caballos y verifique la fecha.");

    const horseIds = [...new Set(ready.map((r) => r.horse_id!))];
    const { data: horses, error: hErr } = await supabaseAdmin.from("horses").select("id,club_id,microchip").in("id", horseIds);
    if (hErr) return fail(hErr.message);
    const byId = new Map((horses ?? []).map((h) => [h.id as string, h]));

    const summary: CommitSummary = { saved: 0, positives: 0, skipped: rows.length - ready.length, renewed: 0, older: 0 };

    for (const r of ready) {
      const h = byId.get(r.horse_id!);
      if (!h || h.club_id !== r.club_id) {
        summary.skipped += 1;
        continue;
      }

      const { data: outcome, error: rpcErr } = await supabaseAdmin.rpc("upsert_horse_test_rotate_archive", {
        p_club_id: r.club_id,
        p_horse_id: r.horse_id,
        p_test_type: TEST_TYPE,
        p_test_date: r.test_date,
        p_expires_on: addDays(r.test_date!, VALID_DAYS),
        p_result: r.result,
        p_reg_number: r.reg_number,
      });
      if (rpcErr) return fail(`Error al guardar ${r.raw_horse_name ?? ""}: ${rpcErr.message}`);

      const action = (outcome as any)?.action as string | undefined;
      if (action === "ignored_older_than_current") {
        summary.older += 1;
        continue;
      }

      await supabaseAdmin
        .from("horse_tests")
        .update({ source_path: r.storage_path })
        .eq("horse_id", r.horse_id!)
        .eq("test_type", TEST_TYPE)
        .eq("test_date", r.test_date!);

      if (r.chip && !(h.microchip ?? "").toString().trim() && !r.flags.includes("chip_aprox")) {
        await supabaseAdmin.from("horses").update({ microchip: r.chip }).eq("id", r.horse_id!).or("microchip.is.null,microchip.eq.");
      }

      if (action === "replaced_current_and_archived_prev") summary.renewed += 1;
      if (r.result === "POSITIVO") summary.positives += 1;
      summary.saved += 1;
    }

    await supabaseAdmin.from("horse_tests_ocr_staging").delete().eq("batch_id", batchId);

    revalidatePath("/club/tests");
    revalidatePath("/club/horses");
    revalidatePath("/club");
    return { ok: true, data: summary };
  } catch (e: any) {
    return fail(e?.message ?? "Error al guardar.");
  }
}
