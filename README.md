# Sadman Cam Sim

A free, in-browser camera simulator for learning photography. Change the light, your distance, the focal length, the shooting mode, ISO, aperture and shutter speed, then take a photo and see what happened.

**Live demo:** https://sadmandoes.github.io/sadman-cam-sim/

## What you can learn

- **Exposure**: aperture, shutter speed and ISO each change brightness in stops. A light meter shows where you stand.
- **Shooting modes**: Program, Aperture priority, Shutter priority and Manual, with exposure compensation.
- **Depth of field**: aperture, focal length and distance decide how blurry the background gets.
- **Motion blur**: a dog runs through the scene. Freeze it with a fast shutter or turn it into a streak.
- **Camera shake**: slow shutter speeds handheld blur the whole frame, unless you switch on the tripod.
- **Noise**: high ISO adds grain, mostly in the shadows.
- **Lighting**: seven conditions, from bright sun to night.

It works on phones too: the viewfinder stays pinned at the top while you scroll the controls, a round shutter button sits on the screen, and Save opens the share sheet so photos go straight to your gallery. Turn the phone sideways for a side-by-side layout.

Each photo comes with a histogram, a blown-highlights overlay and feedback on what went right or wrong. Six challenges track your progress.

## How it works

Everything is drawn procedurally on a `<canvas>`, with no image assets:

- Image size uses real projection: object size × focal length ÷ distance, on a 36 mm full-frame sensor.
- Defocus blur per layer uses the thin-lens circle-of-confusion formula.
- Brightness compares the scene's exposure value (EV) with the camera's settings.
- Motion blur and camera shake are rendered by averaging many sub-frames across the exposure time.

## Run locally

It's a static site. Serve the folder with any web server:

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

## Keys

- `Space`: take a photo
- `Esc`: back to live view

## License

MIT
