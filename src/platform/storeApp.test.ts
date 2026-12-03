import { describe, expect, it } from 'vitest';
import { detectStoreApp } from './storeApp';

const env = (o: Partial<Parameters<typeof detectStoreApp>[0]> = {}) => ({ search: '', referrer: '', ...o });

describe('store-app detection (Stage 50)', () => {
  it('a plain website visit is not the store app', () => {
    expect(detectStoreApp(env())).toBeNull();
    expect(detectStoreApp(env({ referrer: 'https://www.google.com/' }))).toBeNull();
    expect(detectStoreApp(env({ search: '?room=ABCD' }))).toBeNull();
  });

  it('the TWA start URL flag and the android-app referrer mark the Android app', () => {
    expect(detectStoreApp(env({ search: '?app=android' }))).toBe('android');
    expect(detectStoreApp(env({ referrer: 'android-app://com.cardmajlis.app/' }))).toBe('android');
  });

  it('an iOS flag or a native Capacitor shell marks the right platform', () => {
    expect(detectStoreApp(env({ search: '?app=ios' }))).toBe('ios');
    expect(detectStoreApp(env({ capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' } }))).toBe('ios');
    expect(detectStoreApp(env({ capacitor: { isNativePlatform: () => false } }))).toBeNull();
  });

  it('an unknown flag is ignored; a remembered answer survives in-app navigation', () => {
    expect(detectStoreApp(env({ search: '?app=desktop' }))).toBeNull();
    const session = { getItem: () => 'android', setItem: () => {} };
    expect(detectStoreApp(env({ session }))).toBe('android');
  });
});
