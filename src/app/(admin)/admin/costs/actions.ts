"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/lib/supabase/service";
import { requirePlatformAdmin } from "@/lib/admin";
import { auditLog } from "@/lib/audit";
import { monthStart } from "@/lib/costs/hosting";
import { runHostingCosts } from "@/lib/jobs/hosting-costs";

/** Fetch this month and last month again, now. */
export async function refreshHostingCosts() {
  const admin = await requirePlatformAdmin();
  const result = await runHostingCosts(new Date());
  await auditLog({
    actor_user_id: admin.id,
    action: "job.manual_run",
    metadata: { job: "hosting-costs", result: result as unknown as Record<string, unknown> },
  });
  revalidatePath("/admin/costs");
  // The time makes each refresh visibly change the page, even a second tap.
  const at = new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "America/Chicago", timeZoneName: "short" });
  const note = result.ok ? `saved=${encodeURIComponent(`Refreshed at ${at}.`)}` : `error=${encodeURIComponent((result.errors ?? []).join(" · ").slice(0, 400) || "The refresh failed.")}`;
  redirect(`/admin/costs?${note}`);
}

const DollarsSchema = z
  .string()
  .trim()
  .regex(/^\d{1,6}(\.\d{1,2})?$/, "Enter dollars, like 50 or 49.99.");

/** The database figure for this month and later. Finished months keep theirs. */
export async function setDatabaseCost(formData: FormData) {
  const admin = await requirePlatformAdmin();
  const parsed = DollarsSchema.safeParse(String(formData.get("dollars") ?? ""));
  if (!parsed.success) redirect(`/admin/costs?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check the amount.")}`);
  const cents = Math.round(Number(parsed.data) * 100);

  const svc = createSupabaseServiceClient();
  const { error } = await svc
    .from("hosting_cost_settings")
    .update({ database_monthly_cents: cents, updated_at: new Date().toISOString(), updated_by: admin.id })
    .eq("id", true);
  if (error) redirect(`/admin/costs?error=${encodeURIComponent(error.message)}`);
  const { error: monthError } = await svc.from("community_hosting_costs").update({ database_total_cents: cents }).eq("month", monthStart(new Date()));
  if (monthError) redirect(`/admin/costs?error=${encodeURIComponent(`The figure is saved, but this month didn't update: ${monthError.message}`)}`);

  await auditLog({
    actor_user_id: admin.id,
    action: "hosting_costs.database_set",
    metadata: { database_monthly_cents: cents },
  });
  revalidatePath("/admin/costs");
  redirect("/admin/costs?saved=Saved.");
}
