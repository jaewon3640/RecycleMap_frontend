import { useState, useEffect } from "react";
import api from "./api";
import { fetchRegions } from "./regions";
import { Home } from "./components/Home";
import { CategoryRules } from "./components/CategoryRules";
import { SearchResults } from "./components/SearchResults";
import { FeedbackForm } from "./components/FeedbackForm";
import { Login } from "./components/Login";
import { Signup } from "./components/Signup";
import { RegionSelect } from "./components/RegionSelect";
import { MyFeedback } from "./components/MyFeedback";
import { FeedbackEditForm } from "./components/FeedbackEditForm";
import { QAList } from "./components/QAList";
import { QADetail } from "./components/QADetail";
import { QAWrite } from "./components/QAWrite";
// ✅ AdminDashboard를 import 합니다.
import { AdminDashboard } from "./components/AdminDashboard";
// 전자인계서(W3) 화면
import { ManifestLayout } from "./manifest/components/ManifestLayout";
import { ManifestList, ROLE_HOME, type StatusFilter } from "./manifest/components/ManifestList";
import { ManifestRequestForm } from "./manifest/components/ManifestRequestForm";
import { ManifestDetailView } from "./manifest/components/ManifestDetailView";
import { clearManifestUser, loadManifestUser } from "./manifest/session";
import type { ManifestUser } from "./manifest/types";
// 배차(W4) 화면
import { DispatchBoard } from "./dispatch/components/DispatchBoard";

export type ViewType =
  | "login"
  | "signup"
  | "region-select"
  | "home"
  | "category"
  | "search"
  | "feedback"
  | "my-feedback"
  | "feedback-edit"
  | "qa-list"
  | "qa-detail"
  | "qa-write"
  | "admin-dashboard" // ✅ 타입이 이미 잘 정의되어 있습니다.
  | "manifest-list" // 전자인계서: 역할별 첫 화면(목록)
  | "manifest-request" // 배출자 수거 요청
  | "manifest-detail" // 인계서 상세
  | "dispatch-board"; // 배차 보드 (관리자·운반자)

export interface Region {
  id: string;
  dbId: number;
  city: string;
  district: string;
}

export interface Category {
  id: string;
  apiCategory: string; // 백엔드 Category enum 값 (id와 다를 수 있음: can→STEEL, vinyl→WRAP)
  name: string;
  icon: string;
  color: string;
  description: string;
}

function getInitialView(): ViewType {
  const token = localStorage.getItem('accessToken');
  const role = localStorage.getItem('userRole');
  if (!token) return 'login';
  // 로그인 응답에 user(역할·회사)가 있었으면 전자인계서 흐름
  if (loadManifestUser()) return 'manifest-list';
  if (role === 'ADMIN' || role === 'ROLE_ADMIN') return 'admin-dashboard';
  return 'home';
}

function App() {
  const [currentView, setCurrentView] = useState<ViewType>(getInitialView);
  // EC2 실제 PK 기준: 1=장안. (과거 dbId=1을 '팔달'로 라벨하던 버그 정정)
  const [selectedRegion, setSelectedRegion] = useState<Region>({
    id: "region-1",
    dbId: 1,
    city: "수원시",
    district: "장안구",
  });

  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPostId, setSelectedPostId] = useState<number | null>(null);

  const [feedbackTarget, setFeedbackTarget] = useState<{id: number; name: string}>({ id: 0, name: "" });
  const [editingFeedback, setEditingFeedback] = useState<{id: number; content: string; trashDetailId: number;} | null>(null);

  // 전자인계서 상태
  const [manifestUser, setManifestUser] = useState<ManifestUser | null>(loadManifestUser);
  const [manifestFilter, setManifestFilter] = useState<StatusFilter>(
    () => (manifestUser ? ROLE_HOME[manifestUser.role].defaultFilter : "")
  );
  const [selectedManifestId, setSelectedManifestId] = useState<number | null>(null);
  const [manifestEpoch, setManifestEpoch] = useState(0); // 계정 전환·목 초기화 시 화면 재마운트
  // 인계서 상세에서 뒤로 갈 화면(목록 또는 배차 보드)
  const [detailBack, setDetailBack] = useState<"manifest-list" | "dispatch-board">("manifest-list");
  const openManifest = (id: number, from: "manifest-list" | "dispatch-board") => {
    setSelectedManifestId(id);
    setDetailBack(from);
    setCurrentView("manifest-detail");
  };

  const enterManifest = (user: ManifestUser) => {
    setManifestUser(user);
    setManifestFilter(ROLE_HOME[user.role].defaultFilter);
    setSelectedManifestId(null);
    setManifestEpoch((n) => n + 1);
    setCurrentView("manifest-list");
  };

  // 사용자 정보 상태 관리
  const [userEmail, setUserEmail] = useState<string>(
    localStorage.getItem('userEmail') || ""
  );

  // 새로고침으로 로그인 유지 → region-select 를 거치지 않고 home 직행하는 경우,
  // 백엔드 지역 목록으로 기본 선택을 보정한다(하드코딩 기본값 의존 제거).
  useEffect(() => {
    if (!localStorage.getItem('accessToken')) return;
    fetchRegions()
      .then((rs) => {
        if (rs.length === 0) return;
        setSelectedRegion((prev) => rs.find((r) => r.dbId === prev.dbId) ?? rs[0]);
      })
      .catch(() => {});
  }, []);
