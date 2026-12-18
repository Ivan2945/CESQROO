export const dynamic = "force-dynamic";

function gone() {
  return Response.json({ error: "Endpoint retirado. Use la página de Coggins." }, { status: 410 });
}

export const GET = gone;
export const POST = gone;
export const PATCH = gone;
