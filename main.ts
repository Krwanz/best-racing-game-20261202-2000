// Senja Circuit — the entrypoint (Node 22, standard library only).
// It hands the game in: copies game/ and screenshots/ from beside this
// file to /output (or MAKEFUN_OUTPUT_DIR outside the grader) and writes
// /output/dossier.json with the vendored make.fun library, which the
// scorer rebuilds and compares byte for byte. Deterministic: the same
// repository writes the same bytes every run — no timestamps, no random
// values anywhere in the output.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, buildDossier, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Count a directory tree's files and their bytes, for the handover summary. */
function treeBytes(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) stack.push(path);
      else if (entry.isFile()) {
        files++;
        bytes += statSync(path).size;
      }
    }
  }
  return { files, bytes };
}

// The scorer's own caps: only text_max_bytes shapes the bytes; the rest
// refuse an entry the scorer would refuse (more than 4 screenshots or one
// over 256 KiB; game/ past 993 files or 48 MiB, or a path over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  // A short summary of what was handed in, and a guard the scorer would
  // enforce anyway: the dossier itself stays under 1.5 MiB.
  if (dossier.length > 1572864) {
    console.error(`main.ts: dossier.json is ${dossier.length} bytes, over the 1572864 allowed`);
    process.exitCode = 1;
  } else {
    const gameBytes = treeBytes(join(out, 'game'));
    const shotNames = existsSync(join(out, 'screenshots'))
      ? readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).sort()
      : [];
    console.log(
      `Senja Circuit handed in: game/ ${gameBytes.files} files (${gameBytes.bytes} bytes), ` +
        `screenshots/ ${shotNames.join(', ')}, dossier.json ${dossier.length} bytes`,
    );
  }
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: no dossier.json written: ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
