'use client';

import { useEffect, useState, useCallback } from 'react';
import { useKeyboardStore, selectHeatmapData } from '@/store/keyboardStore';
import { useUserStore, selectTokens } from '@/store/userStore';
import { useAnalyticsStore } from '@/store/analyticsStore';
import { analyticsApi, ApiError } from '@/lib/api';

export type HeatmapDimension = 'accuracy' | 'speed';

export interface UseWeakKeyHeatmapReturn {
  isLoading:  boolean;
  error:      string;
  hasData:    boolean;
  /** Current active dimension */
  dimension:  HeatmapDimension;
  /** Switch dimension — instantly re-renders keyboard with same data */
  setDimension: (d: HeatmapDimension) => void;
  /** Force re-fetch (e.g. after a new session completes) */
  refetch:    () => void;
}

export function useWeakKeyHeatmap(
  initialDimension: HeatmapDimension = 'accuracy',
  autoEnable = true,
): UseWeakKeyHeatmapReturn {
  const tokens         = useUserStore(selectTokens);
  const lastFetched    = useAnalyticsStore((s) => s.lastFetched);
  const heatmapData    = useKeyboardStore(selectHeatmapData);
  const setHeatmapData = useKeyboardStore((s) => s.setHeatmapData);
  const enableHeatmap  = useKeyboardStore((s) => s.enableHeatmap);
  const setHeatmapMode = useKeyboardStore((s) => s.setHeatmapMode);
  const setHoveredKey  = useKeyboardStore((s) => s.setHoveredKey);

  const [isLoading,  setIsLoading]  = useState(false);
  const [error,      setError]      = useState('');
  const [dimension,  setDimState]   = useState<HeatmapDimension>(initialDimension);
  const [fetchKey,   setFetchKey]   = useState(0); // increment to force refetch

  const hasData = Object.keys(heatmapData).length > 0;

  const setDimension = useCallback((d: HeatmapDimension) => {
    setDimState(d);
    setHeatmapMode(d);
  }, [setHeatmapMode]);

  const refetch = useCallback(() => setFetchKey((k) => k + 1), []);

  useEffect(() => {
    if (!tokens?.accessToken) return;

    let cancelled = false;
    setIsLoading(true);
    setError('');

    analyticsApi.weakKeys(tokens.accessToken)
      .then((data) => {
        if (cancelled) return;
        setHeatmapData(
          data.map((k) => ({
            keyChar:      k.keyChar,
            errorRate:    k.errorRate,
            avgLatencyMs: k.avgLatencyMs,
            sampleCount:  k.sampleCount,
          })),
        );
        if (autoEnable) {
          enableHeatmap(dimension);
        }
      })
      .catch((err: ApiError | Error) => {
        if (cancelled) return;
        setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens?.accessToken, fetchKey, lastFetched, autoEnable]);

  useEffect(() => {
    return () => {
      setHoveredKey(null);
      if (autoEnable) {
        useKeyboardStore.setState({ heatmapEnabled: false });
      }
    };
  }, [autoEnable, setHoveredKey]);

  return { isLoading, error, hasData, dimension, setDimension, refetch };
}
