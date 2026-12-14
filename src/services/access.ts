import type { Session } from './auth';
export interface MenuEntry {
  menuRoute: string;
  metaData?: string;
  disabled?: boolean;
  children?: MenuEntry[] | null;
}

const legacyPaths: Record<string, string> = {
  '/templatePage/demo': '/template/components',
};

function routePath(item: MenuEntry, parent: string) {
  let path = item.menuRoute || '';
  if (item.metaData) {
    try {
      const configuredPath: unknown = JSON.parse(item.metaData)?.path;
      if (typeof configuredPath === 'string' && configuredPath) path = configuredPath;
    } catch {
      // Older records may only carry a valid menuRoute.
    }
  }
  if (!path) return parent;
  return (path.startsWith('/') ? path : parent + '/' + path).replace(/\/$/, '');
}

export function canVisit(session: Session | null, requestedPath: string): boolean {
  if (!session) return false;
  const path = requestedPath.replace(/\/$/, '') || '/';
  if (
    session.isRoot === true ||
    path === '/' ||
    path === '/403' ||
    path === '/lock' ||
    path === '/redirect'
  )
    return true;
  const target = path === '/system/dictionary-item' ? '/system/dictionary' : path;
  const visit = (items: MenuEntry[] | null | undefined, parent = ''): boolean =>
    Array.isArray(items) &&
    items.some((item) => {
      if (!item || item.disabled) return false;
      const route = routePath(item, parent);
      return (legacyPaths[route] || route) === target || visit(item.children, route);
    });
  return visit(session.menus);
}
export function hasPermission(session: Session | null, permission: string): boolean {
  return Boolean(
    session &&
      (session.isRoot === true ||
        (Array.isArray(session.permissions) && session.permissions.includes(permission))),
  );
}
