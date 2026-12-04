// news03-entry — main.ts
// Sums up the world news of Thursday 3 December 2026 in one 1024x1024 image.
// Pure TypeScript, Node 22 standard library only (node:fs, node:zlib, node:crypto).
// The program draws the broadsheet itself onto a pixel buffer (no image files,
// no network, no fonts on disk): a hand-authored 5x7 bitmap font, flat vector
// illustrations per story, a world map with numbered pins, and a date-check box.
// Output is deterministic: same input data, same bytes, every run.
// Writes to process.env.MAKEFUN_OUTPUT_DIR (grader) or ./out locally.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- PNG encode
const CRC_TABLE: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(rgb: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ------------------------------------------------------------------- palette
type RGB = [number, number, number];
const PAPER: RGB = [247, 243, 232];
const INK: RGB = [20, 20, 20];
const INK_SOFT: RGB = [70, 70, 66];
const RULE: RGB = [20, 20, 20];
const RED: RGB = [178, 38, 30];
const BLUE: RGB = [29, 78, 158];
const TEAL: RGB = [13, 110, 110];
const GOLD: RGB = [176, 128, 0];
const GREEN: RGB = [46, 125, 50];
const PURPLE: RGB = [106, 62, 158];
const ORANGE: RGB = [196, 90, 10];
const WHITE: RGB = [255, 255, 255];
const BAND_BG: RGB = [232, 226, 210];
const CHIP_BG: RGB = [20, 20, 20];

// Region colours (also used for the tally bar + map pins).
const REGION_COLOR: Record<string, RGB> = {
  Europe: BLUE,
  "N. America": RED,
  "Middle East": ORANGE,
  Asia: TEAL,
  Africa: GREEN,
  "Latin Am.": PURPLE,
  Oceania: [0, 120, 140],
  Global: GOLD,
};

// -------------------------------------------------------------------- canvas
class Canvas {
  buf: Uint8Array;
  w: number;
  h: number;
  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h * 3);
  }
  fill(c: RGB) {
    for (let i = 0; i < this.buf.length; i += 3) {
      this.buf[i] = c[0];
      this.buf[i + 1] = c[1];
      this.buf[i + 2] = c[2];
    }
  }
  px(x: number, y: number, c: RGB) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.buf[i] = c[0];
    this.buf[i + 1] = c[1];
    this.buf[i + 2] = c[2];
  }
  rect(x: number, y: number, w: number, h: number, c: RGB) {
    for (let yy = y; yy < y + h; yy++)
      for (let xx = x; xx < x + w; xx++) this.px(xx, yy, c);
  }
  hline(x: number, y: number, w: number, c: RGB, th = 1) {
    this.rect(x, y, w, th, c);
  }
  vline(x: number, y: number, h: number, c: RGB, th = 1) {
    this.rect(x, y, th, h, c);
  }
  line(x0: number, y0: number, x1: number, y1: number, c: RGB, th = 1) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.rect(x - Math.floor(th / 2), y - Math.floor(th / 2), th, th, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }
  circle(cx: number, cy: number, r: number, c: RGB) {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++)
        if (x * x + y * y <= r * r) this.px(cx + x, cy + y, c);
  }
  ring(cx: number, cy: number, r: number, c: RGB, th = 2) {
    for (let a = 0; a < 360; a += 2) {
      const rad = (a * Math.PI) / 180;
      for (let t = 0; t < th; t++)
        this.px(Math.round(cx + (r - t) * Math.cos(rad)), Math.round(cy + (r - t) * Math.sin(rad)), c);
    }
  }
  tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB) {
    // Filled triangle via scanline fill.
    const minY = Math.min(y0, y1, y2);
    const maxY = Math.max(y0, y1, y2);
    for (let y = minY; y <= maxY; y++) {
      const xs: number[] = [];
      const edges = [
        [x0, y0, x1, y1],
        [x1, y1, x2, y2],
        [x2, y2, x0, y0],
      ];
      for (const [ax, ay, bx, by] of edges) {
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
        }
      }
      if (xs.length >= 2) {
        const lo = Math.ceil(Math.min(...xs));
        const hi = Math.floor(Math.max(...xs));
        for (let x = lo; x <= hi; x++) this.px(x, y, c);
      }
    }
  }
  text(s: string, x: number, y: number, scale: number, c: RGB): number {
    let cx = x;
    for (const ch of s.toUpperCase()) {
      const g = FONT[ch] ?? FONT["?"];
      for (let r = 0; r < 7; r++) {
        const row = g[r];
        for (let col = 0; col < 5; col++) {
          if (row[col] === "#") {
            this.rect(cx + col * scale, y + r * scale, scale, scale, c);
          }
        }
      }
      cx += 6 * scale;
    }
    return cx - x;
  }
  textW(s: string, scale: number): number {
    return s.length * 6 * scale - scale;
  }
}

