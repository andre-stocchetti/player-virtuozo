import { useCallback, useRef } from "react";
import { useStore } from "@nanostores/react";
import {
  Settings,
  Upload,
  Music,
  Eye,
  Volume2,
  LayoutGrid,
  History,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Separator } from "@/components/ui/separator";
import {
  $settings,
  $isDrawerOpen,
  $currentFile,
  $history,
  updateSetting,
  clearHistory,
  DEMO_FILES,
  type RendererType,
  type EngineMode,
  type LayoutType,
  type MusicFont,
  type ScrollMode,
} from "@/lib/player-store";

interface SettingsDrawerProps {
  onLoadFile: (data: ArrayBuffer | string, fileName: string) => void;
  onLoadUrl: (url: string, fileName: string) => void;
}

export function SettingsDrawer({ onLoadFile, onLoadUrl }: SettingsDrawerProps) {
  const settings = useStore($settings);
  const isOpen = useStore($isDrawerOpen);
  const currentFile = useStore($currentFile);
  const history = useStore($history);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result) {
          onLoadFile(reader.result as ArrayBuffer, file.name);
        }
      };
      reader.readAsArrayBuffer(file);
    },
    [onLoadFile]
  );

  const handleDemoSelect = useCallback(
    (path: string) => {
      const demo = DEMO_FILES.find((d) => d.path === path);
      if (demo) {
        onLoadUrl(demo.path, demo.name);
        $isDrawerOpen.set(false);
      }
    },
    [onLoadUrl]
  );

  return (
    <Sheet open={isOpen} onOpenChange={(open) => $isDrawerOpen.set(open)}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="fixed top-4 left-4 z-40 rounded-full bg-background/80 backdrop-blur-sm shadow-md"
        >
          <Settings className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="overflow-y-auto w-80">
        <SheetHeader>
          <SheetTitle>Paramètres</SheetTitle>
        </SheetHeader>

        <div className="space-y-6 mt-6">
          {/* File section */}
          <section>
            <h3 className="flex items-center gap-2 text-sm font-medium mb-3">
              <Upload className="h-4 w-4" />
              Fichier
            </h3>
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xml,.musicxml,.mxl"
                onChange={handleFileUpload}
                className="hidden"
              />
              <Button
                variant="outline"
                className="w-full"
                onClick={() => fileInputRef.current?.click()}
              >
                Charger un fichier MusicXML
              </Button>
              {currentFile && (
                <p className="text-xs text-muted-foreground truncate">
                  Current: {currentFile}
                </p>
              )}
            </div>
          </section>

          <Separator />

          {/* History section */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <History className="h-4 w-4" />
                Historique
              </h3>
              {history.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[10px] text-muted-foreground"
                  onClick={clearHistory}
                >
                  <Trash2 className="h-3 w-3 mr-1" />
                  Vider
                </Button>
              )}
            </div>
            <div className="space-y-1">
              {history.length === 0 ? (
                <p className="text-xs text-muted-foreground italic">Aucun morceau récent</p>
              ) : (
                history.map((entry, i) => {
                  const isUpload = entry.path.startsWith("upload:");
                  return (
                    <Button
                      key={`${entry.path}-${i}`}
                      variant={currentFile === entry.path ? "secondary" : "ghost"}
                      size="sm"
                      className="w-full justify-start text-xs"
                      onClick={() => { onLoadUrl(entry.path, entry.name); $isDrawerOpen.set(false); }}
                    >
                      <Music className="h-3 w-3 mr-2 shrink-0" />
                      <span className="truncate">{entry.name}</span>
                      {isUpload && (
                        <Upload className="h-2.5 w-2.5 ml-auto shrink-0 text-muted-foreground" />
                      )}
                    </Button>
                  );
                })
              )}
            </div>
          </section>

          <Separator />

          {/* Demo files */}
          <section>
            <h3 className="flex items-center gap-2 text-sm font-medium mb-3">
              <Music className="h-4 w-4" />
              Démos
            </h3>
            <div className="space-y-1">
              {[...DEMO_FILES]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((demo) => (
                <Button
                  key={demo.path}
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-xs"
                  onClick={() => handleDemoSelect(demo.path)}
                >
                  <Music className="h-3 w-3 mr-2" />
                  {demo.name}
                </Button>
              ))}
            </div>
          </section>

          <Separator />

          {/* Visual renderer */}
          <section>
            <h3 className="flex items-center gap-2 text-sm font-medium mb-3">
              <Eye className="h-4 w-4" />
              Rendu visuel
            </h3>
            <Select
              value={settings.renderer}
              onValueChange={(v) => updateSetting("renderer", v as RendererType)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="verovio">Verovio</SelectItem>
              </SelectContent>
            </Select>
          </section>

          <Separator />

          {/* Audio engine */}
          <section>
            <h3 className="flex items-center gap-2 text-sm font-medium mb-3">
              <Volume2 className="h-4 w-4" />
              Moteur audio
            </h3>
            <Select
              value={settings.engineMode}
              onValueChange={(v) =>
                updateSetting("engineMode", v as EngineMode)
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Auto (recommandé)</SelectItem>
                <SelectItem value="performance">Standard — MIDI (léger, lecture instantanée)</SelectItem>
                <SelectItem value="hd">Haute qualité — Orchestre VSCO (vrais instruments)</SelectItem>
              </SelectContent>
            </Select>
          </section>

          <Separator />

          {/* Layout */}
          <section>
            <h3 className="flex items-center gap-2 text-sm font-medium mb-3">
              <LayoutGrid className="h-4 w-4" />
              Disposition
            </h3>
            <div className="space-y-3">
              <Select
                value={settings.layout}
                onValueChange={(v) =>
                  updateSetting("layout", v as LayoutType)
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vertical">Multi-ligne</SelectItem>
                  <SelectItem value="horizontal">Défilement horizontal</SelectItem>
                </SelectContent>
              </Select>
              <div>
                <label className="text-xs text-muted-foreground">
                  Mode de défilement
                </label>
                <Select
                  value={settings.scrollMode}
                  onValueChange={(v) =>
                    updateSetting("scrollMode", v as ScrollMode)
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="smooth">Défilement continu</SelectItem>
                    <SelectItem value="system">Par système</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs text-muted-foreground">
                  Police musicale
                </label>
                <Select
                  value={settings.musicFont}
                  onValueChange={(v) =>
                    updateSetting("musicFont", v as MusicFont)
                  }
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Bravura">Bravura</SelectItem>
                    <SelectItem value="Leipzig">Leipzig</SelectItem>
                    <SelectItem value="Petaluma">Petaluma</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </section>


        </div>
      </SheetContent>
    </Sheet>
  );
}
