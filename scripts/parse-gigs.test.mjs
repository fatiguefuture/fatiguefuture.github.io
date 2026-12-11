import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applySiteGigs,
  parseGigs,
  upcomingGigs,
} from "./parse-gigs.mjs";

describe("parseGigs", () => {
  it("parses valid dated lines into sorted ISO gigs", () => {
    const text = `
Auftritte ab nov 2026:

31.10.2026 Kafe Kult München mit Alien Boy
18.12.2026 Gasteig München
29.08.2026 Cyclocamp Nürnberg mit Fuchsbau und Still Pissed
`;

    assert.deepEqual(parseGigs(text), [
      {
        date: "2026-08-29",
        label: "Cyclocamp Nürnberg mit Fuchsbau und Still Pissed",
      },
      {
        date: "2026-10-31",
        label: "Kafe Kult München mit Alien Boy",
      },
      {
        date: "2026-12-18",
        label: "Gasteig München",
      },
    ]);
  });

  it("ignores blank lines and hash comments", () => {
    const text = `
# Archiv
\t
18.12.2026 Gasteig München
`;

    assert.deepEqual(parseGigs(text), [
      { date: "2026-12-18", label: "Gasteig München" },
    ]);
  });

  it("drops invalid calendar dates", () => {
    const text = `
32.13.2026 Broken Gig
00.01.2026 Also Broken
18.12.2026 Gasteig München
`;

    assert.deepEqual(parseGigs(text), [
      { date: "2026-12-18", label: "Gasteig München" },
    ]);
  });

  it("extracts an optional trailing ticket url", () => {
    const text =
      "20.03.2027 Some Venue Berlin | https://example.com/tickets";

    assert.deepEqual(parseGigs(text), [
      {
        date: "2027-03-20",
        label: "Some Venue Berlin",
        url: "https://example.com/tickets",
      },
    ]);
  });

  it("rejects non-http trailing pipes as part of the label", () => {
    const text = "18.12.2026 Gasteig München | ohne link";

    assert.deepEqual(parseGigs(text), [
      { date: "2026-12-18", label: "Gasteig München | ohne link" },
    ]);
  });

  it("returns an empty list for empty input", () => {
    assert.deepEqual(parseGigs(""), []);
    assert.deepEqual(parseGigs("nur text ohne datum"), []);
  });
});

describe("upcomingGigs", () => {
  const gigs = [
    { date: "2026-12-01", label: "Vergangen" },
    { date: "2026-12-11", label: "Heute" },
    { date: "2026-12-18", label: "Gasteig München", url: "https://example.com/tix" },
  ];

  it("keeps today and later dates", () => {
    assert.deepEqual(
      upcomingGigs(gigs, "2026-12-11").map((gig) => gig.date),
      ["2026-12-11", "2026-12-18"]
    );
  });
});

describe("applySiteGigs", () => {
  const html = `<div data-gigs>
          <!-- gigs:start -->
          <p class="gigs__empty">Termine werden geladen…</p>
          <!-- gigs:end -->
        </div>
    <!-- events:start -->
    <!-- events:end -->
`;

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://fatiguefuture.github.io/</loc>
    <lastmod>2026-01-01</lastmod>
    <changefreq>weekly</changefreq>
  </url>
</urlset>
`;

  it("writes a static list and MusicEvent markup for upcoming gigs", () => {
    const result = applySiteGigs({
      html,
      sitemap,
      gigs: [
        { date: "2026-12-01", label: "Alt" },
        {
          date: "2026-12-18",
          label: "Gasteig <München>",
          url: "https://example.com/tix",
        },
      ],
      today: "2026-12-11",
    });

    assert.match(result.html, /datetime="2026-12-18"/);
    assert.match(result.html, /18\.12\.2026/);
    assert.match(result.html, /Gasteig &lt;München&gt;/);
    assert.match(result.html, /href="https:\/\/example\.com\/tix"/);
    assert.doesNotMatch(result.html, /Alt/);
    assert.match(result.html, /"@type": "MusicEvent"/);
    assert.match(result.html, /"startDate": "2026-12-18"/);
    assert.match(result.sitemap, /<lastmod>2026-12-11<\/lastmod>/);
    assert.equal(result.changed, true);
  });

  it("renders the instagram hint and no events when nothing is upcoming", () => {
    const result = applySiteGigs({
      html,
      sitemap,
      gigs: [{ date: "2026-01-01", label: "Alt" }],
      today: "2026-12-11",
    });

    assert.match(result.html, /Keine kommenden Termine/);
    assert.match(result.html, /instagram\.com\/fatigue\.future/);
    assert.doesNotMatch(result.html, /MusicEvent/);
  });

  it("leaves lastmod untouched when the rendered blocks do not change", () => {
    const once = applySiteGigs({
      html,
      sitemap,
      gigs: [{ date: "2026-12-18", label: "Gasteig München" }],
      today: "2026-12-11",
    });
    const twice = applySiteGigs({
      html: once.html,
      sitemap: once.sitemap,
      gigs: [{ date: "2026-12-18", label: "Gasteig München" }],
      today: "2026-12-11",
    });

    assert.equal(twice.changed, false);
    assert.equal(twice.sitemap, once.sitemap);
  });
});
