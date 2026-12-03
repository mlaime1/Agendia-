jest.mock('../../../../src/config/prisma', () => ({
  prisma: {
    app_settings: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
  },
}))

import { prisma } from '../../../../src/config/prisma'
import {
  KEEP_ALIVE_ENABLED_KEY,
  KEEP_ALIVE_LAST_RUN_AT_KEY,
  KEEP_ALIVE_LAST_STATUS_KEY,
  getKeepAliveStatus,
  runKeepAliveCheck,
  setKeepAliveEnabled,
} from '../../../../src/modules/settings/service'

const mockPrisma = prisma as any

describe('settings service — keep-alive', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('defaults to enabled when nothing was ever stored', async () => {
    mockPrisma.app_settings.findMany.mockResolvedValue([])

    await expect(getKeepAliveStatus()).resolves.toEqual({
      enabled: true,
      lastRunAt: null,
      lastStatus: null,
    })
  })

  it('returns the stored switch, last run and last status', async () => {
    mockPrisma.app_settings.findMany.mockResolvedValue([
      { key: KEEP_ALIVE_ENABLED_KEY, value: false },
      { key: KEEP_ALIVE_LAST_RUN_AT_KEY, value: '2026-12-01T03:00:00.000Z' },
      { key: KEEP_ALIVE_LAST_STATUS_KEY, value: 'up' },
    ])

    await expect(getKeepAliveStatus()).resolves.toEqual({
      enabled: false,
      lastRunAt: '2026-12-01T03:00:00.000Z',
      lastStatus: 'up',
    })
  })

  it('writes the switch and reports the new status', async () => {
    mockPrisma.app_settings.upsert.mockResolvedValue({})
    mockPrisma.app_settings.findMany.mockResolvedValue([
      { key: KEEP_ALIVE_ENABLED_KEY, value: false },
    ])

    await expect(setKeepAliveEnabled(false)).resolves.toMatchObject({ enabled: false })
    expect(mockPrisma.app_settings.upsert).toHaveBeenCalledWith({
      where: { key: KEEP_ALIVE_ENABLED_KEY },
      create: { key: KEEP_ALIVE_ENABLED_KEY, value: false },
      update: { value: false },
    })
  })

  it('skips the ping when the switch is off', async () => {
    mockPrisma.app_settings.findMany.mockResolvedValue([
      { key: KEEP_ALIVE_ENABLED_KEY, value: false },
    ])

    await expect(runKeepAliveCheck(new Date('2026-12-03T03:00:00.000Z'))).resolves.toBe('skipped')
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
    expect(mockPrisma.$transaction).not.toHaveBeenCalled()
  })

  it('pings the database and records the run when the switch is on', async () => {
    const now = new Date('2026-12-03T03:00:00.000Z')
    mockPrisma.app_settings.findMany.mockResolvedValue([
      { key: KEEP_ALIVE_ENABLED_KEY, value: true },
    ])
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }])
    mockPrisma.app_settings.upsert.mockResolvedValue({})

    await expect(runKeepAliveCheck(now)).resolves.toBe('up')
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1)
    expect(mockPrisma.app_settings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: KEEP_ALIVE_LAST_RUN_AT_KEY },
        update: { value: now.toISOString() },
      }),
    )
    expect(mockPrisma.app_settings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key: KEEP_ALIVE_LAST_STATUS_KEY },
        update: { value: 'up' },
      }),
    )
  })

  it('reports down when the ping fails', async () => {
    mockPrisma.app_settings.findMany.mockResolvedValue([
      { key: KEEP_ALIVE_ENABLED_KEY, value: true },
    ])
    mockPrisma.$queryRaw.mockRejectedValue(new Error('connection refused'))
    mockPrisma.app_settings.upsert.mockRejectedValue(new Error('connection refused'))

    await expect(runKeepAliveCheck()).resolves.toBe('down')
  })

  it('reports down when the switch itself cannot be read', async () => {
    mockPrisma.app_settings.findMany.mockRejectedValue(new Error('database is paused'))

    await expect(runKeepAliveCheck()).resolves.toBe('down')
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled()
  })
})
