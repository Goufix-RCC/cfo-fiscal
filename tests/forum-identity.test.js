import assert from 'node:assert/strict';
import { test } from 'node:test';
import { belongsToUser, getUsernameFromForum, resolvePageIdentity } from '../src/forum-identity.js';

test('lê o nick autenticado de /forum e ignora respostas sem sessão', async () => {
  const forumResponse = (html, ok = true) => async (path, options) => {
    assert.equal(path, '/forum');
    assert.equal(options.cache, 'no-store');
    return { ok, text: async () => html };
  };

  assert.equal(await getUsernameFromForum(forumResponse('_userdata["username"] = " Goufix "')), 'Goufix');
  assert.equal(await getUsernameFromForum(forumResponse('_userdata["username"] = "Convidado"')), null);
  assert.equal(await getUsernameFromForum(forumResponse('<html></html>')), null);
  assert.equal(await getUsernameFromForum(forumResponse('_userdata["username"] = "Goufix"', false)), null);
});

test('testUser substitui a sessão para destacar as ordens do nick escolhido', async () => {
  const identity = await resolvePageIdentity('?testUser=%20%2CRaity%20', async () => 'Goufix');
  assert.deepEqual(identity, { username: ',Raity', fromUrl: true });
  assert.equal(belongsToUser({ nickname: ',RAITY ' }, identity.username), true);
  assert.equal(belongsToUser({ nickname: 'Raity' }, identity.username), false);
  assert.deepEqual(await resolvePageIdentity('?testUser=%20', async () => 'Goufix'), { username: 'Goufix', fromUrl: false });
  assert.equal(belongsToUser({ nickname: 'Raity' }, null), false);
});
