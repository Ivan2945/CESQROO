import { requireClubAdmin } from "@/lib/auth/requireClubAdmin";

export default async function ClubLayout({ children }: { children: React.ReactNode }) {
  await requireClubAdmin();
  return <div style={{ padding: 4 }}>{children}</div>;
}
