import { useState } from "react";
import { useStore } from "@nanostores/react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Square,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Repeat,
  Repeat1,
  X,
  ZoomIn,
  ZoomOut,
  Gauge,
} from "lucide-react";
import { TrackMixer } from "./TrackMixer";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "@/components/ui/tooltip";
import {
  $playerStatus,
  $progress,
  $duration,
  $formattedPosition,
  $formattedDuration,
  $isNavCollapsed,
  $isMixerOpen,
  $loopActive,
  $loopA,
  $loopB,
  $measureCount,
  $loopAcceleration,
  $loopCurrentSpeed,
  $zoom,
  $settings,
  $metronomeMode,
  updateSetting,
} from "@/lib/player-store";

interface NavigationBarProps {
  onPlayPause: () => void;
  onStop: () => void;
  onRewind: () => void;
  onGoToEnd: () => void;
  onSeek: (percent: number) => void;
  onMuteChannel: (channel: number, muted: boolean) => void;
  onSetChannelVolume: (channel: number, volume: number) => void;
  onChangeProgram: (channel: number, program: number) => void;
  onToggleStaffVisibility: (trackIndex: number, visible: boolean) => void;
  onToggleSolo: (trackIndex: number) => void;
  onSetLoopMeasures: (a: number, b: number) => void;
  onClearLoop: () => void;
  onSetLoopAcceleration: (percent: number) => void;
  onCycleMetronome: () => void;
}

