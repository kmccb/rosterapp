import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMaxPrepsSchedule } from './scheduleParse';
import { parseScoresFile, scoresFileName, withScores } from '../oh/scores';
import type { ScheduleRow } from '../oh/scheduleParse';

// Trimmed copies of MaxPreps schedule pages: the school id and the contests,
// cut to team names, towns, dates and scores.
const FOOTBALL = readFileSync('src/maxpreps/fixtures/poland-football-schedule-2026-12-04.html', 'utf8');
const JV = readFileSync('src/maxpreps/fixtures/poland-jv-basketball-schedule-2026-12-04.html', 'utf8');

describe('parseMaxPrepsSchedule', () => {
  it('reads a finished season, ours first, deleted games left out', () => {
    const { schoolId, games } = parseMaxPrepsSchedule(FOOTBALL);
    expect(schoolId).toBe('d5b03072-b45a-48e8-bdda-6e9fbd72cfbf');
    expect(games).toHaveLength(12);
    expect(games[0]).toEqual({
      date: '2026-08-21',
      time: '7:00 PM',
      opponent: 'Salem',
      opponentCity: 'Salem',
      home: true,
      result: { us: 17, them: 21 },
    });
    expect(games.find((g) => g.opponent === 'Field')).toMatchObject({ home: false, result: { us: 49, them: 0 } });
    expect(games.every((g) => g.result)).toBe(true);
  });

  it('reads a season not yet played as fixtures with no results', () => {
    const { games } = parseMaxPrepsSchedule(JV);
    expect(games).toHaveLength(21);
    expect(games[0]).toEqual({
      date: '2026-12-04',
      time: '5:30 PM',
      opponent: 'Austintown-Fitch',
      opponentCity: 'Youngstown',
      home: false,
    });
    expect(games.some((g) => g.result)).toBe(false);
  });

  it('refuses a page that is not a schedule rather than returning an empty one', () => {
    expect(() => parseMaxPrepsSchedule('<html></html>')).toThrow();
    expect(() =>
      parseMaxPrepsSchedule('<script id="__NEXT_DATA__">{"props":{"pageProps":{}}}</script>'),
    ).toThrow();
  });
});

describe('withScores', () => {
  const games = parseMaxPrepsSchedule(FOOTBALL).games;
  const row = (date: string, opponent: string, extra: Partial<ScheduleRow> = {}): ScheduleRow => ({
    date,
    opponent,
    home: false,
    ...extra,
  });

  it('fills in a final by day and a shared word of the name or town', () => {
    const out = withScores(
      [row('2026-10-02', 'Niles McKinley'), row('2026-09-04', 'Field High School'), row('2026-12-01', 'Nobody')],
      games,
    );
    expect(out.map((r) => r.score)).toEqual([{ us: 41, them: 0 }, { us: 49, them: 0 }, undefined]);
  });

  it('will not put one opponent’s score on another played the same day', () => {
    expect(withScores([row('2026-10-02', 'Hubbard')], games)[0].score).toBeUndefined();
  });

  it('keeps a score the seller typed', () => {
    const typed = row('2026-10-02', 'McKinley', { score: { us: 1, them: 0 } });
    expect(withScores([typed], games)[0].score).toEqual({ us: 1, them: 0 });
  });
});

describe('scores file', () => {
  it('names a teamed sport’s file with dashes', () => {
    expect(scoresFileName('poland-seminary-poland', 'boys jv basketball')).toBe(
      'poland-seminary-poland-boys-jv-basketball',
    );
  });

  it('refuses a file for another team', () => {
    const f = { slug: 'a', sport: 'boys basketball', updated: 'x', games: [] };
    expect(parseScoresFile(f, 'a', 'boys basketball')).not.toBeNull();
    expect(parseScoresFile(f, 'b', 'boys basketball')).toBeNull();
    expect(parseScoresFile(f, 'a', 'boys jv basketball')).toBeNull();
  });
});
