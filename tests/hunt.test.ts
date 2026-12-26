import assert from "node:assert/strict";
import { test } from "node:test";
import { hunt } from "../src/hunt.ts";
import type { Found } from "../src/schemas.ts";

const NOW = new Date("2026-12-26T03:00:00Z");
const TOMORROW = new Date("2026-12-27T03:00:00Z");

const event = (over: Partial<Found> = {}): Found => ({
  id: "mlh-a",
  name: "Innerve 11.0",
  url: "https://example.com",
  source: "mlh",
  online: false,
  city: "Pune",
  country: "Inde",
  start_date: "2027-01-29T14:00:00Z",
  end_date: "2027-01-30T14:00:00Z",
  registration_deadline: null,
  themes: [],
  prize: null,
  needs_review: false,
  ...over,
});
const source = (...items: Found[]) => async () => items;
const down = async (): Promise<Found[]> => {
  throw new Error("réponse HTTP 503");
};

test("found_at ne change pas d'un jour à l'autre", async () => {
  const first = await hunt({ mlh: source(event()) }, [], NOW);
  const second = await hunt({ mlh: source(event({ city: "Mumbai" })) }, first.hackathons, TOMORROW);
  assert.equal(second.hackathons.length, 1);
  assert.equal(second.hackathons[0]?.found_at, NOW.toISOString());
  assert.equal(second.hackathons[0]?.city, "Mumbai");
});

test("une source en panne est signalée et garde ses anciens résultats", async () => {
  const first = await hunt({ mlh: source(event()) }, [], NOW);
  const other = event({ id: "devpost-1", source: "devpost", name: "Autre" });
  const second = await hunt({ mlh: down, devpost: source(other) }, first.hackathons, TOMORROW);
  assert.deepEqual(second.hackathons.map((h) => h.id), ["devpost-1", "mlh-a"]);
  assert.deepEqual(second.sources.mlh, { ok: false, count: 0, error: "réponse HTTP 503" });
  assert.deepEqual(second.errors, ["mlh : réponse HTTP 503"]);
});

test("un doublon entre sources est fusionné et garde son id", async () => {
  const twin = event({
    id: "devfolio-a",
    source: "devfolio",
    name: "INNERVE 11.0 ",
    start_date: "2027-01-29T04:30:00+00:00",
    city: null,
    registration_deadline: "2027-01-20T00:00:00Z",
  });
  const first = await hunt({ devfolio: source(twin) }, [], NOW);
  const second = await hunt({ mlh: source(event()), devfolio: source(twin) }, first.hackathons, TOMORROW);
  assert.equal(second.hackathons.length, 1);
  const [h] = second.hackathons;
  assert.deepEqual([h?.id, h?.source, h?.city], ["devfolio-a", "mlh", "Pune"]);
  assert.equal(h?.registration_deadline, "2027-01-20T00:00:00Z");
  assert.equal(h?.found_at, NOW.toISOString());
});

test("deux éditions du même hackathon restent distinctes", async () => {
  const next = event({ id: "mlh-b", start_date: "2028-01-29T14:00:00Z", end_date: "2028-01-30T14:00:00Z" });
  assert.equal((await hunt({ mlh: source(event(), next) }, [], NOW)).hackathons.length, 2);
});

test("une fiche invalide est écartée sans perdre les autres", async () => {
  const bad = event({ id: "mlh-bad", name: "Mauvais", url: "javascript:alert(1)" });
  const result = await hunt({ mlh: source(bad, event()) }, [], NOW);
  assert.deepEqual(result.hackathons.map((h) => h.id), ["mlh-a"]);
  assert.equal(result.sources.mlh?.count, 1);
  assert.match(result.errors[0]!, /mlh-bad ignoré/);
});

test("les hackathons finis depuis plus de 30 jours et les vieux articles expirent", async () => {
  const press = event({ id: "presse-1", start_date: null, end_date: null, name: "Article" });
  const first = await hunt({ mlh: source(event(), press) }, [], NOW);
  const later = async (date: string) =>
    (await hunt({}, first.hackathons, new Date(date))).hackathons.map((h) => h.id);
  assert.deepEqual(await later("2027-02-20T00:00:00Z"), ["mlh-a", "presse-1"]);
  assert.deepEqual(await later("2027-02-26T00:00:00Z"), ["mlh-a"]);
  assert.deepEqual(await later("2027-03-15T00:00:00Z"), []);
});

test("les variantes d'un même thème sont regroupées", async () => {
  const h = event({ themes: ["Machine Learning/AI", "AI", "FinTech", "Web"] });
  const { hackathons } = await hunt({ mlh: source(h) }, [], NOW);
  assert.deepEqual(hackathons[0]?.themes, ["AI", "Fintech", "Web"]);
});
