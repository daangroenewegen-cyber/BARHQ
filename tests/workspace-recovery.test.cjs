'use strict';

const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { createServer } = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { promisify } = require('node:util');
const { restoreWorkspace } = require('../scripts/sqlite-recovery.cjs');

const root = path.resolve(__dirname, '..');
const run = promisify(execFile);
const signIn = { email: 'recovery@example.test', password: 'example-password-1234' };
const registration = { ...signIn, name: 'Recovery account', plan: 'professional', country: 'NL', language: 'en' };

async function withBarHQ(dataDir, verify, { enableTestPlans = false } = {}) {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  listener.close();
  await once(listener, 'close');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: dataDir, ENABLE_TEST_PLANS: enableTestPlans ? '1' : '0' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const closed = once(child, 'close');
  let errors = '';
  child.stderr.setEncoding('utf8').on('data', data => { errors += data; });
  let timer;
  try {
    await Promise.race([
      once(child.stdout, 'data'),
      closed.then(() => { throw new Error(`BarHQ exited during startup. ${errors}`); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('BarHQ startup timed out.')), 5000); })
    ]);
    clearTimeout(timer);
    return await verify(async (route, method = 'GET', body, cookie = '') => {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`, {
        method, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body)
      });
      return { status: response.status, cookie: response.headers.get('set-cookie')?.split(';')[0], ...await response.json() };
    });
  } finally {
    clearTimeout(timer);
    child.kill();
    await closed;
  }
}

const exported = workspace => JSON.stringify({ exportedAt: '2026-12-01T10:00:00.000Z', workspace }, null, 2);

test('recover a Settings export through the CLI and resume issuing invoices after sign-in', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'barhq-export-'));
  const template = path.join(dir, 'template');
  const recovered = path.join(dir, 'recovered');
  const templateFile = path.join(template, 'barhq.sqlite');
  const resultFile = path.join(recovered, 'barhq.sqlite');
  const exportFile = path.join(dir, 'workspace.json');
  try {
    const account = await withBarHQ(template, call => call('register', 'POST', registration));
    assert.equal(account.status, 201);
    assert.equal(account.version, 0);
    const workspace = structuredClone(account.db);
    workspace.profile.name = 'Archived business';
    workspace.profile.email = 'business@example.test';
    workspace.profile.address = 'Example street 1';
    const client = { id: 'client', name: 'Example client', address: 'Example street 2', contact: '', email: '', vatId: '', notes: '', rate: 30 };
    workspace.clients.push(client);
    workspace.stock.push({
      id: 'gin', name: 'Gin', category: 'Spirits', closed: 2, open: 1, remaining: 350,
      quantity: 0, unitSize: 700, cost: 21, minimum: 500, unit: 'ml', supplier: '', location: '', expiry: '', notes: ''
    });
    workspace.events.push({
      id: 'booking', name: 'Example booking', date: '2026-12-10', guests: 80, drinks: 2, hours: 5,
      client: client.id, recipe: '', location: '', notes: '', stockReservations: [{ stockId: 'gin', unit: 'ml', quantity: 200 }]
    });
    workspace.invoices.push({
      id: 'issued', number: 'INV-0001', issue: '2026-12-01', due: '2026-12-15', service: '2026-12-01', currency: 'EUR',
      client: { ...client, name: 'Original client name' }, seller: { ...workspace.profile, name: 'Original business name' },
      lines: [{ description: 'Bartending', quantity: 8, rate: 30, tax: 21 }], status: 'Paid', reference: '', taxNote: '', notes: '',
      eventId: 'deleted_booking', eventInvoiceKind: 'standard'
    });
    workspace.sequence = 2;
    await fs.mkdir(recovered);
    const input = exported(workspace);
    await fs.writeFile(exportFile, input);
    const { stdout } = await run(process.execPath, ['scripts/sqlite-recovery.cjs', 'restore-workspace', exportFile, templateFile, resultFile], { cwd: root });
    assert.match(stdout, /Verified workspace copy written/);
    assert.equal((await fs.stat(resultFile)).mode & 0o777, 0o600);
    assert.equal(await fs.readFile(exportFile, 'utf8'), input);
    await assert.rejects(restoreWorkspace(exportFile, templateFile, resultFile), /already exists/);

    await withBarHQ(template, async call => {
      const original = await call('session', 'GET', undefined, account.cookie);
      assert.deepEqual(original.db, account.db);
      assert.equal(original.version, 0);
    });
    let updated;
    await withBarHQ(recovered, async call => {
      assert.equal((await call('session', 'GET', undefined, account.cookie)).account, null);
      const login = await call('login', 'POST', signIn);
      assert.equal(login.status, 200);
      assert.deepEqual(login.account, account.account);
      assert.deepEqual(login.db, workspace);
      assert.equal(login.version, 1);

      const edited = structuredClone(login.db);
      edited.invoices[0].client.name = 'Edited snapshot';
      const response = await call('workspace', 'PUT', { db: edited, version: login.version }, login.cookie);
      assert.equal(response.status, 400);
      assert.match(response.error, /Issued invoices cannot be removed or changed/);

      const next = structuredClone(login.db);
      next.invoices.unshift({ ...next.invoices[0], id: 'next', number: 'INV-0002', status: 'Unpaid', eventId: 'booking', client });
      next.sequence++;
      updated = await call('workspace', 'PUT', { db: next, version: login.version }, login.cookie);
      assert.equal(updated.status, 200, updated.error);
    });
    await withBarHQ(recovered, async call => {
      const session = await call('login', 'POST', signIn);
      assert.equal(session.status, 200);
      assert.deepEqual(session.db.invoices, updated.db.invoices);
      assert.equal(session.db.sequence, 3);
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('recover issued invoices above trial limits and keep the recovery account on its trial', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'barhq-large-export-'));
  const template = path.join(dir, 'template');
  const recovered = path.join(dir, 'recovered');
  const exportFile = path.join(dir, 'workspace.json');
  try {
    const workspace = await withBarHQ(path.join(dir, 'source'), async call => {
      const source = await call('register', 'POST', { ...registration, email: 'archive@example.test', name: 'Archived business' });
      assert.equal(source.status, 201);
      let saved = await call('test-plan', 'POST', { plan: 'agency' }, source.cookie);
      assert.equal(saved.account.status, 'test-active');
      const client = { name: 'Example client', address: 'Example street 2' };
      const seller = { ...saved.db.profile, address: 'Example street 1' };
      for (let count = 1; count <= 4; count++) {
        const db = saved.db;
        db.invoices.unshift({
          id: `example-${count}`, number: `INV-000${count}`, issue: '2026-12-01', due: '2026-12-15', service: '2026-12-01', currency: 'EUR',
          client, seller, lines: [{ description: 'Bartending', quantity: 1, rate: 30, tax: 21 }], status: 'Unpaid', reference: '', taxNote: '', notes: ''
        });
        db.sequence++;
        saved = await call('workspace', 'PUT', { db, version: saved.version }, source.cookie);
        assert.equal(saved.status, 200, saved.error);
      }
      return saved.db;
    }, { enableTestPlans: true });

    const account = await withBarHQ(template, call => call('register', 'POST', registration));
    assert.equal(account.status, 201);
    assert.equal(account.account.status, 'trial');
    await fs.mkdir(recovered);
    await fs.writeFile(exportFile, exported(workspace));
    await restoreWorkspace(exportFile, path.join(template, 'barhq.sqlite'), path.join(recovered, 'barhq.sqlite'));

    await withBarHQ(recovered, async call => {
      const login = await call('login', 'POST', signIn);
      assert.equal(login.status, 200);
      assert.deepEqual(login.account, account.account);
      assert.deepEqual(login.db, workspace);
      assert.equal(login.db.sequence, 5);
      const changed = { ...login.db, profile: { ...login.db.profile, name: 'Edited profile' } };
      const save = await call('workspace', 'PUT', { db: changed, version: login.version }, login.cookie);
      assert.equal(save.status, 403);
      assert.match(save.error, /Trial limit reached: 3 invoices/);
      const session = await call('session', 'GET', undefined, login.cookie);
      assert.deepEqual(session.db, workspace);
      assert.equal(session.version, login.version);
    });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('refuse invalid exports and templates without publishing a database copy', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'barhq-invalid-export-'));
  const template = path.join(dir, 'template');
  const templateFile = path.join(template, 'barhq.sqlite');
  const resultFile = path.join(dir, 'barhq.sqlite');
  const exportFile = path.join(dir, 'workspace.json');
  const restore = async (input, message) => {
    await fs.writeFile(exportFile, input);
    await assert.rejects(restoreWorkspace(exportFile, templateFile, resultFile), message);
    assert.deepEqual((await fs.readdir(dir)).sort(), ['template', 'workspace.json']);
  };
  try {
    const account = await withBarHQ(template, call => call('register', 'POST', registration));
    assert.equal(account.status, 201);
    await restore('{', /not valid JSON/);
    await restore(exported({ ...account.db, sequence: Number.MAX_SAFE_INTEGER + 2 }), /Invalid next invoice number/);
    const invalidClient = { id: 'invalid', name: 'Example', address: '', contact: '', email: '', vatId: '', notes: '', rate: -1 };
    await restore(exported({ ...account.db, clients: [invalidClient] }), /Invalid workspace record/);

    await withBarHQ(template, async call => {
      const edited = await call('workspace', 'PUT', { db: account.db, version: account.version }, account.cookie);
      assert.equal(edited.status, 200, edited.error);
    });
    await restore(exported(account.db), /unused and empty/);

    await withBarHQ(template, async call => {
      const another = await call('register', 'POST', { ...registration, email: 'another@example.test' });
      assert.equal(another.status, 201);
    });
    await restore(exported(account.db), /one unused BarHQ account/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
