import { Prisma } from '@prisma/client'
import { prisma } from '../../config/prisma'
import { KeepAliveRunOutcome, KeepAliveRunStatus, KeepAliveStatus } from './types'

export const KEEP_ALIVE_ENABLED_KEY = 'keep_alive.enabled'
export const KEEP_ALIVE_LAST_RUN_AT_KEY = 'keep_alive.last_run_at'
export const KEEP_ALIVE_LAST_STATUS_KEY = 'keep_alive.last_status'

const KEEP_ALIVE_KEYS = [
  KEEP_ALIVE_ENABLED_KEY,
  KEEP_ALIVE_LAST_RUN_AT_KEY,
  KEEP_ALIVE_LAST_STATUS_KEY,
]

// The keep-alive starts enabled so a fresh deploy keeps the database awake
// without anyone having to flip the switch first.
const DEFAULT_ENABLED = true

type SettingsMap = Map<string, Prisma.JsonValue>

async function readKeepAliveValues(): Promise<SettingsMap> {
  const rows = await prisma.app_settings.findMany({
    where: { key: { in: KEEP_ALIVE_KEYS } },
  })

  return new Map(rows.map((row) => [row.key, row.value]))
}

async function writeSetting(key: string, value: Prisma.InputJsonValue): Promise<void> {
  await prisma.app_settings.upsert({
    where: { key },
    create: { key, value },
    update: { value },
  })
}

function readRunStatus(value: Prisma.JsonValue | undefined): KeepAliveRunStatus | null {
  return value === 'up' || value === 'down' ? value : null
}

function toStatus(values: SettingsMap): KeepAliveStatus {
  const enabled = values.get(KEEP_ALIVE_ENABLED_KEY)
  const lastRunAt = values.get(KEEP_ALIVE_LAST_RUN_AT_KEY)

  return {
    enabled: typeof enabled === 'boolean' ? enabled : DEFAULT_ENABLED,
    lastRunAt: typeof lastRunAt === 'string' ? lastRunAt : null,
    lastStatus: readRunStatus(values.get(KEEP_ALIVE_LAST_STATUS_KEY)),
  }
}

export async function getKeepAliveStatus(): Promise<KeepAliveStatus> {
  const values = await readKeepAliveValues()
  return toStatus(values)
}

export async function setKeepAliveEnabled(enabled: boolean): Promise<KeepAliveStatus> {
  await writeSetting(KEEP_ALIVE_ENABLED_KEY, enabled)
  return getKeepAliveStatus()
}

export async function pingDatabase(): Promise<void> {
  await prisma.$queryRaw`SELECT 1`
}

async function recordRun(at: Date, status: KeepAliveRunStatus): Promise<void> {
  const lastRunAt = at.toISOString()

  await prisma.$transaction([
    prisma.app_settings.upsert({
      where: { key: KEEP_ALIVE_LAST_RUN_AT_KEY },
      create: { key: KEEP_ALIVE_LAST_RUN_AT_KEY, value: lastRunAt },
      update: { value: lastRunAt },
    }),
    prisma.app_settings.upsert({
      where: { key: KEEP_ALIVE_LAST_STATUS_KEY },
      create: { key: KEEP_ALIVE_LAST_STATUS_KEY, value: status },
      update: { value: status },
    }),
  ])
}

/**
 * Runs one keep-alive tick: pings the database unless the switch is off and
 * records the outcome so the client can show when it last ran.
 *
 * Returns `down` when the switch itself cannot be read, which means the
 * database is unreachable and the tick could not do anything.
 */
export async function runKeepAliveCheck(now: Date = new Date()): Promise<KeepAliveRunOutcome> {
  let enabled: boolean

  try {
    enabled = (await getKeepAliveStatus()).enabled
  } catch {
    return 'down'
  }

  if (!enabled) {
    return 'skipped'
  }

  try {
    await pingDatabase()
  } catch {
    await recordRun(now, 'down').catch(() => undefined)
    return 'down'
  }

  await recordRun(now, 'up').catch(() => undefined)
  return 'up'
}
