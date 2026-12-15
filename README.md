# scadCloud

Edit OpenSCAD in the browser, preview and measure models in Three.js,
save projects, and compare airflow simulations with OpenFOAM.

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

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Preview PNG | Ctrl+Enter | ⌘+Enter |
| Render interactive STL | Ctrl+Shift+Enter | ⌘+Shift+Enter |
| Save source and export STL | Ctrl+S | ⌘+S |

- **Live** previews edits automatically. **Render** opens a WebGL 2 model.
  Drag to orbit, right-drag to pan, and scroll to zoom. **Measure** uses mm.
- **Parameters** edits top-level literals such as `width = 24; // [5:1:60]`.
  **Console** shows OpenSCAD output.
- **Save & render** saves source and STL. **Export** also supports 3MF,
  OFF, SVG and DXF. **History** retains up to 20 previous sources per design.
- **Files** manages SCAD files and standalone STLs up to 32 MiB. Projects
  can import libraries from Default. Each browser keeps one draft per project.

## Simulate airflow

**The ideal-air model is unvalidated across the selectable pressure range.**
Results are exploratory and cannot establish safe operating limits.

1. Start with the [sample duct](cfd/duct.scad) or follow the
   [SCAD guide](cfd/SCAD-guide.md). The entire design is rendered.
   Flow follows +Z from every open bore at Z = 0.
2. Choose **Simulate → Generate Fluid Volume → Inspect volume**. Verify the
   blue inlet and orange outlet, located 60 mm beyond the physical exit.
3. Choose steady or transient flow, mesh resolution and **21,000–70,000
   PSI absolute** in whole units. Select **Run Simulation**.
4. Review the log, pressure and speed maps, streamlines and comparison
   table. Output pressures are in Pa. Outlet speed is sampled at the orange
   plane. See the [simulation reference](cfd/README.md) for metric definitions.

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

Check service status with `docker compose ps -a` and inspect logs with
`docker compose logs --tail=60 studio cfd`. The editor's `/health` endpoint
returns `OK`.

With Node.js 20+, OpenSCAD, Xvfb, xauth and Mesa installed, run the following commands.

```sh
npm ci
npm test
openscad --export-format binstl -o public/example.stl public/example.scad
xvfb-run -a node preview-check.mjs
xvfb-run -a npm start
```

Standalone Node uses `./data` and loopback port 8080 by default. Setting
`SCAD_PASSWORD` enables authentication and binds all interfaces. Use Compose
for CFD and the [worker tests](cfd/README.md#integration-tests).

## License

[ISC](LICENSE). Third-party dependencies retain their respective licenses.
