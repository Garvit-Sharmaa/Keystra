'use client';

import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Scatter,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import type { KeystrokeEvent } from '@keystra/shared';

interface BucketPoint {
  sec:        number;
  wpm:        number;
  rawWpm:     number;
  errors:     number | null;
  errorCount: number;
}

export const SessionResultsChart = React.memo(function SessionResultsChart({
  events,
}: {
  events: KeystrokeEvent[];
}) {
  const data = useMemo<BucketPoint[]>(() => {
    if (!events || events.length < 3) return [];
    const maxSec = Math.max(1, Math.ceil((events[events.length - 1]?.timestamp ?? 1000) / 1000));
    const buckets = new Map<number, { total: number; correct: number; errors: number }>();

    for (const ev of events) {
      const sec = Math.max(1, Math.ceil(ev.timestamp / 1000));
      const b = buckets.get(sec) ?? { total: 0, correct: 0, errors: 0 };
      b.total += 1;
      if (ev.isCorrect) b.correct += 1;
      else b.errors += 1;
      buckets.set(sec, b);
    }

    const points: BucketPoint[] = [];
    let cumTotal   = 0;
    let cumCorrect = 0;

    for (let s = 1; s <= maxSec; s++) {
      const b = buckets.get(s) ?? { total: 0, correct: 0, errors: 0 };
      cumTotal   += b.total;
      cumCorrect += b.correct;
      const elapsedMin = s / 60;
      const wpm    = Math.round((cumCorrect / 5) / elapsedMin);
      const rawWpm = Math.round((cumTotal / 5) / elapsedMin);
      points.push({
        sec: s,
        wpm,
        rawWpm,
        errors: b.errors > 0 ? wpm : null,
        errorCount: b.errors,
      });
    }
    return points;
  }, [events]);

  if (data.length < 2) return null;

  return (
    <div className="w-full max-w-md h-32 bg-surface-1/80 border border-surface-3 rounded-xl px-3 pt-2 pb-1">
      <div className="flex items-center justify-between mb-1 px-1">
        <span className="text-[10px] font-mono uppercase tracking-wider text-untyped">
          WPM &amp; Error Timeline
        </span>
        <div className="flex items-center gap-3 text-[9px] font-mono text-muted">
          <span className="flex items-center gap-1">
            <span className="w-2 h-0.5 bg-violet inline-block" /> wpm
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-0.5 bg-untyped inline-block" /> raw
          </span>
          <span className="flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-incorrect inline-block" /> err
          </span>
        </div>
      </div>
      <div className="w-full h-24">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -24 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" vertical={false} />
            <XAxis
              dataKey="sec"
              tick={{ fontSize: 9, fill: '#94a3b8' }}
              tickFormatter={(v) => `${v}s`}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 9, fill: '#94a3b8' }}
              axisLine={false}
              tickLine={false}
              allowDecimals={false}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: 'var(--surface-1)',
                border: '1px solid var(--surface-3)',
                borderRadius: '8px',
                fontSize: '11px',
                fontFamily: 'JetBrains Mono, monospace',
              }}
              labelFormatter={(v) => `${v}s`}
              formatter={(value, name, item) => {
                if (name === 'Error') {
                  const cnt = (item?.payload as BucketPoint | undefined)?.errorCount ?? 1;
                  return [`${cnt} ${cnt === 1 ? 'error' : 'errors'}`, 'Errors'];
                }
                return [value, name];
              }}
            />
            <Line
              type="monotone"
              dataKey="rawWpm"
              name="Raw WPM"
              stroke="var(--untyped)"
              strokeWidth={1.5}
              strokeDasharray="3 3"
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="wpm"
              name="WPM"
              stroke="var(--violet)"
              strokeWidth={2}
              dot={false}
            />
            <Scatter dataKey="errors" name="Error" fill="var(--incorrect)" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
});
