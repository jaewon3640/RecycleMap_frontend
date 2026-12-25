import type { ManifestUser, UserRole } from './types';
import { USER_ROLES } from './types';

// 로그인 응답의 user(역할·회사)를 보관한다. 값이 있으면 전자인계서 흐름, 없으면 기존 시민용 흐름.
// 계약 4b: 시민 계정은 user가 없거나 user.company가 null이다.
// 단, ADMIN은 회사 없이(company: null) 전자인계서를 쓰므로 시민으로 보지 않는다.
export const MANIFEST_USER_KEY = 'manifestUser';

// 백엔드가 Spring 관례대로 "ROLE_" 접두사를 붙여 보내도 계약 값으로 맞춘다.
export function normalizeUserRole(role: unknown): UserRole | null {
  if (typeof role !== 'string') return null;
  const r = role.startsWith('ROLE_') ? role.slice(5) : role;
  return (USER_ROLES as string[]).includes(r) ? (r as UserRole) : null;
}

function isManifestAccount(role: UserRole, company: unknown): boolean {
  return role === 'ADMIN' || (company !== null && company !== undefined);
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
    if (!role || !isManifestAccount(role, parsed.company)) return null;
    return { ...parsed, role, company: parsed.company ?? null };
  } catch {
    return null;
  }
}

export function clearManifestUser(): void {
  localStorage.removeItem(MANIFEST_USER_KEY);
}

// 로그인 응답 본문에서 계약 형식의 user를 꺼낸다.
// user가 없거나, company가 null인 비관리자(시민)거나, 역할이 계약 밖이면 null → 시민용 흐름.
export function extractManifestUser(data: unknown): ManifestUser | null {
  const user = (data as { user?: ManifestUser } | null)?.user;
  if (!user || typeof user !== 'object') return null;
  const role = normalizeUserRole(user.role);
  if (!role || !isManifestAccount(role, user.company)) return null;
  return { id: user.id, name: user.name, role, company: user.company ?? null };
}
