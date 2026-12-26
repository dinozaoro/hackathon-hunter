// Interroge toutes les sources. Une source en panne n'empêche pas les autres.
import { z } from "zod";
import { merge } from "./merge.ts";
import { hackathonSchema, type Found, type Hackathon, type StatusFile } from "./schemas.ts";

const foundSchema = hackathonSchema.omit({ found_at: true });

function message(error: unknown): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return `format inattendu (${issue?.path.join(".")} : ${issue?.message})`;
  }
  if (error instanceof Error && error.name === "TimeoutError") return "délai d'attente dépassé (30 s)";
  return error instanceof Error ? error.message : String(error);
}

export async function hunt(
  sources: Record<string, () => Promise<Found[]>>,
  previous: Hackathon[],
  now: Date,
): Promise<{ hackathons: Hackathon[]; sources: StatusFile["sources"]; errors: string[] }> {
  const errors: string[] = [];
  const status: StatusFile["sources"] = {};
  const found: Found[] = [];

  const names = Object.keys(sources);
  const results = await Promise.allSettled(names.map((name) => sources[name]!()));
  for (const [i, result] of results.entries()) {
    const name = names[i]!;
    if (result.status === "rejected") {
      const error = message(result.reason);
      status[name] = { ok: false, count: 0, error };
      errors.push(`${name} : ${error}`);
      continue;
    }
    // Une fiche invalide est écartée et signalée : elle rendrait tout le fichier illisible pour le site.
    const valid = result.value.filter((h) => {
      const check = foundSchema.safeParse(h);
      if (!check.success) errors.push(`${name} : ${h.id} ignoré, ${message(check.error)}`);
      return check.success;
    });
    status[name] = { ok: true, count: valid.length, error: null };
    found.push(...valid);
  }
  return { hackathons: merge(previous, found, now), sources: status, errors };
}
