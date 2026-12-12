"use server";

import { homeForCurrentUser } from "@/lib/apps/home";

export async function homePathAction(): Promise<string> {
  return homeForCurrentUser();
}
