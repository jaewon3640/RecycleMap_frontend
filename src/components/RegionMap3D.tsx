import { useEffect, useRef } from 'react';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import {
  Viewer,
  ImageryLayer,
  OpenStreetMapImageryProvider,
  GeoJsonDataSource,
  Color,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Ion,
} from 'cesium';
import { Region } from '../App';
import districtsGeo from '../data/districts.json';

// Cesium Ion(유료/토큰) 자산을 쓰지 않고 OSM imagery 만 사용 → 토큰 불필요
Ion.defaultAccessToken = '';

interface RegionMap3DProps {
  regions: Region[];
  selectedDbId: number | null;
  activeCity: string;
  onSelect: (region: Region) => void;
}

const FILL = Color.fromCssColorString('#10b981').withAlpha(0.55);
const FILL_SEL = Color.fromCssColorString('#047857').withAlpha(0.92);
const FILL_DIM = Color.fromCssColorString('#10b981').withAlpha(0.18);

/**
 * Cesium 기반 3D 행정구 지도(디지털트윈 느낌).
 *  - OpenLayers(2D)와 동일한 districts.json 을 재사용하되, 폴리곤을 높이로 압출(extrude).
 *  - 구 클릭 시 city+district 로 region 매칭(2D 지도와 동일 인터페이스).
 */
export function RegionMap3D({ regions, selectedDbId, activeCity, onSelect }: RegionMap3DProps) {
  const div = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer>();
  const dsRef = useRef<GeoJsonDataSource>();
  // 핸들러/restyle 가 최신 props 를 읽도록 ref 보관(stale closure 방지)
  const stateRef = useRef({ regions, selectedDbId, activeCity, onSelect });
  stateRef.current = { regions, selectedDbId, activeCity, onSelect };

  // 선택/활성도시 상태에 맞춰 색·압출높이 갱신
  const restyle = () => {
    const ds = dsRef.current;
    if (!ds) return;
    const { selectedDbId, regions, activeCity } = stateRef.current;
    const selected = regions.find((r) => r.dbId === selectedDbId);
    ds.entities.values.forEach((e: any) => {
      if (!e.polygon || !e.properties) return;
      const city = e.properties.city?.getValue();
      const district = e.properties.district?.getValue();
      const isSel = !!selected && selected.city === city && selected.district === district;
      const dim = !!activeCity && city !== activeCity;
      e.polygon.material = isSel ? FILL_SEL : dim ? FILL_DIM : FILL;
      e.polygon.extrudedHeight = isSel ? 3000 : 1500; // 선택 구는 더 높게
    });
  };

  const flyToCity = (city: string) => {
    const viewer = viewerRef.current;
    const ds = dsRef.current;
    if (!viewer || !ds) return;
    const ents = ds.entities.values.filter((e: any) => e.properties?.city?.getValue() === city);
    viewer.flyTo(ents.length ? ents : ds.entities.values, { duration: 1.2 }).catch(() => {});
  };

  // 1회 초기화
  useEffect(() => {
    if (!div.current || viewerRef.current) return;
    let cancelled = false;

    const viewer = new Viewer(div.current, {
      // Ion 대신 OSM 타일을 베이스 레이어로
      baseLayer: new ImageryLayer(new OpenStreetMapImageryProvider({ url: 'https://tile.openstreetmap.org/' })),
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
    });
    viewer.scene.globe.depthTestAgainstTerrain = false;
    viewerRef.current = viewer;

    GeoJsonDataSource.load(districtsGeo, { clampToGround: false }).then((ds) => {
      if (cancelled) return;
      ds.entities.values.forEach((e: any) => {
        if (!e.polygon) return;
        e.polygon.height = 0;
        e.polygon.outline = true;
        e.polygon.outlineColor = Color.WHITE;
      });
      viewer.dataSources.add(ds);
      dsRef.current = ds;
      restyle();
      flyToCity(stateRef.current.activeCity);
    });

    // 구 클릭 → region 매칭 → 선택
    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((m: any) => {
      const picked = viewer.scene.pick(m.position);
      if (picked?.id?.properties) {
        const { regions, onSelect } = stateRef.current;
        const city = picked.id.properties.city?.getValue();
        const district = picked.id.properties.district?.getValue();
        const region = regions.find((r) => r.city === city && r.district === district);
        if (region) onSelect(region);
      }
    }, ScreenSpaceEventType.LEFT_CLICK);

    return () => {
      cancelled = true;
      handler.destroy();
      viewer.destroy();
      viewerRef.current = undefined;
      dsRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    restyle();
  }, [selectedDbId, regions]);

  useEffect(() => {
    restyle();
    flyToCity(activeCity);
  }, [activeCity]);

  return <div ref={div} className="w-full h-[440px] rounded-2xl overflow-hidden" />;
}
