import { describe, expect, it } from 'vitest';
import { callOrderTier } from './display';
import { OUTREACH_LANG_OPTIONS, WA_TEMPLATE_OPTIONS, whatsappTemplateMessage } from './outreach';

describe('whatsappTemplateMessage', () => {
  it('names the person and the business in every language and template', () => {
    for (const { id: template } of WA_TEMPLATE_OPTIONS) {
      for (const { id: lang } of OUTREACH_LANG_OPTIONS) {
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

  it('does not greet someone as Unknown', () => {
    expect(whatsappTemplateMessage('follow_up', 'en', 'Unknown', 'Gym')).toContain('Hi there,');
  });
});

describe('callOrderTier', () => {
  it('puts people still to contact first and closed or waiting leads last', () => {
    expect(callOrderTier('new', null)).toBe(0);
    expect(callOrderTier('follow_up', null)).toBe(0);
    expect(callOrderTier('contacted', null)).toBe(1);
    expect(callOrderTier('won', null)).toBe(2);
    expect(callOrderTier('new', '2099-01-01T00:00:00.000Z')).toBe(2);
    expect(callOrderTier('new', '2020-01-01T00:00:00.000Z')).toBe(0);
  });
});
