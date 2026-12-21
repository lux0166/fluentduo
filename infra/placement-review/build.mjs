import { buildSync } from 'esbuild';
if (!process.argv[2]) throw Error('Specify the output .cjs file outside the working tree');
buildSync({
  entryPoints: ['scripts/placement-review/worker.ts'],
  define: { 'import.meta.url': '__filename' },
  platform: 'node',
  target: 'node24',
  bundle: true,
  minify: true,
  outfile: process.argv[2],
  external: [
    '@nestjs/microservices',
    '@nestjs/websockets',
    'class-transformer',
    'class-validator',
    '@fastify/static',
    'pg-native',
    '@grpc/*',
  ],
});
