import { readFile, writeFile } from "node:fs/promises";
import { hunt } from "./hunt.ts";
import { hackathonsFileSchema, statusFileSchema } from "./schemas.ts";
import { SOURCES } from "./sources.ts";

const HACKATHONS = new URL("../data/hackathons.json", import.meta.url);
const STATUS = new URL("../data/status.json", import.meta.url);

/** Fichier absent = première exécution. Fichier illisible = on s'arrête, pour ne pas écraser l'historique. */
async function readPrevious() {
  try {
    return hackathonsFileSchema.parse(JSON.parse(await readFile(HACKATHONS, "utf8"))).hackathons;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

const now = new Date();
const { hackathons, sources, errors } = await hunt(SOURCES, await readPrevious(), now);

const hackathonsFile = hackathonsFileSchema.parse({ updated_at: now.toISOString(), hackathons });
const statusFile = statusFileSchema.parse({
  last_run: now.toISOString(),
  duration_seconds: Math.round((Date.now() - now.getTime()) / 1000),
  sources,
  errors,
});
await writeFile(HACKATHONS, JSON.stringify(hackathonsFile, null, 2) + "\n");
await writeFile(STATUS, JSON.stringify(statusFile, null, 2) + "\n");

console.table(sources);
for (const error of errors) console.error(error);
console.log(`${hackathons.length} hackathons enregistrés.`);
