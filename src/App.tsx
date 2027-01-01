import { Suspense, lazy, useState } from "react";
import { Building2 } from "lucide-react";
import api from "./api";
import { Login } from "./components/Login";
import { Signup } from "./components/Signup";
import { Logo } from "./components/Logo";
// 전자인계서(W3) 화면
import { ManifestLayout } from "./manifest/components/ManifestLayout";
import { ManifestList, ROLE_HOME, type StatusFilter } from "./manifest/components/ManifestList";
import { ManifestRequestForm } from "./manifest/components/ManifestRequestForm";
import { ManifestDetailView } from "./manifest/components/ManifestDetailView";
import { clearManifestUser, loadManifestUser } from "./manifest/session";
import type { ManifestUser } from "./manifest/types";
// 배차(W4) 화면
import { DispatchBoard, type BoardSelection } from "./dispatch/components/DispatchBoard";
// 계근 수신·보류 큐(MQTT) 화면
import { WeighingHome, type WeighingSelection } from "./weighing/components/WeighingHome";
// 관제 지도(W7) 화면
import { TrackingHome, type TrackingSelection } from "./tracking/components/TrackingHome";
// 정산(W5) 화면. recharts가 커서 정산을 열 때만 내려받는다.
import type { SettlementSelection } from "./settlement/components/SettlementHome";
const SettlementHome = lazy(() => import("./settlement/components/SettlementHome"));
// 계근 대사·SPC·클레임(W6) 화면. 관리도가 recharts를 써서 같은 이유로 나눈다.
import type { DiscrepancySelection } from "./discrepancy/components/DiscrepancyHome";
const DiscrepancyHome = lazy(() => import("./discrepancy/components/DiscrepancyHome"));
// 로트 추적·라인 가동률(W8) 화면. 가동률 차트가 recharts를 써서 같은 이유로 나눈다.
import type { LotSelection } from "./lots/components/LotHome";
const LotHome = lazy(() => import("./lots/components/LotHome"));

export type ViewType =
  | "login"
  | "signup"
  | "b2b-only" // user 없는(시민) 로그인 응답 안내
  | "manifest-list" // 전자인계서: 역할별 첫 화면(목록)
  | "manifest-request" // 배출자 수거 요청
  | "manifest-detail" // 인계서 상세
  | "dispatch-board" // 배차 보드 (관리자·운반자)
  | "weighing" // 계근 수신 현황·보류 큐 (처리자·관리자)
  | "settlement" // 정산 (관리자: 전체 메뉴, 다른 역할: 원장·잔액)
  | "tracking" // 관제 지도·과거 궤적 (관리자·운반자)
  | "lots" // 라인·로트 작업, 추적, 가동률 (처리자·관리자), 추적 (배출자)
  | "discrepancy"; // 계근 대사·SPC·클레임 (관리자), 내 불일치·클레임 (배출자)

type DetailBack = "manifest-list" | "dispatch-board" | "settlement" | "weighing" | "discrepancy" | "tracking" | "lots";

function getInitialView(): ViewType {
  if (!localStorage.getItem('accessToken')) return 'login';
  // 로그인 응답에 user(역할·회사)가 있었으면 역할별 첫 화면, 없으면(시민 계정) 안내
  return loadManifestUser() ? 'manifest-list' : 'b2b-only';
}

