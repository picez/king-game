import { beforeEach, describe, expect, it } from 'vitest';
import { LEVEL_REWARDS } from '../progress/levels';
import {
  ANON_FINISH_WINDOW_MS, WIN_TUNE_IDS, __resetWinTunesForTests, claimWinTune, isWinTuneId,
  playWinTune, winTuneLength, winTuneScore, winTuneToPlay, type WinTuneContext,
} from './winTunes';

const base: WinTuneContext = { viewerWon: true, tune: 'jazz', pref: 'full', hidden: false };

describe('victory tunes — when to play (Stage 46.1)', () => {
  beforeEach(() => __resetWinTunesForTests());

  it('plays the worn tune when the viewer won with sound on (subtle or full)', () => {
    expect(winTuneToPlay(base)).toBe('jazz');
    expect(winTuneToPlay({ ...base, pref: 'subtle' })).toBe('jazz');
  });

  it('stays silent on a loss/draw, with nothing worn, muted, hidden or an unknown id', () => {
    expect(winTuneToPlay({ ...base, viewerWon: false })).toBeNull();
    expect(winTuneToPlay({ ...base, tune: null })).toBeNull();
    expect(winTuneToPlay({ ...base, tune: undefined })).toBeNull();
    expect(winTuneToPlay({ ...base, pref: 'off' })).toBeNull();
    expect(winTuneToPlay({ ...base, hidden: true })).toBeNull();
    expect(winTuneToPlay({ ...base, tune: 'rickroll' })).toBeNull();
  });

  it('plays once per finish: a keyed result never repeats, re-renders/remounts are swallowed', () => {
    expect(claimWinTune('room1#3', 1000)).toBe(true);
    expect(claimWinTune('room1#3', 1001)).toBe(false);
    expect(claimWinTune('room1#3', 1000 + 10 * ANON_FINISH_WINDOW_MS)).toBe(false);
    expect(claimWinTune('room1#4', 2000)).toBe(true); // the next match is a new finish
  });

  it('without a key, a remount inside the window (StrictMode, quick reconnect) does not replay', () => {
    expect(claimWinTune(undefined, 0)).toBe(true);
    expect(claimWinTune(undefined, 50)).toBe(false);
    expect(claimWinTune(undefined, ANON_FINISH_WINDOW_MS + 1)).toBe(true);
  });

  it('playWinTune is a hard no-op when muted / hidden / unknown (no audio created)', () => {
    expect(playWinTune('fanfare', { preference: () => 'off', isHidden: () => false })).toBe(false);
    expect(playWinTune('fanfare', { preference: () => 'full', isHidden: () => true })).toBe(false);
    expect(playWinTune('nope', { preference: () => 'full', isHidden: () => false })).toBe(false);
    // node has no AudioContext → still never throws
    expect(playWinTune('fanfare', { preference: () => 'full', isHidden: () => false })).toBe(false);
  });
});

describe('victory tunes — every reward has a real, short score', () => {
  const rewardIds = LEVEL_REWARDS.filter((r) => r.slot === 'winTune').map((r) => r.id);

  it('every winTune reward id is implemented (and nothing extra)', () => {
    for (const id of rewardIds) expect(isWinTuneId(id), id).toBe(true);
    expect([...WIN_TUNE_IDS].sort()).toEqual([...rewardIds].sort());
  });

  it.each([...WIN_TUNE_IDS])('%s lasts 2–4 s, with sane notes', (id) => {
    const len = winTuneLength(id);
    expect(len).toBeGreaterThanOrEqual(2);
    expect(len).toBeLessThanOrEqual(4);
    const notes = winTuneScore(id);
    expect(notes.length).toBeGreaterThan(8);
    for (const x of notes) {
      expect(x.at).toBeGreaterThanOrEqual(0);
      expect(x.dur).toBeGreaterThan(0);
      expect(x.vel).toBeGreaterThan(0);
      expect(x.vel).toBeLessThanOrEqual(1);
      expect(x.midi).toBeGreaterThanOrEqual(0);
      expect(x.midi).toBeLessThanOrEqual(108);
    }
  });

  it('the four tunes are different melodies', () => {
    const sig = WIN_TUNE_IDS.map((id) => winTuneScore(id).map((x) => `${x.voice}${x.midi}@${x.at}`).join());
    expect(new Set(sig).size).toBe(WIN_TUNE_IDS.length);
  });
});
