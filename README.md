# LooLite

LooLite records a Chrome tab, window, or screen with optional microphone audio and a camera overlay. It can also record audio on its own. Recordings and file conversions are processed in Chrome.

## Build and load

1. Run `npm ci` and `npm run build`.
2. Open **Manage Extensions** in Chrome and enable **Developer mode**.
3. Choose **Load unpacked** and select the `dist` directory.

## Record and export

- Open LooLite settings to grant camera or microphone access and choose your defaults. In the toolbar popup, select **Start recording**, then choose what to share in Chrome.
- Open **Recording remote** from the popup or switch to the pinned LooLite tab. Choose **Open floating remote** for an always-on-top window. Both controls let you switch devices, turn the camera on or off, mute the mic, pause, resume, and stop.
- **Web page overlay** in the popup adds a draggable camera preview to the current page. Double-click the preview to resize it. The recording already includes a camera overlay when the camera is on, so adding a preview to a shared page can show the camera twice.
- Choose WebM or MP4 and optional compression in **Recording export**. To change the format of an existing file, use **Convert a video** in settings.

The offscreen document owns display capture and input streams. The pinned tab and the injected preview receive the same local camera stream through WebRTC. The floating remote is a Document Picture-in-Picture window opened from the pinned tab. Mediabunny handles export and conversion. Its source and license are available in the [Mediabunny repository](https://github.com/Vanilagy/mediabunny).
