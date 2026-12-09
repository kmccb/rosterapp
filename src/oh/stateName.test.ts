import { stateName } from './stateName';

describe('stateName', () => {
  it('names an Ohio school’s state', () => {
    expect(stateName('springfield-new-middletown')).toBe('Ohio');
  });

  it('names a paying school from over the border by its own state', () => {
    expect(stateName('neshannock-new-castle')).toBe('Pennsylvania');
  });
});
