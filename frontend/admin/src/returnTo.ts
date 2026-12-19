// HiShot Tally — Admin "return to" memory.
//
// The shared axios interceptor performs a full-page redirect to /admin/login on
// any 401, so React Router `location.state.from` cannot survive an expired or
// missing session. Remembering the last protected admin path in sessionStorage
// lets the login screen send the admin back where they were headed.

const RETURN_TO_KEY = 'hishot_admin_return_to';

function isSafeAdminPath(path: string): boolean {
  return path.startsWith('/admin') && !path.startsWith('/admin/login');
}

export function rememberAdminReturnTo(path: string): void {
  try {
    if (!isSafeAdminPath(path)) return;
    sessionStorage.setItem(RETURN_TO_KEY, path);
  } catch {
    // sessionStorage can be unavailable (private mode / blocked storage).
  }
}

export function peekAdminReturnTo(): string | null {
  try {
    const value = sessionStorage.getItem(RETURN_TO_KEY);
    return value && isSafeAdminPath(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearAdminReturnTo(): void {
  try {
    sessionStorage.removeItem(RETURN_TO_KEY);
  } catch {
    // ignore
  }
}
