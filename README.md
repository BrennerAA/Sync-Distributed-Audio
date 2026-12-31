# Sync · Distributed audio and surround playback

Turn nearby phones into individual speakers for music and movies over Wi-Fi. A Swift server on a Mac or iPhone coordinates playback. Guests scan a QR code and listen in their browser.

<img src="Previews/Player.png" width="240" alt="Host playing High Tide with two speakers connected"> <img src="Previews/Guest.png" width="240" alt="Guest playback controls">

## How playback stays in sync

For music files, each browser downloads the track and schedules playback locally. To estimate the host clock offset, the browser normally takes seven round-trip samples and uses the median offset among the three fastest. This reduces the influence of delayed responses. A guest joining mid-song computes the current playback position from the same timeline.

For live sound, a Mac browser sends timestamped stereo PCM blocks to the Swift host. Each speaker fetches recent blocks and schedules them against the shared clock. A local movie runs on a delayed video timeline to match the audio buffer. The video stays on the Mac.

## What can I play?

| Source | Output | How to start |
| --- | --- | --- |
| Stereo track | Stereo or simulated surround | Open the music menu, then choose a track |
| Six-channel audio file | Discrete channels if decoded as 5.1 | Choose a local file, then check Tune on each device |
| Local movie | Video on Mac, stereo or simulated surround on speakers | Play a local movie → Play movie |
| Browser tab with shareable audio | Stereo or simulated surround | Share live audio → choose a separate tab and enable audio |
| Spotify or Apple Music | Official player on the Mac only | Pause the party, choose Spotify or Apple Music and paste a full track, album or playlist URL |

