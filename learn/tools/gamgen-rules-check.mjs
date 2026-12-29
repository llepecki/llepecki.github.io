#!/usr/bin/env node
/*
 * jsdom check for gamgen/index.html (Piano Scale Pattern Generator).
 *
 * Every generated preset and its mirror, at every length, must move each hand
 * one octave per step, stay on the 7-octave grid, never cross the hands, and
 * reopen unchanged from its ?p= link. At 8 steps they must match their drawings.
 * Random and custom patterns must reopen from their links too.
 *
 * A picked colour must survive a reload in both themes, and the theme must keep
 * following the system until the button is used. A custom drawing must offer
 * only left-hand starts that can be finished, survive a visit to another preset,
 * and let its last point be undone.
 *
 * Run from learn/: npm run gamgen-rules-check
 * Include the five open regressions: npm run gamgen-rules-check -- --regressions
 * The playback test uses installed Chrome or CHROME_PATH.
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

const regressions = process.argv.includes("--regressions");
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

async function boot(query = "", dark = false, blockStorage = false) {
  let onSystemTheme;
  const { window } = new JSDOM(HTML, {
    url: "https://lepecki.com/learn/gamgen/" + query,
    runScripts: "dangerously",
    beforeParse(w) {
      if (blockStorage) {
        Object.defineProperty(w, "localStorage", {
          get() {
            throw new w.DOMException("Storage blocked", "SecurityError");
          },
        });
      }
      w.matchMedia = () => ({
        matches: dark,
        addEventListener: (_type, fn) => (onSystemTheme = fn),
      });
    },
  });
  await new Promise((resolve) => window.addEventListener("load", resolve));
  const click = (selector) => window.document.querySelector(selector).click();
  const read = () => {
    const sequence = window.document.querySelector("#seqBox");
    if (window.getComputedStyle(sequence).display === "none") return null;
    const [right, left] = [...sequence.children].map((row) =>
      [...row.querySelectorAll("span:not(.seq-label)")].map((s) =>
        Number(s.textContent),
      ),
    );
    const preset =
      window.document.querySelector(".preset-btn.active").dataset.id;
    return { preset, right, left, link: window.location.search };
  };
  const strokes = () => {
    const lines = [...window.document.querySelectorAll("#svgContainer line")];
    return [lines[0], lines.at(-1)].map((l) => l.getAttribute("stroke"));
  };
  const systemTheme = (matches) => {
    onSystemTheme({ matches });
    return window.document.body.classList.contains("dark");
  };
  return { click, read, strokes, systemTheme, document: window.document };
}

function checkPattern(got, preset, steps, name) {
  const { right, left } = got;
  eq(
    [got.preset, right.length, left.length],
    [preset, steps + 1, steps + 1],
    `${name}: length`,
  );
  eq(
    [right, left].every((p) =>
      p.every(
        (o, i) => o >= 1 && o <= 7 && (i === 0 || Math.abs(o - p[i - 1]) === 1),
      ),
    ),
    true,
    `${name}: one octave per step, on the grid`,
  );
  eq(
    right.every((o, i) => o > left[i]),
    true,
    `${name}: hands do not cross`,
  );
}

/* ── Generated presets at 8 steps: right and left hand, then the mirror ── */
const DRAWN = {
  classic: ["345676543", "234323432", "765676567", "654323456"],
  natural: ["765676543", "654323432", "345676567", "234323456"],
  bat: ["456565654", "323434323", "565454565", "432323234"],
  stairs: ["345456567", "232343456", "767656543", "654543432"],
  anchor: ["345676543", "232323232", "767676767", "654323456"],
  canon: ["456545654", "323432343", "565456545", "432343234"],
};
for (const [preset, drawn] of Object.entries(DRAWN)) {
  const app = await boot();
  // The app starts on "classic"; clicking the active preset would switch its variant.
  if (preset !== "classic") app.click(`.preset-btn[data-id="${preset}"]`);
  for (let variant = 0; variant < 2; variant++) {
    for (let i = 0; i < 6; i++) app.click("#lenMinus");
    for (let steps = 4; steps <= 10; steps++) {
      const got = app.read();
      const { right, left, link } = got;
      const name = `${preset} variant ${variant}, ${steps} steps`;
      checkPattern(got, preset, steps, name);
      if (steps === 8)
        eq(
          [right.join(""), left.join("")],
          drawn.slice(variant * 2, variant * 2 + 2),
          `${name}: as drawn`,
        );
      eq((await boot(link)).read(), got, `${name}: reopens from ${link}`);
      app.click("#lenPlus");
    }
    app.click("#genBtn");
  }
}

