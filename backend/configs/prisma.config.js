import { PrismaClient } from '@prisma/client'

// Singleton via globalThis: warm serverless invocations (and dev reloads) reuse the same client/connection pool.
const prisma = globalThis.__ayikPrisma ?? new PrismaClient()

globalThis.__ayikPrisma = prisma

export default prisma
