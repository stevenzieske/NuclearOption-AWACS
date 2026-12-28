import { useEffect, useRef, useState } from 'preact/hooks';
import { altitude, blockAt, distance, groups, isAir, NM, place, scatter, speed, type MapPicture, type Picture, type Point, type Track, pinch, reach, type Fingers } from './scope.ts';
import { framePath, ICONS } from './symbols.ts';

export type View = { x: number; z: number; range: number; follow: boolean };
export type Show = { ground: boolean; buildings: boolean; neutral: boolean; blocks: boolean; groups: boolean; rings: boolean };

export const shows = (t: Track, show: Show) =>
  (show.neutral || t.side !== 'neutral') && (show.ground || (t.kind !== 'vehicle' && t.kind !== 'other')) && (show.buildings || t.kind !== 'building');

const hasBlock = (t: Track) => isAir(t) || t.kind === 'missile' || t.kind === 'ship';
const BLOCK = { w: 96, h: 40 };

type Props = {
  picture: Picture;
  map: MapPicture | null;
  view: View;
  onView: (view: View) => void;
  show: Show;
  brightness: number;
  /** Seconds of flight a velocity leader shows; 0 draws none. */
  vector: number;
  metric: boolean;
  /** null: bullseye switched off and you are spawned, so the rings are around your own aircraft. */
  bullseye: Point | null;
  hooked: number | null;
  onPick: (id: number | null, at: Point) => void;
};