function App() {
  const [currentView, setCurrentView] = useState<ViewType>(getInitialView);

  // 전자인계서 상태
  const [manifestUser, setManifestUser] = useState<ManifestUser | null>(loadManifestUser);
  const [manifestFilter, setManifestFilter] = useState<StatusFilter>(
    () => (manifestUser ? ROLE_HOME[manifestUser.role].defaultFilter : "")
  );
  const [selectedManifestId, setSelectedManifestId] = useState<number | null>(null);
  const [manifestEpoch, setManifestEpoch] = useState(0); // 계정 전환·목 초기화 시 화면 재마운트
  // 인계서 상세에서 뒤로 갈 화면(목록, 배차 보드, 정산, 계근 수신, 계근 대사, 관제 지도, 로트)
  const [detailBack, setDetailBack] = useState<DetailBack>("manifest-list");
  // 배차 보드에서 고른 날짜·처리 회사(다른 화면에 갔다 와도 유지, 계정이 바뀌면 초기화)
  const [boardSelection, setBoardSelection] = useState<BoardSelection>({});
  // 정산에서 고른 메뉴·필터(위와 같은 규칙)
  const [settlementSelection, setSettlementSelection] = useState<SettlementSelection>({});
  // 계근 수신에서 고른 메뉴·처리 회사(위와 같은 규칙)
  const [weighingSelection, setWeighingSelection] = useState<WeighingSelection>({});
  // 계근 대사·클레임에서 고른 메뉴·필터(위와 같은 규칙)
  const [discrepancySelection, setDiscrepancySelection] = useState<DiscrepancySelection>({});
  // 관제 지도에서 고른 메뉴·날짜·차량(위와 같은 규칙)
  const [trackingSelection, setTrackingSelection] = useState<TrackingSelection>({});
  // 로트에서 고른 메뉴·처리 회사·라인·추적 대상(위와 같은 규칙)
  const [lotSelection, setLotSelection] = useState<LotSelection>({});
  const openManifest = (id: number, from: DetailBack) => {
    setSelectedManifestId(id);
    setDetailBack(from);
    setCurrentView("manifest-detail");
  };

  const enterManifest = (user: ManifestUser) => {
    setManifestUser(user);
    setManifestFilter(ROLE_HOME[user.role].defaultFilter);
    setSelectedManifestId(null);
    setBoardSelection({});
    setSettlementSelection({});
    setWeighingSelection({});
    setDiscrepancySelection({});
    setTrackingSelection({});
    setLotSelection({});
    setManifestEpoch((n) => n + 1);
    setCurrentView("manifest-list");
  };

  const handleLoginSuccess = () => {
    // 로그인 응답에 user가 있으면 역할별 첫 화면(인계서·배차), 없으면 B2B 계정 안내
    const mUser = loadManifestUser();
    if (mUser) {
      enterManifest(mUser);
      return;
    }
    setManifestUser(null);
    setCurrentView("b2b-only");
  };

  // 로그아웃 핸들러
  const handleLogout = () => {
    const accessToken = localStorage.getItem('accessToken');

    // 1. 클라이언트 상태 즉시 초기화 (API 결과와 무관하게 먼저 실행)
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userRole');
    localStorage.removeItem('nickname');
    clearManifestUser();
    setManifestUser(null);
    setCurrentView("login");

    // 2. 백엔드 토큰 무효화 (fire-and-forget)
    if (accessToken) {
      api.post('/api/auth/logout', null, {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => {});
    }
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* 1. 인증 섹션 */}
      {currentView === "login" && (
        <Login 
          onLoginSuccess={handleLoginSuccess} 
          onGoToSignup={() => setCurrentView("signup")} 
        />
      )}
      
      {currentView === "signup" && (
        <Signup onGoToLogin={() => setCurrentView("login")} />
      )}

      {/* 전자인계서 섹션 */}
      {manifestUser && currentView === "manifest-list" && (
        <ManifestLayout
          key={`list-${manifestEpoch}`}
          user={manifestUser}
          title={ROLE_HOME[manifestUser.role].title}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <ManifestList
            user={manifestUser}
            filter={manifestFilter}
            onFilterChange={setManifestFilter}
            onSelect={(id) => openManifest(id, "manifest-list")}
            onCreate={() => setCurrentView("manifest-request")}
            onOpenDispatchBoard={() => setCurrentView("dispatch-board")}
          />
        </ManifestLayout>
      )}

      {manifestUser && currentView === "manifest-request" && (
        <ManifestLayout
          user={manifestUser}
          title="수거 요청"
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <ManifestRequestForm
            onCreated={(id) => openManifest(id, "manifest-list")}
            onCancel={() => setCurrentView("manifest-list")}
          />
        </ManifestLayout>
      )}

      {manifestUser && currentView === "manifest-detail" && selectedManifestId !== null && (
        <ManifestLayout
          key={`detail-${selectedManifestId}-${manifestEpoch}`}
          user={manifestUser}
          title={`인계서 #${selectedManifestId}`}
          onBack={() => setCurrentView(detailBack)}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <ManifestDetailView
            id={selectedManifestId}
            user={manifestUser}
            onOpenTrace={(id) => {
              setLotSelection((prev) => ({ ...prev, tab: "trace", trace: { kind: "MANIFEST", id } }));
              setCurrentView("lots");
            }}
          />
        </ManifestLayout>
      )}

      {manifestUser && currentView === "dispatch-board" && (
        <ManifestLayout
          key={`dispatch-${manifestEpoch}`}
          user={manifestUser}
          title="배차 보드"
          wide
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <DispatchBoard
            user={manifestUser}
            selection={boardSelection}
            onSelectionChange={setBoardSelection}
            onOpenManifest={(id) => openManifest(id, "dispatch-board")}
          />
        </ManifestLayout>
      )}

      {manifestUser && currentView === "tracking" && (
        <ManifestLayout
          key={`tracking-${manifestEpoch}`}
          user={manifestUser}
          title="관제 지도"
          wide
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <TrackingHome
            selection={trackingSelection}
            onSelectionChange={setTrackingSelection}
            onOpenManifest={(id) => openManifest(id, "tracking")}
          />
        </ManifestLayout>
      )}

      {manifestUser && currentView === "weighing" && (
        <ManifestLayout
          key={`weighing-${manifestEpoch}`}
          user={manifestUser}
          title="계근 수신"
          wide
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
        >
          <WeighingHome
            user={manifestUser}
            selection={weighingSelection}
            onSelectionChange={setWeighingSelection}
            onOpenManifest={(id) => openManifest(id, "weighing")}
          />
        </ManifestLayout>
      )}

      {manifestUser && currentView === "settlement" && (
        <ManifestLayout
          key={`settlement-${manifestEpoch}`}
          user={manifestUser}
          title="정산"
          wide
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <Suspense fallback={<p className="text-sm text-gray-500 text-center py-16">정산 화면을 불러오는 중...</p>}>
            <SettlementHome
              user={manifestUser}
              selection={settlementSelection}
              onSelectionChange={setSettlementSelection}
              onOpenManifest={(id) => openManifest(id, "settlement")}
            />
          </Suspense>
        </ManifestLayout>
      )}

      {manifestUser && currentView === "discrepancy" && (
        <ManifestLayout
          key={`discrepancy-${manifestEpoch}`}
          user={manifestUser}
          title={manifestUser.role === "ADMIN" ? "계근 대사" : "불일치·클레임"}
          wide
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenLots={() => setCurrentView("lots")}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <Suspense fallback={<p className="text-sm text-gray-500 text-center py-16">계근 대사 화면을 불러오는 중...</p>}>
            <DiscrepancyHome
              user={manifestUser}
              selection={discrepancySelection}
              onSelectionChange={setDiscrepancySelection}
              onOpenManifest={(id) => openManifest(id, "discrepancy")}
            />
          </Suspense>
        </ManifestLayout>
      )}

      {manifestUser && currentView === "lots" && (
        <ManifestLayout
          key={`lots-${manifestEpoch}`}
          user={manifestUser}
          title={manifestUser.role === "EMITTER_STAFF" ? "로트 추적" : "로트·가동률"}
          wide
          onBack={() => setCurrentView("manifest-list")}
          onLogout={handleLogout}
          onUserSwitched={enterManifest}
          onOpenTracking={() => setCurrentView("tracking")}
          onOpenDiscrepancy={() => setCurrentView("discrepancy")}
          onOpenSettlement={() => setCurrentView("settlement")}
          onOpenWeighing={() => setCurrentView("weighing")}
        >
          <Suspense fallback={<p className="text-sm text-gray-500 text-center py-16">로트 화면을 불러오는 중...</p>}>
            <LotHome
              user={manifestUser}
              selection={lotSelection}
              onSelectionChange={setLotSelection}
              onOpenManifest={(id) => openManifest(id, "lots")}
            />
          </Suspense>
        </ManifestLayout>
      )}

      {/* B2B 전용 안내: user 없는(시민) 로그인 응답 */}
      {currentView === "b2b-only" && (
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 via-emerald-50 to-teal-50 p-4">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-xl p-8 text-center space-y-6">
            <Logo className="w-14 h-14 mx-auto" />
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 flex items-center justify-center">
              <Building2 className="w-7 h-7 text-amber-600" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-gray-900">B2B 계정으로 로그인하세요</h1>
              <p className="text-sm text-gray-600">
                이 서비스는 배출자·운반자·처리자·관리자 계정 전용입니다.
                <br />
                소속 회사가 등록된 계정으로 다시 로그인해 주세요.
              </p>
            </div>
            <button
              onClick={handleLogout}
              className="w-full py-3 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700 transition-colors"
            >
              다른 계정으로 로그인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;