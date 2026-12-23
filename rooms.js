/**
 * Room photographs, one module per room.
 *
 * A case names its room as `room:<key>` and that module is fetched when the case
 * opens, so a student on a phone downloads one room rather than every room in
 * the hospital. The version token comes from this module's own URL, which the
 * build already versions, so the room modules can never be served stale.
 */
const TOKEN = new URL(import.meta.url).search;

export const ROOM_KEYS = [
  'salma',
  'nawal',
  'isolation',
  'theatre',
  'child',
  'dialysis',
  'delivery',
  'coronary',
  'neonatal',
  'icu',
  'asthma',
  'recovery',
  'cathlab',
  'clinic',
  'gym',
  'carehome',
  'frontroom',
  'stroke',
  'wound',
  'bleed',
  'newborn',
  'toddler',
  'neutropenia',
  'labour',
  'postnatal',
  'burns',
];

const cache = new Map();

export function isRoom(photo) {
  return typeof photo === 'string' && photo.startsWith('room:');
}

export function roomKey(photo) {
  return isRoom(photo) ? photo.slice(5) : '';
}

export async function loadRoom(key) {
  if (cache.has(key)) return cache.get(key);
  if (!ROOM_KEYS.includes(key)) throw new Error(`unknown room: ${key}`);
  const mod = await import(`./rooms/${key}.js${TOKEN}`);
  cache.set(key, mod.default);
  return mod.default;
}
