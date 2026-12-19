// HiShot Tally — Voter OTP session helpers
//
// The dev OTP code and the phone number being verified are kept in
// sessionStorage so the OTP screen can show/refresh the dev-only hint and
// resend the code even after a page reload. Everything is cleared once the
// code is verified successfully.

const DEV_OTP_KEY = 'hishot_dev_otp';
const OTP_PHONE_KEY = 'hishot_otp_phone';

function safeGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string | null) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    // sessionStorage can be unavailable (privacy mode); the flow still works.
  }
}

/** Store (or clear, with null/undefined) the development OTP code hint. */
export function saveDevOtpCode(code: string | null | undefined) {
  safeSet(DEV_OTP_KEY, code?.trim() || null);
}

/** Read the development OTP code hint, if one was stored. */
export function readDevOtpCode(): string | null {
  return safeGet(DEV_OTP_KEY);
}

/** Remember the phone number while the voter is on the OTP step (needed for resend). */
export function saveOtpPhone(phone: string) {
  safeSet(OTP_PHONE_KEY, phone.trim() || null);
}

/** Read the phone number being verified. */
export function readOtpPhone(): string | null {
  return safeGet(OTP_PHONE_KEY);
}

/** Clear the OTP step data after a successful verification. */
export function clearOtpSession() {
  safeSet(DEV_OTP_KEY, null);
  safeSet(OTP_PHONE_KEY, null);
}
