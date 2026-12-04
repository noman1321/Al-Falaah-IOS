import {
  describeDayMarks,
  getDayMark,
  getEventCategories,
  groupEventsByCategory,
  type EventCategory,
} from '../day-marks';

// 4 December 2026 is a Friday; 1 December 2026 is a Tuesday.
const FRIDAY = '2026-12-04';
const TUESDAY = '2026-12-01';

function event(id: string, category: EventCategory) {
  return { id, category };
}

describe('getDayMark', () => {
  it('gives an ordinary day no highlight', () => {
    expect(getDayMark(TUESDAY, [])).toBeNull();
  });

  it('highlights a Friday as Juma', () => {
    expect(getDayMark(FRIDAY, [])).toBe('juma');
  });

  it('lets an event outrank Juma', () => {
    expect(getDayMark(FRIDAY, [event('a', 'masjid')])).toBe('masjid');
    expect(getDayMark(FRIDAY, [event('a', 'islamic')])).toBe('islamic');
  });

  it('lets an Islamic event outrank a masjid event whatever the order', () => {
    expect(getDayMark(TUESDAY, [event('a', 'masjid'), event('b', 'islamic')])).toBe('islamic');
  });
});

describe('getEventCategories', () => {
  it('lists each kind once, Islamic first', () => {
    expect(getEventCategories([])).toEqual([]);
    expect(
      getEventCategories([event('a', 'masjid'), event('b', 'islamic'), event('c', 'masjid')]),
    ).toEqual(['islamic', 'masjid']);
  });
});

describe('describeDayMarks', () => {
  it('says nothing for an ordinary day', () => {
    expect(describeDayMarks(TUESDAY, [])).toBeNull();
  });

  it('names Juma and counts each kind of event', () => {
    expect(describeDayMarks(FRIDAY, [])).toBe('Juma');
    expect(describeDayMarks(TUESDAY, [event('a', 'islamic')])).toBe('1 Islamic event');
    expect(
      describeDayMarks(FRIDAY, [event('a', 'masjid'), event('b', 'islamic'), event('c', 'masjid')]),
    ).toBe('Juma, 1 Islamic event, 2 Masjid events');
  });
});

describe('groupEventsByCategory', () => {
  it('splits events by kind and leaves out empty kinds', () => {
    const groups = groupEventsByCategory([event('a', 'masjid'), event('b', 'islamic'), event('c', 'masjid')]);
    expect(groups.map((group) => [group.heading, group.events.map((item) => item.id)])).toEqual([
      ['Islamic events', ['b']],
      ['Masjid events', ['a', 'c']],
    ]);
    expect(groupEventsByCategory([event('a', 'masjid')]).map((group) => group.category)).toEqual(['masjid']);
  });
});
