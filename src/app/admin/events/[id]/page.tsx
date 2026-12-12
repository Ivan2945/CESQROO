import { redirect } from "next/navigation";
import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";
import { currentApp } from "@/lib/apps/home";
import { hrefFor } from "@/lib/apps/hosts";
import { EventDetail } from "./EventDetail";

export const dynamic = "force-dynamic";

export default async function AdminEventDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { isAdmin } = await requireClubAdmin();
  if (!isAdmin) redirect(hrefFor(await currentApp(), "club", `/club/inscripciones/${id}`));
  return <EventDetail id={id} view="club" />;
}
