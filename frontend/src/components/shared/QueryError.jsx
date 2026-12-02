import React from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { Button } from '../ui/button';

/**
 * Inline error state for failed data queries. Prevents the "silent zeros"
 * problem where a failed fetch rendered as an empty-but-healthy page.
 */
export function QueryError({ message = "Couldn't load this data.", onRetry }) {
  return (
    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 flex flex-wrap items-center gap-3 text-sm">
      <AlertTriangle className="size-4 text-destructive shrink-0" />
      <span className="text-foreground">{message}</span>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="ml-auto gap-1.5">
          <RotateCw className="size-3.5" />
          Retry
        </Button>
      ) : null}
    </div>
  );
}
