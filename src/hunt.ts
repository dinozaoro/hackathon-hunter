// Interroge toutes les sources. Une source en panne n'empêche pas les autres.
import { z } from "zod";
import { merge } from "./merge.ts";
import { hackathonSchema, type Found, type Hackathon, type Invalid, type StatusFile } from "./schemas.ts";

const foundSchema = hackathonSchema.omit({ found_at: true });

/** Un même thème porte un nom différent selon la source : sans cela, le filtre du site en masque une partie. */
const THEME_ALIASES: Record<string, string> = {
  "Machine Learning/AI": "AI",
  FinTech: "Fintech",
  Healthcare: "Health",
  HealthTech: "Health",
  "Beginner Friendly": "Beginner",
};
const unifyThemes = (themes: string[]) => [...new Set(themes.map((t) => THEME_ALIASES[t] ?? t))];

function message(error: unknown): string {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    return `format inattendu (${issue?.path.join(".")} : ${issue?.message})`;
  }
  if (error instanceof Error && error.name === "TimeoutError") return "délai d'attente dépassé (30 s)";
  return error instanceof Error ? error.message : String(error);
}

export async function hunt(
  sources: Record<string, () => Promise<(Found | Invalid)[]>>,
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
    const valid: Found[] = [];
    const ignored: string[] = [];
    for (const h of result.value) {
      const error = "error" in h ? h.error : foundSchema.safeParse(h).error;
      if ("error" in h || error) ignored.push(`${h.id} ignoré, ${message(error)}`);
      else valid.push(h);
    }
    // Toutes les fiches illisibles : le format de la source a changé, c'est une panne.
    if (valid.length === 0 && ignored.length > 0) {
      const error = `aucune fiche lisible (${ignored[0]})`;
      status[name] = { ok: false, count: 0, error };
      errors.push(`${name} : ${error}`);
      continue;
    }
    errors.push(...ignored.map((text) => `${name} : ${text}`));
    status[name] = { ok: true, count: valid.length, error: null };
    found.push(...valid.map((h) => ({ ...h, themes: unifyThemes(h.themes) })));
  }
  return { hackathons: merge(previous, found, now), sources: status, errors };
}
