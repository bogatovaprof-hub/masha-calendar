export const PROFILE_THEMES = Object.freeze(["plum", "masculine", "olive"]);
export const PROFILE_THEME_COLORS = Object.freeze({
  plum: "#76556f",
  masculine: "#456b86",
  olive: "#7b8159"
});

const PASSWORD_ALGORITHM = "PBKDF2-SHA-256";
const PASSWORD_ITERATIONS = 150000;

export function normalizeProfileName(value) {
  return String(value || "").trim().replace(/\s+/g, " ");
}

export function profileInitial(value) {
  const name = normalizeProfileName(value);
  return name ? Array.from(name)[0].toLocaleUpperCase("ru-RU") : "Я";
}

export function normalizeProfileTheme(value) {
  return PROFILE_THEMES.includes(value) ? value : "plum";
}

export function greetingForHour(value) {
  const hour = Number(value);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return "Здравствуйте";
  if (hour >= 5 && hour < 12) return "Доброе утро";
  if (hour >= 12 && hour < 18) return "Добрый день";
  if (hour >= 18 && hour < 23) return "Добрый вечер";
  return "Доброй ночи";
}

export async function createPasswordRecord(password, options = {}) {
  const normalizedPassword = String(password || "");
  if (!normalizedPassword) throw new Error("Пароль не задан.");
  const iterations = Number.isSafeInteger(options.iterations) && options.iterations >= 1000
    ? options.iterations
    : PASSWORD_ITERATIONS;
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const hash = await derivePasswordHash(normalizedPassword, salt, iterations);
  return {
    version: 1,
    algorithm: PASSWORD_ALGORITHM,
    iterations,
    salt: bytesToBase64(salt),
    hash: bytesToBase64(hash)
  };
}

export async function verifyPasswordRecord(password, record) {
  if (!isPasswordRecord(record)) return false;
  try {
    const salt = base64ToBytes(record.salt);
    const expected = base64ToBytes(record.hash);
    const actual = await derivePasswordHash(String(password || ""), salt, record.iterations);
    if (actual.length !== expected.length) return false;
    let difference = 0;
    for (let index = 0; index < actual.length; index += 1) difference |= actual[index] ^ expected[index];
    return difference === 0;
  } catch {
    return false;
  }
}

export function isPasswordRecord(record) {
  return Boolean(
    record
    && record.version === 1
    && record.algorithm === PASSWORD_ALGORITHM
    && Number.isSafeInteger(record.iterations)
    && record.iterations >= 1000
    && typeof record.salt === "string"
    && typeof record.hash === "string"
    && record.salt.length > 0
    && record.hash.length > 0
  );
}

async function derivePasswordHash(password, salt, iterations) {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach((value) => { binary += String.fromCharCode(value); });
  if (typeof btoa === "function") return btoa(binary);
  return Buffer.from(bytes).toString("base64");
}

function base64ToBytes(value) {
  if (typeof atob === "function") {
    const binary = atob(value);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }
  return Uint8Array.from(Buffer.from(value, "base64"));
}