/* ── Random patterns, colours, theme, drawing ── */
{
  const page = await boot();
  page.click('.preset-btn[data-id="random"]');
  const checkbox = page.document.querySelector("#returnChk");
  for (let i = 0; i < 4; i++) page.click("#lenMinus");
  for (let steps = 4; steps <= 10; steps++) {
    eq(
      checkbox.disabled,
      steps % 2 !== 0,
      `random: return availability at ${steps}`,
    );
    for (const ret of steps % 2 ? [false] : [false, true]) {
      if (checkbox.checked !== ret) page.click("#returnChk");
      const name = `random, ${steps} steps, return ${ret}`;
      const got = page.read();
      checkPattern(got, "random", steps, name);
      if (ret) {
        eq(
          [got.right.at(-1), got.left.at(-1)],
          [got.right[0], got.left[0]],
          `${name}: returns to start`,
        );
      }
      const reopened = await boot(got.link);
      eq(reopened.read(), got, `${name}: reopens from ${got.link}`);
      eq(
        reopened.document.querySelector("#returnChk").checked,
        ret,
        `${name}: restored checkbox`,
      );
    }
    page.click("#lenPlus");
  }
}
{
  const fallback = (await boot()).read();
  for (const link of [
    "?p=340", // truncated header
    "?p=zzzz",
    "?p=34040", // extra data
    "?p=6004", // missing random path
    "?p=700451450000", // custom path with repeated octaves
  ]) {
    eq((await boot(link)).read(), fallback, `reject malformed link ${link}`);
  }
  if (regressions) {
    // The left hand moves from 4 to 2. Only the return bit changes.
    eq(
      (await boot("?p=60052eb1a208")).read().preset,
      "random",
      "accept open random path",
    );
    eq(
      (await boot("?p=60072eb1a208")).read(),
      fallback,
      "reject a false return-to-start claim",
    );
  }
}
for (const dark of [false, true]) {
  const page = await boot("", dark);
  const titles = () =>
    [...page.document.querySelectorAll(".color-dot")].map((dot) => dot.title);
  const english = ["Red", "Blue", "Green", "Purple"];
  const polish = ["Czerwony", "Niebieski", "Zielony", "Fioletowy"];
  page.click("#langBtn");
  eq(titles(), [...polish, ...polish], `Polish colour names, dark ${dark}`);
  page.click("#langBtn");
  eq(titles(), [...english, ...english], `English colour names, dark ${dark}`);

  const checkPreviews = () => {
    const previews = [...page.document.querySelectorAll(".mini-svg")];
    eq(previews.length, 8, "one preview per preset");
    for (const preview of previews) {
      const id = preview.parentElement.dataset.id;
      const lines = preview.querySelectorAll("line");
      if (id === "custom") {
        eq(preview.querySelectorAll("path").length, 1, "custom pencil");
      } else {
        eq(lines.length, 16, `${id} preview has two eight-step paths`);
        eq(
          [lines[0], lines[15]].map((line) => line?.getAttribute("stroke")),
          page.strokes(),
          `${id} preview colours`,
        );
      }
    }
  };
  checkPreviews();
  page.click("#colorRowL .color-dot:nth-child(3)");
  checkPreviews();
  const reopened = await boot(page.read().link, dark);
  eq(
    reopened.strokes(),
    page.strokes(),
    `green left hand survives a reload, dark ${dark}`,
  );
}
{
  const page = await boot();
  eq(
    [page.systemTheme(true), page.systemTheme(false)],
    [true, false],
    "theme follows the system",
  );
  page.click("#darkBtn");
  eq(page.systemTheme(false), true, "a theme chosen with the button stays");
}
if (regressions) {
  const page = await boot("", false, true);
  page.click("#darkBtn");
  page.systemTheme(true);
  eq(page.systemTheme(false), true, "manual theme survives blocked storage");
}
{
  const page = await boot();
  page.click('.preset-btn[data-id="custom"]');
  const dots = () => [
    ...page.document.querySelectorAll('#svgContainer circle[r="15"]'),
  ];
  const octave = (c) => 7 - (Number(c.getAttribute("cy")) - 36) / 46;
  const draw = (octaves) => {
    for (const o of octaves)
      dots()
        .find((c) => octave(c) === o)
        .dispatchEvent(new page.document.defaultView.Event("click"));
  };
  draw([7, 6, 5, 4, 3, 2, 3, 4, 5]);
  eq(
    dots().map(octave),
    [2, 4, 6],
    "drawing offers only left-hand starts that can be finished",
  );

  draw([6, 5, 4, 3, 2, 1, 2, 3, 4]);
  const finished = page.read();
  eq(
    (await boot(finished.link)).read(),
    finished,
    "finished drawing reopens from its link",
  );
  page.click('.preset-btn[data-id="canon"]');
  page.click('.preset-btn[data-id="custom"]');
  eq(
    page.read(),
    finished,
    "finished drawing survives a visit to another preset",
  );
  page.click("#undoBtn");
  eq(
    dots().map(octave),
    [4, 2],
    "last point of a finished drawing can be undone",
  );
  if (regressions) {
    page.click('.preset-btn[data-id="canon"]');
    page.click('.preset-btn[data-id="custom"]');
    eq(
      dots().map(octave),
      [4, 2],
      "resume unfinished drawing after visiting another preset",
    );

    const resized = await boot(finished.link);
    resized.click("#lenPlus");
    resized.click("#lenMinus");
    eq(
      resized.read(),
      finished,
      "returning to the original length restores the drawing",
    );
  }
}

if (regressions) {
  // jsdom does not model loss of keyboard focus when a button is disabled.
  const { default: puppeteer } = await import("puppeteer-core");
  const browser = await puppeteer.launch(
    process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : { channel: "chrome" },
  );
  try {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on("request", (req) =>
      req.url().startsWith("file:") ? req.continue() : req.abort(),
    );
    await page.goto(
      new URL("../gamgen/index.html?p=0004", import.meta.url).href,
    );
    await page.focus("#playBtn");
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => {
        const play = document.querySelector("#playBtn");
        return (
          document
            .querySelector("#stepCounter")
            .textContent.endsWith("4 / 4") &&
          !play.disabled &&
          play.getAttribute("aria-disabled") !== "true"
        );
      },
      { timeout: 10000 },
    );
    eq(
      await page.evaluate(() => document.activeElement.id),
      "playBtn",
      "Animate retains keyboard focus after playback",
    );
  } finally {
    await browser.close();
  }
}

if (!regressions) {
  console.log(
    "Run with --regressions to include the five open issues (requires Chrome).",
  );
}
console.log(`gamgen-rules-check: ${checks} checks, ${failures} failures`);
process.exit(failures ? 1 : 0);
