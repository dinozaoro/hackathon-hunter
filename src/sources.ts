// Une source = récupérer (fetch) + lire (parse*). Les parseurs sont purs, donc testables.
// Chacun lève une erreur si la structure attendue a disparu, au lieu de renvoyer 0 résultat.
// Une fiche illisible devient un Invalid : elle ne fait pas perdre le reste de la source.
import { z } from "zod";
import type { Found, Invalid } from "./schemas.ts";

const DAY = 24 * 60 * 60 * 1000;
/** Au-delà, un article de presse n'annonce plus rien d'utile. */
export const PRESS_MAX_AGE = 60 * DAY;

async function get(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`réponse HTTP ${response.status}`);
  return response.text();
}

/** Extrait le JSON embarqué dans une balise <script>. */
function embeddedJson(html: string, marker: string): unknown {
  const match = html.match(new RegExp(`<script[^>]*${marker}[^>]*>(.*?)</script>`, "s"));
  if (!match) throw new Error("données introuvables dans la page (structure modifiée ?)");
  return JSON.parse(match[1]!);
}

/** Lit chaque fiche séparément. `toFound` renvoie null pour une fiche à ignorer sans la signaler. */
function readEach<T>(raw: unknown[], schema: z.ZodType<T>, toFound: (item: T) => Found | null): (Found | Invalid)[] {
  return raw.flatMap((item, i) => {
    try {
      return toFound(schema.parse(item)) ?? [];
    } catch (error) {
      const { slug, id } = (item ?? {}) as { slug?: unknown; id?: unknown };
      return { id: String(slug ?? id ?? `fiche n° ${i + 1}`), error };
    }
  });
}

// --- Devpost ---

const devpostEvent = z.object({
  id: z.number(),
  title: z.string(),
  url: z.string(),
  displayed_location: z.object({ location: z.string() }),
  submission_period_dates: z.string(),
  themes: z.array(z.object({ name: z.string() })),
  prize_amount: z.string(),
  invite_only: z.boolean(),
});
const devpostSchema = z.object({
  meta: z.object({ total_count: z.number(), per_page: z.number().positive() }),
  hackathons: z.array(z.unknown()),
});

/**
 * « Dec 20 - 27, 2026 », « Nov 11, 2026 - Jan 11, 2027 » ou « Dec 31, 2026 » -> dates ISO.
 * Devpost ne donne pas d'heure : on prend la journée entière à Madagascar, pour afficher le même jour.
 */
export function parseDevpostDates(text: string): { start: string; end: string } {
  const [from = "", to = from] = text.split(" - ");
  const year = to.match(/\d{4}/)?.[0];
  const month = from.match(/^[A-Z][a-z]{2}/)?.[0];
  const day = (part: string) => {
    const m = part.match(/^(?:([A-Z][a-z]{2}) )?(\d{1,2})(?:, (\d{4}))?$/);
    const time = m ? Date.parse(`${m[1] ?? month} ${m[2]}, ${m[3] ?? year} UTC`) : NaN;
    if (Number.isNaN(time)) throw new Error(`période illisible : ${text}`);
    return new Date(time).toISOString().slice(0, 10);
  };
  return { start: `${day(from)}T00:00:00+03:00`, end: `${day(to)}T23:59:00+03:00` };
}

export function parseDevpost(raw: unknown): { items: (Found | Invalid)[]; pages: number } {
  const { meta, hackathons } = devpostSchema.parse(raw);
  const items = readEach(hackathons, devpostEvent, (h) => {
    if (h.invite_only) return null;
    const { start, end } = parseDevpostDates(h.submission_period_dates);
    const place = h.displayed_location.location.trim();
    const online = /^(global )?online\b/i.test(place);
    const madagascar = /madagascar|antananarivo/i.test(place);
    const prize = h.prize_amount.replace(/<[^>]*>/g, "").trim();
    return {
      id: `devpost-${h.id}`,
      name: h.title.trim(),
      url: h.url,
      source: "devpost",
      online,
      // Lieu en texte libre (ville, campus…) : affiché tel quel.
      city: online || /^tbd$/i.test(place) ? null : place.replace(/,?\s*madagascar$/i, "") || null,
      country: madagascar ? "Madagascar" : null,
      start_date: start,
      end_date: end,
      // Sur Devpost, on peut s'inscrire jusqu'à la fin des soumissions.
      registration_deadline: end,
      themes: h.themes.map((t) => t.name),
      prize: /[1-9]/.test(prize) ? prize : null,
      needs_review: false,
    };
  });
  return { items, pages: Math.ceil(meta.total_count / meta.per_page) };
}

async function devpost(): Promise<(Found | Invalid)[]> {
  const page = async (n: number) =>
    parseDevpost(
      JSON.parse(await get(`https://devpost.com/api/hackathons?status[]=upcoming&status[]=open&page=${n}`)),
    );
  const first = await page(1);
  const items = first.items;
  // Par lots de 4 pour rester léger avec le serveur.
  for (let n = 2; n <= first.pages; n += 4) {
    const batch = Array.from({ length: Math.min(4, first.pages - n + 1) }, (_, i) => page(n + i));
    items.push(...(await Promise.all(batch)).flatMap((p) => p.items));
  }
  return items;
}

// --- MLH ---

const mlhEvent = z.object({
  slug: z.string(),
  name: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  url: z.string(),
  websiteUrl: z.string().nullish(),
  formatType: z.string(),
  venueAddress: z.object({ city: z.string().nullish(), country: z.string().nullish() }).nullish(),
  customFields: z.object({ hackathon_focus: z.array(z.string()).nullish() }).nullish(),
});
const mlhSchema = z.object({ props: z.object({ upcomingEvents: z.array(z.unknown()) }) });

