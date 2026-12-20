import { createClient } from "@supabase/supabase-js";

function b64decode(s: string) {
  const norm = s.replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  if (typeof Buffer !== "undefined") return Buffer.from(padded, "base64").toString("utf8");
  return decodeURIComponent(escape(atob(padded)));
}

async function actorId(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers");
    const store = await cookies();
    const parts = store
      .getAll()
      .filter((c) => /^sb-.+-auth-token(\.\d+)?$/.test(c.name))
      .sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    if (!parts.length) return null;
    let raw = parts.map((c) => c.value).join("");
    if (raw.startsWith("base64-")) raw = b64decode(raw.slice(7));
    const token = JSON.parse(raw)?.access_token as string | undefined;
    if (!token) return null;
    const payload = JSON.parse(b64decode(token.split(".")[1] ?? ""));
    return typeof payload?.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  {
    auth: { persistSession: false },
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const id = await actorId();
        if (!id) return fetch(input, init);
        const headers = new Headers(init?.headers);
        headers.set("x-actor-id", id);
        return fetch(input, { ...init, headers });
      },
    },
  }
);