export function NavigationBar({
  onPlayPause,
  onStop,
  onRewind,
  onGoToEnd,
  onSeek,
  onMuteChannel,
  onSetChannelVolume,
  onChangeProgram,
  onToggleStaffVisibility,
  onToggleSolo,
  onSetLoopMeasures,
  onClearLoop,
  onSetLoopAcceleration,
  onCycleMetronome,
}: NavigationBarProps) {
  const status = useStore($playerStatus);
  const progress = useStore($progress);
  const formattedPosition = useStore($formattedPosition);
  const formattedDuration = useStore($formattedDuration);
  const isCollapsed = useStore($isNavCollapsed);
  const isMixerOpen = useStore($isMixerOpen);

  const zoom = useStore($zoom);
  const settings = useStore($settings);
  const metronomeMode = useStore($metronomeMode);
  const loopActive = useStore($loopActive);
  const loopAcceleration = useStore($loopAcceleration);
  const loopCurrentSpeed = useStore($loopCurrentSpeed);
  const loopA = useStore($loopA);
  const loopB = useStore($loopB);
  const measureCount = useStore($measureCount);
  const duration = useStore($duration);

  // Local state for the loop panel and input fields
  const [loopPanelOpen, setLoopPanelOpen] = useState(false);
  const [inputA, setInputA] = useState("");
  const [inputB, setInputB] = useState("");

  // Zoom edit mode
  const [zoomEditing, setZoomEditing] = useState(false);
  const [zoomInput, setZoomInput] = useState("");

  const isPlaying = status === "playing";
  const isDisabled = status === "stopped" && progress === 0;

  const handleApplyLoop = () => {
    const a = parseInt(inputA, 10);
    const b = parseInt(inputB, 10);
    if (!a || !b || a < 1 || b < 1 || a >= b || a > measureCount || b > measureCount) return;
    onSetLoopMeasures(a, b);
  };

  const handleClearLoop = () => {
    onClearLoop();
    setInputA("");
    setInputB("");
  };

  if (isCollapsed) {
    return (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50">
        <Button
          variant="secondary"
          size="icon"
          className="rounded-full shadow-lg backdrop-blur-sm bg-background/80 h-12 w-12"
          onClick={() => $isNavCollapsed.set(false)}
        >
          <ChevronUp className="h-5 w-5" />
        </Button>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={3000} skipDelayDuration={3000}>
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-background border-t border-border shadow-[0_-2px_10px_rgba(0,0,0,0.1)]">
        {/* Seekbar — full width */}
        <div className="flex items-center gap-2 px-4 pt-2">
          <span className="text-[10px] text-muted-foreground w-9 text-right font-mono shrink-0">
            {formattedPosition}
          </span>
          <div className="flex-1 relative">
            <Slider
              value={[progress]}
              max={100}
              step={0.1}
              onValueChange={([val]) => onSeek(val)}
              disabled={status === "loading"}
            />
            {loopActive && loopA !== null && loopB !== null && measureCount > 0 && (() => {
              const startPct = ((loopA - 1) / measureCount) * 100;
              const endPct = (loopB / measureCount) * 100;
              return (
                <>
                  <div className="absolute top-0 bottom-0 w-0.5 bg-orange-500 pointer-events-none" style={{ left: `${startPct}%` }} />
                  <div className="absolute top-0 bottom-0 w-0.5 bg-orange-500 pointer-events-none" style={{ left: `${endPct}%` }} />
                  <div className="absolute top-0 bottom-0 bg-orange-500/20 pointer-events-none rounded-sm" style={{ left: `${startPct}%`, width: `${endPct - startPct}%` }} />
                </>
              );
            })()}
          </div>
          <span className="text-[10px] text-muted-foreground w-9 font-mono shrink-0">
            {formattedDuration}
          </span>
        </div>

        {/* Controls — centered, wrap on small screens */}
        <div className="flex items-center justify-center flex-wrap gap-1 px-3 py-1.5">
          {/* Transport — always first */}
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onRewind} disabled={status === "loading"}>
            <SkipBack className="h-4 w-4" />
          </Button>
          <Button variant="default" size="icon" className="rounded-full h-9 w-9" onClick={onPlayPause} disabled={status === "loading"}>
            {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onGoToEnd} disabled={status === "loading"}>
            <SkipForward className="h-4 w-4" />
          </Button>

          <div className="w-px h-5 bg-border mx-0.5 hidden sm:block" />

          {/* Loop + Metronome */}
          <Tooltip><TooltipTrigger asChild>
            <Button variant={loopActive ? "default" : "outline"} size="sm"
              className={`h-8 px-3 gap-1.5 text-xs font-semibold ${loopActive ? "bg-orange-500 hover:bg-orange-600 text-white" : ""}`}
              onClick={() => setLoopPanelOpen(!loopPanelOpen)} disabled={status === "loading" || measureCount === 0}>
              <Repeat className="h-4 w-4" />
              A-B
            </Button>
          </TooltipTrigger><TooltipContent side="top" sideOffset={12}>Boucle A-B</TooltipContent></Tooltip>

          <Tooltip><TooltipTrigger asChild>
            <Button variant={metronomeMode !== "off" ? "secondary" : "ghost"} size="sm"
              className={`h-8 px-2 text-[11px] font-mono ${metronomeMode !== "off" ? "text-primary" : ""}`}
              onClick={onCycleMetronome} disabled={status === "loading"}>
              {metronomeMode === "off" ? "Met." : metronomeMode === "count-in" ? "1234" : "Tick"}
            </Button>
          </TooltipTrigger><TooltipContent side="top" sideOffset={12}>
            {metronomeMode === "off" ? "Metronome: Off" : metronomeMode === "count-in" ? "Décompte" : "Accompagnement"}
          </TooltipContent></Tooltip>

          <div className="w-px h-5 bg-border mx-0.5 hidden sm:block" />

          {/* Speed */}
          <Button variant="ghost" size="icon" className="h-8 w-8"
            onClick={() => { const v = Math.max(0.25, settings.velocity - 0.1); updateSetting("velocity", Math.round(v * 100) / 100); }}>
            <Gauge className="h-3.5 w-3.5" />
          </Button>
          <span className="text-[11px] text-muted-foreground font-mono w-8 text-center">{settings.velocity.toFixed(1)}x</span>
          <Button variant="ghost" size="icon" className="h-8 w-8"
            onClick={() => { const v = Math.min(2, settings.velocity + 0.1); updateSetting("velocity", Math.round(v * 100) / 100); }}>
            <Gauge className="h-3.5 w-3.5" />
          </Button>

          {/* Repeat */}
          <Button variant={settings.repeat > 0 ? "secondary" : "ghost"} size="sm" className="h-8 px-2 text-[11px] font-mono"
            onClick={() => { const next = settings.repeat >= 10 ? 0 : settings.repeat + 1; updateSetting("repeat", next); }}>
            {settings.repeat === 0 ? "x1" : `x${settings.repeat}`}
          </Button>

          <div className="w-px h-5 bg-border mx-0.5 hidden sm:block" />

          {/* Zoom */}
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => $zoom.set(Math.max(0.25, zoom - 0.1))}>
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          {zoomEditing ? (
            <input type="number" min={25} max={200} autoFocus value={zoomInput}
              onChange={(e) => setZoomInput(e.target.value)}
              onBlur={() => { const v = parseInt(zoomInput, 10); if (v >= 25 && v <= 200) $zoom.set(v / 100); setZoomEditing(false); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setZoomEditing(false); }}
              className="w-10 h-6 text-[10px] text-center font-mono rounded border bg-background px-0" />
          ) : (
            <button className="text-[11px] text-muted-foreground font-mono w-8 text-center hover:text-foreground cursor-text"
              onClick={() => { setZoomInput(String(Math.round(zoom * 100))); setZoomEditing(true); }}>
              {Math.round(zoom * 100)}%
            </button>
          )}
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => $zoom.set(Math.min(2, zoom + 0.1))}>
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>

          {/* Mixer */}
          <Tooltip><TooltipTrigger asChild>
            <Button variant={isMixerOpen ? "secondary" : "ghost"} size="icon" className="h-8 w-8" onClick={() => $isMixerOpen.set(!isMixerOpen)} disabled={status === "loading"}>
              <SlidersHorizontal className="h-4 w-4" />
            </Button>
          </TooltipTrigger><TooltipContent side="top" sideOffset={12}>Mixer</TooltipContent></Tooltip>
        </div>

        {/* Popover panels — positioned above the bar */}
        {loopPanelOpen && (
          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-4">
            <div className="w-72 rounded-xl border bg-background shadow-lg p-3">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-medium flex items-center gap-1.5">
                    <Repeat className="h-3.5 w-3.5" /> Loop A-B
                    {measureCount > 0 && <span className="text-muted-foreground font-normal">({measureCount} mes.)</span>}
                  </h3>
                  <Button variant="ghost" size="sm" className="h-5 px-1.5 text-[10px] text-muted-foreground" onClick={() => setLoopPanelOpen(false)}>Fermer</Button>
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground">A</label>
                  <input type="number" min={1} max={measureCount} placeholder="1" value={inputA} onChange={(e) => setInputA(e.target.value)} className="w-14 h-7 text-xs text-center rounded-md border bg-background px-1" />
                  <label className="text-xs text-muted-foreground">B</label>
                  <input type="number" min={1} max={measureCount} placeholder={String(measureCount)} value={inputB} onChange={(e) => setInputB(e.target.value)} className="w-14 h-7 text-xs text-center rounded-md border bg-background px-1" />
                  <Button variant="default" size="sm" className="h-7 px-3 text-xs" onClick={handleApplyLoop} disabled={!inputA || !inputB}>Go</Button>
                  {loopActive && <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground" onClick={handleClearLoop}><X className="h-3.5 w-3.5" /></Button>}
                </div>
                {loopActive && (
                  <div className="mt-2 pt-2 border-t">
                    <div className="flex items-center gap-2">
                      <label className="text-[10px] text-muted-foreground whitespace-nowrap">Accel.</label>
                      <select value={loopAcceleration} onChange={(e) => onSetLoopAcceleration(parseInt(e.target.value, 10))} className="h-6 text-[10px] rounded border bg-background px-1">
                        <option value={0}>Off</option><option value={5}>+5%</option><option value={10}>+10%</option>
                        <option value={15}>+15%</option><option value={20}>+20%</option><option value={25}>+25%</option>
                      </select>
                      {loopAcceleration > 0 && <span className="text-[10px] font-mono text-orange-500">{Math.round(loopCurrentSpeed * 100)}%</span>}
                    </div>
                    <p className="text-[10px] text-orange-500 mt-1">Boucle mesures {loopA} à {loopB}{loopAcceleration > 0 && ` — +${loopAcceleration}% par boucle`}</p>
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Track Mixer panel */}
        <div className="absolute bottom-full right-4 mb-2">
          <TrackMixer onMuteChannel={onMuteChannel} onSetChannelVolume={onSetChannelVolume} onChangeProgram={onChangeProgram}
            onToggleStaffVisibility={onToggleStaffVisibility} onToggleSolo={onToggleSolo} />
        </div>
      </div>
    </TooltipProvider>
  );
}
