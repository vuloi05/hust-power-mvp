export default {
  multipass: true,
  floatPrecision: 2,
  plugins: [
    {
      name: 'preset-default',
      params: {
        overrides: {
          cleanupIds: false,
          removeUselessDefs: false,
          collapseGroups: false,
          convertColors: false,
          removeUnknownsAndDefaults: {
            keepRoleAttr: true,
            keepAriaAttrs: true,
          },
          removeDesc: {
            removeAny: true,
          },
        },
      },
    },
    'removeTitle',
    {
      name: 'removeAttrs',
      params: {
        elemSeparator: ';',
        attrs: ['style', 'data-name', 'xmlns:xlink'],
      },
    },
  ],
};
