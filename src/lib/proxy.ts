/// <reference types="vite/client" />

// Resolve on use so existing workspaces with an empty saved setting also upgrade.
export const defaultProxy = (import.meta.env.VITE_MARKET_PROXY_URL || '').trim().replace(/\/+$/, '');

export function marketProxy(override = ''): string {
  return override.trim().replace(/\/+$/, '') || defaultProxy;
}
