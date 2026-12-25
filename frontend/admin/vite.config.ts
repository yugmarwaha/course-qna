import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { appConfig } from '../shared/vite.base';

export default defineConfig(({ mode }) => appConfig({ app: 'admin', port: 5175, mode, plugins: [react()] }));
