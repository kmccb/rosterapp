/*
 * A roster typed up as a document rather than a spreadsheet.
 *
 * What a coach actually sends is a Word or Google Doc: a title, the coaching
 * staff, then one heading per team ("Varsity", "JV") with the players under
 * it, a header row printed once at the top and columns lined up by eye with
 * runs of spaces or tabs. parseRoster reads one clean table well and this
 * shape badly — the coach lines become players with no number, and the JV
 * list loses its header.
 *
 * So this cuts the document into its teams first, keeps only the lines that
 * are players, hands each team the one header row the document printed, and
 * lets parseRoster do the rest. A card for the JV team reads the JV section of
 * the same paste, so the seller pastes the whole document into either card.
 *
 * Deliberately a wrapper and not a change to parseRoster: the root app imports
 * that module, and its pages are guarded byte for byte.
 */

import { parseRoster, type ParseResult } from '../../parse/rosterParse';
import { sportTeam, type Level } from '../sportSeasons';

export type DocSection = { level: Level; label: string; text: string };

/*
 * A heading line is the team's name alone, give or take a colon or the word
 * "roster" — never a line with a jersey number on it, which is a player.
 */
const HEADINGS: Array<[RegExp, Level]> = [
  [/^(varsity|v)$/i, 'varsity'],
  [/^(jv|j\.v\.?|junior varsity|reserve|reserves)$/i, 'jv'],
  [/^(freshman|freshmen|fr|9th grade|ninth grade)$/i, 'freshman'],
];

const headingLevel = (line: string): Level | null => {
  const t = line
    .replace(/[*_#:]+/g, ' ')
    .replace(/\b(roster|team|squad)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [re, level] of HEADINGS) if (re.test(t)) return level;
  return null;
};

/*
 * A Google Doc copied out as text escapes a lone "#" as "\#", and a table
 * pasted by eye mixes tabs with runs of spaces. Both become one tab, so
 * parseRoster sees a single consistent delimiter. One space stays a space:
 * that is the gap inside "Jaxon Vesey".
 */
const tidy = (line: string): string =>
  line
    .replace(/\\#/g, '#')
    .replace(/[   ]/g, ' ')
    .replace(/\s*\t\s*|\s{2,}/g, '\t')
    .trim();

/** A header row: "Name  #  Height  Grade  Position". */
const isHeader = (line: string): boolean => {
  const cells = line.split('\t').map((c) => c.trim().toLowerCase());
  return cells.includes('name') && cells.some((c) => /^(#|no\.?|num|number|jersey)$/.test(c));
};

/*
 * A player line has a jersey number in a cell of its own. That is what keeps
 * "Head Coach: …", "Assistant Coaches: …" and the trainer out of the roster.
 */
const isPlayerLine = (line: string): boolean =>
  line.includes('\t') && line.split('\t').some((c) => /^#?\d{1,2}$/.test(c.trim()));

/**
 * The document's teams, in the order it lists them. A paste with no team
 * headings is one varsity section, so a plain table still works.
 */
export function docSections(text: string): DocSection[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map(tidy).filter(Boolean);

  let header: string | null = null;
  const sections: Array<{ level: Level; label: string; rows: string[] }> = [];
  let current: (typeof sections)[number] | null = null;

  for (const line of lines) {
    const level = headingLevel(line);
    if (level) {
      current = { level, label: line.replace(/[*_#:]+/g, '').trim(), rows: [] };
      sections.push(current);
      continue;
    }
    if (isHeader(line)) {
      header ??= line;
      continue;
    }
    if (!isPlayerLine(line)) continue;
    if (!current) {
      current = { level: 'varsity', label: 'Varsity', rows: [] };
      sections.push(current);
    }
    current.rows.push(line);
  }

  return sections
    .filter((s) => s.rows.length > 0)
    .map((s) => ({
      level: s.level,
      label: s.label,
      text: [...(header ? [header] : []), ...s.rows].join('\n'),
    }));
}

/** True when a paste is a document with more than one team in it. */
export const isRosterDoc = (text: string): boolean => docSections(text).length > 1;

/**
 * The players in a paste for one card. A document with team headings gives
 * the card its own team's section — the varsity card the varsity list, the JV
 * card the JV list — and says which one it took. Anything else is parsed as
 * it always was.
 */
export function parseForTeam(
  text: string,
  sport: string,
): { parsed: ParseResult; section: DocSection | null; others: DocSection[] } {
  const sections = docSections(text);
  if (sections.length < 2) return { parsed: parseRoster(text), section: null, others: [] };

  const level = sportTeam(sport).level;
  const section = sections.find((s) => s.level === level) ?? null;
  const others = sections.filter((s) => s !== section);
  // A document that lists other teams but not this card's: nothing to take,
  // rather than the wrong team's players under this team's name.
  if (!section) return { parsed: parseRoster(''), section: null, others };
  return { parsed: parseRoster(section.text), section, others };
}
