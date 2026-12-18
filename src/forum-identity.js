import { normalizeKey } from '../../../cfo-conselho/src/utils/text.js';

export async function getUsernameFromForum(request = fetch) {
  try {
    const response = await request('/forum', { cache: 'no-store' });
    if (!response.ok) return null;
    const html = await response.text();
    const usernameMatch = /_userdata\["username"\]\s*=\s*"([^"]+)"/.exec(html);
    const username = usernameMatch && usernameMatch[1] ? usernameMatch[1].trim() : '';
    return username && username !== 'Convidado' ? username : null;
  } catch {
    return null;
  }
}

export async function resolvePageIdentity(search, getForumUsername = getUsernameFromForum) {
  const override = new URLSearchParams(search).get('testUser')?.trim();
  return override ? { username: override, fromUrl: true } : { username: await getForumUsername(), fromUrl: false };
}

export function belongsToUser(row, username) {
  const key = normalizeKey(username);
  return Boolean(key && key === normalizeKey(row?.nickname));
}
