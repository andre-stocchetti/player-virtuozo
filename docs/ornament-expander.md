# OrnamentExpander — Documentation technique

> Module de post-traitement MIDI pour l'expansion des ornements musicaux (trilles, mordants, gruppettos) dans le Virtuozo Player.

## Contexte

Verovio, le moteur de rendu de partitions, **affiche** correctement les symboles d'ornements (tr, mordants, turns) sur le SVG mais **ne les joue pas** dans le MIDI qu'il exporte. Le module `OrnamentExpander` comble cette lacune en post-traitant le MIDI avant la lecture.

### Pipeline

```
MusicXML → Verovio → MIDI (sans ornements) → OrnamentExpander → MIDI (avec ornements) → SpessaSynth
```

## Ornements supportés

| Ornement | MusicXML | Symbole | Expansion |
|----------|----------|---------|-----------|
| Trille | `<trill-mark>` | tr~~~ | Alternance note principale ↔ note supérieure |
| Mordant | `<mordent>` | ∿ | Séquence rapide : principale → inférieure → principale |
| Mordant inversé | `<inverted-mordent>` | ∿ (inversé) | Séquence rapide : principale → supérieure → principale |
| Gruppetto | `<turn>` | ~ | Supérieure → principale → inférieure → principale |
| Gruppetto inversé | `<inverted-turn>` | ~ (inversé) | Inférieure → principale → supérieure → principale |
| Gruppetto retardé | `<delayed-turn>` | ~ (retardé) | Tenue → supérieure → principale → inférieure → principale |

## Vitesse des trilles — Fondement musicologique

### Pas de règle universelle

Il n'existe **aucune règle fixe** sur le nombre d'alternations dans une trille. La vitesse dépend de :

1. **La durée de la note** — plus la note est longue, plus d'alternations
2. **Le tempo** — un tempo rapide implique moins d'alternations
3. **Le style musical** — Baroque, Classique, Romantique ont des conventions différentes
4. **Le contexte expressif** — certaines trilles commencent lentement et accélèrent