Use Chrome on the Mac for the movie, capture, calibration and embedded player features. The official players contact their providers only when loaded. Availability, sign-in, cookies and preview limits depend on the service. Closing the player stops it. Sync does not relay Spotify or Apple Music to guests. See [Spotify developer policy](https://developer.spotify.com/policy) and [Apple Music player guidance](https://artists.apple.com/support/1117-apple-music-marketing-tools).

Share only audio you have permission to transmit. The browser may request screen sharing access. Sync uses only the audio track for streaming. Select a single tab to avoid sharing notifications or unrelated conversations. Protected playback may be unavailable. Use **Stop sharing** to release capture. External video apps keep their own timeline, so sound will lag behind their picture. Use the local movie mode for video delay compensation.

## Demo results

- **Stereo routing** — Chrome rendered one second of synthetic stereo audio at 48 kHz for each of Both, Left and Right. All 288,000 output samples matched the expected channels exactly in the offline test. This isolates the routing graph from device latency and speaker hardware.
- **5.1 routing** — Six synthetic input channels were individually selected and rendered to both outputs in Chrome. All 576,000 samples matched their expected values. The bundled six-second WAV provides a separate listening test.
- **Live playback** — A generated WebM movie advanced on the host while a guest received sound. Pausing silenced the guest. The test substitutes synthetic streams for the tab and microphone, and intercepts provider frames to check URLs without signing in.
- **Integration** — Two independent Chrome contexts connected to the Swift host. The test verified audio signal, pause and resume, file transfer, reconnects, independent channel settings and session shutdown.
- **Physical timing** — Speaker-to-speaker delay remains unmeasured. See [Test real-world timing](#test-real-world-timing) for a recording procedure.

## Try it in a minute

1. Put your Mac and phones on the same trusted Wi-Fi network or hotspot.
2. On a Mac with Xcode command line tools, open Terminal in the downloaded project folder and run `zsh "Start Sync.command"`. It compiles the host with the installed Xcode tools, opens your browser and leaves a Terminal window running. Allow local network access and incoming connections for Sync if macOS asks.
3. Choose **Start a party → Invite**. Have friends scan the QR with their phone cameras and tap **Join this party**. Only share the guest invite. The Mac address bar contains the host key.
4. When each speaker says **Ready**, start at low volume and press play. The music button next to the song title opens two original tracks, a timing test and a file picker. Try an unprotected MP3, M4A or WAV you have permission to share. Files are limited to 25 MB and 10 minutes.
5. Keep Sync visible and devices awake. For stereo, open **Tune → Channel** on each device. Choose **Left** on one and **Right** on the other. Mute the host if using two guest phones. **End** expires the invite. Press Control-C in Terminal to shut down the Mac server.

**For a phones-only party**, open [Sync.xcodeproj](Sync.xcodeproj) in Xcode. Select the Sync target, choose your own Apple development team in Signing & Capabilities and use a unique bundle ID if needed. Select a connected iPhone running iOS 17 or newer and press Run. A compatible Xcode version and device signing are required. Launch Sync on that phone and follow steps 3–5. There is no separate guest install or login.

## Set up surround speakers

1. Open **Tune** on each device. Assign Left and Right at the front, Center under the screen, Rear L and Rear R behind you, and Sub on a bass-capable speaker. Keep the initial volume low.
2. Select **5.1 speaker check** in the music menu. The tones play in order from Left to Right, Center, Sub, Rear L and Rear R. A phone speaker may reproduce little of the 85 Hz subwoofer tone. Choose Both to hear a browser downmix.
3. For stereo sources, Center averages left and right. Sub low-pass filters their average at 120 Hz. Each rear plays half the difference between sides with opposite polarity. Centered material may disappear from the rears. Live audio and movies use this stereo matrix even if the original video has more channels.
4. With 2–8 ready devices, pause music, unmute all speakers, place the Mac at the listening position and choose **Tune → Auto-calibrate speakers**. Allow microphone access and keep the dialog open. Two rounds of beeps estimate each speaker’s delay relative to the host. The Mac shares only timing corrections. No microphone recording is saved. Use manual tuning if the estimates are inconsistent.

Live streaming uses 4,096 stereo frames per block at 48 kHz, signed 16-bit PCM, about 1.54 Mbps per speaker before HTTP overhead. The host retains at most 16 blocks and stops an idle stream after 15 seconds. Scheduling targets a 650 ms lead after each block is collected. Actual latency depends on the devices and network. Congestion can cause dropouts.

## Reopen the host controls

If Terminal shows **Sync is running**, copy the entire address beginning with `http://127.0.0.1:` and including `#host=` into your browser's address bar. Keep that link private. The address changes on each launch. If Terminal isn't open, follow step 2 in Finder.

## Test real-world timing

- Put two phones side by side, use their built-in speakers, and disable external audio routes. Select **Timing check**. Listen for a single sharp pulse. If one device trails the other, move its **Tune → Timing** slider earlier in 5 ms increments. Recheck with the phones swapped.
- Repeat with a third device joining mid-track, pause and seek, and test again after several minutes of playback. For an objective test, record both phones on separate channels of a common recorder and compare pulse onset times. Web Audio clocks alone cannot measure sound leaving a speaker.
- If the QR link fails, check the selected network address in Invite, try the host's other listed address, and check local network permissions. Guest Wi-Fi and some hotspots isolate devices. Reopen Invite after changing networks. The music stays on the LAN. A hotspot provider may require a data plan.
- If playback is interrupted by a call, system sleep or a tab change, return to Sync and use **Enable speaker** or **Tune → Re-sync now**. Rejoin if the host has timed you out.

## If only the host is silent

Turn the Mac volume down before testing. While music is playing, click **No sound? Restart speaker** in the Mac tab. That rebuilds the audio output on this device and catches up to the party. Under **Tune**, choose **Play a quiet test tone**. The tone plays only on this device. The signal indicator checks audio inside the browser, so it cannot confirm that sound reached the physical speakers.

If needed, leave Terminal running and refresh the original host tab with Command-R. Choose **Resume party** promptly. The server keeps the invite and track for up to 90 seconds without the host. A fresh tab uses the default local volume of 75%. Pressing **End** or closing the server ends the party.

If Sync detects a test tone but you hear nothing, check the speaker icon on the Sync tab in Safari while the track plays. A crossed-out speaker means that tab is muted. You can also move hosting to Chrome on the same Mac. Copy the full private address from Safari with Command-L then Command-C, close just the host tab with Command-W, paste the address into Chrome and choose **Resume party** within 90 seconds. Avoid leaving two host tabs open.

The Mac host also offers **Tune → Try alternate player**. This sends the original track to the browser’s media player, bypassing Web Audio, bass and channel selection on the host. Timing may vary more than with Web Audio. Choose **Use Web Audio** to switch back. If you launched Sync before this update, relaunch **Start Sync.command** after ending the current party to enable the new playback option. A new server uses a new invite.

## Free and Pro

All party functions, file sharing, per-device volume and timing controls are free. Sync Pro adds bass adjustment and three colour themes on the iPhone host. The Mac host offers a free session preview of these controls. Settings reset when the page reloads.

The shared Xcode scheme references [Sync.storekit](Sync.storekit) for a simulated one-time purchase at a test price of 4.99. Test purchases through Xcode do not charge a card. [SyncApp.swift](Sync/SyncApp.swift) checks verified StoreKit 2 entitlements and supports purchase and restore. For release, configure the matching non-consumable product ie.syncaudio.sync.pro and pricing in App Store Connect, test purchase, cancellation, restore and revocation in Apple's sandbox, and complete signing, privacy and review requirements. No ad network, tracking SDK or production checkout account is configured.

## Design and limits

- [Party.swift](Sync/Party.swift) holds one in-memory party per host. [LocalHTTP.swift](Sync/LocalHTTP.swift) runs the local listener. The host uses a loopback-only key. A random QR invitation lets guests receive the current track. Each guest gets a separate session key. Guests expire after 18 seconds without contact and the party expires after 90 seconds of host inactivity. The development server caps guests at 48 for resource use. This is not a tested speaker capacity.
- Only use trusted networks. Local HTTP is unencrypted. Anyone with the invite and network access can join. Guests can retain shared audio, including complete uploaded music files. The host releases its in-memory audio on track change or party end. No cloud backend is involved.
- [sound.js](Sync/Web/sound.js) estimates clock differences using round trips, schedules Web Audio buffers against the host clock, and corrects playback drift. The server sends state changes through long polling. A fresh start has an 850 ms scheduling lead. Late guests start at the current position. Playback accuracy varies with device audio paths and network conditions.
- Keep the iPhone host in the foreground. No background playback guarantee, native Android host, Bluetooth transport or internet relay is included.

## Re-run the integration check

The app itself has no third-party runtime dependencies. The optional test uses Python, Playwright and installed Google Chrome on macOS. Run from the project directory.

```sh
mkdir -p .build
xcrun swiftc -module-cache-path .build/modules Sync/LocalHTTP.swift Sync/Party.swift Mac/main.swift -o .build/Sync
python3 -m pip install --target .build/test-deps playwright
python3 Tests/channels.py
python3 Tests/browser.py
```

The test starts its own temporary server, opens two browser contexts, checks the audio graph for signal and silence, and records screenshots in .build. [Tools](Tools) holds the optional original music and icon generators. The generated assets are bundled.
