#!/usr/bin/env node
/*
 * jsdom check for gamgen/index.html (Piano Scale Pattern Generator).
 *
 * Every generated preset, variant and length must move each hand one octave
 * per step, stay on the 7-octave grid, never cross the hands, and reopen
 * unchanged from its ?p= link. Also pins the "natural" preset to its original
 * drawing, and links saved before that preset was added.
 *
 * Run from learn/: npm run gamgen-rules-check
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const here = path.dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(
  path.join(here, "..", "gamgen", "index.html"),
  "utf8",
);

let failures = 0;
let checks = 0;
function eq(actual, expected, msg) {
  checks += 1;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures += 1;
    console.error(
      `FAIL: ${msg} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`,
    );
  }
}

async function boot(query = "") {
  const { window } = new JSDOM(HTML, {
    url: "https://lepecki.com/learn/gamgen/" + query,
    runScripts: "dangerously",
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addEventListener() {} });
    },
  });
  await new Promise((resolve) => window.addEventListener("load", resolve));
  const click = (selector) => window.document.querySelector(selector).click();
  const read = () => {
    const [right, left] = [
      ...window.document.querySelectorAll("#seqBox > div"),
    ].map((row) =>
      [...row.querySelectorAll("span:not(.seq-label)")].map((s) =>
        Number(s.textContent),
      ),
    );
    const preset =
      window.document.querySelector(".preset-btn.active").dataset.id;
    return { preset, right, left, link: window.location.search };
  };
  return { click, read };
}

/* ── Generated presets: 2 variants, or 4 with the closed gap ── */
const VARIANTS = {
  classic: 2,
  parallel: 2,
  contrary: 4,
  fan: 2,
  zigzag: 4,
  natural: 2,
};
for (const [preset, variants] of Object.entries(VARIANTS)) {
  const app = await boot();
  // The app starts on "classic"; clicking the active preset would switch its variant.
  if (preset !== "classic") app.click(`.preset-btn[data-id="${preset}"]`);
  for (let variant = 0; variant < variants; variant++) {
    for (let i = 0; i < 6; i++) app.click("#lenMinus");
    for (let steps = 4; steps <= 10; steps++) {
      const got = app.read();
      const { right, left, link } = got;
      const name = `${preset} variant ${variant}, ${steps} steps`;
      eq(
        [got.preset, right.length, left.length],
        [preset, steps + 1, steps + 1],
        `${name}: length`,
      );
      eq(
        [right, left].every((p) =>
          p.every(
            (o, i) =>
              o >= 1 && o <= 7 && (i === 0 || Math.abs(o - p[i - 1]) === 1),
          ),
        ),
        true,
        `${name}: one octave per step, on the grid`,
      );
      const minGap = variants === 4 && variant % 2 === 1 ? 0 : 1;
      eq(
        right.every((o, i) => o - left[i] >= minGap),
        true,
        `${name}: hands do not cross`,
      );
      eq((await boot(link)).read(), got, `${name}: reopens from ${link}`);
      app.click("#lenPlus");
    }
    app.click("#genBtn");
  }
}

/* ── The natural sign as drawn, and its mirror ── */
const DRAWN = {
  right: [7, 6, 5, 6, 7, 6, 5, 4, 3],
  left: [6, 5, 4, 3, 2, 3, 4, 3, 2],
};
const app = await boot();
app.click('.preset-btn[data-id="natural"]');
let { right, left } = app.read();
eq({ right, left }, DRAWN, "natural: 8 steps match the drawing");
app.click("#genBtn");
({ right, left } = app.read());
eq(
  { right, left },
  { right: [...DRAWN.right].reverse(), left: [...DRAWN.left].reverse() },
  "natural: Generate shows the mirror",
);

/* ── Links saved before "natural" existed ── */
const SAVED = [
  {
    preset: "zigzag",
    link: "?p=8404",
    right: [5, 6, 5, 6, 5, 6, 5, 6, 5],
    left: [4, 3, 4, 3, 4, 3, 4, 3, 4],
  },
  { preset: "custom", link: "?p=c405acbac6ac68a688", ...DRAWN },
  {
    preset: "random",
    link: "?p=a405758e59638d3450",
    right: [6, 7, 6, 5, 4, 5, 6, 5, 6],
    left: [5, 4, 5, 4, 3, 4, 3, 2, 3],
  },
];
for (const { preset, link, right, left } of SAVED) {
  eq(
    (await boot(link)).read(),
    { preset, right, left, link },
    `saved link ${link}`,
  );
}

console.log(`gamgen-rules-check: ${checks} checks, ${failures} failures`);
process.exit(failures ? 1 : 0);
