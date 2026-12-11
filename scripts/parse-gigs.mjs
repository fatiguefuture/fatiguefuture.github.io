import { readFileSync, writeFileSync } from "node:fs";
import { stdin } from "node:process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const LINE_PATTERN =
  /^(\d{2})\.(\d{2})\.(\d{4})\s+(.+?)\s*$/;
const URL_SUFFIX_PATTERN = /^(.*)\s+\|\s+(https?:\/\/\S+)\s*$/;

const isValidDate = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const toIsoDate = (year, month, day) =>
  `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

const splitLabelAndUrl = (rest) => {
  const match = rest.match(URL_SUFFIX_PATTERN);
  if (!match) {
    return { label: rest.trim() };
  }

  return {
    label: match[1].trim(),
    url: match[2],
  };
};

export const parseGigs = (text) => {
  const gigs = [];

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const match = line.match(LINE_PATTERN);
    if (!match) {
      continue;
    }

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    if (!isValidDate(year, month, day)) {
      continue;
    }

    const { label, url } = splitLabelAndUrl(match[4]);
    if (!label) {
      continue;
    }

    const gig = {
      date: toIsoDate(year, month, day),
      label,
    };
    if (url) {
      gig.url = url;
    }
    gigs.push(gig);
  }

  return gigs.sort((a, b) => a.date.localeCompare(b.date));
};

export const berlinToday = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

export const upcomingGigs = (gigs, today) =>
  gigs
    .filter((gig) => gig.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));

const escapeHtml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const displayDate = (isoDate) => {
  const [year, month, day] = isoDate.split("-");
  return `${day}.${month}.${year}`;
};

const renderGigList = (gigs) => {
  if (gigs.length === 0) {
    return `<p class="gigs__empty">Keine kommenden Termine hier. Aktuelles auf <a href="https://instagram.com/fatigue.future/" rel="noopener noreferrer">Instagram</a>.</p>`;
  }

  const items = gigs
    .map((gig) => {
      const label = gig.url
        ? `<a href="${escapeHtml(gig.url)}" rel="noopener noreferrer">${escapeHtml(gig.label)}</a>`
        : escapeHtml(gig.label);
      return `            <li class="gigs__item"><time datetime="${gig.date}">${displayDate(gig.date)}</time> <span class="gigs__label">${label}</span></li>`;
    })
    .join("\n");

  return `<ol class="gigs__list">\n${items}\n          </ol>`;
};

const renderEventsScript = (gigs) => {
  if (gigs.length === 0) {
    return "";
  }

  const graph = gigs.map((gig) => {
    const event = {
      "@type": "MusicEvent",
      name: gig.label,
      startDate: gig.date,
      location: {
        "@type": "Place",
        name: gig.label,
      },
      performer: {
        "@type": "MusicGroup",
        name: "Fatigue Future",
        url: "https://fatiguefuture.github.io/",
      },
    };
    if (gig.url) {
      event.url = gig.url;
    }
    return event;
  });

  const json = JSON.stringify(
    {
      "@context": "https://schema.org",
      "@graph": graph,
    },
    null,
    2
  ).replaceAll("<", "\\u003c");

  return `    <script type="application/ld+json">\n${json}\n    </script>\n`;
};

export const applySiteGigs = ({ html, sitemap, gigs, today }) => {
  const upcoming = upcomingGigs(gigs, today);
  const nextHtml = html
    .replace(
      /<!-- gigs:start -->[\s\S]*?<!-- gigs:end -->/,
      `<!-- gigs:start -->\n          ${renderGigList(upcoming)}\n          <!-- gigs:end -->`
    )
    .replace(
      /<!-- events:start -->[\s\S]*?<!-- events:end -->/,
      `<!-- events:start -->\n${renderEventsScript(upcoming)}    <!-- events:end -->`
    );

  const changedHtml = nextHtml !== html;
  const nextSitemap = changedHtml
    ? sitemap.replace(
        /(<loc>https:\/\/fatiguefuture\.github\.io\/<\/loc>\n)(?:\s*<lastmod>[^<]*<\/lastmod>\n)?/,
        `$1    <lastmod>${today}</lastmod>\n`
      )
    : sitemap;

  return {
    html: nextHtml,
    sitemap: nextSitemap,
    changed: changedHtml || nextSitemap !== sitemap,
  };
};

const applyFiles = () => {
  const htmlPath = resolve("index.html");
  const sitemapPath = resolve("sitemap.xml");
  const payload = JSON.parse(readFileSync(resolve("gigs.json"), "utf8"));
  const result = applySiteGigs({
    html: readFileSync(htmlPath, "utf8"),
    sitemap: readFileSync(sitemapPath, "utf8"),
    gigs: Array.isArray(payload.gigs) ? payload.gigs : [],
    today: berlinToday(),
  });

  if (!result.changed) {
    return;
  }

  writeFileSync(htmlPath, result.html);
  writeFileSync(sitemapPath, result.sitemap);
};

const readStdin = async () => {
  const chunks = [];
  for await (const chunk of stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

const main = async () => {
  if (process.argv.includes("--apply")) {
    applyFiles();
    return;
  }

  const inputPath = process.argv[2];
  const text = inputPath
    ? readFileSync(inputPath, "utf8")
    : await readStdin();

  const payload = {
    updatedAt: new Date().toISOString(),
    gigs: parseGigs(text),
  };

  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
};

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
const isCli = entryPath && import.meta.url === pathToFileURL(entryPath).href;

if (isCli) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
