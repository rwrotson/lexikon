/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard', 'stylelint-config-css-modules'],
  plugins: ['stylelint-declaration-strict-value'],
  ignoreFiles: ['dist/**', 'coverage/**', 'docs/**'],
  rules: {
    // CSS module class names are used from TypeScript as `styles.camelCase`.
    'selector-class-pattern': [
      '^[a-z][a-zA-Z0-9]*$',
      { message: 'Use camelCase class names in CSS modules' },
    ],
    // Colors, spacing, radii, and type come from design tokens in src/app/styles/tokens.css.
    'scale-unlimited/declaration-strict-value': [
      [
        '/color$/',
        'fill',
        'stroke',
        'background',
        'box-shadow',
        'z-index',
        'font-size',
        'font-family',
        'border-radius',
        '/^(margin|padding|gap)/',
      ],
      {
        ignoreValues: ['inherit', 'transparent', 'currentcolor', 'none', '0', 'auto', 'unset'],
        ignoreFunctions: false,
        disableFix: true,
      },
    ],
  },
  overrides: [
    {
      // Token definitions and global resets set raw values.
      files: ['src/app/styles/**/*.css'],
      rules: {
        'scale-unlimited/declaration-strict-value': null,
        'custom-property-empty-line-before': null,
      },
    },
  ],
};
