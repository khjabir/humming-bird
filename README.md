<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-night.svg">
    <img src="public/brand/logo.svg" alt="Humming Bird" width="560">
  </picture>
</p>

<p align="center"><b>Hum a tune. Hear the band.</b><br>Sing for ten seconds, tap once, and get a whole song built around your voice. Then change any part of it. No music background needed.<br>Free, open source, and everything happens on your device.</p>

![The website: a hummingbird flying along a melody](docs/website.webp)

![One singer, and the band the app built around them](docs/website-song.webp)

| Sing | One tap makes the song | Change who plays |
|---|---|---|
| ![The bird follows your pitch while you sing](docs/studio-record.webp) | ![Your song: play it, change the singer or the style, then fine-tune it](docs/studio-song.webp) | ![Instruments grouped by family](docs/studio-sound.webp) |

| Pick a style | Final polish | Save |
|---|---|---|
| ![Nineteen ready-made styles](docs/studio-styles.webp) | ![Six finishes with a before and after](docs/studio-polish.webp) | ![Four sound qualities and separate parts](docs/studio-save.webp) |

| Tune it | Fix a wrong note | Save as a video | Learn it in a minute, in Malayalam too |
|---|---|---|---|
| ![Auto-tune and harmonies](docs/studio-tune.webp) | ![Each note is a bar you can drag](docs/studio-notes.webp) | ![The hummingbird flies along your tune](docs/video.webp) | ![The guided tour in Malayalam](docs/studio-tour.webp) |

![A short hum, arranged into a full song](docs/studio-desktop.webp)

## What it does

- **One tap, whole song.** Tap **Turn my singing into a song** and sing or hum, ten seconds or two minutes. The app finds your speed, your key and where the bars fall, picks a style that suits the tune, and builds an opening, a verse, a chorus, a solo and an ending around you. If you already sang verses and choruses, it finds them and keeps your order. Let your own voice carry the tune or hand it to an instrument, hear it in other styles, then open it and change anything: each part, each note, each chord. It works on a voice note too.
- **Hum or sing into any instrument.** It plays your tune the way a musician would: on the note, with its own vibrato, in the shape of your phrasing. Slides and gamakas carry over, the shake in an untrained voice does not. Want every wobble? Move the dial to “As I sang it”. 63 instruments: nadaswaram, sitar, veena, bansuri, sarangi, shehnai, harmonium, strings, winds, brass, guitars, keys, mallets, choir and synths.
- **Learn it in a minute.** A guided tour lights up one button at a time and says what it does. The **Guide** button brings any of it back whenever you need it.
- **Three ideas after your first hum.** Hear your tune in three styles, tap the one you like, or keep just your tune.
- **Fix a wrong note.** Every note is a bar. Drag it up or down, make it longer or shorter, delete it, or add the one you missed. “Put back what I sang” undoes the lot.
- **Sing the words.** Sing over the band in your own voice. Background noise is taken out, the notes are tuned, the voice is polished, and one tap adds two backing singers.
- **19 ready-made styles, each in several versions.** Lo-fi, jazz café, calm, film song, mappila, chenda melam, desi dance, devotional, house, festival, future bass, trap, dubstep, drum and bass, phonk, eighties, reggaeton, live band and film score. One tap adds a band in your tune’s key, close to your speed. “Another version” swaps the players and chords.
- **Start with a band.** No tune yet? Tap a style on the first page and hum over it. If you sing along, the band keeps its speed, and its key and chords too when your tune fits them.
- **Make it a full song.** One tap arranges a short tune into an intro, a verse or build-up, a chorus or drop, a solo on another instrument and a real ending. The last round adds harmony and small changes to the tune, the way players do. One tap goes back.
- **Final polish.** Balanced, punchy, clear, warm tape or lo-fi tape, with a “how much” slider. Before and after are compared at the same loudness, so louder never passes for better.
- **Balance.** Each part’s loudness is measured and set so your tune sits on top. One tap does it again after your own changes.
- **Drops and effects.** 18 rises, rolls, booms, fills, sparkles, vinyl crackle and rain. Tap to hear, tap to add at the suggested bar, drag to move. You can add your own loops and sounds too.
- **Stack up to 16 tracks.** Record again over what you have, repeat and drag parts, and play them together.
- **Keep your own voice, tuned.** From “as I sang it” to gently in tune to full robot.
- **Harmonies in one tap.** Thirds, fifths and octaves that stay inside your key.
- **Beats with a drummer.** 35 patterns, from rock, swing and trap to keherwa, teentaal, thayambaka, panchari and oppana, on ten kits including real tabla, chenda melam and daf. Choose how busy the drummer is, how human the timing feels, and how often there is a fill. Edit any step, or beatbox your own.
- **Chords and bass that fit.** The app listens to your tune, suggests a chord for each bar and plays them plain, rich or jazzy. Change any of them.
- **Ragas and scales.** Mohanam, Hindolam, Hamsadhwani, Kalyani, Kharaharapriya and Mayamalavagowla next to major and minor.
- **Timing help.** It finds your tempo from the humming, can pull notes onto the beat, and lets you change the tempo afterwards.
- **A real mixer.** Volume, left and right, room, echo, tone, mute and solo, all instant.
- **Add your own instrument** from a recording of it playing alone (bowed and blown instruments).
- **Save as a video.** The hummingbird flies along your tune with your song’s name on it. Upright for Reels, Shorts and WhatsApp Status, or square. Made on your device, 15 seconds to the whole song.
- **Share by link.** A friend opens the whole song, adds a part and sends it back. The song is inside the link itself, so nothing is uploaded or stored.
- **English, Malayalam, Hindi and Tamil.** Tap the globe on the first page.
- **Save** as MP3, WAV up to 24-bit and 96 kHz, separate parts (every instrument in its own file, for BandLab, GarageBand or any studio), MIDI, or a project copy you can open on another device. Undo, autosave and offline use are built in.

