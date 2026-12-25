import { useEffect, useRef } from 'react';
import 'ol/ol.css';
import Map from 'ol/Map';
import View from 'ol/View';
import Feature from 'ol/Feature';
import TileLayer from 'ol/layer/Tile';
import OSM from 'ol/source/OSM';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { LineString, Point } from 'ol/geom';
import { fromLonLat } from 'ol/proj';
import { Circle as CircleStyle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import { createEmpty, extend, isEmpty } from 'ol/extent';
import districtsGeo from '../../data/districts.json';
import type { Dispatch, LatLng } from '../types';

export interface RouteLine {
  dispatch: Dispatch;
  depot: LatLng | null; // vehicle.depot(§4c-1), 없으면 차량 목록에서 붙여 준다
  color: string;
}

interface RouteMapProps {
  routes: RouteLine[];
  selectedId: number | null; // null이면 모든 경로를 같은 굵기로
}

const xy = (p: LatLng) => fromLonLat([p.lng, p.lat]);
const placeKey = (p: LatLng) => `${p.lat},${p.lng}`;

// 같은 자리의 이름표를 하나로 합친다. 차고는 같은 회사 차량이, 정지점은 같은 배출 회사의 인계서가 자리를 함께 쓴다.
function mergeLabels(items: Array<{ at: LatLng; label: string }>): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const { at, label } of items) {
    const k = placeKey(at);
    merged[k] = merged[k] ? `${merged[k]}·${label}` : label;
  }
  return merged;
}

/**
 * 배차 경로 지도. OpenLayers + OSM(§4b-4).
 *  - 배경: OSM 타일 + 행정구 경계(src/data/districts.json)를 옅게
 *  - 경로: 차고(■) → 정지점(seq 번호 ●) → 처리시설(★). 차량별 색, 선택한 배차만 진하게
 */
export function RouteMap({ routes, selectedId }: RouteMapProps) {
  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Map | undefined>(undefined);
  const routeSource = useRef(new VectorSource());

  useEffect(() => {
    if (!mapDiv.current || mapRef.current) return;
    const districts = new VectorLayer({
      source: new VectorSource({
        features: new GeoJSON().readFeatures(districtsGeo, { featureProjection: 'EPSG:3857' }),
      }),
      style: new Style({
        fill: new Fill({ color: 'rgba(16,185,129,0.06)' }),
        stroke: new Stroke({ color: 'rgba(16,185,129,0.45)', width: 1 }),
      }),
    });
    const map = new Map({
      target: mapDiv.current,
      layers: [new TileLayer({ source: new OSM() }), districts, new VectorLayer({ source: routeSource.current })],
      view: new View({ center: fromLonLat([127.05, 37.24]), zoom: 11 }),
      controls: [],
    });
    mapRef.current = map;
    requestAnimationFrame(() => map.updateSize());
    const ro = new ResizeObserver(() => map.updateSize());
    ro.observe(mapDiv.current);
    return () => {
      ro.disconnect();
      map.setTarget(undefined);
      mapRef.current = undefined;
    };
  }, []);

  useEffect(() => {
    const src = routeSource.current;
    src.clear();
    const extent = createEmpty();
    // 선택한 경로를 맨 위에 그리도록 뒤에 넣는다
    const ordered = [...routes].sort((a, b) => Number(a.dispatch.id === selectedId) - Number(b.dispatch.id === selectedId));
    const depotLabels = mergeLabels(
      routes
        .filter((r) => selectedId === null || selectedId === r.dispatch.id)
        .flatMap((r) => (r.depot ? [{ at: r.depot, label: r.dispatch.vehicle.plate }] : [])),
    );
    for (const r of ordered) {
      const d = r.dispatch;
      const stopLabels = mergeLabels(d.stops.map((s) => ({ at: s, label: String(s.seq) })));
      const focus = selectedId === null || selectedId === d.id;
      const alpha = focus ? 1 : 0.25;
      const points: LatLng[] = [...(r.depot ? [r.depot] : []), ...d.stops, d.processor];
      if (points.length >= 2) {
        const line = new Feature(new LineString(points.map(xy)));
        line.setStyle(
          new Style({
            stroke: new Stroke({ color: withAlpha(r.color, alpha), width: focus ? 4 : 2, lineDash: focus ? undefined : [6, 6] }),
          }),
        );
        src.addFeature(line);
      }
      if (r.depot) {
        const f = new Feature(new Point(xy(r.depot)));
        f.setStyle(
          new Style({
            image: new RegularShape({
              points: 4,
              radius: focus ? 9 : 6,
              angle: Math.PI / 4,
              fill: new Fill({ color: withAlpha(r.color, alpha) }),
              stroke: new Stroke({ color: '#fff', width: 2 }),
            }),
            text: focus
              ? new Text({
                  text: `차고 ${depotLabels[placeKey(r.depot)]}`,
                  offsetY: -16,
                  font: 'bold 11px sans-serif',
                  fill: new Fill({ color: '#111827' }),
                  stroke: new Stroke({ color: '#fff', width: 3 }),
                })
              : undefined,
          }),
        );
        src.addFeature(f);
      }
      for (const s of d.stops) {
        const label = stopLabels[placeKey(s)];
        const f = new Feature(new Point(xy(s)));
        f.setStyle(
          new Style({
            image: new CircleStyle({
              radius: focus ? (label.length > 2 ? 13 : 10) : 6,
              fill: new Fill({ color: withAlpha(r.color, alpha) }),
              stroke: new Stroke({ color: '#fff', width: 2 }),
            }),
            text: focus
              ? new Text({ text: label, font: 'bold 11px sans-serif', fill: new Fill({ color: '#fff' }) })
              : undefined,
          }),
        );
        src.addFeature(f);
      }
      if (focus) [r.depot, ...d.stops, d.processor].forEach((p) => p && extend(extent, new Point(xy(p)).getExtent()));
    }
    // 처리시설(여러 경로가 같은 곳일 수 있어 한 번만)
    const seen = new Set<number>();
    for (const r of routes) {
      const p = r.dispatch.processor;
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const f = new Feature(new Point(xy(p)));
      f.setStyle(
        new Style({
          image: new RegularShape({
            points: 5,
            radius: 12,
            radius2: 5,
            fill: new Fill({ color: '#111827' }),
            stroke: new Stroke({ color: '#fff', width: 2 }),
          }),
          text: new Text({
            text: `처리 ${p.name}`,
            offsetY: -18,
            font: 'bold 12px sans-serif',
            fill: new Fill({ color: '#111827' }),
            stroke: new Stroke({ color: '#fff', width: 3 }),
          }),
        }),
      );
      src.addFeature(f);
    }
    const map = mapRef.current;
    if (map && !isEmpty(extent)) {
      map.updateSize();
      map.getView().fit(extent, { padding: [40, 40, 40, 40], duration: 400, maxZoom: 14 });
    }
  }, [routes, selectedId]);

  return <div ref={mapDiv} className="w-full h-[460px] rounded-2xl overflow-hidden bg-emerald-50" />;
}

function withAlpha(hex: string, alpha: number): string {
  if (alpha >= 1) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
