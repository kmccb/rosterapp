/*
 * A grade the way a program prints it. Rosters arrive with either "11" or
 * "Jr" in the grade column — Poland's document uses numbers, MaxPreps uses
 * words — and a fan page that showed both, school by school, would read as two
 * different apps. So the number is turned into the word wherever one is shown;
 * what is stored is left as the seller pasted it.
 */

const SHORT: Record<string, string> = { '9': 'Fr', '10': 'So', '11': 'Jr', '12': 'Sr' };
const LONG: Record<string, string> = { Fr: 'Freshman', So: 'Sophomore', Jr: 'Junior', Sr: 'Senior' };

/** "11" → "Jr"; a word, or anything unrecognised, as it came. */
export const gradeShort = (grade: string | undefined): string => {
  const g = (grade ?? '').trim();
  return SHORT[g.replace(/(st|nd|rd|th)$/i, '')] ?? g;
};

/** "11" or "Jr" → "Junior", for the player card's roomier line. */
export const gradeLong = (grade: string | undefined): string => {
  const s = gradeShort(grade);
  return LONG[s] ?? s;
};
