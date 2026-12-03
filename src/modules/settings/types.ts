export type KeepAliveRunStatus = 'up' | 'down'

export type KeepAliveRunOutcome = 'skipped' | KeepAliveRunStatus

export type KeepAliveStatus = {
  enabled: boolean
  lastRunAt: string | null
  lastStatus: KeepAliveRunStatus | null
}

export type UpdateKeepAliveDTO = {
  enabled: boolean
}
