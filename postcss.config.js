import postcssCascadeLayers from '@csstools/postcss-cascade-layers';

// Tailwind CSS 4 emits cascade layers. Older Huawei WebView builds may ignore
// every utility rule inside @layer, leaving the native app visually unstyled.
// Flatten layers only for the legacy Android artifact; modern builds stay intact.
export default {
  plugins: process.env.POS_ANDROID_LEGACY_BUILD === '1'
    ? [postcssCascadeLayers({
        onRevertLayerKeyword: 'warn',
        onConditionalRulesChangingLayerOrder: 'warn',
      })]
    : [],
};
