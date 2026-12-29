enum DirectPeerChannel {
  READY = 'direct-peers:ready',
  COMMAND = 'direct-peers:command',
  EVENT = 'direct-peers:event'
}

/** what the two sides tell each other to find a way between them */
type TDirectPeerSignal =
  | { description: { type: 'offer' | 'answer'; sdp: string } }
  | {
      candidate: {
        candidate: string;
        sdpMid: string | null;
        sdpMLineIndex: number | null;
      };
    };

type TDirectPeerCommand = { peerId: number } & (
  | { type: 'open'; isInitiator: boolean; stunServer?: string }
  | { type: 'signal'; signal: TDirectPeerSignal }
  | { type: 'send'; data: Uint8Array; isReliable: boolean }
  | { type: 'close' }
);

type TDirectPeerEvent = { peerId: number } & (
  | { type: 'signal'; signal: TDirectPeerSignal }
  | { type: 'message'; data: Uint8Array }
  | { type: 'open' }
  | { type: 'close' }
);

export { DirectPeerChannel };
export type { TDirectPeerCommand, TDirectPeerEvent, TDirectPeerSignal };
