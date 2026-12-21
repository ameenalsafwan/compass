import { readFile } from 'node:fs/promises'
import { hasBlockingProductionVulnerabilities, type AuditSeverityCounts } from '../src/lib/production-audit'

type AuditReport = {
  metadata?: {
    vulnerabilities?: AuditSeverityCounts
  }
}

const reportPath = process.argv[2]

if (!reportPath) {
  throw new Error('An audit report path is required.')
}

const report = JSON.parse(await readFile(reportPath, 'utf8')) as AuditReport
const vulnerabilities = report.metadata?.vulnerabilities

if (!vulnerabilities) {
  throw new Error('The production dependency audit report has no vulnerability summary.')
}

console.log(JSON.stringify(report, null, 2))

if (hasBlockingProductionVulnerabilities(vulnerabilities)) {
  throw new Error('Production dependency audit found high or critical vulnerabilities.')
}
