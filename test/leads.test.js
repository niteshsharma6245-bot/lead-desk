import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});

test('today count includes leads already stored in the database', async () => {
  // 24 December 2026, 9:00 AM IST.
  const now = new Date('2026-12-24T03:30:00.000Z');
  const t = await startTestServer({ clock: () => now });

  try {
    t.db.prepare(`
      INSERT INTO leads (name, email, message, created_at)
      VALUES (?, ?, ?, ?)
    `).run('Existing lead', 'existing@test.example', 'Hello', '2026-12-24T03:00:00.000Z');

    const res = await t.request('/api/stats');

    assert.equal(res.status, 200);
    assert.equal(res.body.leadsToday, 1);
  } finally {
    await t.close();
  }
});

test('listing leads does not make a separate query for each lead', async () => {
  const queries = [];
  const t = await startTestServer({ onQuery: (sql) => queries.push(sql) });

  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

    const insert = t.db.prepare(
      'INSERT INTO leads (name, email, message, owner_id) VALUES (?, ?, ?, ?)',
    );

    for (let i = 0; i < 10; i++) {
      insert.run(`Lead ${i}`, `lead${i}@test.example`, 'Hello', 1);
    }

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 10);
    assert.equal(res.body[0].owner_name, 'User 1');
    assert.equal(res.body[0].notes_count, 0);

    // Allow one user lookup and a small fixed number of lead queries.
    assert.ok(queries.length <= 4, `Expected at most 4 queries, got ${queries.length}`);
  } finally {
    await t.close();
  }
});

test('manager can list only leads from their own team', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'manager', team: 'sales' });

    const insert = t.db.prepare(
      'INSERT INTO leads (name, email, message, team) VALUES (?, ?, ?, ?)',
    );

    insert.run('Sales lead', 'sales@test.example', 'Hello', 'sales');
    insert.run('Accounts lead', 'accounts@test.example', 'Hello', 'accounts');

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].name, 'Sales lead');
  } finally {
    await t.close();
  }
});

test('manager cannot view or add notes to another team’s lead', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'manager', team: 'sales' });

    const result = t.db.prepare(
      'INSERT INTO leads (name, email, message, team) VALUES (?, ?, ?, ?)',
    ).run('Accounts lead', 'accounts@test.example', 'Hello', 'accounts');

    const id = Number(result.lastInsertRowid);

    const view = await t.request(`/api/leads/${id}`, { userId: 1 });
    assert.equal(view.status, 404);

    const addNote = await t.request(`/api/leads/${id}/notes`, {
      method: 'POST',
      userId: 1,
      body: { text: 'Should not be added' },
    });
    assert.equal(addNote.status, 404);

    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 0);
  } finally {
    await t.close();
  }
});