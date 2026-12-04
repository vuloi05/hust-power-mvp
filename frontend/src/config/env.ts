export interface AppConfig {
  readonly baseUrl: string;
  readonly apiBasePath: string;
  readonly apiV1BasePath: string;
}

export function loadAppConfig(): AppConfig {
  const baseUrl = import.meta.env.BASE_URL ?? '/';
  if (typeof baseUrl !== 'string' || baseUrl.length === 0) {
    throw new Error('Invalid BASE_URL runtime configuration.');
  }

  // Keep relative same-origin API roots so Vite proxy and Nginx reverse-proxy work without VITE_* secrets.
  return {
    baseUrl,
    apiBasePath: '/api',
    apiV1BasePath: '/api/v1',
  };
}
