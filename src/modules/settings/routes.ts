import { Router } from 'express'
import * as controller from './controller'
import { verifyToken } from '../../middlewares/verifyToken'
import { requireAnyRole } from '../../middlewares/requireRole'

const router = Router()

router.get('/keep-alive', verifyToken, requireAnyRole('DRIVER', 'ADMIN'), controller.getKeepAlive)
router.put('/keep-alive', verifyToken, requireAnyRole('DRIVER', 'ADMIN'), controller.updateKeepAlive)

export default router
