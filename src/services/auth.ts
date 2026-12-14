import { ref } from 'vue';
import { AppError } from '../shared/errors';
import type { MenuEntry } from './access';

export interface Credentials {
  username: string;
  password: string;
}
export interface Session {
  username: string;
  isRoot?: boolean;
  permissions?: string[];
  menus?: MenuEntry[] | null;
}
export interface AuthAdapter {
  restore(): Session | null | Promise<Session | null>;
  login(credentials: Credentials): Promise<Session>;
  logout(): void | Promise<void>;
}
const storageKey = 'jk-k3s:demo-session';
const lockKey = 'jk-k3s:screen-locked';
// 仅用于演示页面流程，不是安全认证；真实项目替换整个适配器。
const demoAdapter: AuthAdapter = {
  restore() {
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
      if (
        stored &&
        typeof stored === 'object' &&
        'username' in stored &&
        typeof stored.username === 'string' &&
        stored.username.trim()
      ) {
        return { username: stored.username, isRoot: true };
      }
    } catch {
      /* 不可用或损坏的存储视为未登录 */
    }
    return null;
  },
  async login({ username, password }) {
    if (!username.trim() || !password.trim()) throw new AppError('business', '请输入用户名和密码');
    const result = { username: username.trim() };
    sessionStorage.setItem(storageKey, JSON.stringify(result));
    return { ...result, isRoot: true };
  },
  logout() {
    sessionStorage.removeItem(storageKey);
  },
};
let adapter: AuthAdapter = demoAdapter;
export const session = ref<Session | null>(null);
export const locked = ref(false);
export const authPending = ref(false);
function setLocked(value: boolean) {
  locked.value = value;
  try {
    if (value) sessionStorage.setItem(lockKey, 'true');
    else sessionStorage.removeItem(lockKey);
  } catch {
    // The current page can still lock and unlock without session storage.
  }
}

export function lockSession() {
  if (session.value) setLocked(true);
}

export async function configureAuth(next: AuthAdapter) {
  adapter = next;
  const restored = next.restore();
  session.value = restored instanceof Promise ? await restored : restored;
  locked.value = false;
  try {
    if (session.value) locked.value = sessionStorage.getItem(lockKey) === 'true';
  } catch {
    // Session storage may be unavailable.
  }
}
void configureAuth(demoAdapter);

export async function login(credentials: Credentials) {
  if (authPending.value) throw new AppError('business', '正在处理账号操作');
  authPending.value = true;
  try {
    acceptSession(await adapter.login(credentials));
  } finally {
    authPending.value = false;
  }
}
export function acceptSession(result: Session) {
  if (!result.username?.trim()) throw new AppError('business', '登录失败，请检查登录适配器');
  session.value = result;
  setLocked(false);
}
export async function logout() {
  if (authPending.value) throw new AppError('business', '正在处理账号操作');
  authPending.value = true;
  try {
    await adapter.logout();
  } finally {
    session.value = null;
    setLocked(false);
    authPending.value = false;
  }
}
