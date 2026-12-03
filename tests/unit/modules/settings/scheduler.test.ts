jest.mock('node-cron', () => ({
  schedule: jest.fn(),
  validate: jest.fn(),
}))

jest.mock('../../../../src/config/env', () => ({
  env: { keepAlive: { cron: '0 3 * * 1,4' } },
}))

jest.mock('../../../../src/modules/settings/service', () => ({
  runKeepAliveCheck: jest.fn(),
}))

import { schedule, validate } from 'node-cron'
import {
  isKeepAliveSchedulerRunning,
  startKeepAliveScheduler,
  stopKeepAliveScheduler,
} from '../../../../src/modules/settings/scheduler'

const mockSchedule = schedule as unknown as jest.Mock
const mockValidate = validate as unknown as jest.Mock

describe('keep-alive scheduler', () => {
  const stop = jest.fn()

  beforeEach(() => {
    jest.clearAllMocks()
    stopKeepAliveScheduler()
    mockValidate.mockReturnValue(true)
    mockSchedule.mockReturnValue({ stop })
  })

  afterEach(() => {
    stopKeepAliveScheduler()
  })

  it('schedules the configured expression in UTC', () => {
    startKeepAliveScheduler()

    expect(mockSchedule).toHaveBeenCalledTimes(1)
    expect(mockSchedule).toHaveBeenCalledWith('0 3 * * 1,4', expect.any(Function), {
      timezone: 'UTC',
    })
    expect(isKeepAliveSchedulerRunning()).toBe(true)
  })

  it('does not register a second task when started twice', () => {
    startKeepAliveScheduler()
    startKeepAliveScheduler()

    expect(mockSchedule).toHaveBeenCalledTimes(1)
  })

  it('does not schedule anything when the expression is invalid', () => {
    mockValidate.mockReturnValue(false)

    expect(startKeepAliveScheduler()).toBeNull()
    expect(mockSchedule).not.toHaveBeenCalled()
    expect(isKeepAliveSchedulerRunning()).toBe(false)
  })

  it('stops the running task and forgets it', () => {
    startKeepAliveScheduler()
    stopKeepAliveScheduler()

    expect(stop).toHaveBeenCalledTimes(1)
    expect(isKeepAliveSchedulerRunning()).toBe(false)
  })
})
