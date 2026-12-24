import { redactSensitiveData } from '@autotube/shared';

export type LogLevel = 'info' | 'warn' | 'error';

export interface StructuredLogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  correlationId?: string;
  context?: Record<string, unknown>;
}

export type LogSink = (line: string) => void;

export class StructuredLogger {
  private readonly sink: LogSink;

  constructor(sink?: LogSink) {
    this.sink =
      sink ??
      ((line: string) => {
        process.stdout.write(`${line}\n`);
      });
  }

  log(level: LogLevel, message: string, context?: Record<string, unknown>, correlationId?: string): void {
    const safeContext = context ? (redactSensitiveData(context) as Record<string, unknown>) : undefined;
    const entry: StructuredLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      ...(correlationId ? { correlationId } : {}),
      ...(safeContext ? { context: safeContext } : {})
    };
    this.sink(JSON.stringify(entry));
  }

  info(message: string, context?: Record<string, unknown>, correlationId?: string): void {
    this.log('info', message, context, correlationId);
  }

  warn(message: string, context?: Record<string, unknown>, correlationId?: string): void {
    this.log('warn', message, context, correlationId);
  }

  error(message: string, context?: Record<string, unknown>, correlationId?: string): void {
    this.log('error', message, context, correlationId);
  }
}
