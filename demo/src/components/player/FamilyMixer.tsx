import { useCallback } from "react";
import { useStore } from "@nanostores/react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { $settings } from "@/lib/player-store";

const FAMILIES = [
  { id: "strings", label: "Strings", color: "bg-amber-500" },
  { id: "woodwinds", label: "Woodwinds", color: "bg-green-500" },
  { id: "brass", label: "Brass", color: "bg-yellow-500" },
  { id: "percussion", label: "Percussion", color: "bg-red-500" },
  { id: "keyboards", label: "Keyboards", color: "bg-blue-500" },
  { id: "voices", label: "Voices", color: "bg-purple-500" },
] as const;

interface FamilyState {
  muted: boolean;
  volume: number;
}

interface FamilyMixerProps {
  familyStates: Record<string, FamilyState>;
  onSetFamilyVolume: (family: string, volume: number) => void;
  onMuteFamily: (family: string, muted: boolean) => void;
}

export function FamilyMixer({
  familyStates,
  onSetFamilyVolume,
  onMuteFamily,
}: FamilyMixerProps) {
  const settings = useStore($settings);

  // Only show in HD mode
  if (settings.engineMode !== "hd") return null;

  return (
    <div className="space-y-1">
      <h4 className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide mb-2">
        Families
      </h4>
      {FAMILIES.map((family) => {
        const state = familyStates[family.id] ?? { muted: false, volume: 1 };
        return (
          <div key={family.id} className="flex items-center gap-1.5 py-0.5">
            <div className={`w-2 h-2 rounded-full ${family.color} shrink-0`} />
            <Button
              variant="ghost"
              size="sm"
              className={`h-6 w-6 p-0 shrink-0 ${
                state.muted ? "text-destructive" : "text-muted-foreground"
              }`}
              onClick={() => onMuteFamily(family.id, !state.muted)}
            >
              {state.muted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </Button>
            <span
              className={`text-xs w-16 truncate ${
                state.muted ? "text-muted-foreground line-through" : ""
              }`}
            >
              {family.label}
            </span>
            <Slider
              value={[state.volume]}
              min={0}
              max={1}
              step={0.01}
              onValueChange={([v]) => onSetFamilyVolume(family.id, v)}
              className="flex-1"
              disabled={state.muted}
            />
          </div>
        );
      })}
    </div>
  );
}
