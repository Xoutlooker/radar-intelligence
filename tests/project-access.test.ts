// Projekt-hozzáférés (7. fázis): a jogosultság feloldása.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canEdit, canManage, isAccessRole, resolvePermission } from '../lib/project-access';

const base = { admin: false, owner: false, shared: false, grants: [] as ('viewer' | 'editor')[] };

test('admin és tulajdonos mindig hozzáfér, kioszthat jogot', () => {
  assert.equal(resolvePermission({ ...base, admin: true }), 'admin');
  assert.equal(resolvePermission({ ...base, owner: true, grants: ['viewer'] }), 'owner');
  assert.ok(canManage('admin') && canManage('owner'));
  assert.ok(!canManage('editor') && !canManage('viewer') && !canManage(null));
});

test('kiosztott jog: több út közül a legerősebb érvényes', () => {
  assert.equal(resolvePermission({ ...base, grants: ['viewer'] }), 'viewer');
  assert.equal(resolvePermission({ ...base, grants: ['viewer', 'editor'] }), 'editor');
  assert.equal(resolvePermission({ ...base, shared: true, grants: ['editor'] }), 'editor');
  assert.ok(canEdit('editor') && !canEdit('viewer'));
});

test('megosztás nélkül, jog nélkül: nincs hozzáférés; megosztva csak olvasás', () => {
  assert.equal(resolvePermission(base), null);
  assert.equal(resolvePermission({ ...base, shared: true }), 'viewer');
});

test('csak az ismert szintek fogadhatók el', () => {
  assert.ok(isAccessRole('viewer') && isAccessRole('editor'));
  assert.ok(!isAccessRole('admin') && !isAccessRole('owner') && !isAccessRole(''));
});
