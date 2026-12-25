import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { appConfig } from '../shared/vite.base';

export default defineConfig(({ mode }) => appConfig({ app: 'staff', port: 5174, mode, plugins: [react()] }));