> *"There is no rule that determines the number of note alternations in a trill."*
> — [Wikipedia : Trill (music)](https://en.wikipedia.org/wiki/Trill_(music))

### Implémentation dans les logiciels de notation

| Logiciel | Vitesse par défaut | Configurable |
|----------|-------------------|--------------|
| **MuseScore** | 32nd notes (triple-croches) codées en dur | Non |
| **Sibelius** | Configurable via Dictionary/Inspector | Oui |
| **Finale** | Configurable | Oui |
| **Virtuozo Player** | Adaptative (voir ci-dessous) | Non (automatique) |

### Notre approche : vitesse adaptative

L'implémentation de Virtuozo adapte la vitesse de trille à la durée de la note :

| Durée de la note | Vitesse des sub-notes | Résultat |
|---|---|---|
| < 1 temps (croche, double-croche...) | **32nd notes** (triple-croches) | Ornement rapide, 2-4 alternations |
| >= 1 temps (noire, blanche, ronde...) | **16th notes** (doubles-croches) | Trille naturelle, 4-8+ alternations |

Cette approche imite le comportement d'un interprète qui ajuste naturellement la vitesse de la trille au contexte musical.

### Calcul des ticks

```
timeDivision = ticks par noire (ex: 480)
16th note = timeDivision / 4 = 120 ticks
32nd note = timeDivision / 8 = 60 ticks

Nombre de sub-notes = durée_totale_note / durée_sub_note
```

**Exemple à tempo 70 BPM, timeDivision 480 :**
- Noire trillée (480 ticks) → 480/120 = 4 sub-notes en 16th → 2 alternations
- Blanche trillée (960 ticks) → 960/120 = 8 sub-notes en 16th → 4 alternations
- Croche trillée (240 ticks) → 240/60 = 4 sub-notes en 32nd → 2 alternations rapides

## Détails techniques

### Parsing du MusicXML

Le parser extrait pour chaque ornement :
- **`partIndex`** : index de la partie MusicXML (0-based)
- **`midiNote`** : numéro MIDI calculé depuis le pitch (`<step>`, `<octave>`, `<alter>`)
- **`noteIndexInPart`** : position séquentielle de la note dans sa partie

Structure MusicXML typique :
```xml
<note>
  <pitch>
    <step>C</step>
    <octave>5</octave>
  </pitch>
  <duration>480</duration>
  <notations>
    <ornaments>
      <trill-mark start-note="upper" trill-step="half"/>
    </ornaments>
  </notations>
</note>
```

### Attributs MusicXML supportés

| Attribut | Valeurs | Défaut | Description |
|----------|---------|--------|-------------|
| `start-note` | `main`, `upper`, `below` | `upper` | Note de départ de la trille |
| `trill-step` | `whole`, `half` | `whole` | Intervalle : ton entier ou demi-ton |
| `beats` | nombre | `4` | Nombre de battements (non utilisé — remplacé par calcul dynamique) |
| `accelerate` | `yes`, `no` | `no` | Accélération (non implémenté) |

### Corrélation MusicXML → MIDI

Le matching entre les ornements MusicXML et les notes MIDI utilise une stratégie multi-niveaux :

1. **Markers xml:id** (prioritaire) : si Verovio insère des meta-events FF 06 dans le MIDI
2. **Partie + pitch** : correspondance par index de partie MusicXML → track MIDI + numéro de note MIDI
3. **Index séquentiel** (fallback) : position de la note dans le track MIDI

Le mapping des parties suit la convention Verovio :
```
MusicXML part 0 → MIDI track 1
MusicXML part 1 → MIDI track 2
...
```

### Remapping des canaux MIDI

Verovio met souvent toutes les parties sur le canal MIDI 0. Le `Player` remappe automatiquement chaque track sur un canal unique (0-15, sautant le canal 9 réservé aux percussions) pour permettre le contrôle indépendant par piste (mute/volume).

### Articulation naturelle

Pour un rendu sonore réaliste, chaque sub-note d'ornement intègre :

- **Gate time 95%** : chaque sub-note dure 95% de sa durée théorique, laissant un silence de 5% entre les notes pour éviter le son "collé"
- **Vélocité réduite** : les notes auxiliaires (supérieure/inférieure) sont jouées à 85% de la vélocité originale, la note principale garde sa vélocité d'origine

## Fichiers source

```
packages/musicxml-player/src/ornaments/
├── OrnamentExpander.ts   # Module principal
└── index.ts              # Re-exports
```

Point d'intégration dans `Player.ts` :
```typescript
// Après la conversion MIDI, avant le chargement dans le Sequencer
const expandedMidi = expandOrnaments(this._musicXml, this._midi.writeMIDI());
this._midi = BasicMIDI.fromArrayBuffer(expandedMidi);
```

## Limitations connues

- **Appogiatures** (`<appoggiatura>`) : non supportées actuellement
- **Trilles avec ligne d'extension** (`<wavy-line>`) : seul le `<trill-mark>` est détecté
- **Accélération** (`accelerate="yes"`) : l'attribut est parsé mais non implémenté dans l'expansion
- **Max 15 pistes indépendantes** : limitation des 16 canaux MIDI (- 1 pour percussions)
- **Mordants sur notes très courtes** : si la note est trop courte pour 3 sub-notes en 32nd, le mordant est réduit

## Références

- [Trill (music) — Wikipedia](https://en.wikipedia.org/wiki/Trill_(music))
- [MusicXML Ornaments — Music Encoding Initiative](https://music-encoding.org/guidelines/v5/elements/trill.html)
- [MuseScore trill implementation](https://musescore.org/en/node/56281)
- [Douglas Niedt — Ornaments: Trills](https://douglasniedt.com/ornaments-trills.html)
- [Common Music Notation Ornaments — MEI](https://music-encoding.org/guidelines/v3/content/cmnornaments.html)
