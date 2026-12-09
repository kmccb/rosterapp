/*
 * Basketball's stats, the way football's are printed: a line or three per
 * player that answers "how did he do?", the leaders, and everyone who has
 * done anything.
 *
 * Football's versions live in src/stats, which the root app shares, and Poland
 * must not change — not even to learn a new category. So basketball's sit here,
 * beside the paid page that is the only thing reading them, and the functions
 * the page calls (`statLines`, below) ask both: a football file has no
 * basketball categories in it and the other way round, so one call serves
 * either sport without being told which.
 *
 * Three categories, not MaxPreps' dozen columns: what a parent in the stands
 * asks about is points and how they came, rebounds, and the rest of the floor.
 * The counting fields are src/maxpreps/weeks.ts' HOOPS_COUNTING, which is what
 * lets the card work a week out of two copies of the totals.
 */

import type { LeaderRow, SideRow } from '../stats/leaders';
import { summarise, type StatSummary } from '../stats/statsFormat';
import { playerKey, type PlayerStats } from '../stats/statsMatch';
import type { StatCategory } from '../stats/statsParse';
import { fullName, type Player } from '../types';
import type { HOOPS_COUNTING } from '../maxpreps/weeks';

export type HoopsCategory = keyof typeof HOOPS_COUNTING;

export const HOOPS_LABEL: Record<HoopsCategory, string> = {
  hoopsScoring: 'Scoring',
  hoopsRebounds: 'Rebounds',
  hoopsPlay: 'Assists & defense',
};

const ORDER: HoopsCategory[] = ['hoopsScoring', 'hoopsRebounds', 'hoopsPlay'];

export const isHoopsCategory = (v: unknown): v is HoopsCategory =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(HOOPS_LABEL, v);

const n = (v: number): string => (Number.isInteger(v) ? v.toLocaleString() : v.toFixed(1));

const part = (value: number | undefined, suffix: string): string | null =>
  value === undefined ? null : `${n(value)} ${suffix}`;

/** Left out at zero: "0 blk" under every guard's assists is noise, not news. */
const some = (value: number | undefined, suffix: string): string | null =>
  value ? `${n(value)} ${suffix}` : null;

/** "5/11 FG": made over tried, only when both are there and something was tried. */
const madeOf = (made: number | undefined, tried: number | undefined, what: string): string | null =>
  made !== undefined && tried ? `${n(made)}/${n(tried)} ${what}` : null;

/**
 * A season's average, only over a season. A week's numbers carry no games
 * count (weeks.ts keeps counting fields only), so a week never prints one.
 */
const perGame = (total: number | undefined, games: number | undefined, suffix: string): string | null =>
  total !== undefined && games && games > 1 ? `${(total / games).toFixed(1)} ${suffix}` : null;

const SUMMARIES: Record<HoopsCategory, (v: Record<string, number>) => Array<string | null>> = {
  hoopsScoring: (v) => [
    part(v.pts, 'pts'),
    perGame(v.pts, v.games, 'ppg'),
    madeOf(v.fgm, v.fga, 'FG'),
    madeOf(v.tpm, v.tpa, '3PT'),
    madeOf(v.ftm, v.fta, 'FT'),
  ],
  hoopsRebounds: (v) => [part(v.reb, 'reb'), perGame(v.reb, v.games, 'rpg'), some(v.oreb, 'off')],
  hoopsPlay: (v) => [some(v.ast, 'ast'), some(v.stl, 'stl'), some(v.blk, 'blk')],
};

export function summariseHoops(stats: PlayerStats | undefined): StatSummary[] {
  if (!stats) return [];
  const out: StatSummary[] = [];
  for (const category of ORDER) {
    const values = stats[category];
    if (!values) continue;
    const parts = SUMMARIES[category](values).filter((p): p is string => Boolean(p));
    if (parts.length === 0) continue;
    // StatSummary's category is src/stats' football union; a basketball one
    // rides in it as a string, used only as a React key.
    out.push({ category: category as unknown as StatCategory, label: HOOPS_LABEL[category], parts });
  }
  return out;
}

/** Every line a player's numbers make, whichever sport they are. */
export const statLines = (stats: PlayerStats | undefined): StatSummary[] => [
  ...summarise(stats),
  ...summariseHoops(stats),
];

/** True when the totals are basketball's: the Stats tab is laid out differently. */
export const isHoops = (totals: Record<string, PlayerStats>): boolean =>
  Object.values(totals).some((s) => Object.keys(s).some(isHoopsCategory));

/** What each leader table ranks on, and how its rows read. */
const BOARDS: Array<{
  id: string;
  label: string;
  category: HoopsCategory;
  field: string;
  parts: (v: Record<string, number>) => Array<string | null>;
}> = [
  { id: 'points', label: 'Points', category: 'hoopsScoring', field: 'pts', parts: SUMMARIES.hoopsScoring },
  { id: 'rebounds', label: 'Rebounds', category: 'hoopsRebounds', field: 'reb', parts: SUMMARIES.hoopsRebounds },
  { id: 'assists', label: 'Assists', category: 'hoopsPlay', field: 'ast', parts: (v) => [part(v.ast, 'ast')] },
  { id: 'steals', label: 'Steals', category: 'hoopsPlay', field: 'stl', parts: (v) => [part(v.stl, 'stl')] },
  { id: 'blocks', label: 'Blocks', category: 'hoopsPlay', field: 'blk', parts: (v) => [part(v.blk, 'blk')] },
];

const TOP = 3;

/**
 * The top three on each board, a tie at third kept rather than cut — the rule
 * football's leaders keep (src/stats/leaders.ts), for the same reason. A board
 * nobody has a number on is left out, and so is a zero: nobody leads in
 * blocks by having none.
 */
export function hoopsLeaders(
  totals: Record<string, PlayerStats>,
  players: Player[],
): Array<{ id: string; label: string; rows: LeaderRow[] }> {
  const roster = new Map(players.map((p) => [playerKey(p), p]));
  const blocks: Array<{ id: string; label: string; rows: LeaderRow[] }> = [];
  for (const board of BOARDS) {
    const rows: LeaderRow[] = [];
    for (const [key, stats] of Object.entries(totals)) {
      const player = roster.get(key);
      const values = stats[board.category];
      const value = values?.[board.field];
      if (!player || !values || !value) continue;
      const parts = board.parts(values).filter((p): p is string => Boolean(p));
      rows.push({ key, number: player.number, name: fullName(player), value, parts });
    }
    if (rows.length === 0) continue;
    rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
    const cut = rows[TOP - 1]?.value;
    blocks.push({ id: board.id, label: board.label, rows: rows.filter((r, i) => i < TOP || r.value === cut) });
  }
  return blocks;
}

/** Everyone with a basketball line, by number — football's sides, for a sport without them. */
export function hoopsPlayers(totals: Record<string, PlayerStats>, players: Player[]): SideRow[] {
  const roster = new Map(players.map((p) => [playerKey(p), p]));
  const rows: SideRow[] = [];
  for (const [key, stats] of Object.entries(totals)) {
    const player = roster.get(key);
    if (!player) continue;
    const lines = summariseHoops(stats);
    if (lines.length === 0) continue;
    rows.push({ key, number: player.number, name: fullName(player), lines });
  }
  return rows.sort((a, b) => Number(a.number) - Number(b.number) || a.name.localeCompare(b.name));
}
