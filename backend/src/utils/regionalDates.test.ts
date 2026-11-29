/// <reference types="node" />
import assert from 'node:assert/strict';
import { bogotaDayBounds, toBogotaDateStr } from './dateUtils';

for (const [timezone, midnight] of [
  ['Asia/Dubai', '2026-11-28T20:00:00.000Z'],
  ['America/Bogota', '2026-11-29T05:00:00.000Z'],
] as const) {
  const { startISO, endExclusiveISO } = bogotaDayBounds('2026-11-29', '2026-11-29', timezone);
  assert.equal(startISO, midnight);
  assert.equal(Date.parse(endExclusiveISO) - Date.parse(startISO), 86_400_000);
  assert.equal(toBogotaDateStr(Date.parse(midnight) - 1_800_000, timezone), '2026-11-28');
  assert.equal(toBogotaDateStr(Date.parse(midnight) + 1_800_000, timezone), '2026-11-29');
}
assert.deepEqual(
  bogotaDayBounds('2026-11-29', '2026-11-29'),
  bogotaDayBounds('2026-11-29', '2026-11-29', 'America/Bogota'),
);
