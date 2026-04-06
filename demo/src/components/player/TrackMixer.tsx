import { useCallback } from "react";
import { useStore } from "@nanostores/react";
import { Volume2, VolumeX, SlidersHorizontal, Eye, EyeOff, Headphones } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  $tracks,
  $isMixerOpen,
  $soloTracks,
  setTrackMuted,
  setTrackVolume,
  setTrackVisible,
  setTrackProgram,
  toggleSoloTrack,
} from "@/lib/player-store";

/**
 * GM instrument groups for the dropdown selector.
 * Grouped by family with the most common orchestral instruments first.
 */
const GM_INSTRUMENT_GROUPS = [
  {
    label: "Cordes",
    instruments: [
      { program: 40, name: "Violon" },
      { program: 40, name: "Violon 2", altKey: "violin2" },
      { program: 41, name: "Alto" },
      { program: 42, name: "Violoncelle" },
      { program: 43, name: "Contrebasse" },
      { program: 44, name: "Cordes tremolo" },
      { program: 45, name: "Cordes pizzicato" },
      { program: 48, name: "Ensemble de cordes" },
      { program: 49, name: "Cordes lentes" },
    ],
  },
  {
    label: "Cordes pincées",
    instruments: [
      { program: 24, name: "Guitare nylon" },
      { program: 25, name: "Guitare folk" },
      { program: 27, name: "Guitare électrique" },
      { program: 25, name: "Guitare 12 cordes", altKey: "guitar12" },
      { program: 24, name: "Mandoline", altKey: "mandolin" },
      { program: 24, name: "Mandole", altKey: "mandola" },
      { program: 24, name: "Ukulélé", altKey: "ukulele" },
      { program: 46, name: "Harpe chromatique" },
      { program: 32, name: "Basse acoustique" },
      { program: 33, name: "Basse (doigts)" },
      { program: 34, name: "Basse (médiator)" },
      { program: 35, name: "Basse fretless" },
    ],
  },
  {
    label: "Bois",
    instruments: [
      { program: 73, name: "Flûte" },
      { program: 72, name: "Piccolo" },
      { program: 74, name: "Flûte à bec" },
      { program: 68, name: "Hautbois" },
      { program: 69, name: "Cor anglais" },
      { program: 71, name: "Clarinette" },
      { program: 70, name: "Basson" },
      { program: 64, name: "Saxophone soprano" },
      { program: 65, name: "Saxophone alto" },
      { program: 66, name: "Saxophone ténor" },
      { program: 67, name: "Saxophone baryton" },
    ],
  },
  {
    label: "Cuivres",
    instruments: [
      { program: 56, name: "Trompette" },
      { program: 57, name: "Trombone" },
      { program: 58, name: "Tuba" },
      { program: 60, name: "Cor d'harmonie" },
      { program: 59, name: "Trompette bouchée" },
      { program: 61, name: "Section de cuivres" },
    ],
  },
  {
    label: "Percussions",
    instruments: [
      { program: 47, name: "Timbales" },
      { program: 13, name: "Xylophone" },
      { program: 12, name: "Marimba" },
      { program: 11, name: "Vibraphone" },
      { program: 9, name: "Glockenspiel" },
      { program: 14, name: "Cloches tubulaires" },
      { program: 8, name: "Célesta" },
    ],
  },
  {
    label: "Claviers",
    instruments: [
      { program: 0, name: "Piano" },
      { program: 6, name: "Clavecin" },
      { program: 19, name: "Orgue d'église" },
      { program: 16, name: "Orgue" },
      { program: 21, name: "Accordéon" },
    ],
  },
  {
    label: "Voix",
    instruments: [
      { program: 52, name: "Voix soprano", altKey: "voix-soprano" },
      { program: 52, name: "Voix alto", altKey: "voix-alto" },
      { program: 52, name: "Voix ténor", altKey: "voix-tenor" },
      { program: 52, name: "Voix basse", altKey: "voix-basse" },
      { program: 52, name: "Chœur Aahs" },
      { program: 53, name: "Chœur Oohs" },
      { program: 52, name: "Chœur d'enfants", altKey: "choeur-enfants" },
      { program: 54, name: "Voix synthétique" },
    ],
  },
] as const;

interface TrackMixerProps {
  onMuteChannel: (channel: number, muted: boolean) => void;
  onSetChannelVolume: (channel: number, volume: number) => void;
  onChangeProgram: (channel: number, program: number) => void;
  onToggleStaffVisibility: (trackIndex: number, visible: boolean) => void;
  onToggleSolo: (trackIndex: number) => void;
}

