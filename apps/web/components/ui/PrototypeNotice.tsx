'use client';

import React from 'react';
import { Info } from 'lucide-react';

interface PrototypeNoticeProps {
  badge?: string;
  message: string;
}

/**
 * Aviso transparente para módulos o controles que operan en modo prototipo/localStorage
 * sin persistencia remota en el release académico actual.
 */
export function PrototypeNotice({
  badge = 'Prototipo local',
  message,
}: PrototypeNoticeProps) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-left text-xs text-amber-950"
    >
      <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700" />
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-2">
        <span className="inline-flex w-fit items-center rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
          {badge}
        </span>
        <span className="font-medium leading-relaxed">{message}</span>
      </div>
    </div>
  );
}
