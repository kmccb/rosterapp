import { describe, expect, it } from 'vitest';
import { docSections, isRosterDoc, parseForTeam } from './rosterDoc';

/*
 * The shape of the document a school actually sent (a Google Doc copied out
 * as text): title, staff, one printed header, then Varsity and JV lists lined
 * up by eye. The names are invented — the repo is public.
 */
const DOC = `**2026- 2027 BOYS BASKETBALL**

Head Coach: Pat Example

Assistant Coaches: Sam Sample, Lee Placeholder

Jordan Fictional - Trainer

**Varsity**

Name   \\#   Height   Grade  Position

Alex Rivera   1  6’2   11  Forward

Ben Ortiz   2  6’2   12  Forward

Cole Novak   3  5’8   10  Guard

Dan Petro  4  6’2   11  Forward

Evan Quill   24  5’10   9  Guard

**JV**



Cole Novak   10  5’8   10  Guard

Finn Walsh  3  5’10   10  Guard

Gus Harlan  33  5’8   10  Forward`;

describe('docSections', () => {
  it('cuts the document into its teams and drops the staff', () => {
    const s = docSections(DOC);
    expect(s.map((x) => x.level)).toEqual(['varsity', 'jv']);
    expect(s[0].text.split('\n')).toHaveLength(6); // header + five players
    expect(s[1].text.split('\n')[0]).toBe('Name\t#\tHeight\tGrade\tPosition');
    expect(DOC.length).toBeGreaterThan(0);
    expect(s.map((x) => x.text).join('\n')).not.toMatch(/Coach|Trainer/);
  });

  it('reads tabs the same as runs of spaces', () => {
    const tabbed = DOC.replace(/ {2,}/g, '\t');
    expect(docSections(tabbed)).toEqual(docSections(DOC));
  });

  it('treats a plain table as one varsity list', () => {
    const plain = 'Name\t#\tGrade\nAlex Rivera\t1\t11\nBen Ortiz\t2\t12';
    expect(isRosterDoc(plain)).toBe(false);
    expect(docSections(plain).map((s) => s.level)).toEqual(['varsity']);
  });
});

describe('parseForTeam', () => {
  it('gives the varsity card the varsity list, every row clean', () => {
    const { parsed, section } = parseForTeam(DOC, 'boys basketball');
    expect(section?.level).toBe('varsity');
    expect(parsed.rows).toHaveLength(5);
    expect(parsed.rows.every((r) => r.issues.length === 0)).toBe(true);
    expect(parsed.rows[0].player).toMatchObject({
      firstName: 'Alex',
      lastName: 'Rivera',
      number: '1',
      heightIn: 74,
      grade: '11',
      position: 'FORWARD',
    });
  });

  it('gives the JV card the JV list, under the same header', () => {
    const { parsed, section, others } = parseForTeam(DOC, 'boys jv basketball');
    expect(section?.level).toBe('jv');
    expect(others.map((o) => o.level)).toEqual(['varsity']);
    expect(parsed.rows.map((r) => r.player.number)).toEqual(['10', '3', '33']);
    expect(parsed.rows[2].player).toMatchObject({ lastName: 'Harlan', heightIn: 68, position: 'FORWARD' });
  });

  it('takes nothing for a team the document does not list', () => {
    const { parsed, section } = parseForTeam(DOC, 'boys freshman basketball');
    expect(section).toBeNull();
    expect(parsed.rows).toHaveLength(0);
  });

  it('leaves an ordinary paste to parseRoster as before', () => {
    const plain = '1\tAlex Rivera\tQB\n2\tBen Ortiz\tWR';
    const { parsed, section } = parseForTeam(plain, 'football');
    expect(section).toBeNull();
    expect(parsed.rows).toHaveLength(2);
  });
});
