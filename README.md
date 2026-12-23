# WiFi Survey Lab

## DU Farmhouse and campus

![DU Farmhouse on the aerial map](DU%20Farmhouse/Previews/Site.png)

This private repository includes the site coordinates, original survey observations and Maps screenshots. Share only intended exports from [the sharing folder](DU%20Farmhouse/Share). Those exports omit phone observations and still include precise DGPS locations.

- Download [the interactive DGPS viewer](DU%20Farmhouse/Share/DU-Farmhouse-DGPS.html) and open it locally in a WebGL 2 browser. Use **2D map**, **3D**, **Courtyard**, **Satellite** and the relief slider to explore.
- The [private comparison viewer](DU%20Farmhouse/DU%20Farmhouse.html) and [field report](DU%20Farmhouse/Field%20comparison.md) compare phone observations with DGPS stations.
- [Survey outputs](DU%20Farmhouse/results) include CAD contours, station levels and comparison tables. [Rebuild instructions](DU%20Farmhouse/source/REBUILD.md) cover the model and viewers.
- [WiFi Survey Lab 1.3](WiFi-Survey-Lab-1.3.apk) records surveys. The separate [Android farmhouse viewer](DU%20Farmhouse/Share/DU-Farmhouse-Offline.apk) displays this site offline.

## Android app

This experimental Android app installs as `com.wifimap3d.lab` alongside Signal Map 3D. Each app has its own surveys and permissions. The full source folder was copied into this workspace. The Android project is in [android](android). Local scans, tools, environments and backups stay outside Git.

## Measure a site

1. Tap **New survey** and give the site a name. Choose **High precision** outdoors for camera tracking, GPS and air pressure. **Local** works without GPS, and **GPS** works without camera tracking. Allow the requested permissions for the mode you choose.
2. Choose **Touch ground** and **Boundary corner**. Move slowly until the camera is tracking. In High precision, calibrate before measuring the first point as described below. Stand the phone upright with the bottom centre on each mark. Tap **Measure point** and hold still for about five seconds in High precision, four in Local or 15 with GPS alone. Keep the camera facing a textured scene between points.
3. Record corners in order around the outline. The app closes the boundary automatically. Leave out a second copy of the first corner. To check drift, go back to a known point, tap **Check error** and select that point. This records the discrepancy and adjusts the survey using the repeated measurement.
4. Choose **Level point only** for extra heights inside the boundary. Capture high and low spots, slope changes and intermediate points. Contours interpolate between measured levels. Use at least three non-collinear points with levels for **3D ground**. Watch for a message if the display exaggerates heights.
5. Tap a marker or a row to add a photo or note, see coordinates and sensor details, or **Set its level** to a known benchmark in metres. The earliest measured level defaults to zero. Estimated mean sea level appears separately when available. Map taps have no level.
6. Scroll down the bottom panel for **Compare two points**, **Units**, **Finish survey** and **Export**. Compare shows horizontal and slope distance, signed elevation change, grade and estimated bearing when available. Saved surveys can be reopened from the home screen.

## High precision over 10 metres

1. Open **Measure points → New survey → High precision → Start survey**. Allow camera and precise location when prompted. Use **Touch ground**. Wait for **Camera tracking** and **AR reference**. Choose a well-lit route with stationary details in view. A GPS-only reading cannot resolve small differences.
2. Tap **Calibrate** before adding points. Keep the centre of the phone’s bottom edge fixed on a firm spot. For the first five seconds, turn about 40° left and right, then return to centre. For the next five, tilt the top about 25° forward and back. Follow the prompts if the phone slips. The app saves the fitted camera offset for future surveys. Repeat after changing cases. Skipping calibration uses the saved offset or a 127 mm default.
3. At P1, centre the bubble within 2° of vertical. Tap **Measure point** and hold still through all three bars. Walk smoothly to P2, face the same direction, and measure again. The temporary camera pins help you locate nearby points. Use the original physical marks for contact. No printed targets are needed.
4. Walk back to P1 before tapping **Repeat P2 → P1**. For another pass return to P2 and tap **Repeat P1 → P2**. Repeat adjusts the existing points. If tracking stops, use **Choose point** on a known mark to reconnect. The app excludes interrupted passes from the comparison.
5. Open **Compare two points**. The top values are adjusted horizontal distance and signed elevation change. The pass list shows the camera values before adjustment, with all rises expressed in the selected direction. The spread is the largest reading minus the smallest. The CSV includes hold quality and the original camera values.

