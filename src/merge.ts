// Fusion des résultats du jour avec le fichier de la veille.
import type { Found, Hackathon } from "./schemas.ts";
import { PRESS_MAX_AGE } from "./sources.ts";

const DAY = 24 * 60 * 60 * 1000;

const normalize = (name: string) =>
  name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Même événement vu par deux sources : même nom, et débuts à moins de 7 jours d'écart. */
function sameEvent(a: Found, b: Found): boolean {
  if (!a.start_date || !b.start_date || normalize(a.name) !== normalize(b.name)) return false;
  return Math.abs(Date.parse(a.start_date) - Date.parse(b.start_date)) < 7 * DAY;
}

const find = <T extends Found>(list: T[], h: Found) =>
  list.find((other) => other.id === h.id) ?? list.find((other) => sameEvent(other, h));

/** Regroupe les doublons : le premier l'emporte, le suivant complète ses champs vides. */
function dedupe(found: Found[]): Found[] {
  const result: Found[] = [];
  for (const h of found) {
    const known = find(result, h);
    if (!known) {
      result.push({ ...h });
      continue;
    }
    known.city ??= h.city;
    known.country ??= h.country;
    known.registration_deadline ??= h.registration_deadline;
    known.prize ??= h.prize;
    if (known.themes.length === 0) known.themes = h.themes;
  }
  return result;
}

/** Terminé depuis plus de 30 jours, ou article sans date trop ancien. */
function isExpired(h: Hackathon, now: Date): boolean {
  const end = h.end_date ?? h.start_date;
  const age = now.getTime() - Date.parse(end ?? h.found_at);
  return age > (end ? 30 * DAY : PRESS_MAX_AGE);
}

/**
 * Un hackathon déjà connu garde son id et sa date de découverte.
 * shortcut: un hackathon disparu de sa source reste affiché jusqu'à expiration, car les listes MLH
 * et Devfolio sont tronquées ; à revoir si des événements annulés s'accumulent.
 */
export function merge(previous: Hackathon[], found: Found[], now: Date): Hackathon[] {
  const kept = new Map(previous.map((h) => [h.id, h]));
  for (const h of dedupe(found)) {
    const old = find(previous, h);
    const id = old?.id ?? h.id;
    kept.set(id, { ...h, id, found_at: old?.found_at ?? now.toISOString() });
  }
  return [...kept.values()].filter((h) => !isExpired(h, now)).sort((a, b) => (a.id < b.id ? -1 : 1));
}