const handleLoginSuccess = (nickname: string, role: string) => {
  // 1. 이메일 상태 동기화
  const savedEmail = localStorage.getItem('userEmail') || "";
  setUserEmail(savedEmail);

  // 2. 전자인계서 사용자(로그인 응답 user)면 역할별 첫 화면으로
  const mUser = loadManifestUser();
  if (mUser) {
    enterManifest(mUser);
    return;
  }

  // 3. (기존 시민용) 권한에 따른 뷰 전환
  // 백엔드에서 ROLE_ADMIN 또는 ADMIN 중 어떤 값으로 오는지 콘솔로 확인해보세요.
  console.log("받아온 권한:", role); 

  if (role === 'ADMIN' || role === 'ROLE_ADMIN') {
    // ✅ 관리자라면 지역 선택(region-select)을 무시하고 대시보드로 이동
    setCurrentView("admin-dashboard"); 
  } else {
    // 일반 유저만 지역 선택으로 이동
    setCurrentView("region-select");
  }
};

  const handleRegionComplete = (region: Region) => { setSelectedRegion(region); setCurrentView("home"); };
  const handleBackToHome = () => { setCurrentView("home"); setSearchQuery(""); setSelectedCategory(null); };
  const handleOpenFeedback = (id: number, name: string) => { setFeedbackTarget({ id, name }); setCurrentView("feedback"); };
  const handleGoToMyFeedback = () => setCurrentView("my-feedback");
  const handleOpenEdit = (id: number, content: string, trashDetailId: number) => {
    setEditingFeedback({ id, content, trashDetailId });
    setCurrentView("feedback-edit");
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
    setUserEmail("");
    setCurrentView("login");

    // 2. 백엔드 토큰 무효화 (fire-and-forget)
    if (accessToken) {
      api.post('/api/auth/logout', null, {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => {});
    }
  };

  // Q&A 핸들러
  const handleGoToQA = () => setCurrentView("qa-list");
  const handleSelectPost = (postId: number) => { setSelectedPostId(postId); setCurrentView("qa-detail"); };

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
        >
          <ManifestDetailView id={selectedManifestId} user={manifestUser} />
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
        >
          <DispatchBoard user={manifestUser} onOpenManifest={(id) => openManifest(id, "dispatch-board")} />
        </ManifestLayout>
      )}

      {/* 2. 관리자 섹션 (추가됨) */}
      {currentView === "admin-dashboard" && (
        <AdminDashboard onBack={handleBackToHome} />
      )}
      
      {/* 3. 사용자 메인 섹션 */}
      {currentView === "region-select" && (
        <RegionSelect onRegionSelect={handleRegionComplete} userName="사용자" />
      )}
      
     {/* 3. 사용자 메인 섹션 */}
{currentView === "home" && (
  <Home
    selectedRegion={selectedRegion}
    onRegionChange={() => setCurrentView("region-select")}
    onSearch={(q) => { setSearchQuery(q); setCurrentView("search"); }}
    onCategorySelect={(c) => { setSelectedCategory(c); setCurrentView("category"); }}
    onGoToMyFeedback={handleGoToMyFeedback}
    onGoToQA={handleGoToQA}
    onGoToAdmin={() => setCurrentView("admin-dashboard")}
    onLogout={handleLogout}
  />
)}

      {/* 4. 분리배출 정보 섹션 */}
      {currentView === "category" && selectedCategory && (
        <CategoryRules region={selectedRegion} category={selectedCategory} onBack={handleBackToHome} onFeedback={handleOpenFeedback} />
      )}

      {currentView === "search" && (
        <SearchResults region={selectedRegion} query={searchQuery} onBack={handleBackToHome} onFeedback={handleOpenFeedback} />
      )}

      {/* 5. 피드백 섹션 */}
      {currentView === "feedback" && (
        <FeedbackForm trashDetailId={feedbackTarget.id} itemName={feedbackTarget.name} region={selectedRegion} onBack={handleBackToHome} />
      )}

      {currentView === "my-feedback" && <MyFeedback onBack={handleBackToHome} onEdit={handleOpenEdit} />}

      {currentView === "feedback-edit" && editingFeedback && (
        <FeedbackEditForm
          feedbackId={editingFeedback.id}
          initialContent={editingFeedback.content}
          trashDetailId={editingFeedback.trashDetailId} 
          onBack={() => setCurrentView("my-feedback")}
          onSuccess={() => setCurrentView("my-feedback")}
        />
      )}

      {/* 6. Q&A 섹션 */}
      {currentView === "qa-list" && (
        <QAList 
          onBack={handleBackToHome}
          onSelectPost={handleSelectPost}
          onGoToWrite={() => setCurrentView("qa-write")} 
        />
      )}

      {currentView === "qa-detail" && selectedPostId && (
        <QADetail 
          postId={selectedPostId} 
          userEmail={userEmail} 
          onBack={handleGoToQA} 
        />
      )}

      {currentView === "qa-write" && (
        <QAWrite 
          onBack={handleGoToQA} 
          onSuccess={handleGoToQA} 
          userEmail={userEmail} 
        />
      )}
    </div>
  );
}

export default App;