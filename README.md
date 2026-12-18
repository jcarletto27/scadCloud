# scadCloud

Edit OpenSCAD in the browser, preview and measure models in Three.js,
save projects, and compare airflow simulations with OpenFOAM.

![The sample flange in the source editor and interactive viewer](docs/images/editor.png)

## Quick start

Install Docker with Compose. From the repository root, create a private
`.env` with OpenSSL and start the editor and CFD worker. The setup keeps
an existing `.env`.

```sh
if [ ! -e .env ]; then
  (umask 077 && password=$(openssl rand -hex 24) &&
    printf 'SCAD_PASSWORD=%s\nSTUDIO_PORT=8487\nSTUDIO_BIND=127.0.0.1\n' "$password" > .env)
fi
docker compose up --build -d --wait
```

Open [scadCloud](http://127.0.0.1:8487) and sign in as **admin** with
`SCAD_PASSWORD` from `.env`. Rerun the Compose command after updates.

## Editor

Try the [sample flange](studio/public/example.scad) that opens at startup. Choose
**Render** to inspect it in 3D. Drag to orbit, right-drag to pan, and scroll
to zoom. **Isometric** resets the camera. To measure a distance, choose
**Measure** and click two points on the surface. The result appears in
millimeters below the viewer.

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Preview | Ctrl+Enter | ⌘+Enter |
| Render interactive STL | Ctrl+Shift+Enter | ⌘+Shift+Enter |
| Save source and export STL | Ctrl+S | ⌘+S |

**Live** previews edits automatically. **Preview** normally produces an
OpenCSG image. With **Wireframe** or **Cutaway** enabled, both use an
interactive mesh with `$preview=true`, which can take longer. **Render**
uses the full design. Interactive views require WebGL 2.

### Parameters and cutaway

Open **Parameters** and change the flange’s **bore** slider. With Live off,
choose **Preview** to see your edit. To add a slider to your own design,
put a literal assignment such as `width = 24; // [5:1:60]` on its own
line at the top level. The three numbers set the minimum, step and maximum.

Choose **Cutaway** to look inside the model. It starts halfway along X.
Select X, Y or Z and drag **Depth** from 0% (whole model) to 100% (fully
hidden). **Center** returns to 50% on the selected axis. The slider updates
the view immediately. Downloads and exports keep the complete geometry.

![Flange parameters and a cutaway through the center bore at X 50%](docs/images/cutaway.png)

### Wireframe

Choose the **Wireframe** icon next to Cutaway to show the triangle edges.
You can combine both views. On the flange, try lowering `$fn` in Parameters
to see how it changes the number of facets around each hole.

![Wireframe showing the facets around the flange and bolt holes](docs/images/wireframe.png)

### Save and reopen designs

**Save & render** stores the SCAD source and its STL together. Opening a
saved design, choosing **Render**, or saving again reuses the existing STL
when the source matches and the mesh is current. An unchanged save adds
no history entry. Designs using `include`, `use`, `import` or `surface`
are rebuilt on render or save because their inputs can change separately.
**Preview** still evaluates the preview version of the design.

The interactive 3D view reads OpenSCAD `color()` from the source when you
render, save or reopen a SCAD design. For example, try
`color("red") cube(10); translate([14,0,0]) color("blue") sphere(4);`
The viewer can shade up to 16 groups (including uncolored parts) and ignores
opacity. It separates unions and transformed parts and preserves shared
cutouts. Overlapping parts can show internal faces in wireframe or cutaway.
Complex operations such as hulls with differently colored inputs, or models
that exceed the color pass limits, may use the default shading. STL downloads,
standalone files and gallery thumbnails remain unchanged.

- **STL** downloads the model. **Export** offers 3MF and OFF for 3D designs
  and SVG and DXF for 2D designs.
- **Files** lets you search, upload, rename and download designs or browse
  STL thumbnails in **Gallery**. Standalone STL uploads can be up to 32 MiB.
- **History** keeps up to 20 previous sources per design. Restoring one
  opens an unsaved draft. Choose **Save & render** to keep it.
- Each browser keeps one draft per project. Projects can import libraries
  from Default.

![Files dialog listing the SCAD and STL pairs for the sample duct and flange](docs/images/files.png)

## Simulate airflow

Start with **Simulate → Run duct benchmark** to check the installation.
It uses a fixed low-pressure duct independently of your editor contents.
[See the checks and limits](cfd/README.md#duct-benchmark).

**The ideal-air model is unvalidated across the selectable pressure range.**
Results are exploratory and cannot establish safe operating limits.

1. Start with the [sample duct](cfd/duct.scad) or follow the
   [SCAD guide](cfd/SCAD-guide.md). The entire design is rendered.
   Flow follows +Z from every open bore at Z = 0.
2. Choose **Simulate → Generate Fluid Volume → Inspect volume**. Verify the
   blue inlet and orange outlet, located 60 mm beyond the physical exit.
3. Select a mesh and **High-Pressure Pulse** for a 1–20 MPa absolute inlet.
   Set gas temperature, pulse duration, total time and turbulence model.
   The older steady and 1 ms presets accept 21,000–70,000 PSI absolute
   in whole units. Select **Run Simulation**.
4. Review the log, pressure and speed maps, streamlines and comparison
   table. Output pressures are in Pa. Outlet speed is sampled at the orange
   plane. See the [simulation reference](cfd/README.md) for metric definitions.

![Simulate tab with the duct benchmark and solver settings alongside the sample duct](docs/images/simulate.png)

The worker runs one job at a time. Download STL and VTP files before the
worker is recreated or ten newer jobs displace them. The browser keeps
up to 100 run summaries per project.

## Configuration and storage

| Setting | Compose default | Purpose |
| --- | --- | --- |
| `SCAD_PASSWORD` | Required | Shared password for the `admin` account |
| `STUDIO_PORT` | `8080` | Host port, set to `8487` in the quick start |
| `STUDIO_BIND` | `127.0.0.1` | Host IPv4 address on which Docker publishes the service |

All users share projects. Use trusted designs only. OpenSCAD can read
files available to its process. For remote access, protect HTTP Basic
credentials with HTTPS or a private encrypted connection.

Compose stores projects and history in a volume mounted at `/data`.
**Running `docker compose down -v` deletes that volume.** A failed export
keeps the source and removes the previous STL.

## Troubleshooting and development

Open **Console** below the viewer to read OpenSCAD output.
OpenSCAD has five minutes per render and a 1 MiB log buffer per stream.
The Studio container can use up to 4 GiB of memory and 256 processes or threads.
The spinner shows elapsed time, including any wait for the renderer.

Check service status with `docker compose ps -a` and inspect logs with
`docker compose logs --tail=60 studio cfd`. The editor's `/health` endpoint
returns `OK`.

With Node.js 20+, OpenSCAD, Xvfb, xauth and Mesa installed, run the following commands.

```sh
cd studio
npm ci
npm test
openscad --export-format binstl -o public/example.stl public/example.scad
xvfb-run -a node tests/preview-check.mjs
xvfb-run -a npm start
```

Standalone Node uses `studio/data` and loopback port 8080 by default. Setting
`SCAD_PASSWORD` enables authentication and binds all interfaces. Use Compose
for CFD and the [worker tests](cfd/README.md#integration-tests).

## License

[ISC](LICENSE). Third-party dependencies retain their respective licenses.
