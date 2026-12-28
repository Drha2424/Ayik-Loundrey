import pino from 'pino'

// pino-pretty is a devDependency and spawns a worker thread; only use it outside production
// so production (Vercel) never crashes on a missing transport.
const usePretty = process.env.NODE_ENV !== 'production'

const logger = pino(
  usePretty
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            ignore: 'pid,hostname'
          }
        }
      }
    : {}
)

export default logger
