import type { CapacitorConfig } from '@capacitor/cli';

const liveServerUrl = process.env.CAPACITOR_LIVE_URL?.trim();

const config: CapacitorConfig = {
  appId: 'app.tsp.mobile',
  appName: 'TSP',
  webDir: 'dist',
  server: {
    ...(liveServerUrl ? { url: liveServerUrl } : {}),
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
