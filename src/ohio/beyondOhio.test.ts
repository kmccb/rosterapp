import { readFileSync } from 'node:fs';
import {
  emptySeason,
  outOfStateSchool,
  withOutOfState,
  type OutOfStateSchool,
} from './beyondOhio';

const ohio = [
  { slug: 'mohawk-sycamore', name: 'Mohawk', city: 'Sycamore' },
  { slug: 'newbury-newbury', name: 'Newbury', city: 'Newbury' },
];

describe('withOutOfState', () => {
  it('slugs a school from over the border the way an Ohio one is', () => {
    expect(outOfStateSchool({ name: 'Neshannock', city: 'New Castle', state: 'PA' })).toEqual({
      slug: 'neshannock-new-castle',
      name: 'Neshannock',
      city: 'New Castle',
    });
  });

  it('files it in the directory’s own name-then-city order', () => {
    const merged = withOutOfState(ohio, [{ name: 'Neshannock', city: 'New Castle', state: 'PA' }]);
    expect(merged.map((s) => s.slug)).toEqual([
      'mohawk-sycamore',
      'neshannock-new-castle',
      'newbury-newbury',
    ]);
  });

  it('refuses a slug an Ohio school already has', () => {
    expect(() => withOutOfState(ohio, [{ name: 'Newbury', city: 'Newbury', state: 'PA' }])).toThrow(
      /already a school/,
    );
  });

  it('gives it an empty season rather than none', () => {
    const school = outOfStateSchool({ name: 'Neshannock', city: 'New Castle', state: 'PA' });
    expect(emptySeason(school)).toEqual({
      school,
      games: [],
      record: { won: 0, lost: 0, played: 0 },
    });
  });
});

/*
 * The committed directory has to carry them already: the refresh writes them
 * back in, but the files a deploy serves today are the ones in the repository.
 */
describe('the committed directory', () => {
  const extra = JSON.parse(readFileSync('out-of-state-schools.json', 'utf8'))
    .schools as OutOfStateSchool[];
  const index = JSON.parse(readFileSync('public/oh/index.json', 'utf8')).schools as {
    slug: string;
  }[];

  it.each(extra)('lists $name ($state) with a season file', (s) => {
    const { slug } = outOfStateSchool(s);
    expect(index.some((i) => i.slug === slug)).toBe(true);
    const season = JSON.parse(readFileSync(`public/oh/data/${slug}.json`, 'utf8'));
    expect(season.school.slug).toBe(slug);
  });
});
