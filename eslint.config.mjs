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
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
    },
  },
  {
    files: ['apps/api/src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/modules/**', '../modules/**', '../../modules/**', '../../../modules/**'],
              message: 'Shared code must not import module internals.',
            },
          ],
        },
      ],
    },
  },
);
