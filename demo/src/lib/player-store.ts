import { atom, computed } from "nanostores";

export type PlayerStatus = "stopped" | "playing" | "paused" | "loading";
export type RendererType = "verovio";
export type EngineMode = "auto" | "performance" | "hd";
export type LayoutType = "horizontal" | "vertical";
export type MusicFont = "Bravura" | "Leipzig" | "Petaluma";
export type ScrollMode = "system" | "smooth";

export interface PlayerSettings {
  renderer: RendererType;
  engineMode: EngineMode;
  layout: LayoutType;
  musicFont: MusicFont;
  velocity: number;
  repeat: number;
  muted: boolean;
  followCursor: boolean;
  scrollMode: ScrollMode;
}

// Player state
export const $playerStatus = atom<PlayerStatus>("stopped");
export const $position = atom<number>(0);
export const $duration = atom<number>(0);
export const $title = atom<string>("");
export const $currentFile = atom<string | null>(null);
export const $isNavCollapsed = atom<boolean>(false);
export const $isDrawerOpen = atom<boolean>(false);
export const $loadingMessage = atom<string>("Loading score...");

// Settings
export const $settings = atom<PlayerSettings>({
  renderer: "verovio",
  engineMode: "auto",
  layout: "horizontal",
  musicFont: "Bravura",
  velocity: 1,
  repeat: 0,
  muted: false,
  followCursor: true,
  scrollMode: "smooth" as ScrollMode,
});

// Derived
export const $progress = computed([$position, $duration], (pos, dur) => {
  if (dur <= 0) return 0;
  return (pos / dur) * 100;
});

export const $formattedPosition = computed([$position], (pos) => formatTime(pos));
export const $formattedDuration = computed([$duration], (dur) => formatTime(dur));

function formatTime(ms: number): string {
  if (!ms || !isFinite(ms)) return "0:00";
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

// Demo files
export const DEMO_FILES = [
  { name: "Ouverture Une Note (StoK)", path: "/mxml/A001ZC_OuvertureUneNote_StoK_Xstaff.mxl" },
  { name: "Chaconne (Mattheson)", path: "/mxml/MD01GC_Chaconne_Mattheson_xstaff.mxl" },
];

// History — last 10 loaded scores, persisted in localStorage
const HISTORY_KEY = "virtuozo-history-v3";
const HISTORY_DATA_KEY = "virtuozo-history-data";
const HISTORY_MAX = 10;

export interface HistoryEntry {
  name: string;
  path: string; // URL path for demo/URL files, or "upload:<name>" for uploaded files
  timestamp: number; // when it was last played
}

function loadHistory(): HistoryEntry[] {
  try {
    const entries: HistoryEntry[] = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    return entries.filter((e) => e.path.startsWith("/") || e.path.startsWith("http") || e.path.startsWith("upload:"));
  } catch {
    return [];
  }
}

function saveHistory(entries: HistoryEntry[]) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
  } catch {
    // localStorage might be full or disabled
  }
}

// Store/retrieve uploaded file data in localStorage (base64 encoded)
function loadUploadedData(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_DATA_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function saveUploadedData(data: Record<string, string>) {
  try {
    localStorage.setItem(HISTORY_DATA_KEY, JSON.stringify(data));
  } catch {
    // localStorage full — silently fail
  }
}

export function storeUploadedFile(key: string, arrayBuffer: ArrayBuffer | string) {
  const data = loadUploadedData();
  // Convert ArrayBuffer to base64, or store string directly
  if (arrayBuffer instanceof ArrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    data[key] = btoa(binary);
  } else {
    data[key] = btoa(unescape(encodeURIComponent(arrayBuffer)));
  }
  // Keep only entries that are still in history
  const historyPaths = new Set(loadHistory().map((e) => e.path));
  for (const k of Object.keys(data)) {
    if (!historyPaths.has(k) && k !== key) delete data[k];
  }
  saveUploadedData(data);
}

export function getUploadedFile(key: string): ArrayBuffer | string | null {
  const data = loadUploadedData();
  const b64 = data[key];
  if (!b64) return null;
  // Decode base64 back to ArrayBuffer
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export const $history = atom<HistoryEntry[]>(loadHistory());

export function addToHistory(name: string, path: string) {
  const entries = $history.get().filter((e) => e.path !== path);
  entries.unshift({ name, path, timestamp: Date.now() });
  const trimmed = entries.slice(0, HISTORY_MAX);
  $history.set(trimmed);
  saveHistory(trimmed);
}

export function clearHistory() {
  $history.set([]);
  saveHistory([]);
  try { localStorage.removeItem(HISTORY_DATA_KEY); } catch {}
}

// Zoom level (CSS transform scale, 1 = 100%)
export const $zoom = atom<number>(0.7);

// A-B loop state
export const $loopActive = atom<boolean>(false);
export const $loopA = atom<number | null>(null); // measure number (1-based)
export const $loopB = atom<number | null>(null); // measure number (1-based)
export const $measureCount = atom<number>(0);
export const $loopAcceleration = atom<number>(0); // percent per loop (0 = off)
export const $loopCurrentSpeed = atom<number>(1); // current speed display

// Metronome
export type MetronomeMode = "off" | "count-in" | "accompany";
export const $metronomeMode = atom<MetronomeMode>("off");

// Track/channel state
export interface TrackState {
  trackIndex: number; // MIDI track index
  channel: number;    // MIDI channel (may be shared across tracks)
  name: string;
  program: number;    // GM program number (0-127)
  muted: boolean;
  volume: number; // 0-1
  visible: boolean; // Whether the staff is displayed on the score
}

export const $tracks = atom<TrackState[]>([]);
export const $isMixerOpen = atom<boolean>(false);
export const $soloTracks = atom<number[]>([]); // trackIndices currently soloed (headphones)

// Actions
export function updateSetting<K extends keyof PlayerSettings>(
  key: K,
  value: PlayerSettings[K]
) {
  $settings.set({ ...$settings.get(), [key]: value });
}

export function setTrackMuted(trackIndex: number, muted: boolean) {
  $tracks.set(
    $tracks.get().map((t) => (t.trackIndex === trackIndex ? { ...t, muted } : t))
  );
}

export function setTrackVolume(trackIndex: number, volume: number) {
  $tracks.set(
    $tracks.get().map((t) => (t.trackIndex === trackIndex ? { ...t, volume } : t))
  );
}

export function setTrackVisible(trackIndex: number, visible: boolean) {
  $tracks.set(
    $tracks.get().map((t) => (t.trackIndex === trackIndex ? { ...t, visible } : t))
  );
}

export function setTrackProgram(trackIndex: number, program: number) {
  $tracks.set(
    $tracks.get().map((t) => (t.trackIndex === trackIndex ? { ...t, program } : t))
  );
}

export function toggleSoloTrack(trackIndex: number) {
  const current = $soloTracks.get();
  if (current.includes(trackIndex)) {
    $soloTracks.set(current.filter((i) => i !== trackIndex));
  } else {
    $soloTracks.set([...current, trackIndex]);
  }
}
