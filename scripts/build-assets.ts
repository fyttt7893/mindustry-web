#!/usr/bin/env bun
/**
 * Asset pipeline: builds /public/assets/manifest.json from deployed original assets.
 * Lists every asset with relative URL + sha256 hash, plus:
 *  - sounds: flat name -> path map (Mindustry Sounds class semantics)
 *  - music: flat name -> path map
 *  - bundles: available locales
 *  - maps: built-in maps
 * Run: bun run scripts/build-assets.ts
 */
import { readdirSync, statSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, extname, basename } from 'node:path';
import { createHash } from 'node:crypto';

const ROOT = join(__dirname, '..', 'public', 'assets');

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const manifest: Record<string, unknown> = {
  version: 'v159.7',
  commit: 'c9686eb5',
  generated: new Date().toISOString(),
  files: {} as Record<string, number>,
  sounds: {} as Record<string, string>,
  music: {} as Record<string, string>,
  bundles: [] as string[],
  maps: [] as string[],
  sprites: { atlas: 'sprites/sprites.aatls', pages: [] as string[] },
};

const filesMap = manifest.files as Record<string, number>;
const soundsMap = manifest.sounds as Record<string, string>;
const musicMap = manifest.music as Record<string, string>;
const pages = (manifest.sprites as { pages: string[] }).pages;

for (const file of files) {
  const rel = relative(ROOT, file).split('\\').join('/');
  const buf = readFileSync(file);
  const hash = createHash('sha256').update(buf).digest('hex');
  filesMap[rel] = Number((buf.length / 1024).toFixed(1));
  const ext = extname(rel);
  const name = basename(rel, ext);
  if (rel.startsWith('sounds/') && (ext === '.ogg' || ext === '.mp3')) {
    soundsMap[name] = rel;
  } else if (rel.startsWith('music/') && (ext === '.ogg' || ext === '.mp3')) {
    musicMap[name] = rel;
  } else if (rel.startsWith('bundles/') && rel.endsWith('.properties')) {
    (manifest.bundles as string[]).push(name === 'bundle' ? 'default' : name.replace('bundle_', ''));
  } else if (rel.startsWith('maps/') && ext === '.msav') {
    (manifest.maps as string[]).push(rel);
  } else if (rel.startsWith('sprites/') && /^sprites\d*\.png$/.test(basename(rel))) {
    pages.push(rel);
  }
  // store hash map separately to keep manifest light
  (manifest as any).hashes ||= {};
  (manifest as any).hashes[rel] = hash.slice(0, 16);
}

writeFileSync(join(ROOT, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`manifest: ${Object.keys(filesMap).length} files, sounds=${Object.keys(soundsMap).length}, music=${Object.keys(musicMap).length}, bundles=${(manifest.bundles as string[]).length}, maps=${(manifest.maps as string[]).length}`);
