import { describe, expect, it } from 'vitest';
import { gradeLong, gradeShort } from './grade';

describe('grade names', () => {
  it('turns grade numbers into class names', () => {
    expect(['9', '10', '11', '12', '11th'].map(gradeShort)).toEqual(['Fr', 'So', 'Jr', 'Sr', 'Jr']);
    expect(gradeLong('12')).toBe('Senior');
  });

  it('leaves words and blanks alone', () => {
    expect(gradeShort('Jr')).toBe('Jr');
    expect(gradeLong('So')).toBe('Sophomore');
    expect(gradeShort(undefined)).toBe('');
    expect(gradeShort('8')).toBe('8');
  });
});
