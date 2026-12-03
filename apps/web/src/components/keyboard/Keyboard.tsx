'use client';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  useKeyboardStore, selectLayout,
  selectHeatmapEnabled, selectShowFingerColors,
  selectHoveredKeyId, selectHeatmapData,
} from '@/store/keyboardStore';
import { Row } from './Row';
import { useSettingsStore } from '@/store/settingsStore';
import type { KeyboardLayout } from '@keystra/shared';

interface KeyboardProps {
  className?:     string;
  /** Override layout — if omitted, fetches /layouts/qwerty-ansi.json */
  layout?:        KeyboardLayout;
  /**
   * Inject custom controls below the SVG.
   * Pass `null` to suppress the default control strip entirely.
   * Omit (undefined) to show the default live-mode controls.
   */
  controlsSlot?:  React.ReactNode | null;
}

export function Keyboard({ className, layout: layoutProp, controlsSlot }: KeyboardProps) {
  const setLayout          = useKeyboardStore((s) => s.setLayout);
  const toggleHeatmap      = useKeyboardStore((s) => s.toggleHeatmap);
  const toggleFingerColors = useKeyboardStore((s) => s.toggleFingerColors);
  const layout             = useKeyboardStore(selectLayout);
  const heatmapEnabled     = useKeyboardStore(selectHeatmapEnabled);
  const showFingerColors   = useKeyboardStore(selectShowFingerColors);
  const hoveredKeyId       = useKeyboardStore(selectHoveredKeyId);
  const heatmapData        = useKeyboardStore(selectHeatmapData);
  const keyboardLayout     = useSettingsStore((s) => s.keyboardLayout);

  // Track raw mouse position relative to the wrapper div for tooltip placement
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMousePos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, []);

  // Resolve hovered key's analytics data and display label for the tooltip
  const hoveredKd  = hoveredKeyId ? heatmapData[hoveredKeyId] : null;
  const hoveredDef = React.useMemo(
    () => hoveredKeyId && layout ? layout.keys.find((k) => k.id === hoveredKeyId) ?? null : null,
    [hoveredKeyId, layout],
  );

  // Load selected layout (qwerty | dvorak | colemak) whenever layout preference changes
  useEffect(() => {
    if (layoutProp) { setLayout(layoutProp); return; }
    const targetId = `${keyboardLayout}-ansi-104`;
    if (layout?.id === targetId) return;
    let cancelled = false;
    fetch(`/layouts/${keyboardLayout}-ansi.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`Layout fetch failed (${r.status})`);
        return r.json();
      })
      .then((data: KeyboardLayout) => {
        if (!cancelled) setLayout(data);
      })
      .catch(console.error);
    return () => { cancelled = true; };
  }, [layoutProp, layout?.id, keyboardLayout, setLayout]);

  if (!layout) {
    return (
      <div className={`flex items-center justify-center h-32 text-untyped font-mono text-xs ${className ?? ''}`}>
        Loading keyboard…
      </div>
    );
  }

  // Default live-mode control strip
  const defaultControls = (
    <div className="flex items-center gap-3 mt-2 px-1">
      <button
        id="kbd-toggle-heatmap"
        onClick={toggleHeatmap}
        className={`text-[10px] font-mono px-2 py-1 rounded border transition-colors
          ${heatmapEnabled
            ? 'border-violet text-violet bg-violet/10'
            : 'border-surface-3 text-untyped hover:border-violet/50 hover:text-violet'}`}
      >
        {heatmapEnabled ? '● heatmap on' : '○ heatmap'}
      </button>
      <button
        id="kbd-toggle-fingers"
        onClick={toggleFingerColors}
        className={`text-[10px] font-mono px-2 py-1 rounded border transition-colors
          ${showFingerColors
            ? 'border-violet text-violet bg-violet/10'
            : 'border-surface-3 text-untyped hover:border-violet/50 hover:text-violet'}`}
      >
        {showFingerColors ? '● fingers on' : '○ fingers'}
      </button>
    </div>
  );

  return (
    <div
      ref={wrapperRef}
      className={`rounded-xl p-2 bg-surface-0 border border-surface-2 shadow-sm ${className ?? ''}`}
      style={{ position: 'relative' }}
      onMouseMove={heatmapEnabled ? handleMouseMove : undefined}
    >
      <svg
        viewBox={`0 0 ${layout.viewBoxWidth} ${layout.viewBoxHeight}`}
        width="100%"
        aria-label="Interactive keyboard visualization"
        role="img"
        style={{ display: 'block', maxWidth: layout.viewBoxWidth }}
      >
        <rect x={0} y={0} width={layout.viewBoxWidth} height={layout.viewBoxHeight}
          rx={10} className="fill-transparent" />
        {layout.rows.map((rowDef) => (
          <Row key={rowDef.id} rowDef={rowDef} />
        ))}
      </svg>

      {/* HTML tooltip outside SVG with backdrop-blur and pointer-events: none */}
      {heatmapEnabled && hoveredKeyId && (
        <div
          style={{
            position:      'absolute',
            left:          Math.max(8, Math.min(mousePos.x + 14, (wrapperRef.current?.offsetWidth ?? 999) - 168)),
            top:           Math.max(8, Math.min(mousePos.y - 10, (wrapperRef.current?.offsetHeight ?? 999) - 96)),
            pointerEvents: 'none',
            zIndex:        100,
          }}
          className="bg-surface-1 rounded-xl px-3 py-2 text-xs font-mono
                     border border-surface-3 shadow-lg text-correct"
        >
          <div className="font-bold mb-1 text-violet">
            {hoveredDef?.display ?? hoveredKeyId}
          </div>
          {hoveredKd ? (
            <div className="flex flex-col gap-0.5 text-muted">
              <span>
                Error rate:{' '}
                <span className={hoveredKd.errorRate > 0.1 ? 'text-incorrect' : 'text-amber-500'}>
                  {(hoveredKd.errorRate * 100).toFixed(1)}%
                </span>
              </span>
              <span>
                Avg latency:{' '}
                <span className="text-violet-light">{Math.round(hoveredKd.avgLatencyMs)}ms</span>
              </span>
              <span>
                Samples:{' '}
                <span className="text-correct font-semibold">{hoveredKd.sampleCount}</span>
              </span>
            </div>
          ) : (
            <div className="text-untyped">no data yet</div>
          )}
        </div>
      )}

      {/* controlsSlot=null → suppress; controlsSlot=undefined → default */}
      {controlsSlot === null ? null : (controlsSlot ?? defaultControls)}
    </div>
  );
}
