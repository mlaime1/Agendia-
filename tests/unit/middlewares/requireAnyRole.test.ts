import { requireAnyRole } from '../../../src/middlewares/requireRole'
import { AuthRequest } from '../../../src/middlewares/verifyToken'
import { Response, NextFunction } from 'express'

describe('requireAnyRole', () => {
  const mockRes = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  } as unknown as Response
  const mockNext = jest.fn() as NextFunction

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('should call next() when the user holds one of the allowed roles', () => {
    const req = {
      user: { authId: 'auth-1', role: 'DRIVER', dbId: BigInt(1) },
    } as unknown as AuthRequest

    requireAnyRole('DRIVER', 'ADMIN')(req, mockRes, mockNext)

    expect(mockNext).toHaveBeenCalled()
    expect(mockRes.status).not.toHaveBeenCalled()
  })

  it('should return 401 when user is not authenticated', () => {
    const req = {} as unknown as AuthRequest

    requireAnyRole('DRIVER', 'ADMIN')(req, mockRes, mockNext)

    expect(mockRes.status).toHaveBeenCalledWith(401)
    expect(mockNext).not.toHaveBeenCalled()
  })

  it('should return 403 when the user holds a role outside the allowed set', () => {
    const req = {
      user: { authId: 'auth-1', role: 'CLIENT', dbId: BigInt(1) },
    } as unknown as AuthRequest

    requireAnyRole('DRIVER', 'ADMIN')(req, mockRes, mockNext)

    expect(mockRes.status).toHaveBeenCalledWith(403)
    expect(mockNext).not.toHaveBeenCalled()
  })
})
