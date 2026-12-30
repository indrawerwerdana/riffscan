# Riffscan — scan a song, learn it, get its sound

Riffscan is a web app for musicians. Give it a song and it shows you how to play it (chords, tabs, drums, lyrics, structure), how it was made (guitar tone, pedal chain, mix and master readings) and which gear gets you there. It also has a 3D pedalboard you can play through, a tuner, play-along scoring, setlists and a stage mode.

It runs **in the browser**, so it can be hosted for free on GitHub Pages. You don't need a server, and nobody needs Claude to use it.

> "Riffscan" is a working name. To rename the app, change `APP_NAME` in `src/App.tsx` and the `<title>` in `index.html`.

---

## Features

| Area | What it does | Runs on |
| --- | --- | --- |
| Scan | Upload a file, paste a YouTube / Spotify / SoundCloud / Apple Music link, record with the mic, or capture a browser tab | your device |
| Tracks | Splits the song into **vocals, drums, bass and guitar/keys** with mute, solo and volume. Drag across a track to loop a part. Tracks export as MP3 | your device (**HTDemucs**, WebGPU) |
| Structure | Song form (A B C…), bars per part, repeats, the likely hook, and each chord's job in the key (home, moving, tension, borrowed) | your device |
| Chords | Live now / next chord, beat counter, shapes for guitar, ukulele and piano, bar-by-bar chart, **Simple** toggle for easy triads | your device |
| Tabs and drums | Guitar and bass tabs, 16-step drum grid | your device (Spotify **Basic Pitch**) |
| Lyrics | Word-by-word timing with chords above the words | **Whisper**, on **Groq** (fast) or in the browser (private) |
| Tone | Estimates drive, brightness, compression, width, modulation, echo and reverb, then suggests a pedal chain in order | your device |
| Mix | Loudness (LUFS), true peak, loudness range, stereo width, tone balance, a reading per track, and steps to record, mix and master something similar | your device |
| Transpose and capo | Moves the chart **and the sound**, or the chart only. Finds the easiest capo position | your device |
| Pedalboard | 3D pedals with knobs that turn. Build a chain, hear it on a riff, on the song's guitar track or on your own guitar, and get advice on the order. Includes rigs behind famous songs | your device (WebGL2, Web Audio) |
| Gear finder | Cheaper pedals and gear with the same kind of sound, with budget filters. With a Groq key, AI searches the web for anything else | built-in list, or **Groq** web search |
| Play-along | Listens to you play and scores notes and timing | your device |
| Songbook and stage | Setlists with key flow, retune warnings and a time slot, plus a large-type stage mode | your device |
| Tuner | Guitar, bass, ukulele, violin and chromatic. Reference tones, string lock, A4 setting, microphone choice | your device |
| Practice coach | Quick tips, plus AI chat about the song | **Groq** |
| Export | Chord sheet (.txt), print / PDF, MIDI, separate tracks, JSON | your device |
| Offline | Installs like an app. After the first visit it opens and scans songs without internet | your device |

### What is an estimate
- **Tone and pedal chain** are worked out from the recording. They describe what the sound is like, not a confirmed list of what the musician used.
- **Famous rigs** come from interviews and gear guides. Knob positions are starting points.
- **Prices** in the gear finder are approximate, in US dollars, checked in December 2026.
- **Pedals** follow the size, layout and colours of real ones (the panel names each model), drawn from scratch with Riffscan's own badge instead of the makers' logos. Input is on the left so the board reads in the same direction as the chain; on most real pedals it is on the right.

### Why links work this way
Spotify and Apple Music are DRM-protected, and YouTube's terms don't allow downloading. So Riffscan **never downloads** from these platforms. It shows the official player, and **listens to the tab while it plays** (Chrome / Edge: "Share tab audio"). Use this for personal practice only.

---

## Run it on your computer

