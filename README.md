# jk-k3s

Vben 5.8.0 · Ant Design Vue · UnoCSS。业务来源于用户提供的 vben-develop-frame，具体迁移映射见 MIGRATION.md。统一使用 Node.js 24 LTS（24.16.0 起，24.x）与 pnpm 12.16.1，.nvmrc 和 .node-version 固定 Node.js 24.16.0。执行 `npm install -g corepack@0.36.0` 和 `corepack enable pnpm` 准备包管理器。Corepack 按 package.json 的 packageManager 使用固定的 pnpm 版本，安装时会检查版本。

```sh
pnpm install
pnpm dev
pnpm check
pnpm build
```

## 环境配置

`.env.development` 和 `.env.production` 分别提供开发和生产默认值。开发环境默认演示登录，填写任意非空用户名与密码，业务数据保存在浏览器本地，密码不保存。生产构建始终使用真实接口。

联调时可新建 `.env.development.local`，填入实际后端地址，再重启开发服务器。

```ini
VITE_DEMO_MODE=false
VITE_API_BASE_URL=http://127.0.0.1:8081
```

跨域直连时，后端需允许前端域名。使用同源开发代理时，将 `VITE_API_BASE_URL` 设为空，并通过 `DEV_API_UPSTREAM` 填写后端源地址，例如 `http://127.0.0.1:8081`。代理保留路径和查询参数，匹配 `VITE_API_PREFIX`（默认 `/api`）和以 `/` 开头的上传路径。业务接口没有公共前缀时，开发联调请填写完整的 `VITE_API_BASE_URL` 直连后端。

DEV\_ 变量只供开发服务器使用。生产构建中，`VITE_API_BASE_URL` 留空时发起同源请求，填写后端源地址时直接调用。跨域时需由后端允许前端域名。登录接口返回 accessToken。Token 保存在当前标签页的会话存储中，刷新会通过后端重新获取用户、权限与菜单。退出登录或恢复会话时收到 401 会清除 Token。可通过 AuthAdapter 替换实际认证方式。

普通账号需要菜单授权才能进入系统管理页面，菜单缺失时仅开放基础页面。系统管理操作沿用原权限码，例如 `system:user:view`、`system:user:add`、`system:user:edit` 和 `system:user:delete`，启停使用编辑权限。列表模板默认仅管理员可写，业务可在 `src/modules/system/schema.ts` 配置项目的权限前缀。服务端仍须校验每个操作的权限。

业务公共前缀由 `VITE_API_PREFIX` 控制，默认 `/api`；没有前缀时显式设置 `VITE_API_PREFIX=`，也可设为 `/v1`。业务请求使用 `apiRequest`，地址为基础地址 + 公共前缀 + 接口路径；上传及通用 `request` 不附加业务前缀。`VITE_UPLOAD_URL` 可更改默认上传路径 `/files/upload`。`VITE_FRAME_HOSTS` 配置允许嵌入的 HTTPS 主机，多个主机用逗号分隔，留空时不允许嵌入外链。接口路径差异仍需在 src/api 或业务 schema 中按后端契约调整。

## 项目说明

src/modules/system 定义共用业务字段与仓库，src/ui.ts 和 src/admin-components.ts 适配 Ant Design Vue。src/api 保留原模板 API 函数与 DTO。

业务样式在 uno.config.ts 配置。Vben 内部组件仍需官方 Tailwind 编译，限定扫描 packages，不对上游组件机械替换。两者不需要创建时选择。

默认请求接受原版 Vben 的数字成功码 0 和数字 200；message 优先，兼容 msg。直接 request 保留完整响应，迁移的 API 函数返回 data。请求失败只抛错，catch 消化不弹提示、不主动打印；逃逸到全局才使用 Message 并调用 console.error，包含分类和可用堆栈。silent 只打印，取消不打印不提示，同一错误实例只主动打印一次。错误只在控制台输出，不写入本地存储、不上传；如需集中上报，可在 services/error.ts 配置 report 回调。

路由使用 History 模式。packages/internal 是固定 Vben 上游源码，升级需审查和验证。不要直接批量格式化这些目录。

## 生产部署

在 Jenkins 自由风格任务中运行 `bash deploy/jenkins.sh`，构建镜像、推送 Harbor 并发布到 K3s。见 [Jenkins 自动部署](docs/jenkins-deploy.md)。

将 `dist` 放到站点根目录。使用同源接口时，以下 Nginx 示例保留默认的 `/api` 和 `/files/upload` 路径，只有页面路由回退到 `index.html`。按实际站点修改监听端口、静态目录、后端地址及接口前缀。

```nginx
server {
    listen 80;
    root /srv/admin/dist;

    location = /api {
        proxy_pass http://127.0.0.1:8081;
    }
    location ^~ /api/ {
        proxy_pass http://127.0.0.1:8081;
    }
    location = /files/upload {
        proxy_pass http://127.0.0.1:8081;
    }
    location ^~ /assets/ {
        try_files $uri =404;
    }
    location = /index.html {
        try_files $uri =404;
    }
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

部署后直接访问并刷新 `/login` 和 `/system/user`，再检查缺失的 `/assets/` 文件返回 404，API 请求由后端处理。