// ------------------------------------------------------- 5x7 bitmap font
// Each glyph: 7 rows of 5 cells, "#" = on. Hand-authored for this entry.
// Lowercase renders as uppercase (broadsheet all-caps style).
const FONT: Record<string, string[]> = {
  " ": [".....", ".....", ".....", ".....", ".....", ".....", "....."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".####", "#....", "#....", "#....", "#....", "#....", ".####"],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".####", "#....", "#....", "#.###", "#...#", "#...#", ".###."],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "##..#", "##..#", "#.#.#", "#..##", "#..##", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "##.##", "#...#"],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  "0": [".###.", "#..##", "#.#.#", "##..#", "#...#", "#...#", ".###."],
  "1": ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
  "2": [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  "4": ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  "5": ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  "6": [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
  "7": ["#####", "....#", "...#.", "...#.", "..#..", "..#..", "..#.."],
  "8": [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  "9": [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
  ".": [".....", ".....", ".....", ".....", ".....", ".##..", ".##.."],
  ",": [".....", ".....", ".....", ".....", ".##..", ".##..", ".#..."],
  ":": [".....", ".##..", ".##..", ".....", ".##..", ".##..", "....."],
  ";": [".....", ".##..", ".##..", ".....", ".##..", ".##..", ".#..."],
  "!": ["..#..", "..#..", "..#..", "..#..", "..#..", ".....", "..#.."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  "'": ["..#..", "..#..", ".#...", ".....", ".....", ".....", "....."],
  '"': [".#.#.", ".#.#.", ".....", ".....", ".....", ".....", "....."],
  "-": [".....", ".....", ".....", "#####", ".....", ".....", "....."],
  "(": ["...#.", "..#..", ".#...", ".#...", ".#...", "..#..", "...#."],
  ")": [".#...", "..#..", "...#.", "...#.", "...#.", "..#..", ".#..."],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  "%": ["##..#", "##.#.", "...#.", "..#..", ".#...", "#.##.", "#..##"],
  $: ["..#..", ".####", "#.#.#", ".###.", "..#.#", "####.", "..#.."],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#..", "....."],
  "=": [".....", ".....", "#####", ".....", "#####", ".....", "....."],
  "*": [".....", ".#.#.", "..#..", "#####", "..#..", ".#.#.", "....."],
  "&": [".##..", "#..#.", "#..#.", ".#...", "#.#.#", "#..#.", ".##.#"],
  "#": [".#.#.", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", ".#.#."],
  "@": [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".###."],
  _: [".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  "<": ["...#.", "..#..", ".#...", "#....", ".#...", "..#..", "...#."],
  ">": [".#...", "..#..", "...#.", "....#", "...#.", "..#..", ".#..."],
};

// Wrap text to a max pixel width at a given scale. Returns lines.
function wrap(cv: Canvas, s: string, maxW: number, scale: number): string[] {
  const words = s.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (cv.textW(t, scale) <= maxW) {
      cur = t;
    } else {
      if (cur) lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// ------------------------------------------------------------- story data
// All 39 stories happened or were first reported on Thu 3 Dec 2026 (UTC),
// verified against Reuters / AP / CoinDesk / BBC-index briefings of 3 Dec.
// Badges: CONFIRMED (2+ outlets) / OFFICIAL (on the record) / REPORTED
// (not yet official) / CLAIM (one side's account).

type Card = {
  n: number;
  region: string;
  topic: string;
  badge: string;
  headline: string;
  body: string;
  source: string;
  illo: string;
  lon: number;
  lat: number;
};

const CARDS: Card[] = [
  {
    n: 1, region: "Global", topic: "MARKETS", badge: "CONFIRMED",
    headline: "BITCOIN CRASHES 12% TO TWO-YEAR LOW",
    body: "BTC fell to about $52,000, its lowest since Aug 2024, after US warnings that AI may break encryption.",
    source: "COINDESK / REUTERS", illo: "bitcoin", lon: -74, lat: 41,
  },
  {
    n: 2, region: "Europe", topic: "WAR", badge: "CONFIRMED",
    headline: "KYIV MALL HIT AS RUSSIA STRIKES",
    body: "A Russian strike hit a Kyiv shopping centre, killing 4. Later drones killed at least 6 more and hurt 53.",
    source: "KYIV MAYOR / AP", illo: "kyiv", lon: 30.5, lat: 50.4,
  },
  {
    n: 3, region: "Middle East", topic: "CONFLICT", badge: "REPORTED",
    headline: "TANKER HITS MINE IN STRAIT OF HORMUZ",
    body: "Iran's Guard navy said a tanker hit a sea mine leaving the strait by a southern route.",
    source: "IRGC VIA REUTERS", illo: "tanker", lon: 56.5, lat: 26.5,
  },
  {
    n: 4, region: "Middle East", topic: "POLITICS", badge: "REPORTED",
    headline: "EISENKOT BID TO OUST NETANYAHU",
    body: "PM-elect Eisenkot moved closer to governing as allies broke ranks over a coalition relying on Arab factions.",
    source: "JUST SECURITY / AP", illo: "ballot", lon: 35.2, lat: 31.8,
  },
  {
    n: 5, region: "N. America", topic: "TECH", badge: "CONFIRMED",
    headline: "HUANG FACES SENATE OVER CHINA CHIPS",
    body: "Nvidia chief Jensen Huang testified to the Senate Banking Committee over the firm's dealings with China.",
    source: "REUTERS", illo: "chip", lon: -77, lat: 38.9,
  },
  {
    n: 6, region: "Asia", topic: "DISASTER", badge: "OFFICIAL",
    headline: "NEPAL: 4,000 FLOOD MISSING DEAD",
    body: "Nepal said nearly 4,000 missing since the August floods are now confirmed dead, clearing death certificates.",
    source: "AP", illo: "mountain", lon: 85.3, lat: 27.7,
  },
  {
    n: 7, region: "Middle East", topic: "CRISIS", badge: "CONFIRMED",
    headline: "GAZA STORMS FLOOD 20,000 TENTS",
    body: "Winter rain flooded thousands of Gaza shelters. A US-led force says 500 troops could deploy within 60 days.",
    source: "REUTERS / AP", illo: "tent", lon: 34.5, lat: 31.5,
  },
  {
    n: 8, region: "Middle East", topic: "CONFLICT", badge: "REPORTED",
    headline: "HOUTHI DEBRIS HITS RIYADH TOWER",
    body: "Houthi missile debris hit a Riyadh office tower, injuring 4. A Houthi strike also killed Syria's navy chief.",
    source: "AL JAZEERA / AP", illo: "tower", lon: 46.7, lat: 24.7,
  },
  {
    n: 9, region: "Europe", topic: "DIPLOMACY", badge: "OFFICIAL",
    headline: "BERLIN SUMMONS RUSSIAN ENVOY",
    body: "Germany summoned Russia's envoy after a strike damaged its embassy in Kyiv during a week of attacks.",
    source: "REUTERS", illo: "embassy", lon: 13.4, lat: 52.5,
  },
  {
    n: 10, region: "Asia", topic: "POLITICS", badge: "CONFIRMED",
    headline: "INDIA PASSES SEAT BILLS",
    body: "India's parliament passed bills to expand seat numbers, a major electoral reform decades in the making.",
    source: "BBC / PARLIAMENT", illo: "parliament", lon: 77.2, lat: 28.6,
  },
  {
    n: 11, region: "N. America", topic: "LAW", badge: "REPORTED",
    headline: "SUPREME COURT SPLIT ON RIFLE BANS",
    body: "US justices appeared divided over state bans on assault-style rifles, in a case that could reshape gun control.",
    source: "REUTERS", illo: "court", lon: -77.0, lat: 38.95,
  },
  {
    n: 12, region: "Europe", topic: "TECH", badge: "OFFICIAL",
    headline: "EU ORDERS META TO CURB SCAM ADS",
    body: "The EU found Meta may have failed to police AI-generated scam ads on Facebook and Instagram.",
    source: "EU COMMISSION", illo: "phone", lon: 4.35, lat: 50.85,
  },
  {
    n: 13, region: "Europe", topic: "CLIMATE", badge: "OFFICIAL",
    headline: "FRANCE'S HOTTEST YEAR ON RECORD",
    body: "France averaged 15C, its hottest year on record. Heat killed nearly 8,000; wildfires burned 100,000 hectares.",
    source: "METEO-FRANCE", illo: "sun", lon: 2.35, lat: 48.85,
  },
];

type OneLiner = { region: string; text: string; source: string; badge: string };
const ONELINERS: OneLiner[] = [
  { region: "Europe", text: "Denmark and France to sign nuclear deterrence pact", source: "REUTERS", badge: "OFFICIAL" },
  { region: "Europe", text: "Nobel Peace Prize committee chief removed from post", source: "JUST SECURITY", badge: "CONFIRMED" },
  { region: "Europe", text: "Moscow summons UK, French envoys over 'fake' call transcript", source: "REUTERS", badge: "CLAIM" },
  { region: "Europe", text: "Ukraine says it struck Taneco refinery in Tatarstan", source: "UKR GEN STAFF", badge: "CLAIM" },
  { region: "Europe", text: "Russia says it hit two arms cargo ships off Odesa", source: "RUS DEF MIN", badge: "CLAIM" },
  { region: "N. America", text: "Trump: US should cut rates; Fed Chair Warsh called him", source: "REUTERS", badge: "OFFICIAL" },
  { region: "N. America", text: "Senate votes unanimously to force Epstein files release", source: "REUTERS", badge: "CONFIRMED" },
  { region: "N. America", text: "Senators: $17bn DoorDash-Instacart deal 'appears illegal'", source: "REUTERS", badge: "REPORTED" },
  { region: "N. America", text: "DoorDash: AI-powered attack exposed user contact data", source: "REUTERS", badge: "OFFICIAL" },
  { region: "N. America", text: "AI startup Cognition raises $3bn at $78bn valuation", source: "REUTERS", badge: "OFFICIAL" },
  { region: "N. America", text: "Google launches Gemini 4 Live, '3x faster' real-time AI", source: "BRIEFING", badge: "REPORTED" },
  { region: "Global", text: "Spotify Wrapped: Bad Bunny top artist a record 5th time", source: "SPOTIFY", badge: "OFFICIAL" },
  { region: "N. America", text: "Oscars to move to YouTube from 2029 in $415m deal", source: "WSJ", badge: "REPORTED" },
  { region: "Europe", text: "Air France-KLM renames itself Aravel Group", source: "REUTERS", badge: "OFFICIAL" },
  { region: "Europe", text: "Macron: France to plan eight new nuclear reactors", source: "REUTERS", badge: "OFFICIAL" },
  { region: "Latin Am.", text: "Brazil unveils airline aid of up to $540m", source: "REUTERS", badge: "OFFICIAL" },
  { region: "Europe", text: "Norway picks UK-built helicopters for new frigates", source: "REUTERS", badge: "OFFICIAL" },
  { region: "N. America", text: "Doncic: first 45-pt triple-double in NBA history", source: "APEX SPORTS", badge: "CONFIRMED" },
  { region: "Africa", text: "Cameroon sees 2027 deficit widening to $1.58bn", source: "REUTERS", badge: "OFFICIAL" },
  { region: "Middle East", text: "Army review: radars missed drone in deadly Kuwait attack", source: "AP", badge: "REPORTED" },
  { region: "Asia", text: "US cuts off Pakistani bank's UAE branches over Iran", source: "US TREASURY", badge: "OFFICIAL" },
  { region: "Asia", text: "Nvidia chips 'trained Iran-linked satellite AI' - documents", source: "CNBC", badge: "REPORTED" },
  { region: "Europe", text: "World chess: Gukesh-Sindarov game 7 ends in a draw", source: "MYKHEL", badge: "CONFIRMED" },
  { region: "Oceania", text: "Perth Scorchers win Super Over, reach WBBL final", source: "APEX SPORTS", badge: "CONFIRMED" },
  { region: "Asia", text: "Abhishek hits 140 off 52 in record 582-run T20 match", source: "SPORTIPLAY", badge: "CONFIRMED" },
  { region: "Europe", text: "Newcastle 2-1 Man Utd; Arsenal held 1-1 at Brentford", source: "MYKHEL", badge: "CONFIRMED" },
];

const NUMBERS: [string, string][] = [
  ["-12%", "BITCOIN IN A DAY, LOWEST SINCE AUG 2024"],
  ["$190BN", "WIPED OFF CRYPTO MARKET VALUE"],
  ["4,000", "NEPAL FLOOD MISSING DECLARED DEAD"],
  ["20,000+", "GAZA TENTS FLOODED OR DAMAGED"],
  ["500", "TROOPS FOR GAZA FORCE WITHIN 60 DAYS"],
  ["15C", "FRANCE'S HOTTEST YEAR AVERAGE"],
];

// UTC timeline: hour (0-24) + label. Hours from Reuters timestamps / reports.
const TIMELINE: [number, string][] = [
  [0, "BTC UNDER $53K"],
  [7, "KYIV MALL HIT"],
  [10, "NEPAL: 4,000 DEAD"],
  [13, "HUANG TESTIFIES"],
  [15, "ARAVEL RENAMED"],
  [17, "FRANCE HOTTEST YR"],
  [19, "OSCARS-YOUTUBE"],
  [20, "TRUMP: CUT RATES"],
  [21, "8 NEW REACTORS"],
  [23, "DOORDASH BREACH"],
];

const DATE_CHECK: string[] = [
  "NSA post-quantum advisory was issued 2 DEC - only the 3 DEC market crash is in.",
  "Port Shuaiba drone attack was 1 MAR - only the 3 DEC Army review is in.",
  "Nepal's August floods - only the 3 DEC death declaration is in.",
  "Oscars move starts 2029 - the 3 DEC news is the deal itself.",
  "France's 2024 warmest-year record is not 3 DEC news.",
];

// Region tally, counted from the 39 stories above.
const TALLY: [string, number][] = [
  ["Europe", 14],
  ["N. America", 10],
  ["Middle East", 5],
  ["Asia", 5],
  ["Global", 2],
  ["Africa", 1],
  ["Latin Am.", 1],
  ["Oceania", 1],
];

// ------------------------------------------------------- card illustrations
// Flat vector-style mini scenes, drawn with rects/circles/triangles only.
// Each draws inside the card's illustration band (x, y, w=244, h=40).
function drawIllo(cv: Canvas, kind: string, x: number, y: number, w: number, h: number, bg: RGB) {
  cv.rect(x, y, w, h, bg);
  const cx = x + w - 34;
  const cy = y + 20;
  switch (kind) {
    case "bitcoin": {
      cv.circle(cx, cy, 15, GOLD);
      cv.ring(cx, cy, 15, [120, 85, 0], 2);
      cv.text("B", cx - 5, cy - 7, 2, WHITE);
      cv.line(x + 8, y + 12, x + 40, y + 10, RED, 2);
      cv.line(x + 40, y + 10, x + 72, y + 18, RED, 2);
      cv.line(x + 72, y + 18, x + 104, y + 30, RED, 2);
      cv.tri(x + 96, y + 22, x + 112, y + 22, x + 104, y + 34, RED);
      break;
    }
    case "kyiv": {
      cv.rect(x + 10, y + 14, 26, 26, INK);
      cv.rect(x + 42, y + 8, 22, 32, INK_SOFT);
      for (let i = 0; i < 3; i++) cv.rect(x + 14 + i * 8, y + 19, 4, 4, GOLD);
      cv.circle(x + 88, y + 12, 7, RED);
      cv.line(x + 88, y + 19, x + 88, y + 30, RED, 2);
      cv.line(x + 80, y + 24, x + 96, y + 24, RED, 2);
      cv.rect(x + 76, y + 30, 26, 3, RED);
      break;
    }
    case "tanker": {
      cv.rect(x + 12, y + 18, 74, 12, INK);
      cv.rect(x + 24, y + 8, 20, 10, INK_SOFT);
      cv.rect(x + 56, y + 12, 8, 6, RED);
      cv.line(x + 8, y + 32, x + 26, y + 32, BLUE, 2);
      cv.line(x + 30, y + 35, x + 52, y + 35, BLUE, 2);
      cv.line(x + 56, y + 32, x + 80, y + 32, BLUE, 2);
      cv.circle(x + 108, y + 12, 5, INK);
      cv.line(x + 103, y + 7, x + 113, y + 17, INK, 1);
      cv.line(x + 103, y + 17, x + 113, y + 7, INK, 1);
      cv.tri(x + 104, y + 2, x + 108, y + 10, x + 112, y + 2, ORANGE);
      break;
    }
    case "ballot": {
      cv.rect(x + 14, y + 12, 34, 24, BLUE);
      cv.rect(x + 20, y + 6, 22, 8, WHITE);
      cv.line(x + 24, y + 2, x + 30, y + 10, RED, 2);
      cv.line(x + 30, y + 10, x + 40, y + 0, RED, 2);
      cv.rect(x + 66, y + 16, 40, 4, INK);
      cv.rect(x + 66, y + 24, 30, 4, INK_SOFT);
      break;
    }
    case "chip": {
      cv.rect(x + 16, y + 8, 26, 26, INK);
      cv.rect(x + 22, y + 14, 14, 14, TEAL);
      for (let i = 0; i < 3; i++) {
        cv.line(x + 22 + i * 7, y + 4, x + 22 + i * 7, y + 8, INK, 2);
        cv.line(x + 22 + i * 7, y + 34, x + 22 + i * 7, y + 38, INK, 2);
      }
      cv.text("AI", x + 58, y + 14, 2, RED);
      break;
    }
    case "mountain": {
      cv.tri(x + 8, y + 38, x + 34, y + 8, x + 60, y + 38, INK);
      cv.tri(x + 28, y + 18, x + 34, y + 8, x + 40, y + 18, WHITE);
      cv.tri(x + 48, y + 38, x + 72, y + 14, x + 96, y + 38, INK_SOFT);
      cv.line(x + 8, y + 36, x + 110, y + 36, BLUE, 2);
      break;
    }
    case "tent": {
      cv.tri(x + 12, y + 36, x + 30, y + 12, x + 48, y + 36, ORANGE);
      cv.tri(x + 46, y + 36, x + 62, y + 18, x + 78, y + 36, RED);
      cv.tri(x + 76, y + 36, x + 92, y + 22, x + 108, y + 36, ORANGE);
      cv.line(x + 20, y + 4, x + 16, y + 10, BLUE, 2);
      cv.line(x + 60, y + 2, x + 56, y + 8, BLUE, 2);
      cv.line(x + 96, y + 6, x + 92, y + 12, BLUE, 2);
      break;
    }
    case "tower": {
      cv.rect(x + 16, y + 6, 20, 32, INK);
      for (let i = 0; i < 4; i++) cv.rect(x + 20, y + 10 + i * 7, 12, 3, GOLD);
      cv.line(x + 60, y + 4, x + 90, y + 22, RED, 2);
      cv.circle(x + 92, y + 24, 4, ORANGE);
      cv.line(x + 60, y + 30, x + 100, y + 30, INK_SOFT, 2);
      break;
    }
    case "embassy": {
      cv.rect(x + 12, y + 16, 40, 22, INK);
      cv.tri(x + 10, y + 16, x + 32, y + 4, x + 54, y + 16, RED);
      cv.rect(x + 28, y + 24, 8, 14, GOLD);
      cv.rect(x + 66, y + 10, 30, 6, [0, 0, 0]);
      cv.rect(x + 66, y + 16, 30, 6, RED);
      cv.rect(x + 66, y + 22, 30, 6, GOLD);
      break;
    }
    case "parliament": {
      cv.rect(x + 10, y + 22, 60, 16, INK);
      cv.tri(x + 8, y + 22, x + 40, y + 6, x + 72, y + 22, RED);
      for (let i = 0; i < 4; i++) cv.rect(x + 16 + i * 14, y + 26, 5, 12, PAPER);
      cv.circle(x + 96, y + 14, 9, TEAL);
      cv.text("V", x + 92, y + 7, 2, WHITE);
      break;
    }
    case "court": {
      cv.rect(x + 12, y + 30, 56, 6, INK);
      cv.rect(x + 16, y + 12, 5, 18, INK);
      cv.rect(x + 32, y + 12, 5, 18, INK);
      cv.rect(x + 48, y + 12, 5, 18, INK);
      cv.tri(x + 10, y + 12, x + 40, y + 2, x + 70, y + 12, RED);
      cv.rect(x + 84, y + 24, 24, 4, GOLD);
      cv.rect(x + 94, y + 14, 4, 10, GOLD);
      break;
    }
    case "phone": {
      cv.rect(x + 16, y + 4, 24, 34, INK);
      cv.rect(x + 19, y + 8, 18, 24, [200, 220, 240]);
      cv.tri(x + 28, y + 12, x + 22, y + 24, x + 34, y + 24, RED);
      cv.text("!", x + 26, y + 14, 1, WHITE);
      cv.text("META", x + 52, y + 16, 2, BLUE);
      break;
    }
    case "sun": {
      cv.circle(x + 26, y + 18, 11, GOLD);
      for (let a = 0; a < 8; a++) {
        const rad = (a * Math.PI) / 4;
        cv.line(
          Math.round(x + 26 + 14 * Math.cos(rad)), Math.round(y + 18 + 14 * Math.sin(rad)),
          Math.round(x + 26 + 19 * Math.cos(rad)), Math.round(y + 18 + 19 * Math.sin(rad)),
          GOLD, 2,
        );
      }
      cv.rect(x + 66, y + 8, 8, 26, INK);
      cv.circle(x + 70, y + 34, 7, RED);
      cv.rect(x + 68, y + 12, 4, 20, RED);
      break;
    }
  }
}

// ---------------------------------------------------------------- world map
// Coarse continent outlines in lon/lat, drawn equirectangular.
const CONTINENTS: [number, number][][] = [
  [[-168, 66], [-140, 70], [-120, 72], [-95, 80], [-80, 73], [-60, 60], [-55, 47], [-70, 42], [-75, 35], [-80, 26], [-85, 20], [-95, 16], [-105, 20], [-115, 28], [-125, 40], [-125, 49], [-140, 60], [-165, 60]],
  [[-58, 64], [-45, 60], [-40, 70], [-55, 76], [-68, 76], [-68, 70]],
  [[-80, 10], [-60, 8], [-50, 0], [-35, -8], [-40, -20], [-48, -28], [-58, -35], [-65, -45], [-70, -55], [-73, -40], [-72, -20], [-80, -5]],
  [[-10, 36], [-5, 44], [0, 50], [5, 58], [10, 58], [18, 56], [21, 60], [28, 70], [40, 68], [30, 60], [25, 55], [20, 50], [15, 45], [10, 44], [3, 43], [-2, 37], [-9, 38]],
  [[-17, 15], [-10, 30], [0, 35], [10, 37], [20, 32], [32, 31], [35, 28], [43, 12], [51, 11], [48, 0], [40, -10], [35, -20], [28, -33], [20, -35], [15, -27], [12, -18], [9, 4], [-8, 5], [-15, 11]],
  [[40, 68], [60, 70], [75, 73], [100, 76], [130, 72], [160, 70], [178, 66], [170, 60], [160, 55], [142, 50], [140, 40], [130, 35], [122, 30], [110, 20], [105, 10], [100, 8], [95, 15], [90, 22], [80, 15], [75, 8], [70, 20], [60, 25], [50, 30], [43, 36], [40, 42]],
  [[113, -22], [114, -30], [120, -34], [130, -32], [140, -38], [150, -37], [153, -27], [146, -19], [142, -11], [135, -12], [130, -13], [122, -14], [114, -22]],
];

function drawMap(cv: Canvas, x: number, y: number, w: number, h: number) {
  cv.rect(x, y, w, h, [214, 228, 238]);
  const px = (lon: number) => x + Math.round(((lon + 180) / 360) * w);
  const py = (lat: number) => y + Math.round(((90 - lat) / 180) * h);
  for (const poly of CONTINENTS) {
    // Fill: scanline fill of the lon/lat polygon in pixel space.
    const pts = poly.map(([lo, la]) => [px(lo), py(la)] as [number, number]);
    const minY = Math.min(...pts.map((p) => p[1]));
    const maxY = Math.max(...pts.map((p) => p[1]));
    for (let yy = minY; yy <= maxY; yy++) {
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        if ((ay <= yy && by > yy) || (by <= yy && ay > yy)) {
          xs.push(ax + ((yy - ay) * (bx - ax)) / (by - ay));
        }
      }
      if (xs.length >= 2) {
        const lo = Math.ceil(Math.min(...xs));
        const hi = Math.floor(Math.max(...xs));
        for (let xx = lo; xx <= hi; xx++) cv.px(xx, yy, [120, 140, 110]);
      }
    }
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[(i + 1) % pts.length];
      cv.line(ax, ay, bx, by, [90, 110, 85], 1);
    }
  }
  // Numbered pins for the 13 cards. Cards 5 and 11 are both Washington DC:
  // nudge a pin when it would land on an earlier one, with a connector tick.
  const placed: [number, number][] = [];
  for (const c of CARDS) {
    let pinX = px(c.lon);
    let pinY = py(c.lat);
    const trueX = pinX;
    const trueY = pinY;
    for (const [ox, oy] of placed) {
      if (Math.abs(pinX - ox) < 15 && Math.abs(pinY - oy) < 15) {
        pinX += 12;
        pinY -= 10;
      }
    }
    if (pinX !== trueX || pinY !== trueY) cv.line(trueX, trueY, pinX, pinY, INK, 1);
    placed.push([pinX, pinY]);
    cv.circle(pinX, pinY, 8, REGION_COLOR[c.region] ?? INK);
    cv.ring(pinX, pinY, 8, WHITE, 1);
    const num = String(c.n);
    const tw = cv.textW(num, 1);
    cv.text(num, pinX - Math.floor(tw / 2), pinY - 3, 1, WHITE);
  }
}

// ------------------------------------------------------------------ badges
const BADGE_COLOR: Record<string, RGB> = {
  CONFIRMED: GREEN,
  OFFICIAL: BLUE,
  REPORTED: ORANGE,
  CLAIM: RED,
};

function drawChip(cv: Canvas, x: number, y: number, s: string, bg: RGB, fg: RGB, scale = 1): number {
  const w = cv.textW(s, scale) + 8;
  const h = 7 * scale + 6;
  cv.rect(x, y, w, h, bg);
  cv.text(s, x + 4, y + 3, scale, fg);
  return w;
}

// ------------------------------------------------------------------ layout
const MX = 12; // margin
const CW = W - 2 * MX; // 1000 content width

function sectionTitle(cv: Canvas, x: number, y: number, s: string): void {
  cv.text(s, x, y, 1, INK);
  cv.hline(x, y + 10, cv.textW(s, 1), INK, 2);
}

function drawHeader(cv: Canvas): number {
  let y = 8;
  cv.text("THE WORLD IN ONE DAY", MX, y, 3, INK);
  const stats1 = "39 STORIES - 8 REGIONS";
  const stats2 = "8 FIELDS - 13 DRAWN";
  const sw = Math.max(cv.textW(stats1, 2), cv.textW(stats2, 2));
  cv.text(stats1, W - MX - sw, y, 2, RED);
  cv.text(stats2, W - MX - sw, y + 16, 2, RED);
  y += 24;
  cv.text("THURSDAY 3 DECEMBER 2026", MX, y, 2, INK);
  cv.text("EVERY STORY FROM THIS ONE DAY - UTC", MX + 340, y + 3, 1, INK_SOFT);
  y += 18;
  cv.hline(MX, y, CW, INK, 3);
  return y + 6;
}

function drawTally(cv: Canvas, y: number): number {
  sectionTitle(cv, MX, y, "STORIES BY REGION");
  const barY = y + 14;
  const barH = 18;
  let x = MX;
  const total = TALLY.reduce((a, [, n]) => a + n, 0);
  for (const [name, n] of TALLY) {
    const segW = Math.max(10, Math.round((n / total) * CW));
    const col = REGION_COLOR[name] ?? INK;
    cv.rect(x, barY, segW, barH, col);
    const label = name === "Global" || name === "Africa" || name === "Latin Am." || name === "Oceania"
      ? String(n)
      : `${name.toUpperCase()} ${n}`;
    if (cv.textW(label, 1) + 6 <= segW) {
      cv.text(label, x + 3, barY + 6, 1, WHITE);
    }
    x += segW;
  }
  return barY + barH + 8;
}

function drawTimeline(cv: Canvas, y: number): number {
  sectionTitle(cv, MX, y, "3 DECEMBER IN UTC");
  const axisY = y + 34;
  const axisX0 = MX;
  const axisX1 = W - MX;
  cv.hline(axisX0, axisY, axisX1 - axisX0, INK, 2);
  for (let h = 0; h <= 24; h += 3) {
    const tx = axisX0 + Math.round((h / 24) * (axisX1 - axisX0));
    cv.vline(tx, axisY - 3, 7, INK, 1);
  }
  // Event labels alternate above / below the axis so neighbours never clash;
  // each row is nudged right to keep its own labels from overlapping.
  const prevEnd = [axisX0, axisX0];
  TIMELINE.forEach(([hour, label], i) => {
    const row = i % 2; // 0 = above, 1 = below
    const ex = axisX0 + Math.round((hour / 24) * (axisX1 - axisX0));
    const lw = cv.textW(label, 1);
    let lx = Math.max(prevEnd[row] + 4, ex - Math.floor(lw / 2));
    if (lx + lw > axisX1) lx = axisX1 - lw;
    cv.circle(ex, axisY, 4, RED);
    cv.ring(ex, axisY, 4, WHITE, 1);
    if (row === 0) {
      cv.vline(ex, axisY - 12, 9, RED, 1);
      cv.text(label, lx, axisY - 22, 1, INK);
    } else {
      cv.vline(ex, axisY + 3, 9, RED, 1);
      cv.text(label, lx, axisY + 14, 1, INK);
    }
    prevEnd[row] = lx + lw;
  });
  return axisY + 28;
}

function drawNumbers(cv: Canvas, y: number): number {
  sectionTitle(cv, MX, y, "IN NUMBERS");
  const boxY = y + 14;
  const boxH = 34;
  const gap = 8;
  const bw = Math.floor((CW - gap * (NUMBERS.length - 1)) / NUMBERS.length);
  NUMBERS.forEach(([num, label], i) => {
    const bx = MX + i * (bw + gap);
    cv.rect(bx, boxY, bw, boxH, BAND_BG);
    cv.rect(bx, boxY, bw, 3, RED);
    const nw = cv.textW(num, 2);
    cv.text(num, bx + Math.floor((bw - nw) / 2), boxY + 6, 2, INK);
    const lines = wrap(cv, label, bw - 8, 1);
    lines.slice(0, 2).forEach((ln, j) => {
      cv.text(ln, bx + 4, boxY + 21 + j * 8, 1, INK_SOFT);
    });
  });
  return boxY + boxH + 8;
}

function drawCard(cv: Canvas, c: Card, x: number, y: number, w: number, h: number): void {
  cv.rect(x, y, w, h, PAPER);
  cv.rect(x, y, w, h, INK); // border via outline: redraw interior
  cv.rect(x + 1, y + 1, w - 2, h - 2, PAPER);
  const bandH = 40;
  drawIllo(cv, c.illo, x + 1, y + 1, w - 2, bandH, BAND_BG);
  // Number chip (top-left of band) and badge chip (top-right of band).
  const nw = drawChip(cv, x + 5, y + 5, String(c.n), CHIP_BG, WHITE, 1);
  void nw;
  drawChip(cv, x + w - 5 - (cv.textW(c.badge, 1) + 8), y + 5, c.badge, BADGE_COLOR[c.badge] ?? INK, WHITE, 1);
  // Region + topic line.
  cv.text(`${c.region.toUpperCase()} - ${c.topic}`, x + 6, y + bandH + 4, 1, REGION_COLOR[c.region] ?? INK);
  // Headline, up to 2 lines at scale 2.
  const headLines = wrap(cv, c.headline, w - 12, 2).slice(0, 2);
  headLines.forEach((ln, i) => cv.text(ln, x + 6, y + bandH + 15 + i * 15, 2, INK));
  // Body, up to 3 lines at scale 1.
  const bodyLines = wrap(cv, c.body, w - 12, 1).slice(0, 3);
  bodyLines.forEach((ln, i) => cv.text(ln, x + 6, y + bandH + 47 + i * 9, 1, INK_SOFT));
  // Source, bottom-right.
  const src = `SRC: ${c.source}`;
  cv.text(src, x + w - 6 - cv.textW(src, 1), y + h - 10, 1, INK_SOFT);
}

function drawCards(cv: Canvas, y: number): number {
  const cols = 4;
  const gap = 6;
  const cw = Math.floor((CW - gap * (cols - 1)) / cols);
  const ch = 124;
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const idx = r * cols + col;
      const cx = MX + col * (cw + gap);
      const cy = y + r * (ch + gap);
      if (idx < 13) {
        drawCard(cv, CARDS[idx], cx, cy, cw, ch);
      } else if (r === 3 && col === 1) {
        // Last row: map spans the remaining 3 columns.
        const mapW = cw * 3 + gap * 2;
        cv.rect(cx, cy, mapW, ch, PAPER);
        cv.rect(cx, cy, mapW, ch, INK);
        cv.rect(cx + 1, cy + 1, mapW - 2, ch - 2, PAPER);
        cv.text("WHERE IT HAPPENED", cx + 6, cy + 4, 1, INK);
        drawMap(cv, cx + 1, cy + 15, mapW - 2, ch - 16);
        return y + rows * ch + (rows - 1) * gap + 8;
      }
    }
  }
  return y + rows * ch + (rows - 1) * gap + 8;
}

function drawOneLiners(cv: Canvas, y: number): number {
  sectionTitle(cv, MX, y, "ALSO ON 3 DECEMBER - 26 MORE STORIES");
  const listY = y + 14;
  const colW = Math.floor((CW - 8) / 2);
  const lineH = 10;
  ONELINERS.forEach((item, i) => {
    const col = i < 13 ? 0 : 1;
    const row = i % 13;
    const lx = MX + col * (colW + 8);
    const ly = listY + row * lineH;
    const num = `${i + 14}.`;
    cv.text(num, lx, ly, 1, RED);
    const suffix = `${item.source} - ${item.badge}`;
    const suffixW = cv.textW(suffix, 1);
    cv.text(suffix, lx + colW - suffixW, ly, 1, INK_SOFT);
    const textMax = colW - cv.textW(num, 1) - 4 - suffixW - 6;
    let t = item.text;
    while (cv.textW(t, 1) > textMax && t.length > 10) {
      t = t.slice(0, t.lastIndexOf(" ") > 10 ? t.lastIndexOf(" ") : t.length - 1);
      if (!t.includes(" ")) break;
    }
    if (t !== item.text) t = t.replace(/[,;:]?$/, "") + "...";
    cv.text(t.toUpperCase(), lx + cv.textW(num, 1) + 4, ly, 1, INK);
  });
  return listY + 13 * lineH + 8;
}

function drawDateCheck(cv: Canvas, y: number): number {
  const boxH = 14 + DATE_CHECK.length * 10 + 8;
  cv.rect(MX, y, CW, boxH, BAND_BG);
  cv.rect(MX, y, CW, boxH, INK);
  cv.rect(MX + 1, y + 1, CW - 2, boxH - 2, BAND_BG);
  cv.text("DATE CHECK - LEFT OUT AS NOT 3 DECEMBER", MX + 6, y + 4, 1, RED);
  DATE_CHECK.forEach((line, i) => {
    cv.text(`- ${line.toUpperCase()}`, MX + 6, y + 16 + i * 10, 1, INK_SOFT);
  });
  return y + boxH + 8;
}

function drawFooter(cv: Canvas, y: number): number {
  const legend =
    "BADGES: CONFIRMED = 2+ OUTLETS - OFFICIAL = ON THE RECORD - REPORTED = NOT YET OFFICIAL - CLAIM = ONE SIDE'S ACCOUNT";
  cv.text(legend, MX, y, 1, INK);
  y += 11;
  const method =
    "EVERY STORY HAPPENED OR WAS FIRST REPORTED ON THU 3 DEC 2026 (UTC) - SOURCES NAMED ON EACH ITEM - ORIGINAL DRAWINGS, NO PHOTOS";
  cv.text(method, MX, y, 1, INK_SOFT);
  y += 11;
  cv.hline(MX, y, CW, INK, 2);
  y += 5;
  cv.text("THE WORLD IN ONE DAY - THURSDAY 3 DECEMBER 2026 - 39 STORIES, 8 REGIONS, 8 FIELDS", MX, y, 1, INK);
  return y + 10;
}

// -------------------------------------------------------------------- main
function main(): void {
  // Self-check: no card headline or body may silently lose text to slicing.
  // Card text area is 232px wide: 19 chars/line at scale 2, 38 at scale 1.
  const probe = new Canvas(1, 1);
  for (const c of CARDS) {
    const hl = wrap(probe, c.headline, 232, 2);
    if (hl.length > 2) throw new Error(`card ${c.n} headline wraps to ${hl.length} lines: ${c.headline}`);
    const bl = wrap(probe, c.body, 232, 1);
    if (bl.length > 3) throw new Error(`card ${c.n} body wraps to ${bl.length} lines: ${c.body}`);
  }

  const cv = new Canvas(W, H);
  cv.fill(PAPER);
  let y = drawHeader(cv);
  y = drawTally(cv, y);
  y = drawTimeline(cv, y);
  y = drawNumbers(cv, y);
  y = drawCards(cv, y);
  y = drawOneLiners(cv, y);
  y = drawDateCheck(cv, y);
  y = drawFooter(cv, y);
  if (y > H - 4) throw new Error(`layout overflow: used ${y}px of ${H}`);
  console.log(`layout ok: content ends at y=${y} of ${H}`);

  const png = encodePNG(cv.buf, W, H);
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "out";
  mkdirSync(outDir, { recursive: true });
  const outPath = `${outDir}/entry.png`;
  writeFileSync(outPath, png);
  const sha = createHash("sha256").update(png).digest("hex");
  console.log(`wrote ${outPath}: ${png.length} bytes, sha256=${sha}`);
  console.log(`stories: ${CARDS.length + ONELINERS.length} (${CARDS.length} drawn + ${ONELINERS.length} one-liners)`);
}

main();
