import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { difference, weeksFrom } from '../maxpreps/weeks';
import type { ParsedStatRow } from '../stats/statsParse';
import { playerKey, type PlayerStats } from '../stats/statsMatch';
import type { Player } from '../types';
import { hoopsLeaders, hoopsPlayers, isHoops, statLines, summariseHoops } from './hoopsStats';
import { asTeamStats, matchTeamStats } from './teamStats';
import { pastedGames } from './scheduleView';

const player = (number: string, firstName: string, lastName: string): Player =>
  ({ id: number, number, firstName, lastName, position: 'Guard', side: '', heightIn: null, weightLb: null, grade: 'Jr' }) as unknown as Player;

const row = (name: string, number: string, category: string, values: Record<string, number>): ParsedStatRow =>
  ({ name, number, category, values }) as unknown as ParsedStatRow;

describe('a basketball line', () => {
  it('reads points, a per-game average over a season, and made over tried', () => {
    const lines = summariseHoops({
      hoopsScoring: { games: 4, pts: 41, fgm: 10, fga: 28, tpm: 5, tpa: 13, ftm: 16, fta: 18 },
    });
    expect(lines).toEqual([
      { category: 'hoopsScoring', label: 'Scoring', parts: ['41 pts', '10.3 ppg', '10/28 FG', '5/13 3PT', '16/18 FT'] },
    ]);
  });

  it('prints no average for a week, which carries no games count', () => {
    const [line] = summariseHoops({ hoopsScoring: { pts: 12, fgm: 5, fga: 9, tpm: 0, tpa: 0, ftm: 2, fta: 2 } });
    expect(line.parts).toEqual(['12 pts', '5/9 FG', '2/2 FT']);
  });

  it('leaves out the zeros of the rest of the floor, and a line with nothing in it', () => {
    expect(summariseHoops({ hoopsPlay: { ast: 4, stl: 0, blk: 1 } })[0].parts).toEqual(['4 ast', '1 blk']);
    expect(summariseHoops({ hoopsPlay: { ast: 0, stl: 0, blk: 0 } })).toEqual([]);
    expect(summariseHoops({ hoopsRebounds: { games: 3, reb: 9, oreb: 0 } })[0].parts).toEqual(['9 reb', '3.0 rpg']);
  });

  it('is asked for alongside football’s, so one call serves either sport', () => {
    expect(statLines({ rushing: { yds: 40, td: 1, carries: 6 } }).map((l) => l.label)).toEqual(['Rushing']);
    expect(statLines({ hoopsRebounds: { reb: 5, oreb: 2 } }).map((l) => l.label)).toEqual(['Rebounds']);
    expect(isHoops({ a: { rushing: { yds: 1 } } })).toBe(false);
    expect(isHoops({ a: { hoopsScoring: { pts: 1 } } })).toBe(true);
  });
});

describe('basketball’s leaders and players', () => {
  const players = [player('3', 'Owen', 'Carter'), player('4', 'Eli', 'Novak'), player('30', 'Ben', 'Hritz'), player('5', 'Nate', 'Pryor')];
  const k = (p: Player) => playerKey(p);
  const totals: Record<string, PlayerStats> = {
    [k(players[0])]: { hoopsScoring: { pts: 20, fga: 10 }, hoopsPlay: { ast: 8, stl: 2, blk: 0 } },
    [k(players[1])]: { hoopsScoring: { pts: 30, fga: 20 }, hoopsPlay: { ast: 2, stl: 2, blk: 0 } },
    [k(players[2])]: { hoopsScoring: { pts: 12, fga: 9 }, hoopsRebounds: { reb: 20, oreb: 6 } },
    [k(players[3])]: { hoopsScoring: { pts: 12, fga: 8 } },
  };

  it('ranks each board, keeps a tie at third, and leaves out a board nobody is on', () => {
    const blocks = hoopsLeaders(totals, players);
    expect(blocks.map((b) => b.label)).toEqual(['Points', 'Rebounds', 'Assists', 'Steals']);
    expect(blocks[0].rows.map((r) => r.name)).toEqual(['Eli Novak', 'Owen Carter', 'Ben Hritz', 'Nate Pryor']);
    expect(blocks[3].rows).toHaveLength(2);
  });

  it('lists everyone with a line, by number', () => {
    expect(hoopsPlayers(totals, players).map((r) => r.number)).toEqual(['3', '4', '5', '30']);
  });
});

describe('a basketball week', () => {
  it('is the difference of two copies, on basketball’s counting fields', () => {
    const before = [row('Eli Novak', '4', 'hoopsScoring', { games: 1, pts: 10, fgm: 4, fga: 9, tpm: 1, tpa: 3, ftm: 1, fta: 2 })];
    const after = [row('Eli Novak', '4', 'hoopsScoring', { games: 2, pts: 24, fgm: 9, fga: 17, tpm: 2, tpa: 5, ftm: 4, fta: 4 })];
    expect(difference(before, after, 1)).toEqual([
      row('Eli Novak', '4', 'hoopsScoring', { pts: 14, fgm: 5, fga: 8, tpm: 1, tpa: 2, ftm: 3, fta: 2 }),
    ]);
  });

  it('gets through the page’s validator', () => {
    const stats = asTeamStats({ rows: [row('Eli Novak', '4', 'hoopsPlay', { games: 1, ast: 3, stl: 1, blk: 0 })] });
    expect(stats?.rows).toHaveLength(1);
  });
});

/*
 * The committed demo file, through the page's own doors, the way
 * demoStats.test.ts does football's: the validator takes it whole, every row
 * lands on a basketball player, and every played game is a week of its own,
 * named for the game.
 */
const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const demo = read('public/oh/demo.json') as {
  slug: string;
  sports: { basketball: { players: Player[]; schedule: Array<{ date: string; opponent: string; home: boolean; score?: { us: number; them: number } }> } };
};
const STATS = `public/oh/stats/${demo.slug}-basketball.json`;
const hasFile = existsSync(new URL(`../../${STATS}`, import.meta.url));
const scored = pastedGames(demo.sports.basketball.schedule as never).filter((g) => g.result);

describe('the demo’s sample basketball stats', () => {
  it('exist exactly when the committed basketball season has games played', () => {
    expect(hasFile).toBe(scored.length > 0);
  });

  it.runIf(hasFile)('are taken whole, land on the basketball roster, and make a named week of every game', () => {
    const raw = read(STATS) as { sport: string; source: string; games: number; rows: unknown[]; snapshots: unknown[] };
    const stats = asTeamStats(raw)!;
    expect(raw.sport).toBe('basketball');
    expect(stats.source).toBe('a sample season');
    expect(stats.rows).toHaveLength(raw.rows.length);
    expect(raw.games).toBe(scored.length);

    const players = demo.sports.basketball.players;
    const totals = matchTeamStats(stats.rows, players);
    const matched = Object.values(totals).reduce((n, s) => n + Object.keys(s).length, 0);
    expect(matched).toBe(stats.rows.length);

    const weeks = weeksFrom(stats.snapshots, scored.map((g) => ({ date: g.date, opponent: g.opponent })));
    expect(weeks).toHaveLength(scored.length);
    expect(weeks.every((w) => w.game !== null && !w.beforeTracking)).toBe(true);

    // A game's points, from the week's rows, are the final on the schedule.
    weeks.forEach((w, i) => {
      const pts = w.rows.filter((r) => (r.category as string) === 'hoopsScoring').reduce((s, r) => s + (r.values.pts ?? 0), 0);
      expect(pts, w.game?.opponent).toBe(scored[i].result!.us);
    });
  });
});
