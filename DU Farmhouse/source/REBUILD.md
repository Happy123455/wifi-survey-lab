Run from the DU Farmhouse directory with the original campus and Android project beside it as in this workspace. Requires Node, Python with numpy, scipy, matplotlib, contourpy, ezdxf, pyproj and Playwright Chromium, plus LibreDWG for the original conversion. The Python script also looks for pyproj in source/lib. The private working copy of phone.json is omitted from the results archive.

```sh
npm ci --prefix source
# Only needed if the converted drawing is missing
test -f source/survey.dxf || dwg2dxf -o source/survey.dxf "source/DU Farm House.dwg"
node source/solve.cjs > source/xy.json
python3.13 source/analyse.py
node source/replay.cjs
python3.13 source/terrain.py
python3.13 source/model.py
node source/pack.mjs
python3.13 source/verify_export.py
python3.13 source/test.py
```

## Registered campus and sharing

The adjusted campus base is saved under source/campus. To regenerate that base from the unmodified neighbouring campus project, use the two commands below. Keep the sibling Blender source files under source/campus/source.

```sh
python3.13 source/rebuild-campus.py
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 --python source/campus/source/campus.py
```

After editing the registration, surface or geometry use these steps from DU Farmhouse. The private HTML uses source/view.json and the comparison table. The shareable HTML uses a separate entry point with an input allowlist. The Android build uses the local SDK and existing signing identity. Quick Look export uses macOS USD tools.

```sh
export PYTHONPATH="$PWD/source/lib"
python3.13 source/terrain.py
python3.13 source/model.py
python3.13 source/patch_private.py
node source/pack.mjs
python3.13 source/test.py
node source/pack-share.mjs
python3.13 source/test_share.py
source/offline/build.sh
python3.13 source/quicklook.py
python3.13 source/archive.py
```

Only Share contains the four files intended for recipients. The earlier private archive is preserved in source/prior. Never package the entire project as a DGPS-only export.

## Aerial overlays

The current campus model includes the northern boundary correction. To reproduce it, run python3.13 source/maps/perimeter.py in place of rebuild-campus.py before Blender. This uses the pre-adjustment local campus source. Refresh the registered textures with python3.13 source/maps/register.py (OpenCV SIFT) followed by python3.13 source/maps/atlas.py (Chromium). Keep the original screenshots private. Only the cropped ground textures go into the HTML bundles. Run python3.13 source/test_aerial.py for both layouts. The output images in /tmp are review previews. The map is an approximate visual match with finite coverage and varies in resolution.

The pool and garden are inferred from screenshot 4150. The outer marked edge follows 4041, 4036 and 4127. The southern yard and adjacent field use 4217 and 4203. The 4046 overview was used for context. No unmeasured northern extension is added to the DGPS table.
