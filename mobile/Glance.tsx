import type { Snapshot, Timer } from './GlanceData'
// The browser has no widgets. Keep this file .tsx: Metro tries every platform for one extension before the next, so a
// Glance.ts here would be bundled on phones instead of Glance.android.tsx and Glance.ios.tsx.
export function publish(_value: Snapshot) {}
export async function track(_value?: Timer) {}