const countryName = new Intl.DisplayNames("fr", { type: "region" });

export function parseMlh(html: string): (Found | Invalid)[] {
  const { upcomingEvents } = mlhSchema.parse(embeddedJson(html, 'data-page="app"')).props;
  return readEach(upcomingEvents, mlhEvent, (e) => {
    const online = !e.formatType.includes("physical");
    const country = e.venueAddress?.country;
    return {
      id: `mlh-${e.slug}`,
      name: e.name.trim(),
      url: e.websiteUrl || new URL(e.url, "https://www.mlh.com").href,
      source: "mlh",
      online,
      city: online ? null : e.venueAddress?.city?.trim() || null,
      country: online || !country ? null : /^[A-Z]{2}$/.test(country) ? countryName.of(country)! : country,
      start_date: e.startsAt,
      end_date: e.endsAt,
      registration_deadline: null,
      themes: e.customFields?.hackathon_focus ?? [],
      prize: null,
      needs_review: false,
    };
  });
}

async function mlh(): Promise<(Found | Invalid)[]> {
  // La saison N va de juillet N-1 à juin N.
  const now = new Date();
  const season = now.getUTCFullYear() + (now.getUTCMonth() >= 6 ? 1 : 0);
  const items: ReturnType<typeof parseMlh> = [];
  const seen = new Set<string>();
  // On s'arrête à la première page sans nouveauté : vide, ou répétée si MLH ignore un jour ce paramètre.
  for (let n = 1; ; n++) {
    const page = parseMlh(await get(`https://www.mlh.com/seasons/${season}/events?upcoming_page=${n}`));
    const fresh = page.filter((h) => !seen.has(h.id));
    if (fresh.length === 0) return items;
    for (const h of fresh) seen.add(h.id);
    items.push(...fresh);
  }
}

// --- Devfolio ---

const devfolioEvent = z.object({
  slug: z.string(),
  name: z.string(),
  starts_at: z.string(),
  ends_at: z.string(),
  is_online: z.boolean(),
  themes: z.array(z.object({ theme: z.object({ name: z.string() }) })),
  settings: z.object({ reg_ends_at: z.string().nullable(), site: z.string().nullable() }),
});
const devfolioSchema = z.object({
  props: z.object({
    pageProps: z.object({
      dehydratedState: z.object({
        queries: z.tuple([
          z.object({
            state: z.object({
              data: z.object({
                open_hackathons: z.array(z.unknown()),
                upcoming_hackathons: z.array(z.unknown()),
              }),
            }),
          }),
        ]).rest(z.unknown()),
      }),
    }),
  }),
});

export function parseDevfolio(html: string): (Found | Invalid)[] {
  const { data } = devfolioSchema.parse(embeddedJson(html, 'id="__NEXT_DATA__"')).props.pageProps.dehydratedState
    .queries[0].state;
  return readEach([...data.open_hackathons, ...data.upcoming_hackathons], devfolioEvent, (h) => ({
    id: `devfolio-${h.slug}`,
    name: h.name.trim(),
    url: /^https?:\/\//.test(h.settings.site ?? "") ? h.settings.site! : `https://${h.slug}.devfolio.co`,
    source: "devfolio",
    online: h.is_online,
    // La liste Devfolio ne donne pas le lieu.
    city: null,
    country: null,
    start_date: h.starts_at,
    end_date: h.ends_at,
    registration_deadline: h.settings.reg_ends_at,
    themes: h.themes.map((t) => t.theme.name),
    prize: null,
    needs_review: false,
  }));
}

const devfolio = async () => parseDevfolio(await get("https://devfolio.co/hackathons"));

// --- Presse (flux RSS de Newsmada) ---

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) =>
  text
    .replace(/^\s*<!\[CDATA\[(.*?)\]\]>\s*$/s, "$1")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&(\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/\s+/g, " ")
    .trim();

/** Articles récents dont le titre parle d'un hackathon. Toujours « à vérifier » : ce ne sont pas des fiches. */
export function parsePress(xml: string, now: Date): Found[] {
  if (!xml.includes("<rss")) throw new Error("le flux n'est pas du RSS");
  const items = [...xml.matchAll(/<item>(.*?)<\/item>/gs)].map(([, item]) => {
    const tag = (name: string) => decode(item!.match(new RegExp(`<${name}[^>]*>(.*?)</${name}>`, "s"))?.[1] ?? "");
    return { title: tag("title"), link: tag("link"), guid: tag("guid"), date: Date.parse(tag("pubDate")) };
  });
  return items
    .filter((a) => /hack/i.test(a.title) && now.getTime() - a.date < PRESS_MAX_AGE)
    .map((a) => ({
      id: `presse-${a.guid || a.link}`,
      name: a.title,
      url: a.link,
      source: "presse",
      online: false,
      city: null,
      country: "Madagascar",
      start_date: null,
      end_date: null,
      registration_deadline: null,
      themes: [],
      prize: null,
      needs_review: true,
    }));
}

const presse = async () => parsePress(await get("https://newsmada.com/?s=hackathon&feed=rss2"), new Date());

/** Par priorité : en cas de doublon, la première source l'emporte. */
export const SOURCES: Record<string, () => Promise<(Found | Invalid)[]>> = { mlh, devfolio, devpost, presse };
