/*
 * Results for non-football teams, from their MaxPreps schedule pages.
 *
 * A basketball page's fixtures come from the school's calendar, and calendars
 * carry no results (Poland's Eventlink feed was checked game by game). MaxPreps
 * has the final once either coach enters it. So, for each team listed in
 * maxpreps-schedules.json, this reads the team's schedule page — one request
 * per team per run, a page robots.txt leaves open — parses it with
 * src/maxpreps/scheduleParse.ts and writes public/oh/scores/<slug>-<sport>.json.
 * The fan page pairs those finals with its own schedule (src/oh/scores.ts).
 * The workflow commits what changed, and that push is the deploy.
 *
 * Only teams that are live are read. The database says so through
 * school_roster_sports — the same anon call the site makes — when
 * VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are set; if it cannot be asked,
 * paid-schools.json stands in. A file whose team is in neither the list nor
 * live is taken down, but only on a run where the database answered.
 *
 * It never makes things worse: a page that fails, will not parse, or comes back
 * with fewer finals than the file already holds leaves the file as it was, and
 * the run exits non-zero so GitHub's failure email is the alert. A file is
 * rewritten only when a game in it changed.
 *
 *   node scripts/maxpreps-scores.mjs
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMaxPrepsSchedule } from '../src/maxpreps/scheduleParse.ts';
import { scoresFileName } from '../src/oh/scores.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public/oh/scores');
const teams = JSON.parse(readFileSync(join(root, 'maxpreps-schedules.json'), 'utf8')).teams;
const paidFile = new Set(JSON.parse(readFileSync(join(root, 'paid-schools.json'), 'utf8')).slugs);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const today = () => new Date().toISOString().slice(0, 10);

/** The sports each school has live today, or null when the database could not be asked. */
const liveSports = async (slugs) => {
  const base = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!base || !key) {
    console.log('database: not configured — paid-schools.json decides who is live');
    return null;
  }
  const live = new Map();
  for (const slug of slugs) {
    try {
      const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/rpc/school_roster_sports`, {
        method: 'POST',
        headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({ p_slug: slug }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`${res.status}`);
      const body = await res.json();
      live.set(slug, new Set(Array.isArray(body?.sports) ? body.sports : []));
    } catch (e) {
      console.log(`::warning::database: school_roster_sports failed (${e.message}) — paid-schools.json decides`);
      return null;
    }
  }
  return live;
};

const sameGames = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const finals = (games) => games.filter((g) => g.result).length;

const live = await liveSports([...new Set(teams.map((t) => t.slug))]);
const isLive = (t) => (live ? (live.get(t.slug)?.has(t.sport) ?? false) : paidFile.has(t.slug));

mkdirSync(outDir, { recursive: true });
const wanted = new Set();
let failed = 0;

for (const team of teams) {
  const name = scoresFileName(team.slug, team.sport);
  if (!isLive(team)) {
    console.log(`${name}: not live — skipped`);
    continue;
  }
  wanted.add(`${name}.json`);
  const path = join(outDir, `${name}.json`);
  const before = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;

  try {
    const res = await fetch(team.schedule, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${res.status} from ${new URL(team.schedule).pathname}`);
    const { games } = parseMaxPrepsSchedule(await res.text());
    if (games.length === 0) throw new Error('the page lists no games');
    if (before && finals(games) < finals(before.games ?? [])) {
      throw new Error(`${finals(games)} finals where the file has ${finals(before.games)} — keeping the file`);
    }
    if (before && sameGames(before.games, games)) {
      console.log(`${name}: unchanged (${finals(games)} finals)`);
      continue;
    }
    const file = { slug: team.slug, sport: team.sport, updated: today(), source: team.schedule, games };
    writeFileSync(path, `${JSON.stringify(file, null, 1)}\n`);
    console.log(`${name}: written — ${games.length} games, ${finals(games)} finals`);
  } catch (e) {
    failed++;
    console.log(`::error::${name}: ${e.message}`);
  }
}

// Take down what nobody asks for any more — only when the database answered,
// so an outage cannot empty the folder.
if (live) {
  for (const f of readdirSync(outDir)) {
    if (f.endsWith('.json') && !wanted.has(f)) {
      rmSync(join(outDir, f));
      console.log(`${f}: removed — no longer listed or live`);
    }
  }
}

if (failed) process.exit(1);
