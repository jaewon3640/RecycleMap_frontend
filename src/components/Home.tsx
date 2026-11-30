import { useState, useEffect } from 'react'; // ✅ useEffect 추가
import {
  Search,
  MapPin,
  MessageSquare,
  ChevronRight,
  HelpCircle,
  ShieldCheck, // ✅ 관리자 아이콘 추가
  LogOut
} from 'lucide-react';
import { Region, Category } from '../App';
import { fetchRegions } from '../regions';
import { mockCategories, mockPopularItems } from '../data/mockData';
import { Logo } from './Logo';

interface HomeProps {
  selectedRegion: Region;
  onRegionChange: (region: Region) => void;
  onSearch: (query: string) => void;
  onCategorySelect: (category: Category) => void;
  onGoToMyFeedback: () => void;
  onGoToQA: () => void;
  onGoToAdmin: () => void; // ✅ 관리자 페이지 이동 함수 추가
  onLogout: () => void;
}

export function Home({
  selectedRegion,
  onRegionChange,
  onSearch,
  onCategorySelect,
  onGoToMyFeedback,
  onGoToQA,
  onGoToAdmin, // ✅ Props로 받음
  onLogout
}: HomeProps) {
  const [searchInput, setSearchInput] = useState('');
  const [isAdmin, setIsAdmin] = useState(false); // ✅ 관리자 상태 관리
  const [regions, setRegions] = useState<Region[]>([]); // 지역 목록(백엔드 로드)

  // 지역 변경 드롭다운 목록을 백엔드(GET /api/regions)에서 로드 → 하드코딩 dbId 제거
  useEffect(() => {
    fetchRegions().then(setRegions).catch((err) => {
      console.error('지역 목록 로드 실패:', err);
    });
  }, []);

  // ✅ 로컬 스토리지에서 권한 정보를 읽어와 관리자 여부 판단
  useEffect(() => {
    const role = localStorage.getItem('userRole');
    if (role === 'ADMIN' || role === 'ROLE_ADMIN') {
      setIsAdmin(true);
    }
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchInput.trim()) {
      onSearch(searchInput.trim());
    }
  };

  const handleQuickSearch = (item: string) => {
    onSearch(item);
  };

  // 아직 목록 로드 전이면 현재 선택된 지역만이라도 표시(빈 select 방지)
  const displayRegions = regions.length > 0 ? regions : [selectedRegion];

  return (
    <div className="min-h-screen bg-stone-50 pb-10">
      {/* Header */}
      <header className="bg-white sticky top-0 z-20 border-b border-stone-200/80">
        <div className="max-w-4xl mx-auto px-4 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Logo className="w-9 h-9" />
            <div>
              <h1 className="text-base font-bold text-stone-900 leading-tight tracking-tight">RecycleMap</h1>
              <p className="text-[10px] text-emerald-700 font-medium tracking-[0.18em] uppercase">Recycling Guide</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* ✅ 관리자(ADMIN) 권한이 있을 때만 버튼 노출 */}
            {isAdmin && (
              <button
                onClick={onGoToAdmin}
                className="flex items-center gap-2 px-4 py-2 bg-stone-900 text-white rounded-full hover:bg-stone-800 transition-colors font-semibold text-sm"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                관리자 모드
              </button>
            )}

            <button
              onClick={onGoToMyFeedback}
              className="flex items-center gap-2 px-4 py-2 bg-white text-stone-600 rounded-full hover:bg-stone-100 hover:text-stone-900 transition-colors border border-stone-200 font-semibold text-sm"
            >
              <MessageSquare className="w-4 h-4" />
              내 활동
            </button>

            <button
              onClick={onLogout}
              className="flex items-center gap-2 px-4 py-2 bg-white text-stone-400 rounded-full hover:bg-red-50 hover:text-red-600 hover:border-red-200 transition-colors border border-stone-200 font-semibold text-sm"
            >
              <LogOut className="w-4 h-4" />
              로그아웃
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 pt-8">
        {/* 히어로: 인사말 + 지역 선택 + 검색을 하나의 딥그린 패널로 통합 */}
        <section className="relative bg-emerald-950 rounded-3xl p-7 md:p-10 mb-10 overflow-hidden">
          <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full border-[32px] border-emerald-900/40 pointer-events-none"></div>
          <div className="absolute -bottom-32 -left-16 w-80 h-80 rounded-full border-[48px] border-emerald-900/25 pointer-events-none"></div>

          <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-7">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold text-white tracking-tight mb-1.5">
                오늘은 무엇을 버리시나요?
              </h2>
              <p className="text-emerald-100/70 text-sm md:text-base">
                우리 동네 기준으로 정확한 배출 방법을 알려드려요.
              </p>
            </div>

            <div className="flex items-center gap-2 bg-emerald-900/60 border border-emerald-800 rounded-xl pl-3 pr-2 py-2 self-start sm:self-auto">
              <MapPin className="w-4 h-4 text-emerald-400 flex-shrink-0" />
              <select
                value={selectedRegion.id}
                onChange={(e) => {
                  const region = displayRegions.find(r => r.id === e.target.value);
                  if (region) onRegionChange(region);
                }}
                className="bg-transparent text-white font-semibold text-sm focus:outline-none cursor-pointer [&>option]:text-stone-900"
              >
                {displayRegions.map(region => (
                  <option key={region.id} value={region.id}>
                    {region.city} {region.district}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <form onSubmit={handleSearchSubmit} className="relative">
            <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
            <input
              type="text"
              placeholder="품목을 검색해보세요 (예: 페트병, 배달 용기)"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full pl-12 pr-28 py-4 bg-white rounded-2xl focus:outline-none focus:ring-4 focus:ring-emerald-400/30 text-stone-900 placeholder:text-stone-400 font-medium"
            />
            <button
              type="submit"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 px-5 py-2.5 bg-emerald-700 text-white rounded-xl font-bold hover:bg-emerald-800 transition-colors text-sm"
            >
              검색
            </button>
          </form>

          <div className="relative mt-4 flex flex-wrap gap-2">
            {mockPopularItems.map((item) => (
              <button
                key={item}
                onClick={() => handleQuickSearch(item)}
                className="px-3.5 py-1.5 bg-emerald-900/50 border border-emerald-800 rounded-full text-[13px] font-medium text-emerald-100/80 hover:bg-emerald-800 hover:text-white transition-colors"
              >
                {item}
              </button>
            ))}
          </div>
        </section>

        {/* 카테고리 섹션 */}
        <section className="mb-12">
          <div className="flex items-baseline justify-between mb-5 px-1">
            <h3 className="font-bold text-stone-900 text-xl tracking-tight">카테고리별 안내</h3>
            <p className="text-sm text-stone-400">품목을 눌러 배출 방법을 확인하세요</p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {mockCategories.map((category) => (
              <button
                key={category.id}
                onClick={() => onCategorySelect(category)}
                className="group bg-white p-5 rounded-2xl border border-stone-200/80 hover:border-emerald-600 hover:shadow-[0_4px_20px_-4px_rgba(5,150,105,0.15)] transition-all text-left"
              >
                <div className={`w-12 h-12 rounded-xl ${category.color} flex items-center justify-center text-2xl mb-3.5`}>
                  {category.icon}
                </div>
                <h4 className="text-stone-900 font-bold mb-0.5 group-hover:text-emerald-800 transition-colors">{category.name}</h4>
                <p className="text-xs text-stone-500 leading-relaxed line-clamp-1">{category.description}</p>
              </button>
            ))}
          </div>
        </section>

        {/* 하단 버튼 섹션 */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button
            onClick={onGoToQA}
            className="flex items-center justify-between p-5 bg-white border border-stone-200/80 rounded-2xl hover:border-emerald-600 hover:shadow-[0_4px_20px_-4px_rgba(5,150,105,0.15)] transition-all text-left group"
          >
            <div className="flex items-center gap-4">
              <div className="w-11 h-11 bg-emerald-50 rounded-xl flex items-center justify-center">
                <HelpCircle className="w-5 h-5 text-emerald-700" />
              </div>
              <div>
                <h4 className="font-bold text-stone-900">Q&A 게시판</h4>
                <p className="text-xs text-stone-500 mt-0.5">분리수거 질문을 남겨보세요</p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-stone-300 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition-all" />
          </button>

          <button
            onClick={onGoToMyFeedback}
            className="flex items-center justify-between p-5 bg-white border border-stone-200/80 rounded-2xl hover:border-emerald-600 hover:shadow-[0_4px_20px_-4px_rgba(5,150,105,0.15)] transition-all text-left group"
          >
            <div className="flex items-center gap-4">
              <div className="w-11 h-11 bg-stone-100 rounded-xl flex items-center justify-center group-hover:bg-emerald-50 transition-colors">
                <MessageSquare className="w-5 h-5 text-stone-500 group-hover:text-emerald-700 transition-colors" />
              </div>
              <div>
                <h4 className="font-bold text-stone-900">내 활동 확인</h4>
                <p className="text-xs text-stone-500 mt-0.5">남긴 피드백을 확인하세요</p>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-stone-300 group-hover:text-emerald-700 group-hover:translate-x-0.5 transition-all" />
          </button>
        </section>

        <footer className="mt-14 text-center">
          <p className="text-stone-400 text-xs">© 2026 RecycleMap Project. 공공데이터 활용</p>
        </footer>
      </main>
    </div>
  );
}