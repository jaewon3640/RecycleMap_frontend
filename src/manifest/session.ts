import type { ManifestUser, UserRole } from './types';
import { USER_ROLES } from './types';

// 로그인 응답의 user(역할·회사)를 보관한다. 값이 있으면 전자인계서 흐름, 없으면 기존 시민용 흐름.
export const MANIFEST_USER_KEY = 'manifestUser';

// 백엔드가 Spring 관례대로 "ROLE_" 접두사를 붙여 보내도 계약 값으로 맞춘다.
export function normalizeUserRole(role: unknown): UserRole | null {
  if (typeof role !== 'string') return null;
  const r = role.startsWith('ROLE_') ? role.slice(5) : role;
  return (USER_ROLES as string[]).includes(r) ? (r as UserRole) : null;
}

export function saveManifestUser(user: ManifestUser): void {
  localStorage.setItem(MANIFEST_USER_KEY, JSON.stringify(user));
  localStorage.setItem('userRole', user.role);
  localStorage.setItem('nickname', user.name);
}

export function loadManifestUser(): ManifestUser | null {
  const raw = localStorage.getItem(MANIFEST_USER_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ManifestUser;
    const role = normalizeUserRole(parsed?.role);
    if (!role) return null;
    return { ...parsed, role, company: parsed.company ?? null };
  } catch {
    return null;
  }
}

export function clearManifestUser(): void {
  localStorage.removeItem(MANIFEST_USER_KEY);
}

// 로그인 응답 본문에서 계약 형식의 user를 꺼낸다. 없거나 역할이 계약 밖이면 null.
export function extractManifestUser(data: unknown): ManifestUser | null {
  const user = (data as { user?: ManifestUser } | null)?.user;
  if (!user || typeof user !== 'object') return null;
  const role = normalizeUserRole(user.role);
  if (!role) return null;
  return { id: user.id, name: user.name, role, company: user.company ?? null };
}
