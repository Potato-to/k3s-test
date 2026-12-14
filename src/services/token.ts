const storageKey = 'jk-k3s:api-token';
let token = '';

export function readStoredToken(): string {
  try {
    return sessionStorage.getItem(storageKey) || '';
  } catch {
    return '';
  }
}

export function storeToken(value: string) {
  try {
    if (value) sessionStorage.setItem(storageKey, value);
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Continue with in-memory authentication if storage is unavailable.
  }
}

export function setToken(value: string) {
  token = value;
}
export function authHeaders(): Record<string, string> {
  return token ? { Authorization: 'Bearer ' + token } : {};
}
