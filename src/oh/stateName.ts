/*
 * Which state a school is in, for the one line that says so under its name.
 *
 * Every directory school is in Ohio except the few paying schools from over
 * the border, listed in out-of-state-schools.json. The hub used to write
 * ", Ohio" after every town, which put Neshannock in "New Castle, Ohio".
 * Kept apart from src/ohio/beyondOhio.ts because that module also runs under
 * plain Node in scripts/build-directory.mjs, where a JSON import needs syntax
 * the browser build does not.
 */
import outOfState from '../../out-of-state-schools.json';
import { slugFor } from '../ohio/stateModel';

const NAMES: Record<string, string> = { OH: 'Ohio', PA: 'Pennsylvania', WV: 'West Virginia', MI: 'Michigan', IN: 'Indiana', KY: 'Kentucky' };

const bySlug = new Map(
  outOfState.schools.map((s) => [slugFor(s.name, s.city), NAMES[s.state] ?? s.state] as const),
);

export const stateName = (slug: string): string => bySlug.get(slug) ?? 'Ohio';
