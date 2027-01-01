// Contrat des fichiers de data/. Copie de lib/schemas.ts dans hackathon-hunter-web :
// toute modification doit être faite dans les deux dépôts.
import { z } from "zod";

const isoDate = z.iso.datetime({ offset: true });

export const hackathonSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.url({ protocol: /^https?$/ }),
  source: z.string(),
  online: z.boolean(),
  city: z.string().nullable(),
  country: z.string().nullable(),
  start_date: isoDate.nullable(),
  end_date: isoDate.nullable(),
  registration_deadline: isoDate.nullable(),
  themes: z.array(z.string()),
  prize: z.string().nullable(),
  found_at: isoDate,
  needs_review: z.boolean(),
});

export const hackathonsFileSchema = z.object({
  updated_at: isoDate,
  hackathons: z.array(hackathonSchema),
});

export const statusFileSchema = z.object({
  last_run: isoDate,
  duration_seconds: z.number().nonnegative(),
  sources: z.record(
    z.string(),
    z.object({ ok: z.boolean(), count: z.number().int().nonnegative(), error: z.string().nullable() }),
  ),
  errors: z.array(z.string()),
});

export type Hackathon = z.infer<typeof hackathonSchema>;
export type StatusFile = z.infer<typeof statusFileSchema>;
/** Hackathon tel que lu dans une source, avant de connaître sa date de découverte. */
export type Found = Omit<Hackathon, "found_at">;
/** Fiche illisible dans une source : signalée, sans perdre les autres. */
export type Invalid = { id: string; error: unknown };
