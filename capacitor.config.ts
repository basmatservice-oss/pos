import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.smartpos.studio',
  appName: 'DAVINCI POS',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
};

export default config;
