import path from 'path';
import { createLogger, format, transports } from 'winston';

const { combine, colorize, printf, errors, splat, timestamp, uncolorize } =
  format;

const ROTATION = {
  maxsize: 10 * 1024 * 1024,
  maxFiles: 5,
  tailable: true
};

const fileFormat = combine(
  uncolorize(), // strips any ANSI codes coming from chalk etc.
  splat(),
  errors({ stack: true }),
  timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  printf(({ level, message, timestamp, stack }) => {
    return `${timestamp} ${level.toUpperCase()}: ${stack || message}`;
  })
);

const consoleFormat = combine(
  colorize(),
  splat(),
  errors({ stack: true }),
  printf(({ level, message, stack }) => {
    return `${level}: ${stack || message}`;
  })
);

/** the console and combined.log are for whoever runs the server, diagnostics.log has it all */
const createServerLogger = (folder: string, isDebug: boolean) => {
  const level = isDebug ? 'debug' : 'info';

  const createFile = (filename: string, fileLevel: string) =>
    new transports.File({
      filename: path.join(folder, filename),
      format: fileFormat,
      level: fileLevel,
      ...ROTATION
    });

  return createLogger({
    level: 'debug',
    transports: [
      new transports.Console({ format: consoleFormat, level }),
      createFile('combined.log', level),
      createFile('error.log', 'error'),
      createFile('diagnostics.log', 'debug')
    ]
  });
};

export { createServerLogger };
