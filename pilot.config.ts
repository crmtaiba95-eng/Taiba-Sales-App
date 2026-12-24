import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {resolve} from 'node:path';
export default defineConfig({
 plugins:[react()],
 build:{outDir:'pilot-dist',emptyOutDir:true,rollupOptions:{input:resolve(import.meta.dirname,'pilot.html')}},
});
