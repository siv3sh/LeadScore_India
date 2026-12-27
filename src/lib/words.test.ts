import { describe, expect, it } from 'vitest';
import { readWords } from './words';

const reasons = (note: string, age: number | null = 0) => readWords(note, age).reasons;

describe('readWords', () => {
  it.each([
    'Need a sofa this week', 'URGENT', 'want delivery by tomorrow', 'Please deliver within 3 days', 'sofa venam, vegam',
    'jaldi chahiye', 'aaj chahiye', 'जल्दी चाहिए', 'സോഫ വേഗം വേണം', 'How soon do you need it? This week',
    'When do you plan to buy? within_a_week', 'Timeline: immediately', 'Urgent: need sofa', 'Just looking for a sofa, need it this week',
    'Cannot find it anywhere, need it today',
  ])('hears hurry in %j', (note) => expect(reasons(note)).toContain('wants it soon'));

  it.each([
    'just checking', 'Not urgent', 'no hurry', 'maybe next year', 'after 3 months', 'veruthe chodichatha', 'baad mein',
    'अभी नहीं', 'വെറുതെ ചോദിച്ചതാ', 'When do you need it? Not now',
  ])('hears no hurry in %j', (note) => {
    expect(reasons(note)).toEqual(['may not buy soon']);
    expect(readWords(note, 0).weight).toBeLessThan(0);
  });

  it.each([
    '', 'Blue sofa', 'Call after 5 pm', 'Came today', 'Called today, no answer', 'Is it urgent? No', 'Are you just checking? No',
    'What is your price range? Not sure', 'Udaya Nagar', 'Rated well by a friend', 'Bought last week', 'Do you need delivery today? No',
    'What are you looking for? Study table', 'Found the price too high', 'Know someone here', 'Just looking for a blue sofa', 'Can’t come today', 'did not visit today', "Doesn't need delivery this week",
    'Not able to come tomorrow', 'constructor',
  ])('reads nothing into %j', (note) => expect(readWords(note, 0)).toEqual({ weight: 0, reasons: [] }));

  it('hears price and size', () => {
    expect(reasons('3 seater sofa price?')).toEqual(['asked about the price', 'knows the size or quantity']);
    expect(reasons('ithinte vila ethra')).toEqual(['asked about the price']);
    expect(reasons('What size? 6x4 ft')).toEqual(['knows the size or quantity']);
  });

  it('forgets hurry after two weeks, and when the date is unknown', () => {
    expect(reasons('Need it today', 14)).toEqual(['wants it soon']);
    expect(reasons('Need it today', 15)).toEqual([]);
    expect(reasons('Need it today', null)).toEqual([]);
    expect(reasons('just checking', 60)).toEqual(['may not buy soon']);
  });

  it('believes the latest of two enquiries', () => {
    expect(reasons('Need it this week\nJust checking')).toEqual(['wants it soon']);
    expect(reasons('Just checking\nNeed it this week')).toEqual(['may not buy soon']);
  });
});
