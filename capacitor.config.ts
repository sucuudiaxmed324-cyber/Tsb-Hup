import type { CapacitorConfig } from '@capacitor/cli';

function normalizeLiveServerUrl(raw?: string): string | undefined {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

const liveServerUrl = normalizeLiveServerUrl(process.env.CAPACITOR_LIVE_URL);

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
