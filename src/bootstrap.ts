import { createApp, watch } from 'vue';
import { createPinia } from 'pinia';
import { setupI18n } from '@vben/locales';
import { useAccessStore } from '@vben/stores';
import '@vben/styles';
import 'virtual:uno.css';
import App from './App.vue';
import { router } from './router';
import { installBrowserErrors } from './shared/browser-errors';
import { handleError } from './services/error';
import './styles.css';
import { resources } from './modules/system/schema';
import { session } from './services/auth';
import { setupAuthentication } from './services/api-auth';
import { canVisit } from './services/access';

export async function bootstrap() {
  const app = createApp(App);
  const dispose = installBrowserErrors(app, handleError);
  if (import.meta.hot) import.meta.hot.dispose(dispose);
  app.use(createPinia());
  await setupI18n(app);
  const status = document.querySelector<HTMLParagraphElement>('#startup-status')!;
  const retry = document.querySelector<HTMLButtonElement>('#startup-retry')!;
  while (true) {
    retry.disabled = true;
    status.textContent = '正在恢复会话…';
    try {
      await setupAuthentication();
      break;
    } catch (error) {
      const failure = handleError(error, { silent: true });
      status.textContent = `会话恢复失败。${failure.message}`;
      retry.hidden = false;
      retry.disabled = false;
      await new Promise<void>((resolve) => {
        retry.addEventListener('click', () => resolve(), { once: true });
      });
    }
  }
  const menus = [
    { name: '基础演示', path: '/', icon: 'lucide:house' },
    ...resources.map((r) => ({ name: r.title, path: '/system/' + r.key, icon: 'lucide:table' })),
    { name: '组件演示', path: '/template/components', icon: 'lucide:component' },
    { name: '关于项目', path: '/about', icon: 'lucide:info' },
  ];
  watch(
    session,
    (current) => {
      useAccessStore().setAccessMenus(menus.filter((menu) => canVisit(current, menu.path)));
    },
    { immediate: true },
  );
  app.use(router);
  app.mount('#app');
}
