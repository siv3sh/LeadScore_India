import { describe, expect, it } from 'vitest';
import { daysUntil, followUpGroup, formatINR, formatSource, inMonths, relativeDay, shortDate, telLink, whatsappNumber } from './display';

describe('formatSource', () => {
  it('labels every source the model one-hot encodes', () => {
    expect(formatSource('fb')).toBe('Facebook');
    expect(formatSource('ig')).toBe('Instagram');
    expect(formatSource('google')).toBe('Google');
    expect(formatSource('referral')).toBe('Referral');
    expect(formatSource('walkin')).toBe('Walk-in');
    expect(formatSource('other')).toBe('Other');
  });

  it('matches regardless of casing', () => {
    expect(formatSource('FB')).toBe('Facebook');
    expect(formatSource('Referral')).toBe('Referral');
  });

  it('title-cases an unrecognised source instead of showing a raw slug', () => {
    expect(formatSource('linkedin_ads')).toBe('Linkedin Ads');
    expect(formatSource('trade-show')).toBe('Trade Show');
    expect(formatSource('justdial')).toBe('Justdial');
  });

  it('falls back to a dash when there is no source', () => {
    expect(formatSource(null)).toBe('—');
    expect(formatSource('')).toBe('—');
  });
});

describe('formatINR', () => {
  it('groups in lakhs, not thousands', () => {
    expect(formatINR(1000)).toBe('₹1,000');
    expect(formatINR(123456)).toBe('₹1,23,456');
    expect(formatINR(1234567)).toBe('₹12,34,567');
  });

  it('rounds to whole rupees', () => {
    expect(formatINR(1999.4)).toBe('₹1,999');
    expect(formatINR(1999.5)).toBe('₹2,000');
  });

  it('handles zero', () => {
    expect(formatINR(0)).toBe('₹0');
  });
});

describe('whatsappNumber', () => {
  it('adds the country code to a bare 10-digit Indian mobile', () => {
    expect(whatsappNumber('9876543210')).toBe('919876543210');
  });

  it('strips formatting before reading the digits', () => {
    expect(whatsappNumber('+91 98765 43210')).toBe('919876543210');
    expect(whatsappNumber('(98765) 43210')).toBe('919876543210');
  });

  it('drops the trunk zero from an 11-digit number', () => {
    expect(whatsappNumber('09876543210')).toBe('919876543210');
  });

  it('leaves an already-prefixed number alone', () => {
    expect(whatsappNumber('919876543210')).toBe('919876543210');
  });

  it('passes through a plausible international number', () => {
    expect(whatsappNumber('441234567890')).toBe('441234567890');
  });

  // The caller disables the button on null, so junk must not produce a link.
  it('rejects numbers too short or too long to be real', () => {
    expect(whatsappNumber('12345')).toBeNull();
    expect(whatsappNumber('1234567890123456')).toBeNull();
    expect(whatsappNumber('not a phone')).toBeNull();
    expect(whatsappNumber('')).toBeNull();
    expect(whatsappNumber(null)).toBeNull();
  });
});

describe('telLink', () => {
  it('keeps the plus sign and drops everything else', () => {
    expect(telLink('+91 98765-43210')).toBe('tel:+919876543210');
  });

  it('handles a landline with an area code', () => {
    expect(telLink('(022) 4567-8900')).toBe('tel:02245678900');
  });

  it('puts back the plus a spreadsheet dropped', () => {
    expect(telLink('919847012345')).toBe('tel:+919847012345');
    expect(telLink('91 09847012345')).toBe('tel:+919847012345');
    expect(telLink('9198470123')).toBe('tel:9198470123');
  });

  it('rejects anything too short to dial', () => {
    expect(telLink('12345')).toBeNull();
    expect(telLink('n/a')).toBeNull();
    expect(telLink('')).toBeNull();
    expect(telLink(null)).toBeNull();
  });
});

describe('relativeDay', () => {
  const now = new Date(2026, 11, 24, 1, 0);
  it('counts calendar days, not hours', () => {
    expect(relativeDay(new Date(2026, 11, 23, 23, 0).toISOString(), now)).toBe('yesterday');
    expect(relativeDay(new Date(2026, 11, 24, 23, 0).toISOString(), now)).toBe('today');
    expect(relativeDay(new Date(2026, 11, 26, 9, 0).toISOString(), now)).toBe('in 2 days');
  });
  it('shows a date once it is far away', () => {
    expect(relativeDay(new Date(2026, 5, 1).toISOString(), now)).toBe('1 Jun 2026');
  });
});

describe('daysUntil', () => {
  it('counts calendar days, whatever the time of day', () => {
    expect(daysUntil('2026-12-26', new Date(2026, 11, 25, 23, 59))).toBe(1);
    expect(daysUntil('2027-01-01', new Date(2026, 11, 25, 0, 1))).toBe(7);
  });
});

describe('follow-up days', () => {
  const now = new Date(2026, 11, 31, 18);
  it('keeps the day of the month, or the last one it has', () => {
    expect(inMonths(2, now)).toEqual(new Date(2027, 1, 28));
    expect(inMonths(1, now)).toEqual(new Date(2027, 0, 31));
  });
  it('shows the year only when it changes', () => {
    expect(shortDate(new Date(2026, 11, 5), now)).toBe('5 Dec');
    expect(shortDate(new Date(2027, 1, 28), now)).toBe('28 Feb 2027');
  });
  it('groups by how soon they come back', () => {
    const group = (y: number, m: number, d: number, from = now) => followUpGroup(new Date(y, m, d, 9).toISOString(), from);
    expect(group(2026, 11, 30)).toBe('Today');
    expect(group(2026, 11, 31)).toBe('Today');
    expect(group(2027, 0, 1)).toBe('Tomorrow');
    expect(group(2027, 0, 7)).toBe('Next 7 days');
    expect(group(2027, 1, 28)).toBe('February 2027');
    expect(group(2026, 11, 28, new Date(2026, 11, 2))).toBe('Later this month');
  });
});
