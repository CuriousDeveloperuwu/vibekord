import { getErrorMessage } from '@sharkord/shared';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { getUserById } from '../db/queries/users';
import { channels } from '../db/schema';
import { logger } from '../logger';

/** the voice runtime only has ids, whoever reads the log needs names */
const logScreenShare = async (
  userId: number,
  channelId: number,
  action: 'started' | 'stopped'
) => {
  try {
    const [user, channel] = await Promise.all([
      getUserById(userId),
      db
        .select({ name: channels.name })
        .from(channels)
        .where(eq(channels.id, channelId))
        .limit(1)
        .get()
    ]);

    logger.info(
      '%s %s sharing their screen in voice channel %s',
      user?.name ?? `User ${userId}`,
      action,
      channel?.name ?? channelId
    );
  } catch (error) {
    logger.debug('Could not log a screen share: %s', getErrorMessage(error));
  }
};

export { logScreenShare };
