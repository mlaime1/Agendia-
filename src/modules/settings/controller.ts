import { Response } from 'express'
import { AuthRequest } from '../../middlewares/verifyToken'
import * as settingsService from './service'

export async function getKeepAlive(_req: AuthRequest, res: Response) {
  try {
    const data = await settingsService.getKeepAliveStatus()
    res.json({ success: true, data })
  } catch (error: any) {
    res.status(error.statusCode ?? 500).json({ success: false, message: error.message })
  }
}

export async function updateKeepAlive(req: AuthRequest, res: Response) {
  const { enabled } = (req.body ?? {}) as { enabled?: unknown }

  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ success: false, message: 'enabled debe ser boolean' })
  }

  try {
    const data = await settingsService.setKeepAliveEnabled(enabled)
    res.json({ success: true, data })
  } catch (error: any) {
    res.status(error.statusCode ?? 500).json({ success: false, message: error.message })
  }
}
