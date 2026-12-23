# DU Farmhouse · 23 December 2026

Open **DU Farmhouse.html** in a WebGL 2 browser. The viewer works offline. Teal circles show DGPS and orange squares show the phone. Choose **XY plan** for an overhead view. **Distances** compares any two named marks. **Field report** includes the five distances near 10 m. Select a row there to zoom to that pair.

**Share** contains the offline viewers and a DGPS-only archive. Keep this report, the private comparison HTML, the source folder and comparison tables private.

**DU Farmhouse - Campus.glb** is a separate copy of the Darshan University model with 65 DGPS markers. The nodes retain the original XY coordinates as metadata. The model has an estimated location and scale. Point pin heights are symbolic. The coloured surface uses the DGPS levels described below. The campus model contributes no coordinates to the calculations.

## How much can this survey tell us?

Use the phone walk as a rough site sketch. The 32 named phone positions were 3.75–6.38 m from their DGPS counterparts. The median difference was 4.69 m. On average, the phone plotted 1.26 m east and 4.72 m north of DGPS. The distance between two points cancels a shared offset, which explains why lengths often agreed more closely.

| Horizontal comparison | Count | Median absolute difference | 90th percentile | Largest |
|---|---:|---:|---:|---:|
| As recorded | 32 | 4.69 m | 5.96 m | 6.38 m |
| After fitting one shift to all marks | 32 | 0.69 m | 1.15 m | 1.50 m |
| Fit the other 31, test the remaining mark | 32 | 0.72 m | 1.19 m | 1.55 m |
| Align on P31 only, test P32–P62 | 31 | 1.06 m | 2.24 m | 2.62 m |
| Consecutive lengths in time order | 31 | 0.21 m | 0.98 m | 1.52 m |
| All possible lengths | 496 | 0.63 m | 1.60 m | 2.60 m |

All alignment tests require DGPS control from this walk. No rotation, scaling or warping was fitted. One mean shift can hide changes during a survey. Avoid applying this vector to another day or site. These comparisons also include differences in where people aimed and placed the instruments.

## Measurements near 10 m

Only five pairs had DGPS lengths of 8 to 12 m. The differences were 12–73 cm in magnitude with a median of 21 cm. These pairs share points. The data give no reliable basis for a 1 cm claim.

| Marks | DGPS | Phone | Phone minus DGPS |
|---|---:|---:|---:|
| P31–P38 | 8.073 m | 8.192 m | +12.0 cm |
| P48–P49 | 11.551 m | 11.323 m | −22.8 cm |
| P55–P57 | 9.485 m | 9.693 m | +20.7 cm |
| P56–P57 | 8.202 m | 7.476 m | −72.6 cm |
| P60–P62 | 8.616 m | 8.436 m | −18.0 cm |

Signed differences use values before rounding. The 496 lengths use the same 32 marks and are correlated. Five of 31 consecutive lengths happened to agree within 1 cm. Four legs that crossed a tracking gap or a session change had a median absolute difference of 1.08 m, compared with 0.18 m on the other 27. This small sample cannot establish causation.

## Reference and matching

- The phone survey **Du** was read from WiFi Survey Lab 1.2. All 62 marks used High precision with Aim camera. The saved survey has no ground calibration, ground holds or return checks. Only the final horizontal positions were scored. The analysis includes the horizontal offset from the phone to the aimed point. All positions matched the app’s CSV output at its 0.001 m display precision.
- The CSV has a name followed by northing, easting and a level. The DWG confirms the coordinate order and metre units. A converted copy contains 65 inserts and two point entities per record. They repeat the CSV positions. The two files represent the same observations. The grid is assumed to be WGS84 / UTM zone 42N given the site and numeric agreement. Reference datum, instrument fix quality and independent control were unavailable.
- P31–P35 map to FW16–FW20, P36–P44 to PGVCL through PGVCL7, and P45–P62 to FWO through FWO16. Notes were normalized for case and spaces. Pg and O were expanded using the two uninterrupted number sequences. Pairing was independent of observed separation. The same name cannot guarantee the same physical contact point.
- P1–P30 lack point notes. The **Unmatched** tab and proximity table list candidates for manual inspection. None contribute to the scores. The 33 DGPS records without a named match include repeated base records. Series lines are visual guides through numbered groups. The drawing supplies no verified parcel boundary.
- East and north deltas are phone minus reference. XY difference is the square root of their squared sum. Lengths are Euclidean grid distances, with no elevation component. RMS is the square root of the mean squared differences. The percentile calculation uses linear interpolation.

## A better next test

Use distinct marks with identical names in both instruments. Include a measured 10 m line and more widely spaced marks. Record the handheld aim and calibrated Touch ground as separate trials. Keep the camera tracking, repeat the walk in reverse, and reserve independent DGPS points to test any correction. Retain both raw and adjusted coordinates. Use verified survey control for boundary or construction decisions.

## Farm and elevation views

Choose **Farm** to isolate the DGPS features from the estimated campus. **3D site** and **Campus** show the combined layout. The visual fit uses the old house centre and the near fence direction. Adjust site alignment allows translation and rotation of the overlay while preserving the coordinates. Use the survey coordinates and dimensions for comparison. **Levels** shows contours, point lookup and an adjustable 1× to 30× relief view. The 3D relief exaggerates vertical changes only.

The illustrative 11 m square farmhouse with a recessed porch is centred on BD, BD0, BD1 and BD3. The DXF retains their original outline. The modelled tree row follows FW10 to FW13 only. BD2 is retained as an independent record. Wall0 to Wall1 spans 4.36 m, FW0 to FW10 spans 9.16 m, and FWO15 to FWO16 spans 4.88 m. These are horizontal distances between the gate marks. FW1 and FW2 remain samples inside the second opening. The fence follows the numbered FW and FWO runs with that gate left open. The six saved photos informed the concrete panel style. All nine PGVCL poles are placed individually. Panel spacing, construction, heights and fence connections are interpretations.

**DGPS elevation.png** and **results/DGPS contours.dxf** use a lightly smoothed thin-plate spline fitted to 47 wall and fence readings, assuming they represent local ground. The surface covers the convex hull of these samples and stays within their measured range. The other 18 records, including the repeated base locations, building and pole heights, are excluded from the fit. The source Z datum has not been verified. No phone elevations were used.

The sample range is 62.453 to 63.604 m. The 10 cm contour interval describes map spacing. The estimate between samples, particularly across the open interior, can miss local slopes, drains and depressions. The CAD contains 3D contour polylines in the reference grid and separate layers for survey marks and interpreted site features. All actual Z readings and fit inclusion flags are in **results/Reference levels.csv**.

## Field test for version 1.3

The original survey was recorded in 1.2. In a replay, the 1.3 tracking-gap and aim warnings flagged eight of 31 consecutive distances. Six of those eight differed from DGPS by more than 50 cm. Three other differences above 50 cm went unflagged. This is a check on the same walk used to develop the warnings. The new two-view and steadiness checks require a fresh field test. The app contains no site correction vector.
