<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { UiButton, UiInput, UiPassword, UiSwitch } from '../ui';
import { UiDataTable, UiModal, UiSelect } from '../admin-components';
import { resourceFor, type Field, type Option } from '../modules/system/schema';
import {
  repository,
  demoMode,
  runResourceWrite,
  waitForResourceWrites,
  type Row,
} from '../modules/system/repository';
import { handleError } from '../services/error';
import { session } from '../services/auth';
import { hasPermission } from '../services/access';
const route = useRoute();
const router = useRouter();
const resource = computed(() => resourceFor(String(route.meta.resource)));
const rows = ref<Row[]>([]);
const total = ref(0);
const page = ref(1);
const size = 10;
const loading = ref(false);
const busy = ref(false);
const correctionFailed = ref(false);
const retryFailed = ref(false);
const search = ref('');
const open = ref(false);
const deleting = ref<Row>();
const isNew = ref(false);
const readonly = ref(false);
const saving = ref(false);
const validation = ref('');
const model = reactive<Row>({});
const lookups = ref<Record<string, Option[]>>({});
function can(action: 'add' | 'edit' | 'view' | 'delete') {
  const prefix = resource.value.permissionPrefix;
  return prefix
    ? hasPermission(session.value, `${prefix}:${action}`)
    : session.value !== null && (action === 'view' || session.value.isRoot === true);
}
const columns = computed(() => [
  { key: resource.value.id, title: 'ID' },
  ...resource.value.fields
    .filter((f) => f.type !== 'password' && f.type !== 'select')
    .map((f) => ({ key: f.key, title: f.label })),
]);
function display(row: Row, key: string) {
  const value = row[key];
  return typeof value === 'boolean' ? (value ? '是' : '否') : String(value ?? '—');
}
let viewRevision = 0;
let appliedSearch = '';
// Each view owns one operation, including any reload that follows a write.
async function runOperation(operation: (view: number) => Promise<void>) {
  if (busy.value) return;
  const view = viewRevision;
  busy.value = true;
  try {
    await operation(view);
  } catch (error) {
    if (view === viewRevision) handleError(error);
  } finally {
    if (view === viewRevision) busy.value = false;
  }
}

function load(nextPage = page.value, query = appliedSearch) {
  return runOperation((view) => loadPage(view, nextPage, query));
}

