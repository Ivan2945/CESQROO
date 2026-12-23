export type StartItem = { entry_id: string; no: number | string; lateCancel?: boolean };

export function placeInStartOrder(
  order: StartItem[],
  entry: { id: string; section: string },
  opts: { endSections: string[]; mixedSections: string[]; sectionOf: Map<string, string> }
): StartItem[] {
  const nextNo = order.reduce((m, o) => Math.max(m, parseInt(String(o.no), 10) || 0), 0) + 1;
  if (opts.endSections.includes(entry.section)) return [...order, { entry_id: entry.id, no: nextNo }];

  const group = opts.mixedSections.indexOf(entry.section);
  let at = 0;
  if (group >= 0) {
    const found = order.findIndex((o) => {
      const i = opts.mixedSections.indexOf(opts.sectionOf.get(o.entry_id) ?? "");
      return i < 0 || i >= group;
    });
    if (found < 0) return [...order, { entry_id: entry.id, no: nextNo }];
    at = found;
  }
  const baseNo = group >= 0 ? String(order[at].no).replace(/[A-Za-z]+$/, "") : "1";
  const letters = order.filter((o) => new RegExp(`^${baseNo}[A-Za-z]+$`).test(String(o.no))).length;
  const item = { entry_id: entry.id, no: `${baseNo}${String.fromCharCode(65 + letters)}` };
  return [...order.slice(0, at), item, ...order.slice(at)];
}
