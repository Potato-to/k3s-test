# 项目画像

- 应用：jk-k3s，源码在 `src/`。
- 框架与平台：Vue 3 / Vben 5，Web 后台。
- UI：Ant Design Vue。业务样式：UnoCSS。
- 请求和异常处理：`src/services/request.ts`、`src/services/error.ts`。迁移细节见 [MIGRATION.md](../MIGRATION.md)。
- 内部库：根目录已配置 `@company` Registry，模板声明 `@company/core`、`@company/utils`、`@company/platform-web`、`@company/ui-web`。计划和开发时查询实际安装包中的公开能力目录。
- 自动事实：用 `reuse-first` Skill 生成 `docs/generated/project-facts.json`。安装或修改依赖后可重新扫描。
- 目录检查：使用 Skill 的 `check`。目录覆盖排除随模板维护的 `@vben/*`、`@vben-core/*` 上游包，其公开引用仍校验；业务自建包继续纳入覆盖。
- 验证：本模板提供 `pnpm check`。业务构建及平台运行需在当前项目验证。

安装依赖后，在项目根目录使用 `reuse-first` Skill 刷新扫描事实并检索能力。
