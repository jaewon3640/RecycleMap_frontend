import { useEffect, useState, lazy, Suspense, Component, type ReactNode } from 'react';
import { MapPin, ArrowRight, Check, Map as MapIcon } from 'lucide-react';
import { Region } from '../App';
import api from '../api';
import { fetchRegions } from '../regions';

// 지도 번들(OpenLayers/Cesium)은 무거우므로 지역선택 화면에서만 코드 스플릿 로드
const RegionMap = lazy(() => import('./RegionMap').then((m) => ({ default: m.RegionMap })));
const RegionMap3D = lazy(() => import('./RegionMap3D').then((m) => ({ default: m.RegionMap3D })));

// 지도 로드/렌더 실패가 화면 전체를 흰 화면으로 죽이지 않도록 격리(+우측 목록으로 대체 가능)
class MapBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    console.error('지도 로드 실패:', err);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

interface RegionSelectProps {
  onRegionSelect: (region: Region) => void;
  userName?: string;
}

export function RegionSelect({ onRegionSelect, userName }: RegionSelectProps) {
  const [regions, setRegions] = useState<Region[]>([]);
  const [activeCity, setActiveCity] = useState<string>('');
  const [selectedDbId, setSelectedDbId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [mapMode, setMapMode] = useState<'2d' | '3d'>('2d'); // OpenLayers(2D) / Cesium(3D) 전환

  // 지역 목록은 백엔드(GET /api/regions)에서 로드 → 하드코딩 dbId 제거
  useEffect(() => {
    fetchRegions()
      .then((rs) => {
        setRegions(rs);
        if (rs.length > 0) setActiveCity(rs[0].city);
      })
      .catch((err) => {
        console.error('지역 목록 로드 실패:', err);
      })
      .finally(() => setLoading(false));
  }, []);

  const cities = Array.from(new Set(regions.map((r) => r.city)));
  const cityRegions = regions.filter((r) => r.city === activeCity);
  const selected = regions.find((r) => r.dbId === selectedDbId) ?? null;

  const handleConfirm = async () => {
    if (!selected) return;
    try {
      // regionId(PK)를 함께 보내 백엔드가 중복 region 생성 없이 바로 링크
      await api.post('/api/user/region', {
        regionId: selected.dbId,
        city: selected.city,
        district: selected.district,
      });
      onRegionSelect(selected);
    } catch (err) {
      console.error('지역 저장 실패:', err);
      alert('지역 정보를 저장하는 중 오류가 발생했습니다.');
    }
  };

  const handleCityChange = (city: string) => {
    setActiveCity(city);
    setSelectedDbId(null);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-50 to-emerald-50 relative overflow-hidden p-6">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-12 h-12 bg-white rounded-xl shadow-sm mb-4">
            <MapIcon className="text-green-600" />
          </div>
          <h2 className="text-3xl font-bold text-gray-900">지역을 선택해주세요</h2>
          {userName && <p className="text-gray-500 mt-2">{userName}님, 반갑습니다!</p>}
        </div>

        {loading ? (
          <p className="text-center text-gray-400 py-20">지역 목록을 불러오는 중...</p>
        ) : regions.length === 0 ? (
          <p className="text-center text-red-400 py-20">
            지역 목록을 불러오지 못했습니다. 잠시 후 다시 시도해주세요.
          </p>
        ) : (
          <>
            {/* 도시 선택 탭 */}
            <div className="flex justify-center gap-4 mb-10">
              {cities.map((city) => (
                <button
                  key={city}
                  onClick={() => handleCityChange(city)}
                  className={`px-8 py-3 rounded-full font-bold transition-all ${
                    activeCity === city
                      ? 'bg-green-600 text-white shadow-lg scale-105'
                      : 'bg-white text-gray-500 hover:bg-green-50'
                  }`}
                >
                  {city}
                </button>
              ))}
            </div>

            <div className="grid lg:grid-cols-5 gap-10 items-start">
              {/* 지도 영역 (2D=OpenLayers / 3D=Cesium, 실제 행정구 경계) */}
              <div className="lg:col-span-3 bg-white/80 backdrop-blur-md rounded-3xl p-2 shadow-xl border border-white">
                {/* 2D / 3D 전환 토글 */}
                <div className="flex justify-end mb-2">
                  <div className="inline-flex bg-gray-100 rounded-full p-1 gap-1">
                    {(['2d', '3d'] as const).map((mode) => (
                      <button
                        key={mode}
                        onClick={() => setMapMode(mode)}
                        className={`px-4 py-1.5 rounded-full text-sm font-bold transition-all ${
                          mapMode === mode ? 'bg-green-600 text-white shadow' : 'text-gray-500 hover:text-green-600'
                        }`}
                      >
                        {mode === '2d' ? '2D 지도' : '3D 지도'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* key={mapMode}: 모드 전환 시 바운더리/지도 인스턴스 재생성 */}
                <MapBoundary key={mapMode} fallback={
                  <div className="w-full text-center text-gray-400 py-32">
                    <MapIcon className="mx-auto mb-2" size={48} />
                    <p className="text-sm">지도를 표시할 수 없습니다. 오른쪽 목록에서 선택하세요.</p>
                  </div>
                }>
                  <Suspense fallback={
                    <div className="w-full text-center text-gray-300 py-32">
                      <MapIcon className="mx-auto mb-2" size={48} />
                      <p className="text-sm">지도를 불러오는 중...</p>
                    </div>
                  }>
                    {mapMode === '3d' ? (
                      <RegionMap3D
                        regions={regions}
                        selectedDbId={selectedDbId}
                        activeCity={activeCity}
                        onSelect={(r) => { setActiveCity(r.city); setSelectedDbId(r.dbId); }}
                      />
                    ) : (
                      <RegionMap
                        regions={regions}
                        selectedDbId={selectedDbId}
                        activeCity={activeCity}
                        onSelect={(r) => { setActiveCity(r.city); setSelectedDbId(r.dbId); }}
                      />
                    )}
                  </Suspense>
                </MapBoundary>
              </div>

              {/* 리스트 영역 */}
              <div className="lg:col-span-2 space-y-3">
                <p className="text-sm font-bold text-gray-400 mb-2 px-2 uppercase tracking-wider">Select District</p>
                {cityRegions.map((region) => (
                  <button
                    key={region.dbId}
                    onClick={() => setSelectedDbId(region.dbId)}
                    className={`w-full p-5 rounded-2xl border-2 transition-all flex items-center justify-between ${
                      selectedDbId === region.dbId
                        ? 'bg-green-600 border-green-700 text-white shadow-md'
                        : 'bg-white border-gray-100 hover:border-green-200'
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <MapPin size={20} className={selectedDbId === region.dbId ? 'text-white' : 'text-green-600'} />
                      <span className="font-bold">{region.district}</span>
                    </div>
                    {selectedDbId === region.dbId && <Check size={18} />}
                  </button>
                ))}

                <button
                  onClick={handleConfirm}
                  disabled={!selected}
                  className={`w-full py-5 rounded-2xl font-bold transition-all flex items-center justify-center gap-2 mt-6 ${
                    selected ? 'bg-gray-900 text-white shadow-xl hover:bg-black' : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  선택 완료 <ArrowRight size={20} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
