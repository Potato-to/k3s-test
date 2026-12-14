import { initPreferences } from '@vben/preferences';

async function initApplication() {
  await initPreferences({
    namespace: 'jk-k3s',
    overrides: {
      app: {
        name: 'jk-k3s',
        defaultHomePath: '/',
        enablePreferences: false,
        enableCheckUpdates: false,
      },
      copyright: { enable: false },
      logo: { enable: false },
      widget: { lockScreen: false, notification: false, globalSearch: false },
      shortcutKeys: { globalLockScreen: false, globalLogout: false },
    },
  });

  const { bootstrap } = await import('./bootstrap');
  await bootstrap();
}

void initApplication().catch(async (error: unknown) => {
  try {
    const { handleError } = await import('./services/error');
    handleError(error);
  } catch {
    console.error(error);
  }
});
