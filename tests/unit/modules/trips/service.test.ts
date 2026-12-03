jest.mock('../../../../src/config/prisma', () => ({
  prisma: {
    trips: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    routes: {
      findUnique: jest.fn(),
    },
    passenger: {
      findUnique: jest.fn(),
    },
    summaries: {
      findFirst: jest.fn(),
    },
    passenger_client_access: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    rates: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    trip_stops: {
      create: jest.fn(),
    },
    payments: {
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  },
}))

jest.mock('../../../../src/lib/supabase', () => ({
  supabase: {},
}))

jest.mock('../../../../src/utils/calendarAuth', () => ({
  getClientAccessLevel: jest.fn(),
  canCreateTrips: jest.fn(),
  getDriverClients: jest.fn(),
  getPassengerClients: jest.fn(),
  getDriverForClient: jest.fn(),
}))

import { tripService } from '../../../../src/modules/trips/service'
import { prisma } from '../../../../src/config/prisma'
import * as calendarAuth from '../../../../src/utils/calendarAuth'

const mockPrisma = prisma as any
const mockCalendarAuth = calendarAuth as jest.Mocked<typeof calendarAuth>

const driverUser = { authId: 'driver-auth', role: 'DRIVER' as const, dbId: BigInt(1) }
const passengerUser = { authId: 'pass-auth', role: 'CLIENT' as const, dbId: BigInt(10) }
const clientUser = { authId: 'client-auth', role: 'CLIENT' as const, dbId: BigInt(5), passengerId: BigInt(5) }
const unknownUser = { authId: 'unknown-auth', role: 'UNKNOWN' as any, dbId: BigInt(99) }

describe('trips/service', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockPrisma.summaries.findFirst.mockResolvedValue(null)
    mockCalendarAuth.canCreateTrips.mockResolvedValue(true)
  })

  describe('getAll', () => {
    it('should reject missing auth', async () => {
      await expect(tripService.getAll()).rejects.toThrow('Usuario no autorizado')
    })

    it('should filter by driver trips and client trips for DRIVER role', async () => {
      const mockTrips = [{ id: BigInt(1) }]
      mockCalendarAuth.getDriverClients.mockResolvedValue([BigInt(5), BigInt(6)])
      mockPrisma.trips.findMany.mockResolvedValue(mockTrips)

      const result = await tripService.getAll(driverUser)

      expect(result).toEqual(mockTrips)
      expect(mockPrisma.trips.findMany).toHaveBeenCalledWith({
        where: { client_id: { in: [BigInt(5), BigInt(6)] } },
        include: { passenger: true, routes: true, rates: true, users: true },
        orderBy: { trip_date: 'desc' },
      })
    })

    it('should filter by passenger-linked clients for CLIENT role', async () => {
      const mockTrips = [{ id: BigInt(1) }]
      mockCalendarAuth.getPassengerClients.mockResolvedValue([BigInt(5)])
      mockCalendarAuth.getDriverForClient.mockResolvedValue(BigInt(1))
      mockPrisma.trips.findMany.mockResolvedValue(mockTrips)

      const result = await tripService.getAll(passengerUser)

      expect(result).toEqual(mockTrips)
      expect(mockCalendarAuth.getPassengerClients).toHaveBeenCalledWith(BigInt(10))
      expect(mockCalendarAuth.getDriverForClient).not.toHaveBeenCalled()
      expect(mockPrisma.trips.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { client_id: { in: [BigInt(5)] } },
      }))
    })

    it('should filter trips by the self-managed passenger id for CLIENT role', async () => {
      const mockTrips = [{ id: BigInt(1) }]
      mockPrisma.trips.findMany.mockResolvedValue(mockTrips)

      const result = await tripService.getAll(clientUser)

      expect(result).toEqual(mockTrips)
      expect(mockCalendarAuth.getPassengerClients).not.toHaveBeenCalled()
      expect(mockPrisma.trips.findMany).toHaveBeenCalledWith({
        where: { client_id: { in: [BigInt(5)] } },
        include: { passenger: true, routes: true, rates: true, users: true },
        orderBy: { trip_date: 'desc' },
      })
    })
  })

  describe('getById', () => {
    it('should return a trip by id for an authenticated user', async () => {
      const mockTrip = { id: BigInt(1), client_id: BigInt(5) }
      mockPrisma.trips.findUnique.mockResolvedValue(mockTrip)
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')

      const result = await tripService.getById(BigInt(1), driverUser)

      expect(result).toEqual(mockTrip)
      expect(mockPrisma.trips.findUnique).toHaveBeenCalledWith({
        where: { id: BigInt(1) },
        include: { passenger: true, routes: true, rates: true, users: true },
      })
    })

    it('should deny unknown roles in reads', async () => {
      mockPrisma.trips.findMany.mockResolvedValue([])

      await expect(tripService.getAll(unknownUser)).resolves.toEqual([])
      expect(mockPrisma.trips.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [] } } }))
    })

    it('should enforce access level when user provided', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')

      const result = await tripService.getById(BigInt(1), driverUser)

      expect(result).toEqual({ id: BigInt(1), client_id: BigInt(5) })
    })

    it('should return null if user has no access', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('none')

      const result = await tripService.getById(BigInt(1), passengerUser)

      expect(result).toBeNull()
    })

    it('should not allow a reassigned driver to read a trip through its old user_id', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), user_id: BigInt(1) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('none')

      await expect(tripService.getById(BigInt(1), driverUser)).resolves.toBeNull()
    })
  })

  describe('getByClient', () => {
    it('should return trips for a client when user has access', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      const mockTrips = [{ id: BigInt(1), client_id: BigInt(5) }]
      mockPrisma.trips.findMany.mockResolvedValue(mockTrips)

      const result = await tripService.getByClient(BigInt(5), driverUser)

      expect(result).toEqual(mockTrips)
    })

    it('should throw if user has no access', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('none')

      await expect(tripService.getByClient(BigInt(5), driverUser)).rejects.toThrow('No tienes acceso')
    })
  })

  describe('getByDateRange', () => {
    it('should return trips within date range when user has access', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      const mockTrips = [{ id: BigInt(1) }]
      mockPrisma.trips.findMany.mockResolvedValue(mockTrips)

      const result = await tripService.getByDateRange(BigInt(5), '2025-01-01', '2025-01-31', driverUser)

      expect(result).toEqual(mockTrips)
    })

    it('should cover the entire last day of the range in the client timezone', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.trips.findMany.mockResolvedValue([])

      await tripService.getByDateRange(BigInt(5), '2026-09-01', '2026-09-30', driverUser)

      const where = mockPrisma.trips.findMany.mock.calls[0][0].where
      expect(where.trip_date.gte).toEqual(new Date('2026-09-01T03:00:00.000Z'))
      expect(where.trip_date.lte).toEqual(new Date('2026-10-01T02:59:59.999Z'))
    })

    it('should include that day when from and to are the same date', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.trips.findMany.mockResolvedValue([])

      await tripService.getByDateRange(BigInt(5), '2026-09-30', '2026-09-30', driverUser)

      const where = mockPrisma.trips.findMany.mock.calls[0][0].where
      expect(where.trip_date.gte).toEqual(new Date('2026-09-30T03:00:00.000Z'))
      expect(where.trip_date.lte).toEqual(new Date('2026-10-01T02:59:59.999Z'))
    })
  })

  describe('create', () => {
    it('should create a trip for DRIVER using their own id', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValue([{ id: BigInt(20), base_price: 5000, created_at: new Date('2025-01-01') }])
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 5000 })

      const result = await tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 5000 })
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ user_id: BigInt(1) }),
        })
      )
    })

    it('should create a trip for a linked CLIENT using their driver id', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockCalendarAuth.getDriverForClient.mockResolvedValue(BigInt(2))
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValue([{ id: BigInt(20), base_price: 5000, created_at: new Date('2025-01-01') }])
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 5000 })

      const result = await tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, passengerUser)

      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ user_id: BigInt(2) }),
        })
      )
    })

    it('should create a trip for CLIENT using their driver id', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockCalendarAuth.getDriverForClient.mockResolvedValue(BigInt(2))
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValue([{ id: BigInt(20), base_price: 5000, created_at: new Date('2025-01-01') }])
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 5000 })

      const result = await tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, clientUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 5000 })
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ user_id: BigInt(2) }),
        })
      )
    })

    it('should throw if user has no write access', async () => {
      mockCalendarAuth.canCreateTrips.mockResolvedValue(false)

      await expect(tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)).rejects.toThrow('No tienes permisos')
    })

    it('should throw when the route has no configured rate and never create one', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValue([])

      await expect(tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)).rejects.toThrow('No hay tarifa configurada para esta ruta')

      expect(mockPrisma.rates.create).not.toHaveBeenCalled()
      expect(mockPrisma.trips.create).not.toHaveBeenCalled()
    })

    it('should resolve the rate by route and trip type, not by client', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValueOnce([
        { id: BigInt(20), base_price: 5000, created_at: new Date('2025-01-01') },
      ])
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 5000 })

      await tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)

      expect(mockPrisma.rates.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { route_id: BigInt(3), trip_type: 'ida' },
        }),
      )
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ rate_id: BigInt(20), final_price: 5000 }),
        }),
      )
    })

    it('should prefer a priced rate when the route has a zero-price duplicate', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValueOnce([
        { id: BigInt(24), base_price: 0, created_at: new Date('2026-11-13') },
        { id: BigInt(7), base_price: 8000, created_at: new Date('2025-01-01') },
      ])
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 8000 })

      await tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)

      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ rate_id: BigInt(7), final_price: 8000 }),
        }),
      )
    })

    it('should calculate final_price from rate_id base_price', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findUnique.mockResolvedValue({
        id: BigInt(25),
        route_id: BigInt(3),
        base_price: 6000,
        surcharge_price: null,
      })
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 6000 })

      const result = await tripService.create({
        client_id: '5',
        route_id: '3',
        rate_id: '25',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 6000 })
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ final_price: 6000, rate_id: BigInt(25) }),
        })
      )
    })

    it('should add surcharge_price when rate_id and has_surcharge are provided', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findUnique.mockResolvedValue({
        id: BigInt(25),
        route_id: BigInt(3),
        base_price: 6000,
        surcharge_price: 1500,
      })
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 7500 })

      const result = await tripService.create({
        client_id: '5',
        route_id: '3',
        rate_id: '25',
        trip_date: '2025-06-01',
        trip_type: 'ida',
        has_surcharge: true,
      }, driverUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 7500 })
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ final_price: 7500 }),
        })
      )
    })

    it('should allow final_price override when rate_id is provided', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findUnique.mockResolvedValue({
        id: BigInt(25),
        route_id: BigInt(3),
        base_price: 6000,
        surcharge_price: null,
      })
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 5500 })

      const result = await tripService.create({
        client_id: '5',
        route_id: '3',
        rate_id: '25',
        trip_date: '2025-06-01',
        trip_type: 'ida',
        final_price: 5500,
      }, driverUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 5500 })
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ final_price: 5500 }),
        })
      )
    })

    it('should throw if rate_id does not exist', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true })
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findUnique.mockResolvedValue(null)

      await expect(tripService.create({
        client_id: '5',
        route_id: '3',
        rate_id: '999',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)).rejects.toThrow('Tarifa no encontrada')
    })

    it('should reject a route owned by another client', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true, client_id: BigInt(99) })

      await expect(tripService.create({
        client_id: '5', route_id: '3', trip_date: '2025-06-01', trip_type: 'ida',
      }, driverUser)).rejects.toThrow('no pertenece a este cliente')
    })

    it('should reject a rate owned by another client', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true, client_id: BigInt(5) })
      mockPrisma.rates.findUnique.mockResolvedValue({ id: BigInt(25), client_id: BigInt(99), base_price: 6000 })

      await expect(tripService.create({
        client_id: '5', route_id: '3', rate_id: '25', trip_date: '2025-06-01', trip_type: 'ida',
      }, driverUser)).rejects.toThrow('no pertenece a este cliente')
    })

    it('should reject a rate that belongs to another route', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true, client_id: BigInt(5) })
      mockPrisma.rates.findUnique.mockResolvedValue({ id: BigInt(25), route_id: BigInt(4), base_price: 6000 })

      await expect(tripService.create({
        client_id: '5', route_id: '3', rate_id: '25', trip_date: '2025-06-01', trip_type: 'ida',
      }, driverUser)).rejects.toThrow('La tarifa no pertenece a esta ruta')
      expect(mockPrisma.trips.create).not.toHaveBeenCalled()
    })

    it('should throw if route is inactive', async () => {
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: false })

      await expect(tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)).rejects.toThrow('ruta eliminada')
    })

    it('should throw if route does not exist', async () => {
      mockPrisma.routes.findUnique.mockResolvedValue(null)

      await expect(tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'ida',
      }, driverUser)).rejects.toThrow('Ruta no encontrada')
    })

    it('should create a special trip without route_id and use final_price', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 5000 })

      const result = await tripService.create({
        client_id: '5',
        trip_date: '2025-06-01',
        trip_type: 'especial',
        special_type: 'Parada extra',
        final_price: 5000,
      }, driverUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 5000 })
      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            user_id: BigInt(1),
            client_id: BigInt(5),
            route_id: undefined,
            rate_id: null,
            trip_type: 'especial',
            final_price: 5000,
            special_type: 'Parada extra',
          }),
        })
      )
      expect(mockPrisma.routes.findUnique).not.toHaveBeenCalled()
      expect(mockPrisma.rates.findMany).not.toHaveBeenCalled()
    })

    it('should throw if special trip has no final_price', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })

      await expect(tripService.create({
        client_id: '5',
        trip_date: '2025-06-01',
        trip_type: 'especial',
      }, driverUser)).rejects.toThrow('Los viajes especiales requieren final_price')
    })

    it('should ignore route_id for special trips', async () => {
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.trips.create.mockResolvedValue({ id: BigInt(1), final_price: 7000 })

      await tripService.create({
        client_id: '5',
        route_id: '3',
        trip_date: '2025-06-01',
        trip_type: 'especial',
        final_price: 7000,
      }, driverUser)

      expect(mockPrisma.trips.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            route_id: undefined,
            rate_id: null,
            final_price: 7000,
          }),
        })
      )
      expect(mockPrisma.routes.findUnique).not.toHaveBeenCalled()
    })
  })

  describe('update', () => {
    it('should update a trip when user has full access', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findUnique.mockResolvedValue({ id: BigInt(20), client_id: BigInt(5) })
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1), final_price: 7000 })

      const result = await tripService.update(BigInt(1), { final_price: 7000 }, driverUser)

      expect(result).toEqual({ id: BigInt(1), final_price: 7000 })
    })

    it('should throw if user has no write access', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('read-only')

      await expect(tripService.update(BigInt(1), { final_price: 7000 }, driverUser)).rejects.toThrow('No tienes permisos')
    })

    it('should throw if new route is inactive', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: false })

      await expect(tripService.update(BigInt(1), { route_id: '3' }, driverUser)).rejects.toThrow('ruta eliminada')
    })

    it('should convert regular trip to special and clear route/rate', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20), special_type: null })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1), trip_type: 'especial', final_price: 5000 })

      const result = await tripService.update(BigInt(1), { trip_type: 'especial', final_price: 5000, special_type: 'Parada extra' }, driverUser)

      expect(result).toEqual({ id: BigInt(1), trip_type: 'especial', final_price: 5000 })
      expect(mockPrisma.trips.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            trip_type: 'especial',
            final_price: 5000,
            route_id: null,
            rate_id: null,
            special_type: 'Parada extra',
          }),
        })
      )
    })

    it('should throw when converting to special without final_price', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20), special_type: null })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })

      await expect(tripService.update(BigInt(1), { trip_type: 'especial' }, driverUser)).rejects.toThrow('Los viajes especiales requieren final_price')
    })

    it('should throw when converting special to regular without route_id', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'especial', route_id: null, rate_id: null, special_type: 'Parada extra' })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })

      await expect(tripService.update(BigInt(1), { trip_type: 'ida' }, driverUser)).rejects.toThrow('Los viajes ida/ida y vuelta requieren route_id')
    })

    it('should reject a foreign route on update', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.routes.findUnique.mockResolvedValue({ is_active: true, client_id: BigInt(99) })

      await expect(tripService.update(BigInt(1), { route_id: '4' }, driverUser)).rejects.toThrow('no pertenece a este cliente')
    })

    it('should reject a foreign rate on update', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findUnique.mockResolvedValue({ id: BigInt(99), client_id: BigInt(99) })

      await expect(tripService.update(BigInt(1), { rate_id: '99' }, driverUser)).rejects.toThrow('no pertenece a este cliente')
    })

    it('should resolve and reprice the rate when the trip type changes', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValueOnce([
        { id: BigInt(21), base_price: 12000, created_at: new Date('2025-01-01') },
      ])
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1), final_price: 12000 })

      await tripService.update(BigInt(1), { trip_type: 'ida y vuelta' }, driverUser)

      expect(mockPrisma.rates.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { route_id: BigInt(3), trip_type: 'ida_y_vuelta' } }),
      )
      expect(mockPrisma.trips.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ rate_id: BigInt(21), final_price: 12000 }),
        }),
      )
    })

    it('should keep an explicit final_price override when the trip type changes', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.rates.findMany.mockResolvedValueOnce([
        { id: BigInt(21), base_price: 12000, created_at: new Date('2025-01-01') },
      ])
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1), final_price: 14000 })

      await tripService.update(BigInt(1), { trip_type: 'ida y vuelta', final_price: 14000 }, driverUser)

      expect(mockPrisma.trips.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ final_price: 14000 }),
        }),
      )
    })

    it('should not touch the rate when nothing about the route or type changes', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5), trip_type: 'ida', route_id: BigInt(3), rate_id: BigInt(20) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.passenger.findUnique.mockResolvedValue({ timezone: 'America/Argentina/Buenos_Aires' })
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1), final_price: 5000 })

      await tripService.update(BigInt(1), { notes: 'timbre roto' }, driverUser)

      expect(mockPrisma.rates.findMany).not.toHaveBeenCalled()
      expect(mockPrisma.trips.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ rate_id: BigInt(20) }),
        }),
      )
    })

    it('should reject omitted auth', async () => {
      await expect(tripService.update(BigInt(1), {}, undefined)).rejects.toThrow('Usuario no autorizado')
    })
  })

  describe('delete', () => {
    it('should delete a trip when user has full access', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.trips.delete.mockResolvedValue({ id: BigInt(1) })

      const result = await tripService.delete(BigInt(1), driverUser)

      expect(result).toEqual({ id: BigInt(1) })
    })

    it('should throw if user has no write access', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('none')

      await expect(tripService.delete(BigInt(1), driverUser)).rejects.toThrow('No tienes permisos')
    })
  })

  describe('startTrip', () => {
    it('should record start time and GPS', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1) })

      const result = await tripService.startTrip(BigInt(1), -34.6, -58.38, driverUser)

      expect(result).toEqual({ id: BigInt(1) })
      expect(mockPrisma.trips.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            start_lat: -34.6,
            start_lng: -58.38,
          }),
        }),
      )
    })

    it('should throw without full access', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('none')

      await expect(tripService.startTrip(BigInt(1), 0, 0, driverUser)).rejects.toThrow('No tienes permisos')
    })
  })

  describe('addStop', () => {
    it('should create a trip stop', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.trip_stops.create.mockResolvedValue({ id: BigInt(10) })

      const result = await tripService.addStop(BigInt(1), -34.6, -58.38, driverUser)

      expect(result).toEqual({ id: BigInt(10) })
      expect(mockPrisma.trip_stops.create).toHaveBeenCalledWith({
        data: {
          trip_id: BigInt(1),
          lat: -34.6,
          lng: -58.38,
        },
      })
    })
  })

  describe('endTrip', () => {
    it('should record end time and GPS', async () => {
      mockPrisma.trips.findUnique.mockResolvedValue({ id: BigInt(1), client_id: BigInt(5) })
      mockCalendarAuth.getClientAccessLevel.mockResolvedValue('full')
      mockPrisma.trips.update.mockResolvedValue({ id: BigInt(1) })

      const result = await tripService.endTrip(BigInt(1), -34.6, -58.38, driverUser)

      expect(result).toEqual({ id: BigInt(1) })
      expect(mockPrisma.trips.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            end_lat: -34.6,
            end_lng: -58.38,
          }),
        }),
      )
    })
  })
})
