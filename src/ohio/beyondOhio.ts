/*
 * Schools from outside Ohio that pay for a page anyway.
 *
 * The directory is built from Ohio's weekly scoreboards, and a school from
 * over the border is never filed there: on an Ohio school's fixture it is an
 * opponent's name with no page. But the paid tier hangs everything on a
 * directory entry — the panel activates a school by picking it from the index,
 * the fan page opens one by slug, the short address and the home-screen app are
 * both checked against it. So a paying school from Pennsylvania is written into
 * the index by hand, from out-of-state-schools.json, and every refresh of the
 * directory writes it back in, because the refresh rebuilds the index from
 * scratch and would otherwise drop it on the next Saturday.
 *
 * It gets no football season from the scoreboards, so its season file is empty:
 * its fixtures come from a pasted schedule or a linked calendar, like any
 * other sport.
 */
import { slugFor, type School, type SchoolSeason } from './stateModel.ts';

export type OutOfStateSchool = { name: string; city: string; state: string };

/** The index entry for one, slugged exactly as an Ohio school would be. */
export const outOfStateSchool = (s: OutOfStateSchool): School => ({
  slug: slugFor(s.name, s.city),
  name: s.name,
  city: s.city,
});

/** An empty season, so the directory's every entry has a file behind it. */
export const emptySeason = (school: School): SchoolSeason => ({
  school,
  games: [],
  record: { won: 0, lost: 0, played: 0 },
});

/**
 * The Ohio schools with the out-of-state ones added, in the directory's own
 * order (name, then city). A slug that is already an Ohio school's is refused
 * rather than merged: two schools behind one address would put one school's
 * crest on the other's fans.
 */
export function withOutOfState(schools: School[], extra: OutOfStateSchool[]): School[] {
  const taken = new Set(schools.map((s) => s.slug));
  const added: School[] = [];
  for (const e of extra) {
    const school = outOfStateSchool(e);
    if (taken.has(school.slug)) {
      throw new Error(`${school.slug} is already a school in the directory`);
    }
    taken.add(school.slug);
    added.push(school);
  }
  return [...schools, ...added].sort((a, b) => {
    if (a.name < b.name) return -1;
    if (a.name > b.name) return 1;
    if (a.city < b.city) return -1;
    if (a.city > b.city) return 1;
    return 0;
  });
}
