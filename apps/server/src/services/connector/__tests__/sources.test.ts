import { describe, expect, it } from 'vitest';
import { parseConnectorGrants } from '../sources';

describe('parseConnectorGrants', () => {
  it('splits builtin names, whole-connector grants and single-tool grants', () => {
    expect(
      parseConnectorGrants([
        'calculator',
        'connector:conn-1',
        'connector:google-workspace:calendar_create_event',
        'connector:google-workspace:calendar_create_event',
        'connector:google-workspace:gmail_send_message',
        '  ',
      ]),
    ).toEqual({
      builtinNames: ['calculator'],
      connectorGrants: [
        { ref: 'conn-1' },
        { ref: 'google-workspace', toolName: 'calendar_create_event' },
        { ref: 'google-workspace', toolName: 'gmail_send_message' },
      ],
    });
  });

  it('ignores empty connector references', () => {
    expect(parseConnectorGrants(['connector:', 'connector:  '])).toEqual({
      builtinNames: [],
      connectorGrants: [],
    });
  });
});
