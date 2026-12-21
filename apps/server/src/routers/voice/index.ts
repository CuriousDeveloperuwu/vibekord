import { t } from '../../utils/trpc';
import { closeProducerRoute } from './close-producer';
import { connectConsumerTransportRoute } from './connect-consumer-transport';
import { connectProducerTransportRoute } from './connect-producer-transport';
import { consumeRoute } from './consume';
import { createConsumerTransportRoute } from './create-consumer-transport';
import { createProducerTransportRoute } from './create-producer-transport';
import {
  onUserJoinVoiceRoute,
  onUserLeaveVoiceRoute,
  onUserUpdateVoiceStateRoute,
  onUserVoiceMovedRoute,
  onUserVoiceReactionRoute,
  onVoiceAddExternalStreamRoute,
  onVoiceChannelStateUpdateRoute,
  onVoiceMinigameRoute,
  onVoiceNewProducerRoute,
  onVoiceProducerClosedRoute,
  onVoiceRemoveExternalStreamRoute,
  onVoiceUpdateExternalStreamRoute
} from './events';
import { getProducersRoute } from './get-producers';
import { joinVoiceRoute } from './join';
import { leaveVoiceRoute } from './leave';
import { voiceMinigameActionRoute } from './minigame-action';
import { moveUserRoute } from './move';
import { createNativeShareRoute, stopNativeShareRoute } from './native-share';
import { produceRoute } from './produce';
import { restartProducerIceRoute } from './restart-producer-ice';
import { sendVoiceReactionRoute } from './send-reaction';
import { setConsumerPausedRoute } from './set-consumer-paused';
import { setConsumerQualityRoute } from './set-consumer-quality';
import { updateVoiceStateRoute } from './update-state';

export const voiceRouter = t.router({
  join: joinVoiceRoute,
  leave: leaveVoiceRoute,
  moveUser: moveUserRoute,
  updateState: updateVoiceStateRoute,
  createNativeShare: createNativeShareRoute,
  stopNativeShare: stopNativeShareRoute,
  sendReaction: sendVoiceReactionRoute,
  minigameAction: voiceMinigameActionRoute,
  onMinigame: onVoiceMinigameRoute,
  createProducerTransport: createProducerTransportRoute,
  connectProducerTransport: connectProducerTransportRoute,
  createConsumerTransport: createConsumerTransportRoute,
  connectConsumerTransport: connectConsumerTransportRoute,
  closeProducer: closeProducerRoute,
  produce: produceRoute,
  restartProducerIce: restartProducerIceRoute,
  consume: consumeRoute,
  setConsumerQuality: setConsumerQualityRoute,
  setConsumerPaused: setConsumerPausedRoute,
  getProducers: getProducersRoute,
  onJoin: onUserJoinVoiceRoute,
  onLeave: onUserLeaveVoiceRoute,
  onUpdateState: onUserUpdateVoiceStateRoute,
  onChannelStateUpdate: onVoiceChannelStateUpdateRoute,
  onMoved: onUserVoiceMovedRoute,
  onReaction: onUserVoiceReactionRoute,
  onNewProducer: onVoiceNewProducerRoute,
  onProducerClosed: onVoiceProducerClosedRoute,
  onAddExternalStream: onVoiceAddExternalStreamRoute,
  onUpdateExternalStream: onVoiceUpdateExternalStreamRoute,
  onRemoveExternalStream: onVoiceRemoveExternalStreamRoute
});