export function TrackMixer({
  onMuteChannel,
  onSetChannelVolume,
  onChangeProgram,
  onToggleStaffVisibility,
  onToggleSolo,
}: TrackMixerProps) {
  const tracks = useStore($tracks);
  const isOpen = useStore($isMixerOpen);
  const soloTracks = useStore($soloTracks);

  const handleMuteToggle = useCallback(
    (trackIndex: number, channel: number, currentMuted: boolean) => {
      const newMuted = !currentMuted;
      setTrackMuted(trackIndex, newMuted);
      onMuteChannel(channel, newMuted);
    },
    [onMuteChannel]
  );

  const handleVolumeChange = useCallback(
    (trackIndex: number, channel: number, volume: number) => {
      setTrackVolume(trackIndex, volume);
      onSetChannelVolume(channel, volume);
    },
    [onSetChannelVolume]
  );

  const handleProgramChange = useCallback(
    (trackIndex: number, channel: number, program: number) => {
      setTrackProgram(trackIndex, program);
      onChangeProgram(channel, program);
    },
    [onChangeProgram]
  );

  const handleVisibilityToggle = useCallback(
    (trackIndex: number, currentVisible: boolean) => {
      const newVisible = !currentVisible;
      setTrackVisible(trackIndex, newVisible);
      onToggleStaffVisibility(trackIndex, newVisible);
    },
    [onToggleStaffVisibility]
  );

  const handleSoloToggle = useCallback(
    (trackIndex: number) => {
      toggleSoloTrack(trackIndex);
      onToggleSolo(trackIndex);
    },
    [onToggleSolo]
  );

  if (!isOpen) return null;

  return (
    <div className="w-96">
      <div className="rounded-xl border bg-background/95 backdrop-blur-md shadow-lg p-3">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-xs font-medium flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Tracks
          </h3>
          <Button
            variant="ghost"
            size="sm"
            className="h-5 px-1.5 text-[10px] text-muted-foreground"
            onClick={() => $isMixerOpen.set(false)}
          >
            Close
          </Button>
        </div>
        <div className="space-y-2 max-h-72 overflow-y-auto">
          {tracks.map((track) => {
            const isSoloed = soloTracks.includes(track.trackIndex);
            return (
              <div
                key={track.trackIndex}
                className={`rounded-lg px-2 py-1.5 ${
                  isSoloed ? "bg-accent/50" : ""
                }`}
              >
                {/* Top row: controls + name */}
                <div className="flex items-center gap-1 mb-1">
                  {/* Solo */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-6 w-6 p-0 shrink-0 ${
                      isSoloed ? "text-primary" : "text-muted-foreground/40"
                    }`}
                    onClick={() => handleSoloToggle(track.trackIndex)}
                    title={isSoloed ? "Remove from solo" : "Solo this track"}
                  >
                    <Headphones className="h-3.5 w-3.5" />
                  </Button>

                  {/* Visibility */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-6 w-6 p-0 shrink-0 ${
                      track.visible ? "text-muted-foreground" : "text-muted-foreground/30"
                    }`}
                    onClick={() => handleVisibilityToggle(track.trackIndex, track.visible)}
                    title={track.visible ? "Hide staff" : "Show staff"}
                  >
                    {track.visible ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                  </Button>

                  {/* Mute */}
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-6 w-6 p-0 shrink-0 ${
                      track.muted ? "text-destructive" : "text-muted-foreground"
                    }`}
                    onClick={() => handleMuteToggle(track.trackIndex, track.channel, track.muted)}
                  >
                    {track.muted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </Button>

                  {/* Track name */}
                  <span
                    className={`text-xs font-medium flex-1 truncate ${
                      track.muted ? "text-muted-foreground line-through" : ""
                    } ${!track.visible ? "opacity-40" : ""}`}
                  >
                    {track.name}
                  </span>
                </div>

                {/* Bottom row: instrument selector + volume */}
                <div className="flex items-center gap-2 pl-1">
                  {/* Instrument dropdown */}
                  <Select
                    value={String(track.program)}
                    onValueChange={(v) =>
                      handleProgramChange(track.trackIndex, track.channel, parseInt(v, 10))
                    }
                  >
                    <SelectTrigger className="h-6 w-28 text-[10px] shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {GM_INSTRUMENT_GROUPS.map((group) => (
                        <div key={group.label}>
                          <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                            {group.label}
                          </div>
                          {group.instruments.map((instr) => {
                            const key = ("altKey" in instr && instr.altKey) ? instr.altKey : `${group.label}-${instr.program}`;
                            return (
                              <SelectItem
                                key={key}
                                value={String(instr.program)}
                                className="text-xs"
                              >
                                {instr.name}
                              </SelectItem>
                            );
                          })}
                        </div>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Volume slider */}
                  <Slider
                    value={[track.volume]}
                    min={0}
                    max={1}
                    step={0.01}
                    onValueChange={([v]) =>
                      handleVolumeChange(track.trackIndex, track.channel, v)
                    }
                    className="flex-1"
                    disabled={track.muted}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
