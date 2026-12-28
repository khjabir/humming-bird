# Musix

Hum or sing a tune, pick an instrument, and hear your melody played on it. Slides, vibrato and gamakas carry over.

Everything runs on your own computer. No account, no internet and no upload.

## Start it

Double-click **Start Musix.command**. It opens Musix in your browser; keep the small Terminal window open while you use it.
You can also double-click `index.html` in Chrome, but Safari may refuse the microphone that way.

1. Press **Record**, hum, press **Stop**.
2. Pick an instrument.
3. Press **Play**, or **Save as WAV**.

Use headphones or a quiet room, stay close to the microphone, and hum one note at a time (no chords, no backing music).

## Controls

- **Pull to pitch**: moves shaky notes onto pitch but keeps slides and gamakas.
- **Added expression**: 0 copies you exactly. Higher adds vibrato on held notes and soft slides in.
- **Scale or raga** and **Key (Sa)**: holds notes to a scale. Auto finds the key.
- **Octave**: Musix already moves you into the instrument's range. This goes further.

## Add an instrument

Give Musix 30 seconds to 3 minutes of one instrument playing alone and it learns the sound. No drums or singing.
A soft tanpura or sruti box is fine if there are gaps between phrases: Musix measures it there and takes it out.
Blown and bowed instruments work best. Use your own recording, or one you have permission to use.
Added instruments are kept in that browser on that computer.

## Before you sell or monetise anything

**Nadaswaram and sarangi are for non-commercial use only** (CC BY-NC 4.0). Everything else allows commercial use.
To make a version without them, delete `instruments/nadaswaram.js` and `instruments/sarangi.js` and their two entries at the top of `app.js`.

## How it works

`engine.js` has no dependencies.

1. **Listen**: pitch (YIN candidates, then a Viterbi path) and loudness, 200 times a second.
2. **Shape**: phrases, notes, tuning, scale correction and expression.
3. **Play**:
   - Bowed and blown instruments are rebuilt from the harmonics and breath noise measured in real notes, at two pitches and up to two loudness levels at a time, so any pitch in between can be played.
   - Struck and plucked instruments play the real recordings. Veena, sitar, guitar and zither bend with your voice.

| File | What it is |
|---|---|
| `index.html`, `style.css`, `app.js` | The app |
| `engine.js` | Pitch tracking and instrument sound |
| `instruments/` | 25 instruments. 21 come from 524 single-note recordings, 4 from solo performances |
| `tools/build-instruments.js` | Rebuilds the 21 from the original sample sets |
| `tools/build-learned.js`, `tools/plucks.js` | Rebuild nadaswaram, sarangi, bansuri and veena from their recordings |
| `SOURCES.md` | Where each sound came from, and its licence |

## Known limits

- One melody at a time. It cannot split chords or a full song.
- It renders after you stop. It is not live.
- The shehnai has only six distinct recorded notes, so it is less detailed than the violin or flute.
- The nadaswaram comes from an old tape that loses treble above about 3.5 kHz. That treble is restored by an estimate.
- The bansuri recordings are 22 kHz, so its breath is softer than in life.
- The veena has 12 plucks from D sharp 2 to F 4. Notes further away are stretched from the nearest one.
