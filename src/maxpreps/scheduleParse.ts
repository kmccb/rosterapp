/*
 * A team's schedule and results, from its MaxPreps schedule page.
 *
 * The calendar feeds a school links (Eventlink, ScheduleStar) carry fixtures
 * and never results, and joeeitel.com scores football alone. MaxPreps keeps a
 * result for every sport once a coach or the opponent's enters it, on
 * /<state>/<town>/<school>/<sport>/[jv/]schedule/ — a page its robots.txt
 * leaves open, unlike the print pages the stats job reads.
 *
 * The page is a Next.js page: everything is in its __NEXT_DATA__ blob, and a
 * contest is a positional array rather than an object, so the indexes below
 * are the whole contract. They were read off Poland's 2026 football schedule
 * (every game final) and JV basketball schedule (every game ahead), both kept
 * in fixtures/ — a shape change fails a test here, not a fan page.
 *
 *   contest[0]   the two teams, each an array:
 *                  team[1]  the school's id      team[5]  "W" / "L" / "T" once final
 *                  team[6]  its points           team[11] 1 when it is the away side
 *                  team[14] the school's name    team[15] its town
 *   contest[3]   true when the game was deleted
 *   contest[11]  local start, "2026-12-04T19:00:00"
 */

export type MaxPrepsGame = {
  /** "2026-12-04". */
  date: string;
  /** "7:00 PM", or absent when MaxPreps has midnight (no time entered). */
  time?: string;
  opponent: string;
  opponentCity: string;
  home: boolean;
  /** Ours first; only once MaxPreps has a final. */
  result?: { us: number; them: number };
};

export type MaxPrepsSchedule = { schoolId: string; games: MaxPrepsGame[] };

const clock = (hh: number, mm: number): string =>
  `${hh % 12 || 12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;

const nextData = (html: string): unknown => {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('No __NEXT_DATA__ on the page — MaxPreps has changed how it is built');
  return JSON.parse(m[1]);
};

/**
 * Every game still on the schedule, in date order. Throws when the page is not
 * a schedule page at all, so a caller keeps what it had rather than writing an
 * empty season over it.
 */
export function parseMaxPrepsSchedule(html: string): MaxPrepsSchedule {
  const pp = (nextData(html) as { props?: { pageProps?: Record<string, unknown> } }).props?.pageProps;
  const schoolId = pp?.schoolId;
  const contests = pp?.contests;
  if (typeof schoolId !== 'string' || !Array.isArray(contests)) {
    throw new Error('The page has no schoolId and contests — not a team schedule page');
  }

  const games: MaxPrepsGame[] = [];
  for (const c of contests as unknown[][]) {
    if (!Array.isArray(c) || c[3] === true) continue;
    const teams = c[0] as unknown[][];
    if (!Array.isArray(teams) || teams.length !== 2) continue;
    const us = teams.find((t) => t[1] === schoolId);
    const them = teams.find((t) => t !== us);
    if (!us || !them) continue;

    const start = String(c[11] ?? '').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
    if (!start) continue;
    const [, date, hh, mm] = start;
    const time = hh === '00' && mm === '00' ? undefined : clock(+hh, +mm);

    const final = ['W', 'L', 'T'].includes(String(us[5])) && typeof us[6] === 'number' && typeof them[6] === 'number';

    games.push({
      date,
      ...(time ? { time } : {}),
      opponent: String(them[14] ?? '').trim(),
      opponentCity: String(them[15] ?? '').trim(),
      home: us[11] !== 1,
      ...(final ? { result: { us: us[6] as number, them: them[6] as number } } : {}),
    });
  }
  games.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
  return { schoolId, games };
}
