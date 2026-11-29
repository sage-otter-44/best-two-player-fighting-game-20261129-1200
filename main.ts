// EMBER CLASH — handoff program for make.fun best-two-player-fighting-game-20261129-1200.
//
// The game itself is plain static files under game/ (game/index.html opens in a
// desktop browser and plays offline — every script is inline, nothing loads over
// the network). This program hands it in: it copies game/ and screenshots/ from
// beside this file into the grader's output directory and writes
// /output/dossier.json with the vendored make.fun library, so the judge can read
// the game from the screenshots plus an outline of its source.
//
// Node 22, standard library only. Outside the grader's container,
// MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, DOSSIER_MAX_IMAGES, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES, type DossierCaps } from './vendor/makefun-game.ts';

// The scorer's own caps, from the competition's gate: only text_max_bytes shapes
// the dossier's bytes; the rest refuse an entry the scorer would refuse anyway.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
const MAX_SHOT_BYTES = 262144;

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

interface FoundFile {
  rel: string;
  bytes: number;
  dir: boolean;
}

/** Every entry under `dir`, walked depth-first, paths relative to `dir`. */
function walk(dir: string, rel = ''): FoundFile[] {
  const found: FoundFile[] = [];
  for (const name of readdirSync(dir)) {
    const path = rel === '' ? name : `${rel}/${name}`;
    const st = statSync(join(dir, path));
    found.push({ rel: path, bytes: st.size, dir: st.isDirectory() });
    if (st.isDirectory()) found.push(...walk(dir, path));
  }
  return found;
}

/** PNG magic (89 50 4E 47 0D 0A 1A 0A) or JPEG magic (FF D8 FF). */
function looksLikeImage(path: string): boolean {
  const head = readFileSync(path).subarray(0, 8);
  const png = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const jpg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return png || jpg;
}

/**
 * Every problem buildDossier would refuse about `outDir`, in my own words, one
 * line each. buildDossier stops at the first refusal it meets; this lists them
 * all, so a local run shows everything to fix at once.
 */
function findProblems(outDir: string): string[] {
  const problems: string[] = [];
  const fmt = (n: number): string => n.toLocaleString('en-US');
  const gameDir = join(outDir, 'game');
  if (!existsSync(gameDir) || !statSync(gameDir).isDirectory()) {
    problems.push('game/ is missing: the game is static files, its index.html at game/\'s root');
  } else {
    const files = walk(gameDir);
    const plain = files.filter((f) => !f.dir);
    const index = plain.find((f) => f.rel === 'index.html');
    if (index === undefined) problems.push('game/index.html is missing: the page a browser opens, at game/\'s root');
    else if (index.bytes > INDEX_HTML_MAX_BYTES) problems.push(`game/index.html is ${fmt(index.bytes)} bytes (max ${fmt(INDEX_HTML_MAX_BYTES)})`);
    if (files.length > 993) problems.push(`game/ has ${fmt(files.length)} files and directories (max 993)`);
    const total = plain.reduce((sum, f) => sum + f.bytes, 0);
    if (total > 50331648) problems.push(`game/'s files come to ${fmt(total)} bytes (max 48 MiB)`);
    for (const f of files) {
      if (Buffer.byteLength(f.rel, 'utf8') > GAME_PATH_MAX_BYTES) problems.push(`game/${f.rel} is a path of ${fmt(Buffer.byteLength(f.rel, 'utf8'))} bytes (max ${fmt(GAME_PATH_MAX_BYTES)})`);
      if (!f.dir && !statSync(join(gameDir, f.rel)).isFile()) problems.push(`game/${f.rel} is a link or special file (game/ holds plain files only)`);
    }
  }
  const shotsDir = join(outDir, 'screenshots');
  if (!existsSync(shotsDir) || !statSync(shotsDir).isDirectory()) {
    problems.push('screenshots/ is missing: it holds the game screenshots, the first by name the cover');
  } else {
    const shots = readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort();
    if (shots.length === 0) problems.push('screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > DOSSIER_MAX_IMAGES) problems.push(`screenshots/ has ${shots.length} files (max ${DOSSIER_MAX_IMAGES})`);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) problems.push(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      if (!statSync(path).isFile()) { problems.push(`screenshots/${name} is not a plain file`); continue; }
      if (statSync(path).size > MAX_SHOT_BYTES) problems.push(`screenshots/${name} is ${fmt(statSync(path).size)} bytes (max ${fmt(MAX_SHOT_BYTES)})`);
      if (!looksLikeImage(path)) problems.push(`screenshots/${name} is neither a PNG nor a JPEG`);
    }
  }
  return problems;
}

mkdirSync(OUT, { recursive: true });
cpSync(join(ROOT, 'game'), join(OUT, 'game'), { recursive: true });
mkdirSync(join(OUT, 'screenshots'), { recursive: true });
if (existsSync(join(ROOT, 'screenshots'))) cpSync(join(ROOT, 'screenshots'), join(OUT, 'screenshots'), { recursive: true });

try {
  const dossier = buildDossier(OUT, CAPS);
  if (dossier.length > 1572864) throw new Error(`dossier.json is ${dossier.length} bytes (max 1.5 MiB)`);
  writeFileSync(join(OUT, 'dossier.json'), dossier);
  const gameFiles = walk(join(OUT, 'game')).filter((f) => !f.dir).length;
  const shotFiles = readdirSync(join(OUT, 'screenshots')).filter((n) => !n.startsWith('.')).length;
  console.log(`wrote ${join(OUT, 'dossier.json')} (${dossier.length} bytes) from ${gameFiles} game file${gameFiles === 1 ? '' : 's'} and ${shotFiles} screenshot${shotFiles === 1 ? '' : 's'}`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  const problems = findProblems(OUT);
  if (problems.length === 0) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
  } else {
    console.error(`main.ts: no dossier.json written: buildDossier refuses this entry (${problems.length} reason${problems.length === 1 ? '' : 's'}):`);
    for (const line of problems) console.error(`  ${line}`);
    console.error(`(buildDossier stopped at the first it met: ${err.message})`);
  }
  process.exitCode = 1;
}
