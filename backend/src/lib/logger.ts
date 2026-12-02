import pino from 'pino';
import pinoHttp from 'pino-http';
import { randomUUID } from 'crypto';

/**
 * Structured JSON logging (P3 ops). Every request gets an id that is also
 * returned in the X-Request-Id header, so a user-reported error can be
 * matched to its log lines with `pm2 logs | grep <id>`.
 */
export const logger = pino({
  level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
  base: undefined, // drop pid/hostname noise; pm2 adds process context
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
    ],
    censor: '[redacted]',
  },
});

const QUIET_PATHS = new Set(['/healthz', '/readyz', '/api/health']);

export const httpLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const existing = req.headers['x-request-id'];
    const id = (Array.isArray(existing) ? existing[0] : existing) || randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customLogLevel: (req, res, err) => {
    if (QUIET_PATHS.has(req.url || '')) return 'silent';
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  // One compact line per request; bodies are never logged.
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
