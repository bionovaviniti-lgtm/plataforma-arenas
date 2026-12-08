import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // os testes de integração compartilham o banco de teste: rodam um arquivo por vez
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
