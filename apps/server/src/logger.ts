import { config } from './config';
import { LOGS_PATH } from './helpers/paths';
import { createServerLogger } from './utils/create-server-logger';
import { ensureDir } from './utils/fs';

await ensureDir(LOGS_PATH);

const logger = createServerLogger(LOGS_PATH, config.server.debug);

export { logger };
