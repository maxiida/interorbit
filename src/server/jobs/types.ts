export interface JobStats {
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  disabledCount: number;
  warnings: string[];
  /** Raw stats passed through by each job, used to build richer reports */
  extra?: Record<string, unknown>;
}

export function emptyStats(): JobStats {
  return { createdCount: 0, updatedCount: 0, skippedCount: 0, failedCount: 0, disabledCount: 0, warnings: [] };
}
