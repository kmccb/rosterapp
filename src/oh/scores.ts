/*
 * Results for a non-football schedule, from MaxPreps.
 *
 * A basketball schedule comes from the school's calendar or a paste, and both
 * carry fixtures only. scripts/maxpreps-scores.mjs reads the team's MaxPreps
 * schedule page and commits public/oh/scores/<slug>-<sport>.json; the page
 * reads that file and puts a score on each game it can pair with one.
 *
 * The school's own schedule stays the list — its times, its home and away,
 * its opponents' names as the school writes them. MaxPreps only fills in a
 * score where the school's row has none, so a score the seller typed wins,
 * and a game MaxPreps has that the school does not list is not added.
 */

import type { MaxPrepsGame } from '../maxpreps/scheduleParse';
import type { ScheduleRow } from './scheduleParse';

export type ScoresFile = {
  slug: string;
  sport: string;
  updated: string;
  games: MaxPrepsGame[];
};

/** The file's name for a teamed sport: "boys jv basketball" → "boys-jv-basketball". */
export const scoresFileName = (slug: string, sport: string): string =>
  `${slug}-${sport.trim().toLowerCase().replace(/\s+/g, '-')}`;

/*
 * Words that say nothing about which school it is. "Girard Sr" on the school's
 * list is "Girard" on MaxPreps; "Campbell Memorial" is "Memorial", in Campbell.
 */
const FILLER = new Set(['high', 'school', 'hs', 'sr', 'jr', 'senior', 'junior', 'the', 'st', 'of', 'and', 'academy']);

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !FILLER.has(w));

/** True when the school's name for an opponent and MaxPreps' name or town share a word. */
const sameOpponent = (ours: string, game: MaxPrepsGame): boolean => {
  const theirs = new Set([...words(game.opponent), ...words(game.opponentCity)]);
  return words(ours).some((w) => theirs.has(w));
};

/**
 * The schedule with MaxPreps' finals filled in. A row is paired with a final
 * on the same day whose opponent shares a word with the row's — the day alone
 * is not enough, because a game moved on one list and not the other would put
 * one opponent's score against another.
 */
export function withScores(rows: ScheduleRow[], games: MaxPrepsGame[]): ScheduleRow[] {
  const finals = games.filter((g) => g.result);
  if (finals.length === 0) return rows;
  const used = new Set<MaxPrepsGame>();
  return rows.map((r) => {
    if (r.score) return r;
    const match = finals.find((g) => !used.has(g) && g.date === r.date && sameOpponent(r.opponent, g));
    if (!match) return r;
    used.add(match);
    return { ...r, score: { us: match.result!.us, them: match.result!.them } };
  });
}

/** A scores file as it arrived, or null for anything that is not one for this team. */
export function parseScoresFile(raw: unknown, slug: string, sport: string): ScoresFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const f = raw as Partial<ScoresFile>;
  if (f.slug !== slug || f.sport !== sport || !Array.isArray(f.games)) return null;
  const games = f.games.filter(
    (g): g is MaxPrepsGame =>
      !!g &&
      typeof g.date === 'string' &&
      typeof g.opponent === 'string' &&
      (g.result === undefined ||
        (typeof g.result?.us === 'number' && typeof g.result?.them === 'number')),
  );
  return { slug, sport, updated: String(f.updated ?? ''), games };
}

/*
 * Asked fresh each visit, as the stats file is: a score lands the morning
 * after a game, and a phone holding yesterday's copy would show the game
 * unscored. No file is the ordinary case — most teams have no MaxPreps link.
 */
export async function loadScores(slug: string, sport: string): Promise<ScoresFile | null> {
  try {
    const res = await fetch(`/oh/scores/${scoresFileName(slug, sport)}.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return parseScoresFile(await res.json(), slug, sport);
  } catch {
    return null;
  }
}
