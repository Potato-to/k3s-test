<script setup lang="ts">
import InputPassword from 'ant-design-vue/es/input/Password';
defineOptions({ inheritAttrs: false });
const value = defineModel<string>({ default: '' });
</script>
<template><InputPassword v-bind="$attrs" v-model:value="value" /></template>
