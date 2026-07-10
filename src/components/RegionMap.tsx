import { useEffect, useRef } from 'react';
import 'ol/ol.css';
import Map from 'ol/Map';
import View from 'ol/View';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { Style, Fill, Stroke, Text } from 'ol/style';
import { createEmpty, extend } from 'ol/extent';
import type { FeatureLike } from 'ol/Feature';
import { Region } from '../App';
import districtsGeo from '../data/districts.json';

interface RegionMapProps {
  regions: Region[];
  selectedDbId: number | null;
  activeCity: string;
  onSelect: (region: Region) => void;
}

/**
 * OpenLayers 기반 행정구 경계 지도.
 *  - 경계 데이터: 통계청 시군구 GeoJSON(WGS84)에서 대상 9개 구만 추출·단순화(src/data/districts.json).
 *  - 구를 클릭하면 city+district 로 백엔드 region 을 매칭해 선택(기존 SVG 장식 지도 대체).
 */
export function RegionMap({ regions, selectedDbId, activeCity, onSelect }: RegionMapProps) {
  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map>();
  const vectorRef = useRef<VectorLayer<VectorSource>>();
  // 스타일/클릭 핸들러가 최신 props 를 읽도록 ref 로 보관(stale closure 방지)
  const stateRef = useRef({ regions, selectedDbId, activeCity, onSelect });
  stateRef.current = { regions, selectedDbId, activeCity, onSelect };

  // 지도 1회 초기화
  useEffect(() => {
    if (!mapDiv.current || mapRef.current) return;

    const source = new VectorSource({
      features: new GeoJSON().readFeatures(districtsGeo, {
        featureProjection: 'EPSG:3857', // GeoJSON 은 4326 → 지도(OSM)는 3857
      }),
    });

    const styleFn = (feature: FeatureLike) => {
      const { selectedDbId, regions, activeCity } = stateRef.current;
      const city = feature.get('city');
      const district = feature.get('district');
      const selected = regions.find((r) => r.dbId === selectedDbId);
      const isSel = !!selected && selected.city === city && selected.district === district;
      const dim = !!activeCity && city !== activeCity; // 다른 도시는 흐리게

      return new Style({
        fill: new Fill({
          color: isSel ? 'rgba(5,150,105,0.65)' : dim ? 'rgba(16,185,129,0.08)' : 'rgba(16,185,129,0.28)',
        }),
        stroke: new Stroke({ color: isSel ? '#065f46' : '#10b981', width: isSel ? 3 : 1.5 }),
        text: new Text({
          text: district,
          font: 'bold 13px sans-serif',
          fill: new Fill({ color: isSel ? '#ffffff' : '#065f46' }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.85)', width: 2 }),
        }),
      });
    };

    const vector = new VectorLayer({ source, style: styleFn });
    vectorRef.current = vector;

    const map = new Map({
      target: mapDiv.current,
      layers: [new TileLayer({ source: new OSM() }), vector],
      view: new View({ center: [0, 0], zoom: 2 }),
      controls: [],
    });
    mapRef.current = map;

    // 컨테이너가 레이아웃되기 전 init 되면 캔버스가 0px → 흰 화면.
    //   rAF 로 1회 보정 + ResizeObserver 로 이후 크기 변화에도 반영.
    requestAnimationFrame(() => map.updateSize());
    const ro = new ResizeObserver(() => map.updateSize());
    ro.observe(mapDiv.current);

    map.on('singleclick', (evt) => {
      map.forEachFeatureAtPixel(evt.pixel, (feat) => {
        const { regions, onSelect } = stateRef.current;
        const region = regions.find(
          (r) => r.city === feat.get('city') && r.district === feat.get('district'),
        );
        if (region) onSelect(region);
        return true; // 첫 피처에서 중단
      });
    });

    map.on('pointermove', (evt) => {
      map.getTargetElement().style.cursor = map.hasFeatureAtPixel(evt.pixel) ? 'pointer' : '';
    });

    return () => {
      ro.disconnect();
      map.setTarget(undefined);
      mapRef.current = undefined;
    };
  }, []);

  // 선택/지역목록 변경 → 다시 그리기
  useEffect(() => {
    vectorRef.current?.changed();
  }, [selectedDbId, regions]);

  // 활성 도시 변경 → 해당 도시 구들로 화면 맞춤(fit)
  useEffect(() => {
    const map = mapRef.current;
    const vector = vectorRef.current;
    if (!map || !vector) return;
    vector.changed();
    const src = vector.getSource();
    if (!src) return;

    const all = src.getFeatures();
    const target = all.filter((f) => f.get('city') === activeCity);
    const feats = target.length ? target : all;
    if (!feats.length) return;

    const extent = createEmpty();
    feats.forEach((f) => extend(extent, f.getGeometry()!.getExtent()));
    map.updateSize();
    map.getView().fit(extent, { padding: [24, 24, 24, 24], duration: 500, maxZoom: 13 });
  }, [activeCity]);

  // 명시적 고정 높이(부모 flex 안에서 h-full 이 0 으로 무너지는 것 방지)
  return <div ref={mapDiv} className="w-full h-[440px] rounded-2xl overflow-hidden bg-emerald-50" />;
}
