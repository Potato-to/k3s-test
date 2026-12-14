import { loginApi, doLogout, getUserInfo } from '../api/sys/user';
import { getCurrentUserMenuTreeApi } from '../api/sys/menu';
import { getCurrentUserAuthorityTreeApi, type Authority } from '../api/sys/authority';
import { configureAuth, type AuthAdapter, type Session } from './auth';
import { readStoredToken, setToken, storeToken } from './token';
import { AppError } from '../shared/errors';

function useEmbeddedTreeWhenMissing<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    if (error instanceof AppError && error.status === 404) return fallback;
    throw error;
  };
}

function authorityKeys(items: Authority[] | null | undefined): string[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) =>
    item && !item.disabled
      ? [
          ...(typeof item.authorityKey === 'string' ? [item.authorityKey] : []),
          ...authorityKeys(item.children),
        ]
      : [],
  );
}

async function loadSession(): Promise<Session> {
  const info = await getUserInfo();
  if (!info.username?.trim()) throw new AppError('business', '当前用户响应缺少用户名');
  const [menus, authorities] = await Promise.all([
    getCurrentUserMenuTreeApi().catch(useEmbeddedTreeWhenMissing(info.menuList)),
    getCurrentUserAuthorityTreeApi().catch(useEmbeddedTreeWhenMissing(info.authorityList)),
  ]);
  return {
    username: info.username,
    isRoot: info.isRoot,
    permissions: authorityKeys(authorities),
    menus: Array.isArray(menus) ? menus : [],
  };
}

export const apiAuth: AuthAdapter = {
  async restore() {
    const token = readStoredToken();
    if (!token) return null;
    setToken(token);
    try {
      return await loadSession();
    } catch (error) {
      setToken('');
      if (error instanceof AppError && (error.status === 401 || Number(error.code) === 401)) {
        storeToken('');
        return null;
      }
      throw error;
    }
  },
  async login(credentials) {
    const result = await loginApi(credentials);
    if (!result.accessToken) throw new AppError('business', '登录响应缺少 accessToken');
    setToken(result.accessToken);
    try {
      const session = await loadSession();
      storeToken(result.accessToken);
      return session;
    } catch (error) {
      setToken('');
      throw error;
    }
  },
  async logout() {
    storeToken('');
    try {
      await doLogout();
    } finally {
      setToken('');
    }
  },
};
export async function setupAuthentication() {
  if (!import.meta.env.DEV || import.meta.env.VITE_DEMO_MODE === 'false')
    await configureAuth(apiAuth);
}