export function Scope({ picture, map, view, onView, show, brightness, vector, metric, bullseye, hooked, onPick }: Props) {
  const box = useRef<SVGSVGElement>(null);
  const corners = useRef(new Map<number, number>());
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null);
  // The fingers on the scope, and where they and the view were when the second one came down.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const zoom = useRef<{ from: Fingers; view: View } | null>(null);
  const [{ w, h }, setSize] = useState({ w: 800, h: 600 });

  const me = picture.me === null ? undefined : picture.tracks.get(picture.me);
  const centre = view.follow && me ? me : view;
  // Metres per pixel: the range is the distance from the centre to the nearer edge.
  const mpp = (view.range * NM) / (Math.min(w, h) / 2);
  const px = (p: Point) => ({ x: w / 2 + (p.x - centre.x) / mpp, y: h / 2 - (p.z - centre.z) / mpp });
  const world = (clientX: number, clientY: number): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: centre.x + (clientX - r.left - w / 2) * mpp, z: centre.z - (clientY - r.top - h / 2) * mpp };
  };

  useEffect(() => {
    const seen = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);

  // Preact cannot attach a wheel listener that may stop the page from scrolling.
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => {
    e.preventDefault();
    const range = reach(view.range * (e.deltaY > 0 ? 1.2 : 1 / 1.2));
    onView({ ...view, x: centre.x, z: centre.z, range });
  };
  useEffect(() => {
    const on = (e: WheelEvent) => wheel.current(e);
    box.current!.addEventListener('wheel', on, { passive: false });
    return () => box.current?.removeEventListener('wheel', on);
  }, []);

  const jammed = picture.jam > 0;
  const shown = (t: Track) => {
    const at = px(t);
    const off = scatter(t.id, picture.time, picture.jam);
    return { x: at.x + off.x, y: at.y + off.y };
  };

  // Your own aircraft last, so nothing is drawn over it.
  const tracks = [...picture.tracks.values()].filter((t) => shows(t, show) || t.id === hooked).sort((a, b) => Number(a.id === picture.me) - Number(b.id === picture.me));
  const labelled = tracks
    .filter((t) => (show.blocks && hasBlock(t)) || t.id === hooked)
    .map((t) => ({ id: t.id, ...shown(t) }))
    .filter((t) => t.x > 0 && t.x < w && t.y > 0 && t.y < h)
    .sort((a, b) => Number(b.id === hooked) - Number(a.id === hooked) || a.id - b.id);
  corners.current = place(labelled, corners.current, BLOCK);

  const eye = px(bullseye ?? me!);
  const step = view.range / 4;
  const picturePlace = map && px({ x: -map.width / 2, z: map.height / 2 });

  return (
    <svg
      ref={box}
      class="scope"
      role="img"
      aria-label="Radar scope"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        fingers.current.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        const [a, b] = fingers.current.values();
        // A second finger turns a drag into a zoom, and neither of the two is then a click.
        if (b) {
          drag.current = null;
          zoom.current = { from: [a, b], view: { ...view, x: centre.x, z: centre.z } };
        } else drag.current = { x: e.clientX, y: e.clientY, view: { ...view, x: centre.x, z: centre.z }, moved: false };
      }}
      onPointerMove={(e) => {
        if (fingers.current.has(e.pointerId)) {
          const r = e.currentTarget.getBoundingClientRect();
          fingers.current.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
        }
        if (zoom.current) {
          const [a, b] = fingers.current.values();
          if (!b) return;
          const next = pinch(zoom.current.view, zoom.current.from, [a, b], { w, h });
          // While the scope follows you, two fingers change the range only.
          return onView(view.follow && me ? { ...view, range: next.range } : { ...next, follow: false });
        }
        const d = drag.current;
        if (!d) return;
        d.moved ||= Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4;
        if (d.moved) onView({ ...d.view, follow: false, x: d.view.x - (e.clientX - d.x) * mpp, z: d.view.z + (e.clientY - d.y) * mpp });
      }}
      onPointerCancel={(e) => {
        fingers.current.delete(e.pointerId);
        zoom.current = drag.current = null;
      }}
      onPointerUp={(e) => {
        fingers.current.delete(e.pointerId);
        zoom.current = null;
        const d = drag.current;
        drag.current = null;
        if (!d || d.moved) return;
        const at = world(e.clientX, e.clientY);
        const [near] = tracks
          .map((t) => ({ id: t.id, far: Math.hypot(t.x - at.x, t.z - at.z) / mpp }))
          .filter((t) => t.far < (e.pointerType === 'touch' ? 24 : 14))
          .sort((a, b) => a.far - b.far);
        onPick(near?.id ?? null, at);
      }}
    >
      {map && picturePlace && (
        <image class="picture" href={map.image} x={picturePlace.x} y={picturePlace.y} width={map.width / mpp} height={map.height / mpp} preserveAspectRatio="none" opacity={brightness} />
      )}
      {show.rings && (
        <g class="rings">
          {[1, 2, 3, 4].map((i) => (
            <circle cx={eye.x} cy={eye.y} r={(i * step * NM) / mpp} />
          ))}
          {Array.from({ length: 12 }, (_, i) => {
            const a = (i * Math.PI) / 6;
            const r = (4 * step * NM) / mpp + 14;
            return (
              <text x={eye.x + Math.sin(a) * r} y={eye.y - Math.cos(a) * r + 4}>
                {String(i * 30 || 360).padStart(3, '0')}
              </text>
            );
          })}
          <text class="scale" x={eye.x + 4} y={eye.y - (step * NM) / mpp - 4}>
            {distance(step, metric)}
          </text>
        </g>
      )}
      <g class="bullseye" transform={`translate(${eye.x} ${eye.y})`} display={bullseye ? undefined : 'none'}>
        <circle r="10" />
        <circle r="4" />
        <path d="M-14 0H14M0 -14V14" />
      </g>
      {show.groups &&
        !jammed &&
        groups(tracks).map((group) => {
          const at = group.map(px);
          const x = Math.min(...at.map((p) => p.x)) - 16;
          const y = Math.min(...at.map((p) => p.y)) - 18;
          return (
            <g class={`group ${group[0].side}`}>
              <rect x={x} y={y} rx="8" width={Math.max(...at.map((p) => p.x)) + 16 - x} height={Math.max(...at.map((p) => p.y)) + 16 - y} />
              <text x={x + 4} y={y - 3}>
                ×{group.length}
              </text>
            </g>
          );
        })}
      {tracks.map((t) => {
        const at = shown(t);
        const lead = t.speed && t.heading !== undefined ? (t.speed * vector) / mpp : 0;
        const course = ((t.heading ?? 0) * Math.PI) / 180;
        const corner = corners.current.get(t.id);
        const block = corner === undefined ? null : blockAt(at.x, at.y, corner, BLOCK);
        return (
          <g key={t.id} class={`track ${t.side}${jammed ? ' jammed' : t.lost ? ' lost' : ''}${picture.targets.includes(t.id) ? ' target' : ''}${t.id === picture.me ? ' me' : ''}`}>
            {(jammed ? [] : t.history.slice(0, -1)).map((p) => (
              <circle class="history" cx={px(p).x} cy={px(p).y} r="1.5" />
            ))}
            {lead > 0 && !jammed && <line class="leader" x1={at.x} y1={at.y} x2={at.x + Math.sin(course) * lead} y2={at.y - Math.cos(course) * lead} />}
            <g transform={`translate(${at.x} ${at.y})${t.id === picture.me ? ' scale(1.35)' : ''}`}>
              <path class="frame" d={framePath(t.side, t.kind)} />
              <path class="icon" d={ICONS[t.kind]} />
              {t.id === picture.me && <circle class="mine" r="15" />}
              {picture.targets.includes(t.id) && <path class="locked" d="M-14 -8V-14H-8M8 -14H14V-8M14 8V14H8M-8 14H-14V8" />}
              {picture.incoming.includes(t.id) && <circle class="alert" r="17" />}
              {t.id === hooked && <rect class="hook" x="-16" y="-16" width="32" height="32" />}
            </g>
            {block && (
              <text class="block" y={block.y + 11}>
                <tspan x={block.x}>{t.id === picture.me ? 'YOU' : t.id}</tspan>
                <tspan x={block.x} dy="13">
                  {altitude(t.alt, metric)} {t.speed === undefined || jammed ? '---' : speed(t.speed, metric)}
                </tspan>
                <tspan x={block.x} dy="13">
                  {t.name.slice(0, 15)}
                </tspan>
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