## Checks and limits

The calibration residual describes the fit of the camera offset. The hold and pass spreads describe repeatability. Even a spread under 1 cm can hide a shared scale or height error. The ± figures come from the sensor model. Neither calibration nor a return walk establishes absolute scale or guarantees 1 cm accuracy.

To test accuracy, use two points with an independently measured horizontal separation and height difference. For a 10 m baseline, compare the horizontal result to 1,000 cm. Compare the signed rise separately with the known height change. Repeat with a new survey to check for changes between sessions. Camera tracking can shift, pressure changes affect height, and GPS positions can be several metres off. Verify boundaries, construction dimensions and grades with survey equipment.

[GPS.gov describes typical phone accuracy](https://www.gps.gov/gps-accuracy). [Android describes horizontal and sea-level accuracy estimates](https://developer.android.com/reference/android/location/Location). [Google explains how camera tracking can drift](https://developers.google.com/ar/develop/anchors).

## Export

- **Plan image** writes a PNG under `Pictures/WiFiSurveyLab`. Pick the units and a plain grid, satellite or street background where available. Online maps request tiles for the survey area. Photo previews are optional and include the first image for up to 12 points. For a survey too large for one image, use the CSV or DXF.
- **CAD file** and **Table** write DXF and CSV under `Download/WiFiSurveyLab`. CAD geometry uses metres. The site grid starts at east 1000, north 1000. GPS surveys also support WGS84 UTM in the zone of the survey origin. DXF points without a measured level use zero as a placeholder. Check the CSV for missing levels.
- The vigha conversion assumes 16 guntha per vigha. Confirm the local conversion before using that unit.
- [Sample plan](examples/simulated-plot.png), [DXF](examples/simulated-plot.dxf) and [CSV](examples/simulated-plot.csv) were exported on the phone from a simulated 4 m × 3 m plot with one interior height.

## Build and test

Use Android SDK 35 and JDK 17 or a compatible installed JDK. Set `sdk.dir` in `android/local.properties` for the local SDK. From this directory run

```sh
(cd android && ./gradlew :app:assembleDebug :app:lintDebug)
node --test android/tests/*.test.js
python3.13 android/tests/survey-ui.py
python3.13 android/tests/survey-bridge.py
python3.13 android/tests/precision-ui.py
```

The Python checks use Playwright with Chromium and synthetic sensor inputs. The debug APK is at `android/app/build/outputs/apk/debug/app-debug.apk`. Install future builds with `adb install -r android/app/build/outputs/apk/debug/app-debug.apk` using the same debug signing key.

## Version 1.3 · Aim camera

In a new High precision survey, switch to **Aim camera**. Aim at one stationary, well-lit detail such as the base of a fence post. For close work start about 1–2 m away. Hold for just over three seconds. The app lets the tap settle and checks three windows of surface hits. It rejects interrupted, inconsistent and stale observations.

For a second angle, enable **Two-view aim** before measuring. Capture the first view, move sideways about 0.5–1 m without losing tracking, and capture the same physical detail. The app estimates the intersection of the two camera rays and checks agreement with the surface hits. A short baseline, small angle or inconsistent rays prompt a retry. Use Restart to discard an unfinished pair. The point details and CSV include frame count, spread and two-view diagnostics. Ray separation measures internal agreement only.

Use **Check error** in Aim camera mode to re-sight a previously aimed mark. Aim first, tap its name and hold steady. After a tracking interruption, reconnect to a known point if possible. A GPS bridge can introduce metre-scale displacement. Review both the comparison warning and the physical mark. The app cannot infer target identity or promise 1 cm accuracy from this phone. A new field trial is needed to assess the updated algorithm.

To save display power during a long walk, enable **Dim screen after 45 s without a tap** before starting. A touch restores normal app brightness. Camera, depth support, GPS and sensor sampling stay active while surveying. Finish the survey before a long break. The update also avoids redundant preview rendering, unnecessary plane scans and frequent refreshes of unchanged map content. No battery savings percentage has been measured.

Run the previous tests plus the following check.

```sh
python3.13 android/tests/aim-ui.py
```

**WiFi-Survey-Lab-1.3.apk** is the signed non-debug build for fresh installs on Android 10 or newer. Aim camera requires ARCore support. Keep the release signing files in ~/.android/wifi-survey-lab-release private for future updates. The development phone uses the existing debug signing key to maintain access to its data. Use builds signed by the same key for in-place updates. Never uninstall to switch keys without backing up the surveys first.
