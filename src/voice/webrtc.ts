// ---------------------------------------------------------------------------
// WebRTC browser adapter (Stage 25.4) — the ONLY module that touches the raw WebRTC /
// getUserMedia APIs. Everything else (VoiceSession, the hook, the UI) goes through these
// thin, injectable functions so the voice logic is unit-testable without a real browser.
//
// STUN-only by default (no TURN — documented in VOICE_CHAT_PLAN.md §7). A deployment MAY
// supply its own ICE servers (incl. TURN for strict NAT) via `VITE_VOICE_ICE_SERVERS` — see
// iceConfig.ts. No audio is ever recorded, stored, or sent to the server; media flows
// peer-to-peer (DTLS-SRTP).
// ---------------------------------------------------------------------------

import { parseIceServers } from './iceConfig';
import { gateMicStream, noiseGateEnabled } from './noiseGate';

/** True when the browser can do WebRTC voice (mic capture + peer connections). */
export function isVoiceSupported(): boolean {
  return typeof RTCPeerConnection !== 'undefined'
    && typeof navigator !== 'undefined'
    && !!navigator.mediaDevices
    && typeof navigator.mediaDevices.getUserMedia === 'function';
}

/**
 * The mic constraints (Stage 47.2): the browser's own noise suppression, echo cancellation and
 * auto gain are asked for EXPLICITLY (`audio: true` left them to the browser's defaults), plus
 * voice isolation where the browser offers it. Mono is all voice needs.
 */
export function micConstraints(supported: Record<string, boolean | undefined> = {}): MediaTrackConstraints {
  const c: MediaTrackConstraints & { voiceIsolation?: boolean } = {
    echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1,
  };
  if (supported.voiceIsolation) c.voiceIsolation = true;
  return c;
}

/**
 * Request the microphone (audio only). Only ever called AFTER the user taps Join voice.
 * With "mute the background" on (the default) the stream goes through the noise gate.
 */
export async function getMicStream(): Promise<MediaStream> {
  const md = navigator.mediaDevices;
  const supported = (md.getSupportedConstraints?.() ?? {}) as Record<string, boolean | undefined>;
  let raw: MediaStream;
  try {
    raw = await md.getUserMedia({ audio: micConstraints(supported) });
  } catch (e) {
    // A permission refusal must surface as before; only a constraint problem falls back.
    if ((e as { name?: string })?.name !== 'OverconstrainedError' && (e as { name?: string })?.name !== 'TypeError') throw e;
    raw = await md.getUserMedia({ audio: true });
  }
  return noiseGateEnabled() ? gateMicStream(raw) : raw;
}

/**
 * ICE config: STUN-only by default, overridable at build time via `VITE_VOICE_ICE_SERVERS`
 * (a JSON array — see iceConfig.ts). Credentials, if any, come from the env and are NEVER
 * committed. Resolved once at module load.
 */
const ICE_SERVERS: RTCIceServer[] = parseIceServers(
  typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_VOICE_ICE_SERVERS as string | undefined) : undefined,
);

/**
 * A fresh peer connection for one remote peer (mesh). Callers may pass ICE servers resolved at
 * runtime (GET /api/voice/ice-config, Stage 25.6); absent → the build-time default above.
 */
export function createPeerConnection(iceServers: RTCIceServer[] = ICE_SERVERS): RTCPeerConnection {
  return new RTCPeerConnection({ iceServers });
}
