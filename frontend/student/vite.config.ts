import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { appConfig } from '../shared/vite.base';

export default defineConfig(({ mode }) => appConfig({ app: 'student', port: 5173, mode, plugins: [react()] }));
