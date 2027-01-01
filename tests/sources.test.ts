import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseDevfolio, parseDevpost, parseDevpostDates, parseMlh, parsePress, SOURCES } from "../src/sources.ts";

const fixture = (name: string) => readFileSync(new URL(`fixtures/${name}`, import.meta.url), "utf8");
const valid = (entries: ReturnType<typeof parseMlh>) => entries.flatMap((h) => ("error" in h ? [] : h));

test("Devpost : les trois formats de période", () => {
  assert.deepEqual(parseDevpostDates("Dec 20 - 27, 2026"), {
    start: "2026-12-20T00:00:00+03:00",
    end: "2026-12-27T23:59:00+03:00",
  });
  assert.equal(parseDevpostDates("Nov 11, 2026 - Jan 11, 2027").start, "2026-11-11T00:00:00+03:00");
  assert.equal(parseDevpostDates("Nov 01 - Dec 26, 2026").end, "2026-12-26T23:59:00+03:00");
  assert.equal(parseDevpostDates("Dec 31, 2026").start, "2026-12-31T00:00:00+03:00");
  assert.throws(() => parseDevpostDates("bientôt"), /période illisible/);
});

test("Devpost : fiche complète et nombre de pages", () => {
  const { items: entries, pages } = parseDevpost(JSON.parse(fixture("devpost.json")));
  const items = valid(entries);
  assert.equal(pages, 17);
  assert.equal(items[0]?.id, "devpost-32026");
  assert.equal(items[0]?.online, true);
  assert.equal(items[0]?.city, null);
  assert.equal(items[0]?.prize, "$10,000");
});

test("Devpost : lieu à Madagascar, prix nul et événement sur invitation", () => {
  const raw = JSON.parse(fixture("devpost.json"));
  raw.hackathons[0].displayed_location.location = "Antananarivo, Madagascar";
  raw.hackathons[0].prize_amount = "$<span data-currency-value>0</span>";
  raw.hackathons[1].invite_only = true;
  const items = valid(parseDevpost(raw).items);
  assert.equal(items.length, 1);
  assert.deepEqual([items[0]?.city, items[0]?.country, items[0]?.prize], ["Antananarivo", "Madagascar", null]);
});

test("MLH : lieu, pays en français et site officiel", () => {
  const event = valid(parseMlh(fixture("mlh.html"))).find((h) => h.id === "mlh-brebeufhx-10-0");
  assert.equal(event?.city, "Montreal");
  assert.equal(event?.country, "Canada");
  assert.equal(event?.url, "https://brebeufhackathon.com/");
  assert.equal(event?.online, false);
});

test("MLH : toutes les pages sont lues, sans boucler si la pagination est ignorée", async (t) => {
  const html = fixture("mlh.html");
  const pages = [html, html.replaceAll("brebeufhx-10-0", "page-2"), '<script data-page="app">{"props":{"upcomingEvents":[]}}</script>'];
  const fetchPage = t.mock.method(globalThis, "fetch", async (url: string) =>
    new Response(pages[Number(new URL(url).searchParams.get("upcoming_page")) - 1]),
  );
  const ids = (await SOURCES.mlh!()).map((h) => h.id);
  assert.equal(fetchPage.mock.callCount(), 3);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes("mlh-brebeufhx-10-0") && ids.includes("mlh-page-2"));

  fetchPage.mock.mockImplementation(async () => new Response(html));
  assert.equal((await SOURCES.mlh!()).length, parseMlh(html).length);
});

test("Devfolio : ouverts et à venir, avec la date limite", () => {
  const items = valid(parseDevfolio(fixture("devfolio.html")));
  assert.equal(items.length, 3);
  assert.equal(items.find((h) => h.id === "devfolio-hack-mas")?.online, true);
  assert.ok(items.every((h) => h.registration_deadline));
});

test("presse : seulement les titres récents sur un hackathon, à vérifier", () => {
  const items = parsePress(fixture("presse.xml"), new Date("2026-12-15T00:00:00Z"));
  assert.deepEqual(
    items.map((h) => h.id.split("?p=")[0]),
    Array(3).fill("presse-https://newsmada.com/"),
  );
  assert.equal(items[1]?.name, "Yas Madagascar : « Hack’Her » s’ouvre aux étudiantes");
  assert.ok(items.every((h) => h.needs_review && h.country === "Madagascar"));
});

test("une page dont la structure a changé lève une erreur", () => {
  assert.throws(() => parseMlh("<html></html>"), /introuvables/);
  assert.throws(() => parseDevfolio("<html></html>"), /introuvables/);
  assert.throws(() => parsePress("<html></html>", new Date()), /RSS/);
});
