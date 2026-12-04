export default {
  multipass: true,
  floatPrecision: 2,
  plugins: [
    {
      name: 'preset-default',
      params: {
        overrides: {
          // SVGO v4 preserves viewBox by default (removeViewBox is no longer in preset-default).
          removeUnknownsAndDefaults: {
            keepRoleAttr: true,
            keepAriaAttrs: true,
          },
          removeDesc: {
            removeAny: true,
          },
          convertColors: {
            currentColor: true,
          },
        },
      },
    },
    // removeTitle is excluded from preset-default in SVGO v4; enable explicitly to strip native tooltips.
    'removeTitle',
    'removeDimensions',
    {
      name: 'removeAttrs',
      params: {
        elemSeparator: ';',
        attrs: ['id', 'style', 'data-name', 'xmlns:xlink'],
      },
    },
  ],
};
