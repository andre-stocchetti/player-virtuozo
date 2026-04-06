import { useEffect, useCallback } from "react";
import { useStore } from "@nanostores/react";
import { Loader2, Sun, Moon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NavigationBar } from "./NavigationBar";
import { SettingsDrawer } from "./SettingsDrawer";
import { usePlayer } from "@/lib/use-player";
import {
  $playerStatus,
  $title,
  $settings,
  $loadingMessage,
  $zoom,
  $tracks,
  setTrackVisible,
  DEMO_FILES,
  $history,
} from "@/lib/player-store";

export function PlayerView() {
  const {
    containerRef,
    togglePlayPause,
    stop,
    rewind,
    goToEnd,
    seekTo,
    loadScore,
    loadFromUrl,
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
  } = usePlayer();

  const status = useStore($playerStatus);
  const title = useStore($title);
  const settings = useStore($settings);
  const loadingMessage = useStore($loadingMessage);
  const zoom = useStore($zoom);
  const tracks = useStore($tracks);

  // On mount: reload last user file from history, or fall back to first demo
  useEffect(() => {
    const history = $history.get();
    if (history.length > 0) {
      const last = history[0];
      if (last.path.startsWith("upload:")) {
        // Uploaded file — try to restore from localStorage
        import("@/lib/player-store").then(({ getUploadedFile }) => {
          const data = getUploadedFile(last.path);
          if (data) {
            loadScore(data, last.name);
          } else {
            // Data lost — fall back to demo
            loadFirstDemo();
          }
        });
      } else {
        loadFromUrl(last.path, last.name);
      }
    } else {
      loadFirstDemo();
    }

    function loadFirstDemo() {
      if (DEMO_FILES.length > 0) {
        const sorted = [...DEMO_FILES].sort((a, b) => a.name.localeCompare(b.name));
        loadFromUrl(sorted[0].path, sorted[0].name);
      }
    }
  }, []);

  // Handle file upload from drawer
  const handleLoadFile = useCallback(
    (data: ArrayBuffer | string, fileName: string) => {
      loadScore(data, fileName);
    },
    [loadScore]
  );

  const handleLoadUrl = useCallback(
    (url: string, fileName: string) => {
      loadFromUrl(url, fileName);
    },
    [loadFromUrl]
  );

  // Apply zoom to the .player-sheet element (created dynamically by the Player)
  useEffect(() => {
    if (!containerRef.current) return;
    const sheet = containerRef.current.querySelector('.player-sheet') as HTMLElement;
    if (sheet) {
      (sheet.style as any).zoom = zoom;
    }
  }, [zoom, status]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      switch (e.key) {
        case " ":
          e.preventDefault();
          togglePlayPause();
          break;
        case "Escape":
          stop();
          break;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [togglePlayPause, stop]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-background">
      {/* Theme toggle */}
      <ThemeToggle />

      {/* Settings drawer */}
      <SettingsDrawer onLoadFile={handleLoadFile} onLoadUrl={handleLoadUrl} />

      {/* Title + Part selector */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
        {title && (
          <h1 className="text-sm font-medium text-muted-foreground bg-background/80 backdrop-blur-sm px-4 py-1.5 rounded-full border">
            {title}
          </h1>
        )}
        {tracks.length > 1 && (
          <Select
            value={
              tracks.every((t) => t.visible) ? "all" :
              String(tracks.find((t) => t.visible)?.trackIndex ?? "all")
            }
            onValueChange={(v) => selectPart(v === "all" ? null : parseInt(v, 10))}
          >
            <SelectTrigger className="h-8 w-44 text-xs bg-background/80 backdrop-blur-sm border rounded-full">
              <SelectValue placeholder="Toutes les parties" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Toutes les parties</SelectItem>
              {tracks.map((t) => (
                <SelectItem key={t.trackIndex} value={String(t.trackIndex)}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Loading overlay */}
      {status === "loading" && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/50 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <span className="text-sm text-muted-foreground">{loadingMessage}</span>
          </div>
        </div>
      )}

      {/* Score container */}
      <div
        className="h-full w-full overflow-auto pb-44 pt-14 scroll-pt-14 [overflow-anchor:none]"
        data-layout={settings.layout}
      >
        <div
          ref={containerRef}
          className="mx-auto px-4"
          style={{ maxWidth: "1200px" }}
        />
      </div>

      {/* Navigation bar */}
      <NavigationBar
        onPlayPause={togglePlayPause}
        onStop={stop}
        onRewind={rewind}
        onGoToEnd={goToEnd}
        onSeek={seekTo}
        onMuteChannel={muteChannel}
        onSetChannelVolume={setChannelVolume}
        onChangeProgram={changeProgram}
        onToggleStaffVisibility={toggleStaffVisibility}
        onToggleSolo={toggleSolo}
        onSetLoopMeasures={setLoopMeasures}
        onClearLoop={clearLoop}
        onSetLoopAcceleration={setLoopAcceleration}
        onCycleMetronome={cycleMetronome}
      />
    </div>
  );
}

function ThemeToggle() {
  const toggleTheme = useCallback(() => {
    const html = document.documentElement;
    const isDark = html.classList.contains("dark");
    html.classList.toggle("dark", !isDark);
    localStorage.setItem("theme", isDark ? "light" : "dark");
  }, []);

  return (
    <Button
      variant="ghost"
      size="icon"
      className="fixed top-4 right-4 z-40 rounded-full bg-background/80 backdrop-blur-sm shadow-md"
      onClick={toggleTheme}
    >
      <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
    </Button>
  );
}
