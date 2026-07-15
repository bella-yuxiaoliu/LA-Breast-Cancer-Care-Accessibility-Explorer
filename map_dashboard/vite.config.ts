import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig(({ command }) => ({
  plugins: [vue()],
  assetsInclude: ['**/*.md'],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  base: command === 'build'
    ? '/LA-Breast-Cancer-Care-Accessibility-Explorer/'   // 仓库名
    : '/',
  build: {
    outDir: '../docs',     // ⭐ 直接输到仓库根目录的 docs
    emptyOutDir: true,     // 每次 build 先清空 docs
  },
}));
