import crypto from 'crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_SALT_BYTES = 16;

// Offline denylist of common / weak passwords (normalized lowercase, trimmed)
const COMMON_WEAK_PASSWORDS = new Set([
  '1234567890',
  '0987654321',
  '123456789a',
  '123456789ab',
  '1234567890a',
  'password123',
  'password1234',
  'password@123',
  'passw0rd123',
  'qwerty1234',
  'qwerty12345',
  'qwertyuiop1',
  'admin12345',
  'admin123456',
  'admin@12345',
  'administrator',
  'welcome123',
  'welcome1234',
  'letmein123',
  'iloveyou12',
  'petrohra123',
  'petrohra1234',
  'petrochem12',
  'petrochem123',
  'bipc123456',
  'bipc1234567',
  'bipc12345678',
  'mahshahr123',
  'khuzestan1',
  'iran123456',
  'iran1234567',
  'test123456',
  'user123456',
  'default123',
  'changeme12',
  'changeme123',
  'abc1234567',
  'abcd123456',
  'a1b2c3d4e5',
  '1q2w3e4r5t',
  '1qaz2wsx3e',
  'zaq12wsxcde3',
  'p@ssw0rd12',
  'salam12345',
  'ramz123456',
  '1403140414',
  '1404140514',
  '1399140014',
  '2024202520',
  '2025202620',
]);

const DIGIT_REGEX = /[0-9۰-۹٠-٩]/;
const LETTER_REGEX = /[a-zA-Z\u0600-\u06FF]/;

export function normalizeUsername(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function validateUsername(raw: string): { valid: boolean; normalized: string; error?: string } {
  const normalized = normalizeUsername(raw);
  if (normalized.length < 3 || normalized.length > 50) {
    return {
      valid: false,
      normalized,
      error: 'نام کاربری باید بین ۳ تا ۵۰ نویسه باشد.',
    };
  }
  if (!/^[a-z0-9._-]+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.',
    };
  }
  return { valid: true, normalized };
}

function hasSequentialRun(str: string, minLen = 5): boolean {
  const lower = str.toLowerCase();
  let inc = 1;
  let dec = 1;
  for (let i = 1; i < lower.length; i++) {
    const diff = lower.charCodeAt(i) - lower.charCodeAt(i - 1);
    if (diff === 1) {
      inc += 1;
      dec = 1;
    } else if (diff === -1) {
      dec += 1;
      inc = 1;
    } else {
      inc = 1;
      dec = 1;
    }
    if (inc >= minLen || dec >= minLen) return true;
  }
  return false;
}

export function validatePasswordPolicy(
  password: string,
  username?: string
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const raw = String(password ?? '');
  const trimmedLower = raw.trim().toLowerCase();

  if (raw.length < 10) {
    errors.push('رمز عبور باید حداقل ۱۰ نویسه باشد.');
  }
  if (raw.length > 128) {
    errors.push('رمز عبور نباید بیش از ۱۲۸ نویسه باشد.');
  }
  if (!LETTER_REGEX.test(raw)) {
    errors.push('رمز عبور باید حداقل یک حرف داشته باشد.');
  }
  if (!DIGIT_REGEX.test(raw)) {
    errors.push('رمز عبور باید حداقل یک عدد داشته باشد.');
  }

  const normalizedUser = normalizeUsername(username || '');
  if (normalizedUser && trimmedLower === normalizedUser) {
    errors.push('رمز عبور نباید با نام کاربری یکسان باشد.');
  } else if (normalizedUser.length >= 4 && trimmedLower.includes(normalizedUser)) {
    errors.push('رمز عبور نباید شامل نام کاربری باشد.');
  }

  if (COMMON_WEAK_PASSWORDS.has(trimmedLower)) {
    errors.push('این رمز عبور در فهرست رمزهای رایج و ناامن است؛ رمز دیگری انتخاب کنید.');
  }

  // Check if all characters are identical or overly repetitive
  if (raw.length >= 10 && new Set(raw).size <= 2) {
    errors.push('رمز عبور بیش از حد ساده و تکراری است.');
  }

  if (raw.length >= 10 && hasSequentialRun(raw, 6)) {
    errors.push('رمز عبور نباید شامل دنبالهٔ طولانی حروف یا اعداد پشت‌سرهم باشد.');
  }

  return { valid: errors.length === 0, errors };
}

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  options: crypto.ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, options, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

export async function hashPasswordScrypt(password: string): Promise<string> {
  const salt = crypto.randomBytes(SCRYPT_SALT_BYTES);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPasswordScrypt(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false;
  }
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const expectedHex = parts[5];

  if (
    !Number.isInteger(N) ||
    !Number.isInteger(r) ||
    !Number.isInteger(p) ||
    N < 1024 ||
    r < 1 ||
    p < 1 ||
    !saltHex ||
    !expectedHex
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(expectedHex, 'hex');
    if (salt.length === 0 || expected.length === 0) return false;
    const derived = await scryptAsync(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: 64 * 1024 * 1024,
    });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateOpaqueSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken), 'utf8').digest('hex');
}
