# CardVault iOS — native migration foundation

This folder is a separate native-iOS starting point. The existing GitHub Pages app on `main` is intentionally untouched.

## What is implemented in this foundation

- SwiftUI iPhone app shell with Home, Scan, Collection and Settings tabs.
- AVFoundation live rear-camera preview.
- On-device Vision rectangle detection to locate card-shaped objects.
- Basic closer/farther framing guidance based on the detected rectangle size.
- JSON import for the previous website's CardVault backup format.
- Camera frames are not saved or uploaded by this code.

## What is NOT implemented yet

**This is not yet a working Pokémon card recognizer.** Rectangle detection only finds a card-like shape. The CardCorpus visual embedding matcher, collector-number reader, print verifier and reference index are not integrated. The current public CardCorpus scanner repository documents a Python package; the documentation says PennySleeve has a Swift implementation, but does not publish that Swift implementation as a reusable iOS SDK. We must not claim that importing the Python package into an iPhone app will work.

The next engineering task is to obtain or independently implement a licence-compliant Swift/Core ML or ONNX Runtime Mobile pipeline using the published model artefacts, then validate model conversion and parity on real iPhone camera frames. The DINOv3-derived matcher has its own licence; review it before redistribution. CardCorpus data is CC BY 4.0 and requires attribution. Pokémon artwork remains separately copyrighted.

## Build

Requires a Mac with Xcode 16 or newer. Install XcodeGen, then:

```sh
brew install xcodegen
cd CardVault-iOS
xcodegen generate
open CardVault.xcodeproj
```

Select an iPhone simulator and build. To install on a physical iPhone, use Xcode signing with an Apple ID / developer team. GitHub Pages cannot host or install a native iOS binary.

## Preserving the old collection

The website stores its collection in Safari local storage under `cardvault_collection`. Native apps cannot read Safari's local storage directly. In the old website, export the collection JSON backup, then use Settings → Import CardVault JSON backup in the native app. This foundation includes the import path; it does not automatically transfer browser data.

## Data source

Card metadata and set catalogues: [CardCorpus](https://www.cardcorpus.com/docs), CC BY 4.0. Add an in-app attribution screen before release.

## Current status

Foundation only; no signed IPA, TestFlight build, App Store submission or functional visual card identification is produced by this commit.
