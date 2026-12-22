import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { analyseStudy } from './analysis';
const mode = process.argv.includes('--rehearsal') ? 'rehearsal' : 'participants';
const dir = join('.data', 'study', mode);
const file = join(dir, 'progress.json');
if (!existsSync(file)) throw Error('Chưa có dữ liệu');
const { rows, summary } = analyseStudy(JSON.parse(readFileSync(file, 'utf8')), mode);
writeFileSync(
  join(dir, 'participants.csv'),
  [Object.keys(rows[0] ?? {}).join(','), ...rows.map((row) => Object.values(row).join(','))].join(
    '\n',
  ) + '\n',
);
writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(summary);
