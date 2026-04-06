import { useCallback, useEffect, useRef } from "react";
import { useStore } from "@nanostores/react";
import { rasterizeSheetPages } from "./canvas-rasterizer";
import {
  $playerStatus,
  $position,
  $duration,
  $title,
  $currentFile,
  $settings,
  $tracks,
  $loadingMessage,
  $loopActive,
  $loopA,
  $loopB,
  $measureCount,
  $loopAcceleration,
  $loopCurrentSpeed,
  type PlayerStatus,
  type TrackState,
  setTrackVisible,
  $soloTracks,
  toggleSoloTrack,
  addToHistory,
  storeUploadedFile,
  getUploadedFile,
  updateSetting,
  $metronomeMode,
  $zoom,
  DEMO_FILES,
} from "./player-store";

// Dynamic imports to avoid SSR issues and enable code splitting.
let Player: any = null;
let VerovioRenderer: any = null;
let VerovioConverter: any = null;
let parseMusicXmlFn: any = null;

async function loadPlayerModules() {
  if (Player) return;
  const mod = await import("@virtuozo-io/musicxml-player");
  Player = mod.Player;
  VerovioRenderer = mod.VerovioRenderer;
  VerovioConverter = mod.VerovioConverter;
  parseMusicXmlFn = mod.parseMusicXml;
}

/**
 * Filter MusicXML to keep only visible parts.
 * Removes <score-part> from <part-list> and <part> elements for hidden parts.
 * visiblePartIndices: 0-based indices of parts to keep.
 */
function filterMusicXmlParts(musicXml: string, visiblePartIndices: number[]): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(musicXml, 'application/xml');

  // Get all part IDs
  const scoreParts = Array.from(doc.querySelectorAll('part-list score-part'));
  const partElements = Array.from(doc.querySelectorAll('score-partwise > part'));

  // If the first part is being removed, extract its tempo/metronome directions
  // to inject them into the first visible part (tempo markings are typically only in part 1).
  const tempoDirections: Node[] = [];
  if (!visiblePartIndices.includes(0) && partElements.length > 0) {
    partElements[0].querySelectorAll('direction').forEach((dir) => {
      if (dir.querySelector('sound[tempo]') || dir.querySelector('metronome')) {
        tempoDirections.push(dir.cloneNode(true));
      }
    });
  }

  // Collect IDs to remove
  const idsToRemove = new Set<string>();
  scoreParts.forEach((sp, i) => {
    if (!visiblePartIndices.includes(i)) {
      idsToRemove.add(sp.getAttribute('id') ?? '');
    }
  });

  // Remove from part-list
  scoreParts.forEach((sp) => {
    if (idsToRemove.has(sp.getAttribute('id') ?? '')) {
      sp.parentElement?.removeChild(sp);
    }
  });

  // Remove part elements
  partElements.forEach((part) => {
    if (idsToRemove.has(part.getAttribute('id') ?? '')) {
      part.parentElement?.removeChild(part);
    }
  });

  // Inject tempo directions into the first measure of the first remaining part
  if (tempoDirections.length > 0) {
    const remainingPart = doc.querySelector('score-partwise > part');
    const firstMeasure = remainingPart?.querySelector('measure');
    if (firstMeasure) {
      // Insert before the first note/rest element to ensure tempo is set before playback
      const firstNote = firstMeasure.querySelector('note');
      tempoDirections.forEach((dir) => {
        if (firstNote) {
          firstMeasure.insertBefore(dir, firstNote);
        } else {
          firstMeasure.appendChild(dir);
        }
      });
    }
  }

  return new XMLSerializer().serializeToString(doc);
}

const GM_INSTRUMENT_NAMES = [
  "Piano", "Piano", "Piano", "Honky-tonk", "E.Piano", "E.Piano", "Harpsichord", "Clavi",
  "Celesta", "Glockenspiel", "Music Box", "Vibraphone", "Marimba", "Xylophone", "Tubular Bells", "Dulcimer",
  "Organ", "Organ", "Organ", "Church Organ", "Reed Organ", "Accordion", "Harmonica", "Tango Accordion",
  "Nylon Guitar", "Steel Guitar", "Jazz Guitar", "Clean Guitar", "Muted Guitar", "Overdrive Guitar", "Distortion Guitar", "Guitar Harmonics",
  "Acoustic Bass", "Finger Bass", "Pick Bass", "Fretless Bass", "Slap Bass 1", "Slap Bass 2", "Synth Bass 1", "Synth Bass 2",
  "Violin", "Viola", "Cello", "Contrabass", "Tremolo Strings", "Pizzicato", "Harp", "Timpani",
  "Strings", "Strings", "Synth Strings 1", "Synth Strings 2", "Choir Aahs", "Voice Oohs", "Synth Voice", "Orchestra Hit",
  "Trumpet", "Trombone", "Tuba", "Muted Trumpet", "French Horn", "Brass", "Synth Brass 1", "Synth Brass 2",
  "Soprano Sax", "Alto Sax", "Tenor Sax", "Baritone Sax", "Oboe", "English Horn", "Bassoon", "Clarinet",
  "Piccolo", "Flute", "Recorder", "Pan Flute", "Bottle", "Shakuhachi", "Whistle", "Ocarina",
];

