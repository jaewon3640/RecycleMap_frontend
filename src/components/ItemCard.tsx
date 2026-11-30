import { useState, useEffect } from 'react';
import { ChevronDown, ChevronUp, AlertTriangle, Calendar, Flag, Droplets } from 'lucide-react';
import api from '../api';

// 백엔드 Category enum → 화면 표시용 한글 라벨
const CATEGORY_LABELS: Record<string, string> = {
  PLASTIC: '플라스틱',
  PAPER: '종이',
  STEEL: '캔/고철',
  GLASS: '유리',
  WRAP: '비닐',
  STYROFOAM: '스티로폼',
  FOOD: '음식물',
  GENERAL: '일반쓰레기',
  ETC: '기타',
};

// Props 타입 정의 (any 대신 인터페이스 권장)
interface ItemCardProps {
  item: {
    id: number;
    itemName: string;
    category: string;
    method?: string;
    disposal_method?: string;
    treatment?: string;
    caution?: string;
  };
  regionId: number;
  onFeedback: (id: number) => void;
}

export function ItemCard({ item, regionId, onFeedback }: ItemCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [schedule, setSchedule] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const splitData = (text: string | undefined) => {
    if (!text) return [];

    // 줄바꿈으로 구분된 경우
    if (text.includes('\n')) {
      return text.split('\n').map(s => s.trim()).filter(s => s !== "");
    }

    // "N단계" 패턴으로 구분된 경우 → 구분자 자체를 기준으로 split
    if (/\d+단계/.test(text)) {
      return text
        .split(/\d+단계[.．:：]?\s*/)
        .filter(s => s.trim() !== "")
        .map(s => s.trim());
    }

    return [text];
  };

  useEffect(() => {
    // 카드가 열릴 때만 API 호출
    if (!isExpanded || !regionId || !item.category) return;

    setLoading(true);
    api.get('/api/schedules/disposalOne', {
      params: {
        regionId: Number(regionId),
        category: item.category.trim().toUpperCase()
      }
    })
    .then(response => {
      setSchedule(response.data);
    })
    .catch(err => {
      console.error("스케줄 로딩 실패:", err.response?.data || err.message);
    })
    .finally(() => setLoading(false));

  }, [isExpanded, regionId, item.category]);

  return (
    <div className={`bg-white rounded-2xl border overflow-hidden transition-all ${isExpanded ? 'border-emerald-600 shadow-[0_4px_20px_-4px_rgba(5,150,105,0.15)]' : 'border-stone-200/80 hover:border-emerald-600/50'}`}>
      {/* 1. 헤더 영역 (클릭 시 확장) */}
      <button
        onClick={() => setIsExpanded(!isExpanded)}
        className="w-full px-5 py-4 flex items-center justify-between hover:bg-stone-50/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <div className="bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-md text-xs font-bold">
            {CATEGORY_LABELS[item.category] ?? item.category}
          </div>
          <h3 className="font-bold text-stone-900">{item.itemName}</h3>
        </div>
        {isExpanded
          ? <ChevronUp className="w-5 h-5 text-emerald-700" />
          : <ChevronDown className="w-5 h-5 text-stone-300" />}
      </button>

      {isExpanded && (
        <div className="px-5 pb-5 animate-in fade-in slide-in-from-top-2 duration-300">

          {/* 2. 배출 일정 섹션 */}
          <div className="bg-emerald-950 rounded-xl p-4 mb-5 flex items-start gap-3">
            <Calendar className="w-5 h-5 text-emerald-400 mt-0.5 flex-shrink-0" />
            <div>
              <p className="text-emerald-400 font-bold text-xs tracking-wide uppercase mb-1">배출 일정</p>
              {loading ? (
                <p className="text-emerald-100/70 text-sm animate-pulse">일정을 불러오는 중...</p>
              ) : schedule ? (
                <p className="text-white text-sm leading-relaxed">
                  <span className="font-semibold">{schedule.regionName}</span> 지역은{' '}
                  <span className="font-bold text-emerald-300">{schedule.dayOfWeek}</span>에 배출합니다.
                </p>
              ) : (
                <p className="text-emerald-100/60 text-sm">등록된 배출 일정 정보가 없습니다.</p>
              )}
            </div>
          </div>

          {/* 3. 배출 방법 */}
          <div className="mb-5">
            <h4 className="text-stone-400 font-bold mb-3 text-xs tracking-wide uppercase">배출 방법</h4>
            <div className="space-y-0">
              {/* API 응답 필드명이 method 혹은 disposal_method인 경우 모두 대응 */}
              {splitData(item.disposal_method || item.method).map((step, idx, arr) => (
                <div key={idx} className="flex gap-3">
                  {/* 단계 번호 + 연결선 (타임라인) */}
                  <div className="flex flex-col items-center">
                    <span className="flex-shrink-0 w-6 h-6 bg-white border-2 border-emerald-600 text-emerald-700 rounded-full flex items-center justify-center text-[11px] font-bold">
                      {idx + 1}
                    </span>
                    {idx < arr.length - 1 && <span className="w-px flex-1 bg-emerald-200 my-1"></span>}
                  </div>
                  <p className="text-stone-700 text-sm leading-relaxed pb-4">{step}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 3-1. 전처리 방법 (배출 전 준비) */}
          {item.treatment && (
            <div className="bg-stone-50 border border-stone-200/80 rounded-xl p-4 mb-4 flex items-start gap-3">
              <Droplets className="w-4 h-4 text-emerald-700 mt-0.5 flex-shrink-0" />
              <div>
                <p className="text-stone-900 font-bold text-sm mb-1">배출 전 준비</p>
                <p className="text-stone-600 text-sm leading-relaxed">{item.treatment}</p>
              </div>
            </div>
          )}

          {/* 4. 주의사항 */}
          {item.caution && (
            <div className="bg-amber-50 border border-amber-200/70 rounded-xl p-4 mb-4">
              <div className="flex items-start gap-2 mb-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5" />
                <span className="font-bold text-amber-900 text-sm">이것만은 주의하세요</span>
              </div>
              <ul className="space-y-1.5 ml-6">
                {splitData(item.caution).map((warn, idx) => (
                  <li key={idx} className="text-[13px] text-amber-800 list-disc leading-relaxed">{warn}</li>
                ))}
              </ul>
            </div>
          )}

          {/* 5. 신고 버튼 */}
          <div className="pt-3 border-t border-stone-100">
            <button
              onClick={(e) => {
                e.stopPropagation();
                // ⭐ 부모로부터 받은 item.id를 안전하게 전달
                if (item.id) {
                  onFeedback(item.id);
                } else {
                  console.warn("아이템 ID가 없습니다.");
                }
              }}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-stone-400 hover:bg-red-50 hover:text-red-600 rounded-xl transition-colors text-xs font-semibold"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>잘못된 정보 신고하기</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}