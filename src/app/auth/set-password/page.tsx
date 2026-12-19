"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseBrowser";
import { clearMustChangePasswordAction } from "@/app/actions/passwordReset";
import { homePathAction } from "@/app/actions/home";

const input =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 outline-none focus:border-blue-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100";

function Check({ ok, text }: { ok: boolean; text: string }) {
  return (
    <li className={"flex items-center gap-2 " + (ok ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500 dark:text-slate-400")}>
      <span
        className={
          "grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold " +
          (ok ? "bg-emerald-600 text-white" : "border border-slate-300 dark:border-slate-600")
        }
      >
        {ok ? "✓" : ""}
      </span>
      {text}
    </li>
  );
}

export default function SetPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [isReset, setIsReset] = useState(false);
  const [forced, setForced] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [show, setShow] = useState(false);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        router.replace("/login");
        return;
      }
      setEmail(data.session.user.email ?? null);
      setIsReset(new URLSearchParams(window.location.search).get("reset") === "1");
      const { data: fresh } = await supabase.auth.getUser();
      setForced(fresh.user?.app_metadata?.must_change_password === true);
      setReady(true);
    })();
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    if (password.length < 8) return setErr("La contraseña debe tener al menos 8 caracteres.");
    if (password !== confirm) return setErr("Las contraseñas no coinciden.");

    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    if (error) {
      setLoading(false);
      setErr(error.message);
      return;
    }
    const cleared = await clearMustChangePasswordAction();
    if (!cleared.ok) {
      setLoading(false);
      setErr(cleared.message);
      return;
    }
    await supabase.auth.refreshSession();
    window.location.assign(await homePathAction());
  }

  if (!ready) {
    return (
      <main className="mx-auto max-w-md px-4 py-12">
        <p className="text-sm text-slate-600 dark:text-slate-300">Cargando…</p>
      </main>
    );
  }

  const longEnough = password.length >= 8;
  const matches = confirm.length > 0 && password === confirm;
  const invite = !isReset;

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
        {invite ? (
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">{forced ? "Bienvenido" : "Tu cuenta"}</p>
        ) : null}
        <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{isReset ? "Crea una nueva contraseña" : "Crea tu contraseña"}</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {isReset
            ? "Escribe tu nueva contraseña dos veces. La usarás a partir de ahora para iniciar sesión."
            : "Ya casi terminas. Elige la contraseña con la que vas a entrar al portal y escríbela dos veces para confirmarla."}
        </p>

        {email ? (
          <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Tu usuario es tu correo: </span>
            <span className="font-semibold text-slate-900 dark:text-white">{email}</span>
          </div>
        ) : null}

        <form onSubmit={onSubmit} className="mt-5 grid gap-4">
          <label className="grid gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
            <span>Nueva contraseña</span>
            <div className="relative">
              <input
                type={show ? "text" : "password"}
                autoComplete="new-password"
                autoFocus
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mínimo 8 caracteres"
                className={input + " pr-20"}
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                className="absolute inset-y-0 right-2 my-auto h-7 rounded-md px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {show ? "Ocultar" : "Mostrar"}
              </button>
            </div>
          </label>
          <label className="grid gap-1.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
            <span>Confirma la contraseña</span>
            <input
              type={show ? "text" : "password"}
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Escríbela otra vez"
              className={input + (confirm && !matches ? " border-red-400 dark:border-red-600" : "")}
            />
          </label>

          <ul className="grid gap-1 text-sm">
            <Check ok={longEnough} text="Al menos 8 caracteres" />
            <Check ok={matches} text="Las dos contraseñas coinciden" />
          </ul>

          {err && <p className="text-sm font-semibold text-red-600 dark:text-red-400">{err}</p>}

          <button
            type="submit"
            disabled={loading || !longEnough || !matches}
            className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {loading ? "Guardando…" : isReset ? "Guardar contraseña y entrar" : "Crear contraseña y entrar"}
          </button>
        </form>
      </div>
    </main>
  );
}