function initializeTracks(player: any) {
  const result: TrackState[] = [];

  try {
    const midi = player.midiData;
    if (!midi?.tracks) {
      console.warn("[initializeTracks] No MIDI tracks found");
      return;
    }

    // List each MIDI track that contains note events.
    // Verovio creates one track per MusicXML part (track 0 is often tempo/meta only).
    for (let t = 0; t < midi.tracks.length; t++) {
      const track = midi.tracks[t];
      let hasNotes = false;
      let channel = 0;
      let program = 0;

      for (const ev of track.events) {
        const statusNibble = ev.statusByte & 0xf0;
        const ch = ev.statusByte & 0x0f;
        if (statusNibble === 0x90 && ev.data[1] > 0) {
          hasNotes = true;
          channel = ch;
        }
        if (statusNibble === 0xc0) {
          program = ev.data[0];
          channel = ch;
        }
      }

      if (!hasNotes) continue;

      const trackName = track.name || "";
      const gmName = channel === 9 ? "Drums" : (GM_INSTRUMENT_NAMES[program] ?? `Track ${t}`);
      const displayName = trackName || gmName;

      result.push({
        trackIndex: t,
        channel,
        name: `${result.length + 1}. ${displayName}`,
        program,
        muted: false,
        volume: 1,
        visible: true,
      });
    }

    console.info(`[initializeTracks] Found ${result.length} tracks:`, result.map(t => t.name));
  } catch (error) {
    console.warn("[initializeTracks] Error:", error);
  }

  $tracks.set(result.length > 0 ? result : [{ trackIndex: 0, channel: 0, name: "1. Piano", program: 0, muted: false, volume: 1, visible: true }]);
}

// Session cache for uploaded files — keyed by "upload:<fileName>"
const uploadCache = new Map<string, ArrayBuffer | string>();