You need [Node.js 20+](https://nodejs.org).

```bash
npm install
npm run dev
```

Then open the address it prints (usually http://localhost:5173).

---

## Put it online with GitHub Pages (free)

> The build downloads the ~174 MB separation model and publishes it with the site. GitHub Pages allows this (the site limit is 1 GB).

1. **Create a repository.** On github.com, click **New repository** and name it (for example `riffscan`). It can be public or private. A private repo needs a paid plan for Pages.
2. **Upload the project.** The easiest way is **GitHub Desktop**: *File → Add local repository* → pick this folder → *Publish repository*.
   Or, from a terminal:
   ```bash
   git init && git add . && git commit -m "Riffscan"
   git branch -M main
   git remote add origin https://github.com/<your-name>/riffscan.git
   git push -u origin main
   ```
   Make sure the hidden `.github` folder is included. Finder hides it, which is why GitHub Desktop or the terminal works better than drag-and-drop.
3. **Turn on Pages.** In the repo, go to **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Wait about 2 minutes.** The *Deploy to GitHub Pages* workflow (in the **Actions** tab) builds the site. Your app will be at
   `https://<your-name>.github.io/riffscan/`.

Every push to `main` redeploys automatically.

---

## Groq (optional, recommended)

Without a key, everything still works: lyrics are transcribed by Whisper inside the browser. A free Groq key makes lyrics much faster and more accurate, and turns on the AI coach chat and the gear web search.

1. Sign up at https://console.groq.com, then go to **API Keys → Create API key**.
2. In Riffscan, open **Settings**, paste the key and press **Save**.

The key is stored only in that browser (localStorage). It is never put in the code, so each person who uses your site adds their own key. When Groq is used, the song audio (for lyrics), a text summary of the song (for the coach) or your question (for the gear search) is sent to Groq. Everything else stays on the device.

You can change the Groq model names in Settings if Groq renames or retires a model.

---

## How it works (for your engineer friend)

```
src/
  lib/dsp/analyze.ts      tempo, beat tracking (DP), tuning, chroma → chords (templates + Viterbi),
                          key (Krumhansl + chord evidence), sections (phrase similarity), drums (band onsets)
  lib/dsp/worker.ts       runs the analysis in a Web Worker
  lib/dsp/ear.ts          pitch detection for the tuner; pitchshift.ts moves the song's pitch
  lib/stems/              Demucs separation worker (ONNX Runtime Web + Mediabunny MP3 encoder)
  lib/ai/                 notes (Basic Pitch), lyrics (Whisper), coach and gear (Groq)
  lib/music/              theory, chord shapes, tabs, sheet, song form, tunings
  lib/tone/analyze.ts     guitar tone and effects estimate
  lib/mix/                loudness, peaks, width, spectrum, and the recording / mixing steps
  lib/fx/                 pedal definitions, sound (Web Audio + worklet), presets and rigs
  lib/gl/                 small WebGL2 renderer that draws the 3D pedals
  lib/gear/shop.ts        gear list, cheaper pairs and store links
  lib/practice/           microphone listening and scoring for play-along
  lib/audio/              playback engine, tuner microphone, audio worklets
  lib/theme.ts            dark and light mode; the colours themselves are at the top of styles/global.css
  lib/store/              songs, settings, setlists and pedalboard, saved in the browser
  lib/pwa.ts              offline support; scripts/offline.mjs writes the service worker
  components/, pages/     the interface
```

- `npm run test:dsp` runs the analyser on five generated test songs (pop, ballad, rock, 7th/sus chords, slash chords) and prints tempo, key, tuning and chord accuracy.
- `npm run test:v3` checks the live pitch shifter and play-along scoring.
- `npm run test:studio` checks the tuner, mix readings, tone estimate, pedals and gear list against sounds with known answers.
- `scripts/e2e.py` and `scripts/e2e-v2.py` are Playwright tests written for the **old v2 layout**. They need new selectors before they will pass again.

### Instrument separation — how it works
- The model is Meta's **HTDemucs** (Demucs v4, 4 stems), exported to ONNX by the `demucs` npm package (bakkot/demucs-js, MIT). `npm run build` and `npm run dev` download it once into `public/models/htdemucs.onnx` (~174 MB), so it's **hosted with your site**. Set `SKIP_MODEL=1` to skip that and point *Settings → Model file address* somewhere else instead.
- It runs in a Web Worker with **ONNX Runtime Web**: WebGPU when available (Chrome/Edge/Safari on a laptop — roughly 2–4× faster than real time), otherwise WebAssembly (works, but several times slower than real time).
- Songs are processed in 45-second windows with overlap, so memory stays low. Stems are stored as 192 kbps MP3 in IndexedDB (about 5 MB per stem for a 4-minute song). You can delete them per song.
- The browser caches the model after the first download (Cache Storage).
- **Licence note:** the Demucs code is MIT, but the pretrained HTDemucs weights are from Meta for **personal and research use**. That's fine for a practice tool for you and your friends. For a commercial product, you'd need differently licensed weights.
- `src/lib/stems/demucs/` is vendored from demucs-js. One fix was made: `istft()` subtracted the FFT size from an explicit output length, which made the inverse spectrogram read past each row, giving a little crosstalk and NaNs at chunk edges. Our test showed the vocal stem improving from 21.1 to 22.8 dB SDR after the fix.

### Known limits
- Without separating, tabs and drums come from the **full mix**. Use **Split tracks** for much cleaner tabs, drums and lyrics.
- The chord vocabulary covers the common qualities plus slash chords. 9ths, 11ths, 13ths and altered chords show as their closest relative (for example C9 shows as C7).
- Separation without WebGPU is slow, and very long songs need a lot of memory.
- Tone readings work best on one clear guitar. Dense mixes and layered guitars blur them.
- Play-along checks chords by their lowest note.
- The in-browser Whisper download is about 80 MB the first time. Groq is faster.
- Tab capture works in Chrome / Edge on desktop. Other browsers can upload or record with the mic.

### Roadmap ideas
1. A 6-stem model (adds guitar and piano on their own tracks)
2. Shareable setlists and pedalboards
3. New browser tests for the studio layout

---

## Licences of the open-source parts
- demucs-js (bakkot) — MIT · Demucs (Meta) — MIT code, HTDemucs weights for personal/research use
- ONNX Runtime Web — MIT · Mediabunny + @mediabunny/mp3-encoder — MPL-2.0 (LAME: LGPL)
- Spotify Basic Pitch — Apache-2.0
- TensorFlow.js — Apache-2.0
- transformers.js / ONNX Runtime Web — Apache-2.0 / MIT
- OpenAI Whisper models — MIT
- Hugeicons (stroke, rounded) — check that your Hugeicons licence covers the way you publish the app
- Outfit and JetBrains Mono fonts — SIL Open Font License
