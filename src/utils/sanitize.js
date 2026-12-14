// Shared input sanitization and profanity filtering for usernames & custom death messages

export const DEFAULT_DEATH_MESSAGE = 'Better luck next time!';

export const PRESET_DEATH_MESSAGES = [
  'Better luck next time!',
  'Too slow!',
  'Blade wins!',
  'See you again!',
  'Skill issue!',
  'Try harder!',
  'Your turn to die!',
];

const BLOCKED_WORDS = [
  'fuck', 'shit', 'bitch', 'asshole', 'bastard', 'cunt', 'dick', 'cock',
  'pussy', 'whore', 'slut', 'nigger', 'nigga', 'faggot', 'fag', 'retard',
  'kys', 'kill yourself', 'nazi', 'hitler', 'rape', 'porn', 'xxx',
];

export function stripHtmlAndScripts(input) {
  if (typeof input !== 'string') return '';
  return input
    .replace(/<[^>]*>?/gm, '')
    .replace(/javascript:/gi, '')
    .replace(/on\w+\s*=/gi, '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
}

export function containsProfanity(text) {
  const normalized = text
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!|]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[5$]/g, 's')
    .replace(/[^a-z\s]/g, '');

  return BLOCKED_WORDS.some((word) => {
    const pattern = new RegExp(`(^|\\s)${word}(\\s|$)`, 'i');
    return pattern.test(normalized) || (word.length >= 4 && normalized.includes(word));
  });
}

export function sanitizeDeathMessage(input) {
  const cleaned = stripHtmlAndScripts(input).slice(0, 50).trim();
  if (!cleaned) return DEFAULT_DEATH_MESSAGE;
  if (containsProfanity(cleaned)) {
    return DEFAULT_DEATH_MESSAGE;
  }
  return cleaned;
}

export function sanitizeUsername(input) {
  const cleaned = stripHtmlAndScripts(input)
    .replace(/[^a-zA-Z0-9_\- ]/g, '')
    .slice(0, 16)
    .trim();
  if (!cleaned || containsProfanity(cleaned)) {
    return `Blade${Math.floor(100 + Math.random() * 899)}`;
  }
  return cleaned;
}

export function sanitizeRoomCode(input) {
  if (typeof input !== 'string') return '';
  return input.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);
}

export function sanitizeRoomLookup(input) {
  if (typeof input !== 'string') return '';
  let raw = input.trim();
  const roomParam = raw.match(/[?&](?:roomId|roomCode|room)=([^&#]+)/i);
  if (roomParam?.[1]) {
    raw = decodeURIComponent(roomParam[1]);
  }
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}
