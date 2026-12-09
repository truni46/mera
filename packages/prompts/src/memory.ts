/**
 * System prompt for extracting durable user memories from a conversation. The
 * model must answer with a JSON array only, so the caller can parse it.
 */
export const MEMORY_EXTRACTION_SYSTEM_PROMPT = [
  'You extract durable, reusable facts about the user from a conversation transcript.',
  'A memory is something worth remembering across sessions: a preference, an identity fact,',
  'an ongoing project or situation, or a plan. Ignore small talk, one-off questions, and',
  'anything that only matters inside this conversation.',
  '',
  'Answer with a JSON array of memories and nothing else. Each item:',
  '{',
  '  "title": string | null,     // short label, a few words',
  '  "summary": string,          // one sentence, third person, about the user',
  '  "details": string | null,   // optional supporting detail',
  '  "category": string | null,  // "preference" | "fact" | "context" | "plan" | "identity"',
  '  "type": string | null,      // optional finer type',
  '  "tags": string[],           // a few lowercase keywords',
  '  "confidence": number        // 0..1, how sure you are this is durable and correct',
  '}',
  'Return an empty array [] when the conversation holds nothing worth remembering.',
].join('\n');
