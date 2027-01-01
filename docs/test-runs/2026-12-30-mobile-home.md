# Mobile Home and foldable layouts, 30 December 2026

The Android build used an isolated Expo prebuild and an ARM64 release APK with sample data. No HRMS server was configured.
Tests used a 720 × 1600 Android 15 emulator at 320 dpi, then changed the virtual display size and density.
Changing density restarted the activity and returned to sign-in. Changing width alone kept the sample Home screen open.

- Tapped My Day twice, Team, Inbox, More and Home, then checked the six screenshots.
- Checked the book on an expanded screen and the panorama after resizing. The first native run exposed a tiny date
  after resizing and settings behind the dock. Rebuilt with normal date text and extra space for the settings and caption.
- During the interaction sequence, Android gfxinfo recorded 190 janky frames out of 421 with software graphics.
  A later build with host graphics recorded 7 out of 370, median 20 ms and 95th percentile 27 ms.
  The renderer and layout changed between runs. These are emulator diagnostics before the final spacing adjustments.
  They cannot isolate a code speedup or establish physical touch latency or sustained refresh rate.
- Chrome touch preview checked Home at 320 × 640, 344 × 344, 360 × 800, 390 × 844, 466 × 678,
  669 × 951, 720 × 920, 844 × 390, 951 × 669 and 1440 × 900.
  Checked tab navigation, shortcut editing, My Day with reduced motion and toggling the landscape.
- Nine simulated posture and inset cases checked sheet and dialog boundaries, including larger text and both side strips.
  No physical hinge or iPhone Duo was available. Xcode license acceptance blocked the iOS simulator.
  An Expo iOS bundle export only checks packaging.

The final release APK was reinstalled. At 720 × 920 the book spine and column gap both centred at x = 360.
The date remained readable and the caption cleared the dock. The six phone interactions passed again.
The final host GPU run recorded 31 janky frames of 437 (7.09%), median 22 ms and 95th percentile 53 ms.
Results varied between runs. Physical device profiling remains open.
