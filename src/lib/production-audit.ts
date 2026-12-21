export type AuditSeverityCounts = Partial<Record<'info' | 'low' | 'moderate' | 'high' | 'critical', number>>

export const hasBlockingProductionVulnerabilities = (
  vulnerabilities: AuditSeverityCounts,
): boolean => (vulnerabilities.high ?? 0) > 0 || (vulnerabilities.critical ?? 0) > 0