## Run it on your computer

On a Mac, double-click **Start Humming Bird.command**. Or, with [Node.js](https://nodejs.org) installed:

```bash
npm start
```

Then open <http://localhost:4321>. There is nothing to install or build. The microphone needs `localhost` or `https`.

## Host it on Vercel

The site is plain files in `public/`, and `vercel.json` already has the settings.

1. Push this repository to GitHub.
2. In Vercel choose **Add New, Project**, import the repository and press **Deploy**. Leave every setting as it is.
3. Open the address Vercel gives you. The website is at `/` and the studio at `/studio/`.

Or from a terminal: `npx vercel --prod`.

**About the free Hobby plan.** It is for [personal, non-commercial use](https://vercel.com/docs/limits/fair-use-guidelines) and has a [monthly transfer allowance](https://vercel.com/docs/plans/hobby). This project uses no functions, database or build time. The studio itself is about 0.7 MB. A sound is downloaded only when someone picks it (half a megabyte on average) and is then kept on their device, so visits stay cheap.

After the first deploy, put your full address in the `og:image` line of `public/index.html` so link previews show the picture. If you build the phone apps, put it in `SITE` at the top of `public/studio/js/link.js` too, so that songs shared from the app open on your website.

## Build the phone apps

The iPhone and Android projects are in `ios/` and `android/`, made with [Capacitor](https://capacitorjs.com). They hold the same files as the website, with microphone permission, icons and launch screens set up. All sounds are inside the app, so it works offline from the start.

You need Node.js 24 or later, plus [Android Studio](https://developer.android.com/studio) for Android or a Mac with [Xcode](https://developer.apple.com/xcode/) for iPhone.

```bash
npm install
npm run android    # copies the files in and opens Android Studio, then press Run
npm run ios        # copies the files in and opens Xcode, choose your team, then press Run
```

Run `npm run sync` after changing anything in `public/`. The app ID is `io.github.khjabir.hummingbird`; change it in `capacitor.config.json` and the two projects before publishing under another name.

No store account? Open the website on a phone or tablet and tap **Install app** at the top. Android opens its own install box; an iPhone or iPad has none, so the button shows the three taps instead. Links opened inside Instagram and similar apps can’t install anything, and the button says so. It is hidden once the app is there. (An iPhone never tells a website that, so there you tap **I already have it** once.) On a computer, use the install icon in the address bar. The app opens full screen and works offline.

## How it works

```
your voice ─▶ pitch and loudness, 200 times a second
           ─▶ phrases, notes, tuning, key and tempo
           ─▶ your choices: auto-tune, scale, harmony, snap to beat
           ─▶ the instrument
```

| Kind of instrument | How it is played |
|---|---|
| Bowed, blown and sung | Real notes were measured every 10 ms: up to 96 partials, breath and bow noise, attack and flutter. The engine rebuilds that sound along your melody. |
| Plucked and struck | Real recordings, struck again on each of your notes and bent as you slide. |
| Your own voice | Your recording moved onto pitch in tiny overlapping grains, so vowels keep their shape. |
| Drums | Real recordings with several loudness levels. |

**Playing, not copying.** Everyday hums from 24 different people were used to tune this ([Hums and Whistles](https://github.com/MLEndDatasets/HumsAndWhistles) dataset, for testing only, nothing from it is included). Copied exactly, a violin was more than a third of a semitone off its note 34% of the time. Played, it is under 5%, which is the time spent moving between notes. One syllable makes one note, and bright instruments are softened to how they sound from a seat in the room.

Your own voice is handled separately. Auto-tune brings a take that was 27 cents off to 3 cents at its natural setting and 1 cent at “robot”.

### From singing to a song

Nobody sings like a clock, so the app does not ask you to. It follows you.

1. **Speed and bars.** Each clear start of a syllable is a clue. The app tries many ways to count along, letting the speed drift and letting you breathe, and keeps the one that explains your singing best: how fast, three beats in a bar or four, and which beat is “one”.
2. **Your timing, on the beat.** That count becomes a map from your clock to the band’s. Your take is stretched along it by small amounts, so the drums can stay steady and you still sound like you.
3. **The shape.** Short takes become the verse and return as the chorus. In longer ones the app looks for the stretch that comes back, sits higher, is sung stronger and starts after a breath, and treats that as the chorus.
4. **The band.** Chords are chosen from your notes. The verse is held back, the chorus brings everyone in, an instrument answers in the gaps you leave, another takes a solo from your tune, and the last chorus has backing singers.
5. **The balance.** Every part is measured and set so that you stay on top.

How well does it follow? In a test with 23 traditional tunes, sung by a computer that wobbles and drifts like a person, the speed was right 95% of the time, three or four beats 95%, and bar one about 85%. When the drums land in the wrong place, tap **Shift by one beat** on the “Your song” screen. It needs one person singing or humming, with nothing else playing in the room, and about ten seconds to go on.

### Sound quality

| Choice | File | Good for |
|---|---|---|
| Small | MP3, 320 kbps | WhatsApp and quick sharing |
| CD | WAV, 44.1 kHz, 16-bit | Playing anywhere |
| Studio | WAV, 48 kHz, 24-bit | Videos and streaming services |
| Hi-fi | WAV, 96 kHz, 24-bit | Hi-fi players and further editing |

- Every part is converted to the rate you listen or save at with a long windowed-sinc filter (error about −83 dB). Browsers do this step crudely by themselves: at 15 kHz, Chrome and Safari lose 3.4 dB and add noise only 15 dB below the note.
- Loudness is measured the way broadcasters do it (ITU-R BS.1770). Balanced and Clear finish at −14 LUFS, the level streaming services aim for, Punchy at −11, the tape finishes at −15. A look-ahead limiter keeps peaks 1 dB below full.
- Separate parts are saved before the polish, all the same length and lined up. Added together they give back the mix.
- Honest limits: the engine works at 44.1 kHz and the plucked and drum recordings are stored as MP3 to keep downloads small. Hi-fi keeps all the detail of the mix, but it cannot add sound above 22 kHz that was never recorded. Most people will not hear a difference between Studio and Hi-fi.

### The club sounds

The club, trap, dusty, film, Kerala and daf drums, seven synths and all drops and effects are worked out by `public/engine/club.js`, note by note, with no recordings inside. That keeps them tiny (about 30 KB for everything) and free to use in any song. They are original sounds in the spirit of electronic music channels such as NCS. No NCS music is included: [its policy](https://ncs.io/usage-policy) allows its tracks in videos and streams, but not releasing or changing them.

### Light on memory

- Work happens in a background worker, so the screen stays smooth. Changing an instrument takes 0.1 to 0.4 seconds.
- A sound file loads when it is picked, and only the recordings your notes need are unpacked. Instruments you stop using are dropped.
- Volume, pan, tone and room are live audio nodes and never need a new render. A repeated part or a beat is stored once.
- Chords and bass that come round again are made once and repeated. A two-and-a-half-minute song with 14 tracks used 70 MB for its audio.

### Songs in a link

Instruments only need your notes, not your recording. The pitch line of each hum is kept as a few straight strokes, packed with the settings and squeezed, so a two-minute song with a dozen parts becomes a link of about 3,000 to 4,000 characters. The part after `#` never leaves the browser. Three things do not fit: your recorded voice (a flute plays that part), instruments you taught it, and sounds from your files. A project copy carries those.

### Videos

Where the browser has WebCodecs (Chrome, Edge and recent Safari), each picture is drawn and encoded one by one into an MP4 with H.264 video. Elsewhere the page films the song while it plays, which gives a WebM file in Firefox.

### Another language

Every phrase is in `tools/lang/phrases.txt`, one line each: English, Malayalam, Hindi, Tamil. Correct a line, run `node tools/lang/build.js`, and it is in the app. The first translations were written with the help of AI, so corrections from native speakers are very welcome.

## What it is made with

No framework and no build step: HTML, CSS and JavaScript modules.

| Part | Tech |
|---|---|
| Sound engine | Own JavaScript, no dependencies: YIN pitch detection with a Viterbi path, beam search for beat and bars, additive resynthesis, PSOLA voice tuning |
| Studio | Web Audio, AudioWorklet, Web Workers, Canvas, IndexedDB |
| MP3 | [LAME](https://lame.sourceforge.net), as [lamejs](https://github.com/zhuker/lamejs), loaded only when you save an MP3 |
| Video | WebCodecs and [mp4-muxer](https://github.com/Vanilagy/mp4-muxer), loaded only when you save a video |
| Website | Canvas and CSS, [Lenis](https://github.com/darkroomengineering/lenis) for smooth scrolling |
| The 3D bird | Own WebGL 2 renderer, 10 KB, no library or model file |
| Offline | Service worker and web app manifest |
| Phone apps | [Capacitor](https://capacitorjs.com) 9 |
| Typeface | [Anek](https://github.com/EkType/Anek) by Ek Type, in Latin, Malayalam, Devanagari and Tamil |

```
public/            everything that is served
  index.html         the website (site.css, site.js)
  studio/            the app
  engine/            the sound engine and its worker
  sounds/            one .hum file per instrument or kit
  shared/            instrument list, icons, the animated bird, base styles
  demo/ brand/ fonts/ vendor/
android/  ios/     phone apps
tools/             building sounds, logo, demo audio and languages, tests, local server
docs/              pictures for this page, and a test sheet for trying it with friends
```

`npm test` checks the engine and every instrument (needs [ffmpeg](https://ffmpeg.org)). `python3 tools/brand.py` redraws the logo in every size. [docs/TESTING.md](docs/TESTING.md) is a ten-minute sheet for trying the app on real phones with real people.

## The bird

![The hummingbird in 3D, with sound rippling through its wings](docs/bird-3d.webp)

The logo and the flying bird are the same bird. Its emerald body, ruby throat and wings that run from green to blue to violet come from the way real hummingbird feathers change colour in the light. In 3D they do shift as it turns.

- `tools/brand.py` holds the flat logo, plus a simpler version for tiny sizes, and makes every icon, splash screen and wordmark from it.
- `public/shared/bird.js` builds the 3D bird from the same feathers when the page opens. Its wings beat faster and light up with ripples of sound as the music or your voice gets louder, and it turns, leans and banks as it flies.
- All birds on a page share one small renderer that rests when none is visible. Devices without 3D, or with it switched off, get the flat bird. “Reduce motion” is respected.

## Privacy

Recordings and songs stay in your browser or app. There is no server, account, tracking or advert. A shared link holds the song’s notes and settings, never your recordings, and only the people you send it to have it. Clearing the browser’s site data deletes your songs, so save a project copy of anything you care about.

## Licences and thanks

The code is [MIT](LICENSE). The sounds belong to the people who recorded and shared them, and keep their own licences. [CREDITS.md](CREDITS.md) lists every one.

> **Two instruments are for non-commercial use only.** The nadaswaram (Dr. Sheik Chinna Moulana) and sarangi (Ustad Sarwar Hussain Khan) come from CC BY-NC recordings. That suits a personal project on Vercel’s Hobby plan. To use Humming Bird commercially, first remove them: delete their lines and credits in `public/shared/catalog.js`, the nadaswaram line in `public/site.js`, and their files in `public/sounds/` and `public/demo/`.

Songs you make are yours. If you publish one, credit the players whose sounds are marked CC BY, and keep it non-commercial if it uses the nadaswaram or sarangi.
