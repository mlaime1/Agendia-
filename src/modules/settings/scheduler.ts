import { ScheduledTask, schedule, validate } from 'node-cron'
import { env } from '../../config/env'
import { runKeepAliveCheck } from './service'

let task: ScheduledTask | null = null

async function tick(): Promise<void> {
  try {
    const outcome = await runKeepAliveCheck()

    if (outcome === 'skipped') {
      console.log('[keep-alive] Switch is off; skipping the database ping')
      return
    }

    console.log(`[keep-alive] Database ping ${outcome}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`[keep-alive] Unexpected failure: ${message}`)
  }
}

/**
 * Starts the weekly keep-alive ping. Idempotent: a second call returns the
 * already scheduled task instead of registering another one.
 */
export function startKeepAliveScheduler(): ScheduledTask | null {
  if (task) {
    return task
  }

  if (!validate(env.keepAlive.cron)) {
    console.error(`[keep-alive] Invalid cron expression "${env.keepAlive.cron}"; scheduler not started`)
    return null
  }

  task = schedule(
    env.keepAlive.cron,
    () => {
      void tick()
    },
    { timezone: 'UTC' },
  )

  console.log(`[keep-alive] Scheduler started with "${env.keepAlive.cron}" (UTC)`)
  return task
}

export function stopKeepAliveScheduler(): void {
  task?.stop()
  task = null
}

export function isKeepAliveSchedulerRunning(): boolean {
  return task !== null
}
