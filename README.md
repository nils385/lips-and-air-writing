# Lips and air writing

A web app for Android phones (works in any modern browser) that reads what you
write in the air with one finger, and recognises words you mouth silently after
you teach it those words. Everything runs on the phone: no video is uploaded.

## Using it

Open the site in Chrome on your phone. To use it like an app, open Chrome's menu
and pick **Add to Home screen**.

**Air writing**
1. Press **Live camera** (or **Record a clip**) and hold the phone still, with your whole hand in view.
2. Point one finger and write one capital letter at a time, big.
3. Pause about half a second between letters, and two seconds for a space.
4. If a letter comes out wrong, tap the right one under the text. To make it
   learn your handwriting, write the letter again, type what it should be, and
   press **Save last letter**.
5. If letters come out backwards, untick **Mirror**.

**Lip words**
1. Type a word, press **Teach this word**, and mouth just that word. Do each word 3 times.
2. Press **Read words** and mouth one or more taught words, with a short pause between them.
3. A word with `?` means it wasn't sure.

It can only read words you taught it. Reading any speech from lips alone is
still an unsolved research problem. It works best with a few clearly different
words (like yes, no, hello, water, help), facing the camera in good light.

Taught words and letters are saved in this browser on this phone only.

## On a Mac (or any computer)

Open the same link in Chrome, Safari or Edge and allow the camera when asked.
On a computer the app uses the webcam directly: **Live camera** for air writing,
and **Teach this word** / **Read words** start the webcam by themselves.
**Choose a video** still reads a saved clip. While on Air writing, the Space and
Delete keys type a space or remove the last letter.

Safari: if the camera doesn't start, check Safari → Settings for This Website →
Camera → Allow. Tested in Chrome; not yet tested in Safari.

## Putting it online with GitHub Pages

Settings → Pages → Build and deployment → Source: **Deploy from a branch**,
Branch: **main**, folder **/ (root)** → Save. After a minute the site is at
`https://<your-user-name>.github.io/lips-and-air-writing/`.

The live camera needs the page to be served over https, which GitHub Pages does.
On a free GitHub account, Pages only works for **public** repositories.

## Files

| File | What it is |
|---|---|
| `index.html` | The page and its styles |
| `app.js` | Camera and video handling, drawing, teach/read flow |
| `recog.js` | Letter recognition ($P point-cloud recognizer), pen detection, lip-word matching (dynamic time warping) |
| `test.mjs` | Checks the recognizers with simulated input: `node test.mjs` |
| `vision_bundle.mjs`, `wasm/`, `models/` | Google MediaPipe hand and face tracking (see `THIRD_PARTY.md`) |

If the `models/` files are missing, the app downloads the same models from Google.
