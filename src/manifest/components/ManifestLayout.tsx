import type { ReactNode } from 'react';
import { ArrowLeft, Building2, Factory, FlaskConical, LogOut, MapPinned, Scale, TriangleAlert, Wallet } from 'lucide-react';
import { Logo } from '../../components/Logo';
import type { ManifestUser } from '../types';
import { COMPANY_ROLE_LABEL, USER_ROLE_LABEL } from '../labels';
import { USE_MOCK, login } from '../manifestApi';
import { MOCK_ACCOUNTS, resetMockDb } from '../mock/mockServer';
import { saveManifestUser } from '../session';

interface ManifestLayoutProps {
  user: ManifestUser;
  title: string;
  onBack?: () => void;
  onLogout: () => void;
  onUserSwitched: (user: ManifestUser) => void;
  onOpenDiscrepancy?: () => void; // 계근 대사·클레임(W6). 관리자·배출자만 보이고, 그 화면에서는 넘기지 않는다
  onOpenSettlement?: () => void; // 정산(W5). 모든 역할, 정산 화면에서는 넘기지 않는다
  onOpenWeighing?: () => void; // 계근 수신·보류 큐(MQTT). 처리자·관리자만 보이고, 그 화면에서는 넘기지 않는다
  onOpenTracking?: () => void; // 관제 지도(W7). 관리자·운반자만 보이고, 그 화면에서는 넘기지 않는다
  onOpenLots?: () => void; // 로트 추적·가동률(W8). 운반자에게는 보이지 않고, 그 화면에서는 넘기지 않는다
  wide?: boolean; // 배차 보드처럼 넓은 화면
  children: ReactNode;
}

export function ManifestLayout({ user, title, onBack, onLogout, onUserSwitched, onOpenDiscrepancy, onOpenSettlement, onOpenWeighing, onOpenTracking, onOpenLots, wide = false, children }: ManifestLayoutProps) {
  const discrepancyLabel = user.role === 'ADMIN' ? '계근 대사' : '불일치·클레임';
  const lotLabel = user.role === 'EMITTER_STAFF' ? '로트 추적' : '로트·가동률';
  const width = wide ? 'max-w-7xl' : 'max-w-4xl';
  // 목 모드 전용: 데모 계정을 바로 바꿔 역할별 흐름(배출 → 배차 → 인수 → 계근)을 확인한다.
  const switchUser = async (email: string) => {
    const res = await login(email, '');
    if (!res.user) return;
    localStorage.setItem('accessToken', res.accessToken);
    localStorage.setItem('refreshToken', res.refreshToken);
    localStorage.setItem('userEmail', email);
    saveManifestUser(res.user);
    onUserSwitched(res.user);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center gap-3">
          {onBack ? (
            <button onClick={onBack} className="p-2 hover:bg-gray-100 rounded-full transition-colors" aria-label="뒤로">
              <ArrowLeft className="w-6 h-6 text-gray-600" />
            </button>
          ) : (
            <Logo className="w-9 h-9" />
          )}
          <h1 className="text-lg font-bold text-gray-900 truncate flex-1">{title}</h1>

          <div className="hidden sm:flex items-center gap-2 text-sm text-gray-600">
            <Building2 className="w-4 h-4 text-green-600" />
            <span className="font-semibold text-gray-800">{user.company?.name ?? '전체'}</span>
            {user.company && <span className="text-gray-400">({COMPANY_ROLE_LABEL[user.company.role]})</span>}
            <span className="px-2 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-100 text-xs font-bold">
              {USER_ROLE_LABEL[user.role]} · {user.name}
            </span>
          </div>
          {onOpenTracking && (user.role === 'ADMIN' || user.role === 'TRANSPORTER_STAFF') && (
            <button
              onClick={onOpenTracking}
              aria-label="관제 지도"
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-sm text-gray-600 hover:bg-gray-100 transition-colors whitespace-nowrap"
            >
              <MapPinned className="w-4 h-4" />
              <span className="hidden lg:inline">관제 지도</span>
            </button>
          )}
          {onOpenWeighing && (user.role === 'PROCESSOR_STAFF' || user.role === 'ADMIN') && (
            <button
              onClick={onOpenWeighing}
              aria-label="계근 수신"
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-sm text-gray-600 hover:bg-gray-100 transition-colors whitespace-nowrap"
            >
              <Scale className="w-4 h-4" />
              <span className="hidden lg:inline">계근 수신</span>
            </button>
          )}
          {onOpenSettlement && (
            <button
              onClick={onOpenSettlement}
              aria-label="정산"
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-sm text-gray-600 hover:bg-gray-100 transition-colors whitespace-nowrap"
            >
              <Wallet className="w-4 h-4" />
              <span className="hidden lg:inline">정산</span>
            </button>
          )}
          {onOpenDiscrepancy && (user.role === 'ADMIN' || user.role === 'EMITTER_STAFF') && (
            <button
              onClick={onOpenDiscrepancy}
              aria-label={discrepancyLabel}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-sm text-gray-600 hover:bg-gray-100 transition-colors whitespace-nowrap"
            >
              <TriangleAlert className="w-4 h-4" />
              <span className="hidden lg:inline">{discrepancyLabel}</span>
            </button>
          )}
          {onOpenLots && user.role !== 'TRANSPORTER_STAFF' && (
            <button
              onClick={onOpenLots}
              aria-label={lotLabel}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-sm text-gray-600 hover:bg-gray-100 transition-colors whitespace-nowrap"
            >
              <Factory className="w-4 h-4" />
              <span className="hidden lg:inline">{lotLabel}</span>
            </button>
          )}
          <button
            onClick={onLogout}
            className="p-2 hover:bg-gray-100 rounded-full transition-colors text-gray-500"
            aria-label="로그아웃"
            title="로그아웃"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>

        {USE_MOCK && (
          <div className="bg-amber-50 border-t border-amber-100">
            <div className="max-w-7xl mx-auto px-4 py-2 flex flex-wrap items-center gap-2 text-xs text-amber-800">
              <FlaskConical className="w-4 h-4" />
              <span className="font-bold">목 모드</span>
              <span className="text-amber-700">계정 바꾸기:</span>
              {MOCK_ACCOUNTS.map((a) => (
                <button
                  key={a.email}
                  onClick={() => switchUser(a.email)}
                  disabled={a.user.id === user.id}
                  className="px-2 py-0.5 rounded-md border border-amber-200 bg-white hover:bg-amber-100 disabled:bg-amber-200 disabled:font-bold"
                >
                  {USER_ROLE_LABEL[a.user.role]}
                </button>
              ))}
              <button
                onClick={() => {
                  if (!window.confirm('목 데이터를 처음 상태로 되돌릴까요?')) return;
                  resetMockDb();
                  onUserSwitched(user);
                }}
                className="ml-auto px-2 py-0.5 rounded-md border border-amber-200 bg-white hover:bg-amber-100"
              >
                목 데이터 초기화
              </button>
            </div>
          </div>
        )}
      </header>
      <main className={`${width} mx-auto px-4 py-6`}>{children}</main>
    </div>
  );
}
