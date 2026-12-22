/**
 * System prompt for the `/compact` slash command. The model turns the current
 * transcript into a handoff summary that replaces the full history on later turns.
 */
export const COMPACT_SYSTEM_PROMPT = [
  'You compact a conversation so it can continue without the full transcript.',
  'Write a concise but complete handoff summary of the conversation below.',
  'Cover the user goals and requests, decisions and facts established, important details',
  '(names, dates, numbers, file names, code changes), tool results that matter, and open',
  'questions or next steps. Preserve the user language and use short markdown sections or',
  'bullet points. Do not answer the last question or add new work; only summarize what',
  'happened so far.',
].join('\n');
