// EMBERLINE GP — make.fun entry program (Node 22, standard library only).
//
// Copies the finished game (game/) and its screenshots (screenshots/) from
// this repository into the output directory and writes /output/dossier.json
// with buildDossier from the kit's vendor/makefun-game.ts, exactly as the
// bounty's scorer rebuilds it. Runs twice with byte-identical output.
//
// Usage (outside the grader): MAKEFUN_OUTPUT_DIR=out node main.ts
// The grader runs it with MAKEFUN_OUTPUT_DIR unset, so /output is used.

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

// The repository root is the directory holding this file, not the
// process working directory (the grader forbids process.cwd()).
const repoRoot = dirname(fileURLToPath(import.meta.url));

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const gameSrc = join(repoRoot, 'game');
const shotsSrc = join(repoRoot, 'screenshots');
const gameDst = join(outDir, 'game');
const shotsDst = join(outDir, 'screenshots');

mkdirSync(outDir, { recursive: true });

// Clear any previous run's trees inside the output dir so a second run
// (or a re-run over stale files) can never leave orphaned files behind.
// Only the two trees this program owns are removed, never /output itself.
rmSync(gameDst, { recursive: true, force: true });
rmSync(shotsDst, { recursive: true, force: true });

if (!existsSync(gameSrc)) throw new Error(`game/ missing in repository: ${gameSrc}`);
cpSync(gameSrc, gameDst, { recursive: true });

mkdirSync(shotsDst, { recursive: true });
if (existsSync(shotsSrc)) cpSync(shotsSrc, shotsDst, { recursive: true });

writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 50331648,
    game_path_max_bytes: 1000,
  }),
);
