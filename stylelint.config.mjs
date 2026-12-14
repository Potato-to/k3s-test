export default {
  extends: ['stylelint-config-standard-scss', 'stylelint-config-recommended-vue/scss'],
  ignoreFiles: ['node_modules/**', 'dist/**', 'unpackage/**', 'packages/**', 'internal/**'],
  rules: {
    'unit-no-unknown': [true, { ignoreUnits: [] }],
    'selector-type-no-unknown': null,
    'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['deep', 'global'] }],
    'nesting-selector-no-missing-scoping-root': [
      true,
      { ignoreAtRules: ['utility', 'custom-variant', 'variant'] },
    ],
    'no-invalid-position-declaration': [true, { ignoreAtRules: ['utility', 'variant'] }],
    'scss/at-rule-no-unknown': [
      true,
      {
        ignoreAtRules: [
          'tailwind',
          'apply',
          'screen',
          'layer',
          'config',
          'source',
          'theme',
          'plugin',
          'custom-variant',
          'utility',
          'variant',
        ],
      },
    ],
    'at-rule-no-unknown': null,
    'import-notation': null,
    'no-empty-source': null,
    'selector-class-pattern': null,
    'custom-property-pattern': null,
    'scss/operator-no-unspaced': null,
  },
  overrides: [
    {
      files: ['src/company-ui/shadcn.css'],
      rules: {
        // Tailwind --value alternatives intentionally repeat these declarations.
        'declaration-block-no-duplicate-custom-properties': [
          true,
          {
            ignoreProperties: [
              /^--company-ui-(?:scroll-fade(?:-[tbse])?-size|shimmer-(?:color|spread))$/,
            ],
          },
        ],
      },
    },
  ],
};