export function usePlayer() {
  const playerRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const lastLoadedDataRef = useRef<{ data: ArrayBuffer | string; name: string } | null>(null);
  const settings = useStore($settings);
  const status = useStore($playerStatus);

  // Sync position and loop speed via requestAnimationFrame
  const syncPosition = useCallback(() => {
    if (playerRef.current) {
      $position.set(playerRef.current.position ?? 0);
      if ($loopAcceleration.get() > 0) {
        $loopCurrentSpeed.set(playerRef.current.loopCurrentSpeed ?? 1);
      }
    }
    rafRef.current = requestAnimationFrame(syncPosition);
  }, []);

  // Destroy current player instance
  const destroyPlayer = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    if (playerRef.current) {
      try {
        playerRef.current.destroy();
      } catch {
        // ignore destroy errors
      }
      playerRef.current = null;
    }
    $playerStatus.set("stopped");
    $position.set(0);
    $duration.set(0);
    $loopActive.set(false);
    $loopA.set(null);
    $loopB.set(null);
    $measureCount.set(0);
    $loopAcceleration.set(0);
    $loopCurrentSpeed.set(1);
  }, []);

  // Load a score
  const loadScore = useCallback(
    async (musicXml: ArrayBuffer | string, fileName?: string, sourceUrl?: string) => {
      if (!containerRef.current) return;

      // Store original data for reload when settings change.
      // Only update if this is a new file (not a settings/visibility reload).
      const fileId = sourceUrl ?? fileName ?? "";
      const isNewFile = !lastLoadedDataRef.current ||
        lastLoadedDataRef.current.name !== fileId;
      if (isNewFile) {
        lastLoadedDataRef.current = { data: musicXml, name: fileId };
        // Reset tracks and zoom for new file
        $tracks.set([]);
        $zoom.set(0.7);
      }

      // Save loop state before destroying — restore after reload (not new file).
      const savedLoop = !isNewFile
        ? {
            a: $loopA.get(),
            b: $loopB.get(),
            active: $loopActive.get(),
            acceleration: $loopAcceleration.get(),
            speed: $loopCurrentSpeed.get(),
          }
        : null;

      destroyPlayer();
      $playerStatus.set("loading");
      $loadingMessage.set("Loading modules...");

      try {
        await loadPlayerModules();
        $loadingMessage.set("Loading SoundFont...");

        // Clear container
        containerRef.current.innerHTML = "";

        const currentSettings = $settings.get();

        // Create renderer based on settings
        // Increase system spacing for individual part view (fewer systems per page, easier to read)
        const currentTracks = $tracks.get();
        const isSinglePartView = currentTracks.length > 0 && currentTracks.some(t => !t.visible);
        const renderer = new VerovioRenderer({
          font: currentSettings.musicFont,
          ...(isSinglePartView ? { spacingSystem: 12 } : {}),
        });

        // Create converter
        const converter = new VerovioConverter();

        // Filter MusicXML to show only visible parts (if any are hidden).
        let filteredMusicXml: ArrayBuffer | string = musicXml;
        const hasHiddenTracks = isSinglePartView;
        if (hasHiddenTracks) {
          try {
            let xmlString: string | null = null;

            if (musicXml instanceof ArrayBuffer) {
              // Try as plain XML text
              const text = new TextDecoder().decode(musicXml);
              if (text.includes('<score-partwise') || text.includes('<score-timewise')) {
                xmlString = text;
              } else {
                // Compressed .mxl — decompress using JSZip-like approach via the browser
                // The MXL format is a ZIP file. We use the same unzipit that musicxml-player uses.
                // Access it from the already-loaded module to avoid a separate import.
                const playerMod = await import("@virtuozo-io/musicxml-player");
                if (playerMod.parseMusicXml) {
                  // Use parseMusicXml to decompress — it returns the XML string
                  const { SaxonJSProcessor } = playerMod;
                  const xslt = new SaxonJSProcessor();
                  const result = await playerMod.parseMusicXml(musicXml, xslt);
                  xmlString = result.musicXml;
                }
              }
            } else {
              xmlString = musicXml;
            }

            if (xmlString) {
              const visibleIndices = currentTracks
                .filter(t => t.visible)
                .map(t => currentTracks.indexOf(t));
              filteredMusicXml = filterMusicXmlParts(xmlString, visibleIndices);
              console.info(`[usePlayer] Filtered to ${visibleIndices.length}/${currentTracks.length} parts`);
            }
          } catch (e) {
            console.warn('[usePlayer] Part filtering failed, using full score:', e);
          }
        }

        $loadingMessage.set("Rendering score...");
        const player = await Player.create({
          container: containerRef.current,
          musicXml: filteredMusicXml,
          renderer,
          converter,
          horizontal: currentSettings.layout === "horizontal",
          followCursor: currentSettings.followCursor,
          velocity: currentSettings.velocity,
          repeat: currentSettings.repeat,
          mute: currentSettings.muted,
          engineMode: currentSettings.engineMode as any,
          smoothScroll: currentSettings.scrollMode === "smooth",
        });

        playerRef.current = player;
        $duration.set(player.duration ?? 0);
        const rawTitle = player.title ?? "";
        const scoreTitle = rawTitle === "Untitled Score" || rawTitle === "Untitled score" ? "" : rawTitle;
        $title.set(scoreTitle);
        $currentFile.set(sourceUrl ?? fileName ?? null);
        $playerStatus.set("stopped");

        // Add to history on new file load (skip demo files)
        const isDemo = sourceUrl && DEMO_FILES.some((d) => d.path === sourceUrl);
        if (isNewFile && fileName && !isDemo) {
          const historyPath = sourceUrl ?? `upload:${fileName}`;
          addToHistory(scoreTitle || fileName, historyPath);
          if (!sourceUrl) {
            // Cache in memory for fast reload within session
            uploadCache.set(historyPath, musicXml);
            // Persist in localStorage for reload after page refresh
            storeUploadedFile(historyPath, musicXml);
          }
        }

        // Initialize track states from MIDI channels (only on first load of a file,
        // not on visibility/settings reloads which would overwrite the track state).
        const existingTracks = $tracks.get();
        if (existingTracks.length === 0 || !existingTracks.some(t => !t.visible)) {
          initializeTracks(player);
          $measureCount.set(player.measureCount ?? 0);
        }

        // Restore loop state after reload
        if (savedLoop?.active && savedLoop.a !== null && savedLoop.b !== null) {
          const ok = player.setLoopMeasures(savedLoop.a, savedLoop.b);
          if (ok) {
            $loopA.set(savedLoop.a);
            $loopB.set(savedLoop.b);
            $loopActive.set(true);
            $loopAcceleration.set(savedLoop.acceleration);
            $loopCurrentSpeed.set(savedLoop.speed);
            player.loopAcceleration = savedLoop.acceleration;
          }
        }

        // Pin scroll to top during initial load — Verovio fonts load async
        // and can shift layout, causing scroll anchoring to push content down
        if (containerRef.current) {
          const container = containerRef.current;
          container.scrollTop = 0;

          const observer = new MutationObserver(() => {
            container.scrollTop = 0;
          });
          observer.observe(container, { childList: true, subtree: true, attributes: true });

          // Stop pinning after 3s (fonts should be loaded by then)
          setTimeout(() => observer.disconnect(), 3000);
        }

        // Rasterize SVG pages to canvas for better performance (especially mobile).
        // This runs after Verovio has calculated all timing/position data.
        if (containerRef.current) {
          rasterizeSheetPages(containerRef.current, currentSettings.layout);
        }

        // Start position sync
        rafRef.current = requestAnimationFrame(syncPosition);
      } catch (error) {
        console.error("[usePlayer] Failed to load score:", error);
        $playerStatus.set("stopped");
      }
    },
    [destroyPlayer, syncPosition]
  );

  // Load from URL or from upload cache
  const loadFromUrl = useCallback(
    async (url: string, fileName?: string) => {
      try {
        // Check memory cache first, then localStorage for uploaded files
        if (url.startsWith("upload:")) {
          const cached = uploadCache.get(url) ?? getUploadedFile(url);
          if (cached) {
            await loadScore(cached, fileName ?? url.replace("upload:", ""));
            return;
          }
          console.warn("[usePlayer] Uploaded file no longer available");
          $playerStatus.set("stopped");
          return;
        }

        $playerStatus.set("loading");
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const buffer = await response.arrayBuffer();
        await loadScore(buffer, fileName ?? url.split("/").pop() ?? "", url);
      } catch (error) {
        console.error("[usePlayer] Failed to fetch score:", error);
        $playerStatus.set("stopped");
      }
    },
    [loadScore]
  );

  // Playback controls
  const play = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.play();
      $playerStatus.set("playing");
    }
  }, []);

  const pause = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.pause();
      $playerStatus.set("paused");
    }
  }, []);

  const togglePlayPause = useCallback(() => {
    const current = $playerStatus.get();
    if (current === "playing") {
      pause();
    } else {
      play();
    }
  }, [play, pause]);

  const stop = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.stop();
      $playerStatus.set("stopped");
      $position.set(0);
    }
  }, []);

  const rewind = useCallback(() => {
    if (playerRef.current) {
      playerRef.current.rewind();
      $position.set(0);
    }
  }, []);

  const goToEnd = useCallback(() => {
    if (playerRef.current && playerRef.current.duration > 0) {
      const endMs = playerRef.current.duration - 1;
      playerRef.current.seekTo(endMs);
      $position.set(endMs);
    }
  }, []);

  const seekTo = useCallback((percent: number) => {
    if (playerRef.current && playerRef.current.duration > 0) {
      const targetMs = (percent / 100) * playerRef.current.duration;
      playerRef.current.seekTo(targetMs);
      $position.set(targetMs);
    }
  }, []);

  // Track/channel controls
  const muteChannel = useCallback((channel: number, muted: boolean) => {
    if (playerRef.current) {
      playerRef.current.muteChannel(channel, muted);
    }
  }, []);

  const setChannelVolume = useCallback((channel: number, volume: number) => {
    if (playerRef.current) {
      playerRef.current.setChannelVolume(channel, volume);
    }
  }, []);

  const changeProgram = useCallback((channel: number, program: number) => {
    if (playerRef.current) {
      playerRef.current.programChange(channel, program);
    }
  }, []);

  // Reload the score showing only the visible parts.
  // Verovio cannot hide staves post-render (barlines/clefs are shared).
  // We filter the MusicXML source to remove hidden <part> elements,
  // then re-render with Verovio.
  const reloadWithVisibleParts = useCallback(() => {
    if (!lastLoadedDataRef.current) return;
    // The actual filtering happens in loadScore — it reads $tracks visibility.
    // We just trigger a reload.
    loadScore(lastLoadedDataRef.current.data, lastLoadedDataRef.current.name);
  }, [loadScore]);

  const toggleStaffVisibility = useCallback((trackIndex: number, visible: boolean) => {
    setTimeout(() => reloadWithVisibleParts(), 100);
  }, [reloadWithVisibleParts]);

  // Show a single part or all parts, with automatic zoom and layout
  const selectPart = useCallback((trackIndex: number | null) => {
    const tracks = $tracks.get();
    if (trackIndex === null) {
      // Conducteur : zoom 70%, horizontal
      tracks.forEach((t) => setTrackVisible(t.trackIndex, true));
      $zoom.set(0.7);
      updateSetting("layout", "horizontal");
    } else {
      // Partie séparée : zoom 150%, horizontal (défilement continu avec curseur centré)
      tracks.forEach((t) => setTrackVisible(t.trackIndex, t.trackIndex === trackIndex));
      $zoom.set(1.2);
      updateSetting("layout", "horizontal");
    }
    setTimeout(() => reloadWithVisibleParts(), 100);
  }, [reloadWithVisibleParts]);

  // Solo toggle — mute all tracks except the soloed ones.
  // When no track is soloed, all tracks play normally.
  // Note: the store is already toggled by TrackMixer before this is called.
  const toggleSolo = useCallback((_trackIndex: number) => {
    if (!playerRef.current) return;

    const tracks = $tracks.get();
    const soloList = $soloTracks.get();

    if (soloList.length === 0) {
      // No solo active — unmute all (respect individual mute state)
      tracks.forEach((t) => {
        playerRef.current!.muteChannel(t.channel, t.muted);
      });
    } else {
      // Solo active — mute everything except soloed tracks
      tracks.forEach((t) => {
        const isSoloed = soloList.includes(t.trackIndex);
        playerRef.current!.muteChannel(t.channel, !isSoloed);
      });
    }
  }, []);

  // Metronome mode toggle: off → count-in → accompany → off
  const cycleMetronome = useCallback(() => {
    const current = $metronomeMode.get();
    const next = current === "off" ? "count-in" : current === "count-in" ? "accompany" : "off";
    $metronomeMode.set(next);
    if (playerRef.current) {
      playerRef.current.metronomeMode = next;
    }
  }, []);

  // A-B loop by measure numbers (1-based)
  const setLoopMeasures = useCallback((a: number, b: number) => {
    if (!playerRef.current) return;
    const ok = playerRef.current.setLoopMeasures(a, b);
    if (ok) {
      $loopA.set(a);
      $loopB.set(b);
      $loopActive.set(true);
      playerRef.current.play();
      $playerStatus.set("playing");
    }
  }, []);

  const clearLoop = useCallback(() => {
    playerRef.current?.clearLoop();
    $loopA.set(null);
    $loopB.set(null);
    $loopActive.set(false);
    $loopAcceleration.set(0);
    $loopCurrentSpeed.set(1);
  }, []);

  const setLoopAcceleration = useCallback((percent: number) => {
    if (!playerRef.current) return;
    playerRef.current.loopAcceleration = percent;
    $loopAcceleration.set(percent);
    $loopCurrentSpeed.set(1);
  }, []);

  // Update player properties when playback settings change (no reload needed)
  useEffect(() => {
    if (!playerRef.current) return;
    playerRef.current.velocity = settings.velocity;
    playerRef.current.mute = settings.muted;
    playerRef.current.repeat = settings.repeat;
  }, [settings.velocity, settings.muted, settings.repeat]);

  // Reload score when visual/render settings change (requires full rebuild)
  const prevRendererRef = useRef(settings.renderer);
  const prevLayoutRef = useRef(settings.layout);
  const prevFontRef = useRef(settings.musicFont);
  const prevScrollModeRef = useRef(settings.scrollMode);

  useEffect(() => {
    const rendererChanged = prevRendererRef.current !== settings.renderer;
    const layoutChanged = prevLayoutRef.current !== settings.layout;
    const fontChanged = prevFontRef.current !== settings.musicFont;
    const scrollModeChanged = prevScrollModeRef.current !== settings.scrollMode;

    prevRendererRef.current = settings.renderer;
    prevLayoutRef.current = settings.layout;
    prevFontRef.current = settings.musicFont;
    prevScrollModeRef.current = settings.scrollMode;

    if ((rendererChanged || layoutChanged || fontChanged || scrollModeChanged) && lastLoadedDataRef.current) {
      loadScore(lastLoadedDataRef.current.data, lastLoadedDataRef.current.name);
    }
  }, [settings.renderer, settings.layout, settings.musicFont, settings.scrollMode, loadScore]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      destroyPlayer();
    };
  }, [destroyPlayer]);

  return {
    containerRef,
    status,
    play,
    pause,
    togglePlayPause,
    stop,
    rewind,
    goToEnd,
    seekTo,
    loadScore,
    loadFromUrl,
    destroyPlayer,
    muteChannel,
    setChannelVolume,
    changeProgram,
    toggleStaffVisibility,
    selectPart,
    toggleSolo,
    setLoopMeasures,
    clearLoop,
    setLoopAcceleration,
    cycleMetronome,
  };
}
