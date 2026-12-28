const priorities = { debug: 10, info: 20, warn: 30, error: 40 } as const;

type Level = keyof typeof priorities;
type Context = Record<string, unknown>;

export function createLogger(context: Context = {}) {
  function write(level: Level, msg: string, fields?: Context) {
    const configured = process.env.LOG_LEVEL?.trim().toLowerCase();
    const minimum =
      configured && Object.hasOwn(priorities, configured)
        ? priorities[configured as Level]
        : priorities.info;
    if (priorities[level] < minimum) return;

    console[level](
      JSON.stringify({
        ...context,
        ...fields,
        timestamp: new Date().toISOString(),
        level,
        msg,
      }),
    );
  }

  return {
    debug: (msg: string, fields?: Context) => write("debug", msg, fields),
    info: (msg: string, fields?: Context) => write("info", msg, fields),
    warn: (msg: string, fields?: Context) => write("warn", msg, fields),
    error: (msg: string, fields?: Context) => write("error", msg, fields),
    child: (fields: Context) => createLogger({ ...context, ...fields }),
  };
}

export const logger = createLogger();
