import { startTestServer } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestWindow } from '../server/lib/digest.js';

test('digest window covers the previous calendar day in IST', () => {
  const now = new Date('2026-12-24T03:30:00.000Z');

  const { ymd, start, end } = digestWindow(now);

  assert.equal(ymd, '2026-12-23');
  assert.equal(start.toISOString(), '2026-12-22T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-23T18:29:59.999Z');
});

test('daily summary includes only leads from the previous IST day', async () => {
  // 24 December 2026, 9:00 AM IST.
  const now = new Date('2026-12-24T03:30:00.000Z');
  const t = await startTestServer({ clock: () => now });

  try {
    const insertLead = t.db.prepare(`
      INSERT INTO leads (name, email, message, created_at)
      VALUES (?, ?, ?, ?)
    `);

    insertLead.run('Before', 'before@test.example', 'Hello', '2026-12-22T18:29:59.999Z');
    insertLead.run('Start', 'start@test.example', 'Hello', '2026-12-22T18:30:00.000Z');
    insertLead.run('Late night', 'late@test.example', 'Hello', '2026-12-23T18:29:59.999Z');
    insertLead.run('After', 'after@test.example', 'Hello', '2026-12-23T18:30:00.000Z');

    const res = await t.request('/api/internal/digest', { method: 'POST' });

    assert.equal(res.status, 200);
    assert.equal(res.body.date, '2026-12-23');
    assert.equal(res.body.count, 2);
    assert.deepEqual(res.body.leads.map((lead) => lead.name), ['Start', 'Late night']);
  } finally {
    await t.close();
  }
});