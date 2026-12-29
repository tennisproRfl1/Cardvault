# CardTrellis iOS — native migration foundation

**CardTrellis** is the working name for the new native iPhone app. It is intentionally separate from the existing CardVault website while the migration is in progress.

## Product principles

- Free to use: no subscription tiers, scan quotas, ads or paywalled collection features are planned.
- Local-first: camera recognition should run on the iPhone; camera frames must not be uploaded or saved by default.
- Honest identification: show ranked candidates and confidence, and ask the collector to confirm uncertain printings instead of inventing an answer.
- Collector detail: distinguish set, collector number, language, finish/variant and condition rather than matching only the Pokémon name.
- Transparent prices: show the price source, currency and update date; never invent a value when no reliable market data exists.
- Portable collection: provide backup and export without requiring an account.

## Included in this foundation

- SwiftUI iPhone app shell with Home, Scan, Collection and Settings tabs.
- AVFoundation live rear-camera preview.
- On-device Vision rectangle detection to locate card-shaped objects.
- Basic framing guidance based on the detected rectangle size.
- JSON import for the previous website's CardVault backup format and local persistence after import.
- XcodeGen project definition and a macOS GitHub Actions simulator-build check.

## Not yet implemented

**This is not yet a working Pokémon visual recognizer.** Rectangle detection only finds a card-like shape. The CardCorpus visual embedding matcher, collector-number reader, print verifier and reference index are not integrated. The current public CardCorpus scanner repository documents a Python package; the documentation describes PennySleeve's Swift implementation, but does not publish that implementation as a reusable public iOS SDK.

The next engineering task is a licence-compliant Swift/Core ML or ONNX Runtime Mobile pipeline using published model artefacts, followed by model-conversion checks and testing on real iPhone camera frames. The DINOv3-derived matcher has its own licence; review it before bundling or distributing weights. CardCorpus data is CC BY 4.0 and requires attribution. Pokémon artwork remains separately copyrighted.

## Build

Requires a Mac with Xcode 16 or newer. Install XcodeGen, then:

```sh
brew install xcodegen
cd CardVault-iOS
xcodegen generate
open CardTrellis.xcodeproj
```

Select an iPhone simulator and build. To install on a physical iPhone, use Xcode signing with an Apple ID / developer team. GitHub Pages cannot host or install a native iOS binary.

## Preserving the old collection

The previous website stores its collection in Safari local storage under `cardvault_collection`. Native apps cannot read Safari's local storage directly. In the old website, export the collection JSON backup, then use Settings → Import previous CardVault JSON backup in the native app. The import path merges entries and saves them locally; it does not automatically transfer browser data.

## Data source and attribution

Card metadata and set catalogues: [CardCorpus](https://www.cardcorpus.com/docs), CC BY 4.0. Add in-app attribution before release.

## Current status

Foundation only; no signed IPA, TestFlight build, App Store submission or physical-device test is produced by this commit. The native visual identification model remains a separate integration task.
