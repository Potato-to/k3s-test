import { defineComponent, h } from 'vue';
import message from 'ant-design-vue/es/message';
import Switch from 'ant-design-vue/es/switch';
export { default as UiButton } from 'ant-design-vue/es/button';
export function showMessage(text: string) {
  void message.error(text);
}

export { default as UiInput } from './LoginInput.vue';
export { default as UiPassword } from './LoginPassword.vue';

export const UiSwitch = defineComponent({
  props: { modelValue: Boolean, disabled: Boolean },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () =>
      h(Switch, {
        checked: props.modelValue,
        disabled: props.disabled,
        'onUpdate:checked': (v: string | number | boolean) => emit('update:modelValue', Boolean(v)),
      });
  },
});
