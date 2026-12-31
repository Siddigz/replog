import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // A folder that starts with a dot holds other copies of the project.
  test: { exclude: [...configDefaults.exclude, '.*/**'] },
});
