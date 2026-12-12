import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { appForHost, clubUrl, isClubPath, isShowsPath, showsUrl } from "@/lib/apps/hosts";
import { prettyEventRewrite } from "@/lib/events/slug";

export async function proxy(request: NextRequest) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const app = appForHost(host);
  const path = request.nextUrl.pathname;
  const search = request.nextUrl.search;

  if (app !== "any") {
    if (app !== "club" && isClubPath(path)) return NextResponse.redirect(clubUrl(path + search));
    if (app !== "shows" && isShowsPath(path)) return NextResponse.redirect(showsUrl(path + search));
  }

  const pretty = prettyEventRewrite(path);
  if (pretty) {
    const url = request.nextUrl.clone();
    url.pathname = pretty;
    return NextResponse.rewrite(url);
  }

  if (path === "/") {
    if (app === "club" || app === "shows") {
      const url = request.nextUrl.clone();
      url.pathname = app === "club" ? "/club" : "/login";
      return NextResponse.redirect(url);
    }
    if (app === "public") {
      const url = request.nextUrl.clone();
      url.pathname = "/inscripciones";
      return NextResponse.rewrite(url);
    }
  }

  const response = NextResponse.next({
    request: { headers: request.headers },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  const gated = ["/admin", "/club", "/cuenta", "/no-club"].some((p) => path === p || path.startsWith(p + "/"));
  if (user?.app_metadata?.must_change_password === true && gated) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth/set-password";
    url.search = "";
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
