import { ServerEvents, UserStatus } from '@sharkord/shared';
import {
  getPluginUserData,
  updatePluginUserData
} from '../db/queries/plugin-user-data';
import { getPublicUserById } from '../db/queries/users';
import { eventBus } from '../plugins/event-bus';
import { pubsub } from '../utils/pubsub';

// not a valid plugin id, so no plugin can reach this row through its own storage
const OWNER = '@vibekord';

const invisibleUserIds = new Set<number>();

const isInvisible = (userId: number) => invisibleUserIds.has(userId);

/** has to be done before the user counts as online */
const loadInvisibility = async (userId: number) => {
  const { isInvisible: stored } = await getPluginUserData(OWNER, userId);

  if (stored === true) {
    invisibleUserIds.add(userId);
  } else {
    invisibleUserIds.delete(userId);
  }
};

/** for a connected user. to everyone else it looks like they left or came back */
const setInvisibility = async (userId: number, next: boolean) => {
  if (isInvisible(userId) === next) return;

  const user = await getPublicUserById(userId);

  // another tab can have been faster
  if (!user || isInvisible(userId) === next) return;

  updatePluginUserData(OWNER, userId, (data) => ({
    ...data,
    isInvisible: next
  }));

  const { name: username } = user;

  if (next) {
    invisibleUserIds.add(userId);
    pubsub.publish(ServerEvents.USER_LEAVE, userId);
    eventBus.emit('user:left', { userId, username });

    return;
  }

  invisibleUserIds.delete(userId);
  pubsub.publish(ServerEvents.USER_JOIN, {
    ...user,
    status: UserStatus.ONLINE
  });
  eventBus.emit('user:joined', { userId, username });
};

export { isInvisible, loadInvisibility, setInvisibility };
