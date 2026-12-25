import { fileURLToPath } from 'node:url';
import type { PluginOption, UserConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

interface AppOptions {
  /** URL path of the app in production, for example `student`. */
  app: string;
  port: number;
  mode: string;
  plugins: PluginOption[];
}

/** The Vite configuration that the three apps share. */
export function appConfig({ app, port, mode, plugins }: AppOptions): UserConfig {
  return {
    plugins,
    base: mode === 'production' ? `/${app}/` : '/',
    publicDir: here('./public'),
    resolve: {
      alias: { '@shared': here('.') },
      // This folder has no node_modules. Take its packages from the app that is built.
      dedupe: ['react', 'react-dom', 'react-router-dom', 'lucide-react', 'clsx'],
    },
    server: {
      port,
      fs: { allow: [here('..')] },
      proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:8000', changeOrigin: true } },
    },
  };
}
