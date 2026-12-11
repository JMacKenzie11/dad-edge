import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEV_PROJECT_REFS, PROD_PROJECT_REF } from "./target";

/**
 * Running SQL through the Supabase CLI (`supabase db query --linked`), which
 * goes through the Management API: no database password, no Docker. Used by
 * the permission probes and the migration command.
 *
 * Which project a `--linked` command hits is whatever `supabase link` last
 * pointed at, recorded in supabase/.temp/project-ref. Every caller checks
 * that file first, so a forgotten `supabase link` can't send a probe or a
 * migration to the wrong database.
 */

export function linkedProjectRef(cwd = process.cwd()): string | null {
  try {
    return readFileSync(join(cwd, "supabase", ".temp", "project-ref"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

/** Throws unless the CLI is linked to a dev project. */
export function assertLinkedDev(ref = linkedProjectRef()): string {
  if (!ref) throw new Error("The Supabase CLI isn't linked to a project. Run `supabase link --project-ref <dev ref>`.");
  if (ref === PROD_PROJECT_REF) throw new Error("The Supabase CLI is linked to PRODUCTION. Refusing. Run `supabase link --project-ref <dev ref>` first.");
  if (!DEV_PROJECT_REFS.includes(ref)) throw new Error(`The Supabase CLI is linked to ${ref}, which isn't a known dev project (scripts/lib/target.ts).`);
  return ref;
}

export type SqlResult = { ok: true; rows: Record<string, unknown>[] } | { ok: false; message: string };

/** Pulls the Postgres error text out of the CLI's error envelope. */
export function parseCliError(output: string): string {
  const m = output.match(/Failed to run sql query: ([\s\S]*?)(\\n|")\s*\}/);
  if (m) return m[1].replace(/\\n/g, "\n").replace(/\\"/g, '"');
  const plain = output.match(/"message":"([^"]*)"/);
  return plain ? plain[1] : output.trim();
}

/**
 * Arguments for `supabase db query`. Supabase CLI 3.5+ refuses statements
 * that can write when it detects an agent running it, unless given --yes.
 * --yes is passed only when SUPABASE_AGENT_CONFIRM=1 is set (Jason,
 * 2026-12-11; docs/failure-modes.md FM-19). Against production it also
 * needs MIGRATE_PROD_CONFIRM set to the production project id, so a
 * variable left set for the dev probes can't wave through a production
 * write. The dev check and CLAUDE.md's conditions still apply.
 */
export function queryArgs(
  file: string,
  env: Record<string, string | undefined> = process.env,
  linkedRef: string | null = linkedProjectRef(),
): string[] {
  const args = ["db", "query", "--linked", "-f", file, "-o", "json"];
  if (env.SUPABASE_AGENT_CONFIRM !== "1") return args;
  const isDev = linkedRef !== null && DEV_PROJECT_REFS.includes(linkedRef);
  const prodConfirmed = linkedRef === PROD_PROJECT_REF && env.MIGRATE_PROD_CONFIRM === PROD_PROJECT_REF;
  if (isDev || prodConfirmed) args.push("--yes");
  return args;
}

export function runLinkedSql(sql: string): SqlResult {
  const dir = mkdtempSync(join(tmpdir(), "sbq-"));
  const file = join(dir, "q.sql");
  writeFileSync(file, sql);
  const res = spawnSync("supabase", queryArgs(file), {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  if (res.status === 0 && !out.includes('"_tag":"Error"')) {
    const start = (res.stdout ?? "").indexOf("{");
    try {
      const body = JSON.parse((res.stdout ?? "").slice(start)) as { rows?: Record<string, unknown>[] };
      return { ok: true, rows: body.rows ?? [] };
    } catch {
      return { ok: true, rows: [] };
    }
  }
  return { ok: false, message: parseCliError(out) };
}
