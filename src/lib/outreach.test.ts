import { describe, expect, it } from 'vitest';
import { LANGUAGES, suggestedTemplate, WA_TEMPLATES, whatsappTemplateMessage } from './outreach';

describe('whatsappTemplateMessage', () => {
  it('names the person and the business in every language and template', () => {
    for (const { id: template } of WA_TEMPLATES) {
      for (const { id: lang } of LANGUAGES) {
        const message = whatsappTemplateMessage(template, lang, 'Riya', 'Iron Gym');
        expect(message).toContain('Riya');
        expect(message).toContain('Iron Gym');
      }
    }
  });

  it('fills placeholders literally, even with special characters', () => {
    expect(
      whatsappTemplateMessage('custom', 'en', 'Riya', 'A$&B', '{Name}, {business}. {name}!')
    ).toBe('Riya, A$&B. Riya!');
  });

  it('does not leave a gap when there is no name', () => {
    expect(whatsappTemplateMessage('follow_up', 'en', '', 'Gym')).toContain('Hi there,');
  });
});

describe('suggestedTemplate', () => {
  const lead = { planned: false, attempts: 0, lastVia: null, enquiredAt: new Date().toISOString() };
  it('fits the message to what has happened so far', () => {
    expect(suggestedTemplate(lead, false)).toBe('new_enquiry');
    expect(suggestedTemplate({ ...lead, enquiredAt: new Date(Date.now() - 9 * 864e5).toISOString() }, false)).toBe('follow_up');
    expect(suggestedTemplate({ ...lead, enquiredAt: null }, false)).toBe('follow_up');
    expect(suggestedTemplate(lead, true)).toBe('custom');
    expect(suggestedTemplate({ ...lead, enquiredAt: '2020-01-01T00:00:00.000Z' }, false)).toBe('soft_nudge');
    expect(suggestedTemplate({ ...lead, attempts: 1, lastVia: 'call' }, true)).toBe('missed_call');
    expect(suggestedTemplate({ ...lead, attempts: 1, lastVia: 'whatsapp' }, true)).toBe('soft_nudge');
    expect(suggestedTemplate({ ...lead, planned: true }, true)).toBe('follow_up');
  });
});
