// Checks that a backup file can really be restored, without touching Supabase.
//
//   node tools/verify-backup.mjs C:\path\to\alfalaah-backup-....sql
//
// It builds an empty in-memory database from database/migrations, restores
// the masjid's tables from the file into it, and reports how many rows came
// back and whether worshippers would see a timetable. The sign-in accounts
// (auth.users, auth.identities) are counted but not restored here, because
// those tables exist only on Supabase.
//
// Nothing from the file is printed: only table names and counts.

import { readFileSync } from 'node:fs';

import { boot } from '../test-support/pglite.mjs';

const MARKER = '-- alfalaah-backup v1';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const path = process.argv[2];
if (!path) fail('Give the path of one backup file.');

let text;
try {
  text = readFileSync(path, 'utf8');
} catch {
  fail('There is no readable file at that path.');
}
if (text.split('\n', 1)[0].trim() !== MARKER) fail('That file was not written by scripts.backup.');

// One block per table, in the order the backup wrote them.
// Splitting on the marker lines gives: header, name, rows, name, rows, ...
const parts = text.split(/^-- table (\S+)$/m).slice(1);
const blocks = [];
for (let index = 0; index < parts.length; index += 2) {
  blocks.push({ table: parts[index], sql: parts[index + 1] ?? '' });
}
if (blocks.length === 0) fail('The file has no tables in it.');

const T = await boot({ seed: false });
const restorable = blocks.filter((block) => block.table.startsWith('public.'));
const skipped = blocks.filter((block) => !block.table.startsWith('public.'));

await T.db.exec('BEGIN');
try {
  for (const block of restorable) {
    await T.db.exec(block.sql);
  }
  await T.db.exec('COMMIT');
} catch (error) {
  await T.db.exec('ROLLBACK');
  // A database message can quote a row, so only its code is shown.
  fail(`The backup could NOT be restored (database error ${error.code ?? 'unknown'}).`);
}

console.log('Restored into a throwaway database:');
for (const block of restorable) {
  const name = block.table.slice('public.'.length);
  const { count } = await T.one(`SELECT count(*)::int AS count FROM public."${name}"`);
  console.log(`  ${block.table}: ${count} rows`);
}
for (const block of skipped) {
  const rows = (block.sql.match(new RegExp(`^INSERT INTO ${block.table.replace('.', '\\.')} `, 'gm')) ?? [])
    .length;
  console.log(`  ${block.table}: ${rows} rows in the file (Supabase only, not restored here)`);
}

const masjids = await T.one('SELECT count(*)::int AS count FROM masjids WHERE is_active');
if (masjids.count !== 1) fail(`Expected one active masjid in the backup, found ${masjids.count}.`);
const owners = await T.one(
  `SELECT count(*)::int AS count FROM admin_profiles WHERE role = 'owner' AND is_active`,
);
if (owners.count < 1) fail('The backup has no active owner account.');

const today = new Date().toISOString().slice(0, 10);
const snapshot = await T.callAnon('public_snapshot', { p_from: today, p_to: today });
if (!snapshot?.masjid) fail('Worshippers would not see the masjid after a restore.');
console.log(`Worshippers would see the masjid, with content version ${snapshot.content_version}.`);
console.log('The backup can be restored.');
