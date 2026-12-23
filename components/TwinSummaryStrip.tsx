'use client';

import React from 'react';

export interface TwinSummaryStripProps {
  className?: string;
}

export default function TwinSummaryStrip({ className }: TwinSummaryStripProps) {
  return <div className={className} aria-hidden="true" />;
}
