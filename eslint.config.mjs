import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/.taste-skill/**',
      '**/dist/**',
      '**/generated/**',
      '.data/**',
      'node_modules/**',
      'apps/web/public/assets/moments/**',
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    },
  },
);
