export const MAX_AVATAR_URL_LENGTH = 2048;

export function avatarUrlError(value?: string): string | null {
  const raw = value?.trim() ?? '';
  if (!raw) return null;
  if (new TextEncoder().encode(raw).length > MAX_AVATAR_URL_LENGTH) {
    return '头像链接不能超过 2048 字节';
  }
  // URL() repairs inputs such as "https:example.com" and silently removes
  // control characters. Require an explicit HTTPS authority first.
  // eslint-disable-next-line no-control-regex -- Reject control characters before URL parsing.
  if (!/^https:\/\//i.test(raw) || /[\u0000-\u001f\\]/.test(raw)) {
    return '请输入完整的 HTTPS 图片链接';
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return '请输入完整的 HTTPS 图片链接';
  }

  if (parsed.protocol !== 'https:') return '头像链接必须使用 HTTPS';
  const authority = raw.slice(8).split(/[/?#]/, 1)[0];
  if (authority.includes('@') || parsed.username || parsed.password) {
    return '头像链接不能包含用户名或密码';
  }
  if (parsed.port && parsed.port !== '443') return '头像链接仅允许使用标准 HTTPS 端口';

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  const isIPv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
  const isIPv6 = host.startsWith('[') || host.includes(':');
  const isLocal =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    !host.includes('.');
  const tld = host.slice(host.lastIndexOf('.') + 1);
  if (!host || isIPv4 || isIPv6 || isLocal || !/[a-z]/i.test(tld)) {
    return '头像链接必须使用公网域名';
  }

  return null;
}

export function safeAvatarUrl(value?: string): string | undefined {
  return avatarUrlError(value) ? undefined : value?.trim() || undefined;
}