async function loadPage(view: number, nextPage = page.value, query = appliedSearch) {
  loading.value = true;
  let requestedPage = nextPage;
  let correctedTotal: number | undefined;
  try {
    const current = resource.value;
    const primary = current.fields[0]!.key;
    const filters = {
      [primary]: query,
      ...(route.query.typeCode ? { typeCode: String(route.query.typeCode) } : {}),
    };
    await waitForResourceWrites(current.key);
    while (view === viewRevision) {
      const result = await repository.list(current, requestedPage, size, filters);
      if (view !== viewRevision) return;
      const count = result.total;
      const lastPage = Math.max(1, Math.ceil(count / size));
      if (requestedPage > lastPage) {
        requestedPage = lastPage;
        correctedTotal = count;
        continue;
      }
      page.value = requestedPage;
      appliedSearch = query;
      rows.value = result.records;
      total.value = count;
      correctionFailed.value = false;
      retryFailed.value = false;
      return;
    }
  } catch (error) {
    if (view !== viewRevision) return;
    if (correctedTotal !== undefined) {
      page.value = requestedPage;
      appliedSearch = query;
      rows.value = [];
      total.value = correctedTotal;
      correctionFailed.value = true;
      retryFailed.value = false;
      handleError(error, { silent: true });
      return;
    }
    if (!correctionFailed.value || nextPage !== page.value || query !== appliedSearch) throw error;
    // A failed retry is no longer silent: both the banner and the normal error path report it.
    retryFailed.value = true;
    handleError(error);
  } finally {
    if (view === viewRevision) loading.value = false;
  }
}
watch(
  [() => route.meta.resource, () => route.query.typeCode],
  () => {
    viewRevision++;
    page.value = 1;
    search.value = '';
    appliedSearch = '';
    rows.value = [];
    total.value = 0;
    correctionFailed.value = false;
    retryFailed.value = false;
    open.value = false;
    deleting.value = undefined;
    saving.value = false;
    busy.value = false;
    void load();
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  viewRevision++;
});
function edit(row?: Row, readOnly = false) {
  return runOperation((view) => openEditor(view, row, readOnly));
}
async function openEditor(view: number, row: Row | undefined, readOnly: boolean) {
  const action = readOnly ? 'view' : row ? 'edit' : 'add';
  if (!can(action)) return;
  const current = resource.value;
  if (row) row = await repository.detail(current, row);
  if (view !== viewRevision) return;

  const nextModel: Row = {};
  const nextLookups: Record<string, Option[]> = {};
  for (const field of current.fields)
    nextModel[field.key] = field.multiple
      ? []
      : field.type === 'boolean'
        ? false
        : field.type === 'number'
          ? 0
          : '';
  Object.assign(nextModel, row || {});
  delete nextModel.password;
  if (route.query.typeCode) nextModel.typeCode = String(route.query.typeCode);
  for (const field of current.fields) {
    if (!field.lookup) continue;
    const target = resourceFor(field.lookup);
    const related = row?.[field.lookup + 'List'];
    const embedded: Row[] = Array.isArray(related) ? related : [];
    const records = readOnly && !demoMode ? embedded : await repository.options(target);
    if (view !== viewRevision) return;
    const label = target.fields.find((f) => f.key.endsWith('Name'))?.key || target.fields[0]!.key;
    const options = records
      .filter(
        (item) =>
          readOnly || !row || target.key !== current.key || item[target.id] !== row[current.id],
      )
      .map((item) => ({ label: String(item[label]), value: item[target.id] as number | string }));
    if (field.key === 'parentId') {
      options.unshift({ label: '顶级', value: 0 });
      const { parentId, parentName } = nextModel;
      if (
        readOnly &&
        typeof parentName === 'string' &&
        (typeof parentId === 'number' || typeof parentId === 'string')
      ) {
        options.push({ label: parentName, value: parentId });
      }
    }
    if (row && field.multiple && !Array.isArray(row[field.key])) {
      nextModel[field.key] = embedded.map((item) => item[target.id]);
    }
    nextLookups[field.key] = options;
  }
  if (!can(action)) return;
  isNew.value = !row;
  readonly.value = readOnly;
  validation.value = '';
  for (const key of Object.keys(model)) delete model[key];
  Object.assign(model, nextModel);
  lookups.value = nextLookups;
  open.value = true;
}
function selectValue(key: string) {
  return model[key] as string | number | (string | number)[];
}
function update(field: Field, value: unknown) {
  model[field.key] = field.type === 'number' ? Number(value) : value;
}
async function save() {
  if (busy.value || !open.value || readonly.value || !can(isNew.value ? 'add' : 'edit')) return;
  for (const field of resource.value.fields) {
    const value = model[field.key];
    if (
      field.required &&
      (value === undefined || value === '' || (Array.isArray(value) && !value.length))
    ) {
      validation.value = '请填写' + field.label;
      return;
    }
    if (field.type === 'number' && !Number.isFinite(value)) {
      validation.value = field.label + '必须是数字';
      return;
    }
    if (field.minLength && value && String(value).length < field.minLength) {
      validation.value = field.label + '至少' + field.minLength + '位';
      return;
    }
  }
  if (resource.value.key === 'user' && isNew.value && !model.password) {
    validation.value = '请输入密码';
    return;
  }
  if (model.metaData) {
    try {
      JSON.parse(String(model.metaData));
    } catch {
      validation.value = '元数据必须为有效 JSON';
      return;
    }
  }
  const current = resource.value;
  const creating = isNew.value;
  const values = { ...model };
  if (!values.password) delete values.password;
  await writeAndReload(
    () => repository.save(current, values, creating),
    () => {
      open.value = false;
      return page.value;
    },
  );
}
function remove() {
  const row = deleting.value;
  if (!row || busy.value || !can('delete')) return;
  const current = resource.value;
  return writeAndReload(
    () => repository.remove(current, row),
    () => {
      deleting.value = undefined;
      const remaining = rows.value.filter((item) => item[current.id] !== row[current.id]);
      total.value = Math.max(0, total.value - (rows.value.length - remaining.length));
      rows.value = remaining;
      const lastPage = Math.max(1, Math.ceil(total.value / size));
      if (page.value > lastPage) {
        page.value = lastPage;
        correctionFailed.value = true;
      }
      return page.value;
    },
  );
}
function toggle(row: Row) {
  if (!can('edit')) return;
  const current = resource.value;
  return writeAndReload(() => repository.toggle(current, row));
}
function writeAndReload(write: () => Promise<void>, afterWrite = () => page.value) {
  return runOperation(async (view) => {
    saving.value = true;
    try {
      try {
        await runResourceWrite(resource.value.key, write);
      } catch (error) {
        handleError(error);
        return;
      }
      if (view === viewRevision) await loadPage(view, afterWrite());
    } finally {
      if (view === viewRevision) saving.value = false;
    }
  });
}
function dictionaryItems(row: Row) {
  return router.push({
    path: '/system/dictionary-item',
    query: { typeCode: String(row.typeCode) },
  });
}
</script>
<template>
  <main class="page-card">
    <h1 class="mb-2 text-2xl font-bold">{{ resource.title }}</h1>
    <p class="mb-4 text-sm text-slate-500">
      {{ demoMode ? '本地演示数据；设置 VITE_DEMO_MODE=false 接入原模板接口。' : '后端接口模式' }}
    </p>
    <div class="mb-4 flex flex-wrap items-center gap-3">
      <UiInput
        v-model="search"
        :disabled="busy"
        :placeholder="'搜索' + resource.fields[0]?.label"
        @keyup.enter="load(1, search)"
      /><UiButton :disabled="busy" @click="load(1, search)">查询</UiButton
      ><UiButton v-if="can('add')" :disabled="busy" @click="edit()">新增</UiButton>
    </div>
    <p v-if="loading" role="status">加载中…</p>
    <div v-if="correctionFailed && !loading" class="mb-4 flex items-center gap-3">
      <p role="alert">
        {{ retryFailed ? '重试仍然失败，请稍后再试。' : '有效页加载失败，请重试。' }}
      </p>
      <UiButton :disabled="busy" @click="load()">重试</UiButton>
    </div>
    <UiDataTable
      v-if="!correctionFailed"
      :rows="rows"
      :columns="columns"
      :row-key="resource.id"
      :display="display"
    >
      <template #actions="{ row }"
        ><div class="flex flex-wrap gap-2">
          <UiButton v-if="can('edit')" :disabled="busy" @click="edit(row)">编辑</UiButton
          ><UiButton v-if="can('view')" :disabled="busy" @click="edit(row, true)">详情</UiButton
          ><UiButton
            v-if="can('edit') && resource.fields.some((f) => f.key === 'disabled')"
            :disabled="busy"
            @click="toggle(row)"
            >{{ row.disabled ? '启用' : '禁用' }}</UiButton
          ><UiButton v-if="resource.key === 'dictionary'" @click="dictionaryItems(row)"
            >字典项</UiButton
          ><UiButton v-if="can('delete')" :disabled="busy" @click="deleting = row">删除</UiButton>
        </div></template
      >
    </UiDataTable>
    <div class="mt-4 flex items-center gap-3">
      <UiButton :disabled="page <= 1 || busy" @click="load(page - 1)">上一页</UiButton
      ><span>第 {{ page }} 页 · 共 {{ total }} 条</span
      ><UiButton :disabled="page * size >= total || busy" @click="load(page + 1)">下一页</UiButton>
    </div>
    <UiModal
      v-model:open="open"
      :title="(readonly ? '详情' : isNew ? '新增' : '编辑') + resource.title"
    >
      <form class="flex flex-col gap-4" @submit.prevent="save">
        <label
          v-for="field in resource.fields.filter((f) => !readonly || f.type !== 'password')"
          :key="field.key"
          class="flex flex-col gap-2"
          ><span>{{ field.label }}{{ field.required ? ' *' : '' }}</span>
          <UiSwitch
            v-if="field.type === 'boolean'"
            :model-value="Boolean(model[field.key])"
            :disabled="readonly || saving"
            @update:model-value="update(field, $event)"
          />
          <UiSelect
            v-else-if="field.type === 'select'"
            :model-value="selectValue(field.key)"
            :options="field.options || lookups[field.key] || []"
            :multiple="field.multiple"
            :disabled="readonly || saving"
            @update:model-value="update(field, $event)"
          />
          <UiPassword
            v-else-if="field.type === 'password'"
            :model-value="String(model[field.key] || '')"
            :disabled="readonly || saving"
            autocomplete="new-password"
            @update:model-value="update(field, $event)"
          />
          <UiInput
            v-else
            :model-value="String(model[field.key] ?? '')"
            :disabled="readonly || saving"
            @update:model-value="update(field, $event)"
          />
        </label>
        <p v-if="validation" role="alert" class="text-red-600">{{ validation }}</p>
        <div class="flex gap-3">
          <UiButton v-if="!readonly" :disabled="saving" @click="save">{{
            saving ? '保存中…' : '保存'
          }}</UiButton
          ><UiButton :disabled="saving" @click="open = false">关闭</UiButton>
        </div>
      </form>
    </UiModal>
    <UiModal :open="Boolean(deleting)" title="确认删除" @update:open="deleting = undefined"
      ><p class="mb-4">确定删除当前记录？</p>
      <div class="flex gap-3">
        <UiButton :disabled="saving" @click="remove">确认删除</UiButton
        ><UiButton :disabled="saving" @click="deleting = undefined">取消</UiButton>
      </div></UiModal
    >
  </main>
</template>
