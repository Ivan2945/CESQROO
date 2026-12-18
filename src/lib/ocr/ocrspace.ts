export async function ocrSpacePdf(params: { pdfBuffer: Buffer; filename: string; apiKey: string; language?: string }) {
  if (!params.apiKey) throw new Error("OCR_SPACE_API_KEY missing");

  const form = new FormData();
  form.append("apikey", params.apiKey);
  form.append("language", params.language ?? "spa");
  form.append("isOverlayRequired", "false");
  form.append("filetype", "PDF");
  form.append("scale", "true");
  form.append("file", new Blob([new Uint8Array(params.pdfBuffer)], { type: "application/pdf" }), params.filename);

  const res = await fetch("https://api.ocr.space/parse/image", { method: "POST", body: form });
  const bodyText = await res.text().catch(() => "");

  if (!res.ok) throw new Error(`OCR.Space HTTP ${res.status}: ${bodyText.slice(0, 300)}`);

  let json: any;
  try {
    json = JSON.parse(bodyText);
  } catch {
    throw new Error(`OCR.Space respuesta inválida: ${bodyText.slice(0, 300)}`);
  }

  const results: any[] = Array.isArray(json?.ParsedResults) ? json.ParsedResults : [];
  if (json?.IsErroredOnProcessing && !results.length) {
    const msg = Array.isArray(json.ErrorMessage) ? json.ErrorMessage.join(" | ") : json.ErrorMessage ?? "error desconocido";
    throw new Error(`OCR.Space: ${msg}`);
  }

  const text = results.map((r) => r?.ParsedText ?? "").join("\n").trim();
  return { text, pagesRead: results.filter((r) => (r?.ParsedText ?? "").trim()).length };
}

export async function ocrSpacePdfToText(params: { pdfBuffer: Buffer; filename: string; apiKey: string; language?: string }) {
  return (await ocrSpacePdf(params)).text;
}
