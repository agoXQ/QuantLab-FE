// One-off acceptance for the 2026-12-25 incident. Never log input or account IDs.
import { readFileSync } from 'node:fs';
const lines = readFileSync(0, 'utf8').trim().split('\n');
const [before, after] = lines.map(line => JSON.parse(line));
const row = before[0];
if (lines.length !== 2 || before.length !== 1 || row.state !== 'stopped' ||
    row.snapshots !== 1 || row.orders !== 5 || row.fills !== 2 ||
    row.days?.join() !== '2026-12-22,2026-12-23,2026-12-24' ||
    !/^[a-f0-9]{64}$/.test(row.digest) ||
    !after.some(item => item.digest === row.digest && item.state === row.state &&
      item.snapshots === row.snapshots && item.orders === row.orders &&
      item.fills === row.fills && item.days?.join() === row.days.join())) {
  console.error('forward history mismatch');
  process.exitCode = 1;
} else {
  console.log('Stopped history verified. Additional records:', after.length - 1);
}
