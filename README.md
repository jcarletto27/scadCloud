# scadCloud

scadCloud is a browser-based OpenSCAD editor. Write or upload a design,
adjust parameters, preview changes, and save the source and STL on the server.
Docker bundles OpenSCAD, a virtual display for PNG previews, and the Three.js viewer.

## Quick start

Install Docker with the Compose plugin. Run the commands below from the
directory containing `compose.yaml`.

For a **new checkout**, create a private `.env` with a random password.
This command requires OpenSSL and leaves an existing `.env` untouched.

```sh
if [ ! -e .env ]; then
  (umask 077 && password=$(openssl rand -hex 24) &&
    printf 'SCAD_PASSWORD=%s\nSTUDIO_PORT=8487\nSTUDIO_BIND=127.0.0.1\n' "$password" > .env)
fi
```

If you already have a configuration, make sure it includes `SCAD_PASSWORD`.
Start the service and wait for its health check.

```sh
docker compose up --build -d --wait
```

Open [scadCloud](http://127.0.0.1:8487) on the Docker host. Sign in as
**admin** using the password stored in `.env`. Try **Parameters** on the
sample flange, change the bore diameter, then choose **Render** to rotate
the model. **Save & render** saves it to the current project.

## Configuration and remote access

| Setting | Compose default | Purpose |
| --- | --- | --- |
| `SCAD_PASSWORD` | Required | Shared password for the `admin` account |
| `STUDIO_PORT` | `8080` | Host port, set to `8487` in the quick start |
| `STUDIO_BIND` | `127.0.0.1` | Host IPv4 address on which Docker publishes the service |

The container listens on port 8080. To allow LAN access, set `STUDIO_BIND`
to the host's LAN address or `0.0.0.0` for all IPv4 interfaces. Apply changes
with `docker compose up -d --wait`. Use the server's address and published
port from other devices.

All users share files and permissions. HTTP Basic authentication sends
credentials without encryption over plain HTTP. Use HTTPS through a reverse
proxy or a private encrypted connection for remote access. Restrict access
to trusted users and designs. OpenSCAD can read files available to its process.

## Troubleshooting

If the page does not open, check the published address, health and logs.

```sh
docker compose port studio 8080
docker compose ps -a
docker compose logs --tail=60 studio
curl -fsS http://127.0.0.1:8487/health
```

Adjust the health URL if you changed the bind address or port. A healthy
server returns `OK`. After updating the source, rerun the quick start build
command. The build checks native PNG rendering with `$preview` enabled.

## Editor shortcuts

| Action | Windows and Linux | macOS |
| --- | --- | --- |
| Preview PNG | Ctrl+Enter | ⌘+Enter |
| Render interactive STL | Ctrl+Shift+Enter | ⌘+Shift+Enter |
| Save source and export STL | Ctrl+S | ⌘+S |

Edit the sample or choose **New**. Enter a filename without the extension.
**Save & render** (Ctrl+S or Command+S) writes the source and automatically
exports a binary STL. Drag to orbit, right-drag to pan and scroll to zoom.
The viewer needs WebGL 2 and assumes one model unit equals one millimeter.
Use the file menu to reopen saved designs. Changing the name saves a copy.

## Editing

- **Live** requests a native OpenCSG PNG 750 ms after the most recent edit.
  Ctrl+Enter (⌘+Enter on Mac) previews immediately. Preview is a fixed image and leaves saved files alone.
  Turn Live off to return to the last mesh.
- **Ctrl+Shift+Enter** (⌘+Shift+Enter on Mac) renders a temporary interactive STL. **Measure** lets you click
  two surface points for straight-line distance. Volume assumes a closed,
  consistently oriented mesh and millimeter units.
- **Console** shows render duration and OpenSCAD output. **Export** uses
  the current editor text. Use 3MF or OFF for solids and SVG or DXF for 2D
  designs. To export a 2D outline of a solid, use OpenSCAD's projection().
  Saving a 2D design preserves the source even though STL generation fails.
- **Parameters** edits simple literal assignments, one per line, outside
  brace blocks. Try these examples or change the sample flange parameters.

```openscad
width = 24; // [5:1:60]
sides = 6; // [3,4,6,8]
rounded = true;
label = "Part";
$fn = $preview ? 24 : 120;
```

- **History** keeps up to 20 previous saved sources per design. Restore
  loads a draft. Save to commit it. Deleting a SCAD file removes its history.
- One unsaved recovery draft per project is stored in browser local storage.
  Return to that project in the same browser to recover it. Only use this
  on trusted devices. Concurrent tabs can overwrite each other's draft.

## Files

The project selector creates and switches between folders. Existing files
remain under Default. Other projects can reference shared SCAD libraries
from Default using `include` or `use`. Project names organize files and all
users share access. **Files → Gallery** displays STL thumbnails using WebGL.

Use **Files** to search by name, filter by extension, upload, download,
rename or delete. SCAD uploads automatically generate an STL. Uploads
require an unused base name. Standalone STL uploads accept binary or
ASCII meshes up to 32 MiB.

**Preview** opens an STL and creates an unsaved SCAD draft that imports
the mesh. Save the draft under its own name. Renaming a design moves
both files together. References in other designs must be updated manually.
Deleting removes only the selected file and cannot be undone.
If you delete a source and keep its STL, the STL reserves that name.

## Storage and limits

Source and STL files live in the Compose volume mounted at /data.
`docker compose down` keeps this volume. **Adding `-v` deletes saved projects and history.**
A failed export keeps the source and removes the previous STL.
One interactive render and one save can run concurrently. Each has a 30 second timeout and a 512 KiB JSON request limit.

## Local development

With Node.js 20+, OpenSCAD, Xvfb, xauth and Mesa installed, run the following commands.

```sh
npm ci
npm test
openscad --export-format binstl -o public/example.stl public/example.scad
xvfb-run -a node preview-check.mjs
xvfb-run -a npm start
```

Local development needs an X display for PNG rendering. Install Xvfb,
xauth and Mesa for headless use, or run npm start inside a graphical session.
Direct Node startup uses loopback port 8080 unless SCAD_PASSWORD is exported,
in which case it binds all interfaces with authentication. Node saves to
./data unless DATA_DIR is set. Compose loads .env automatically.

## License

scadCloud is distributed under the [ISC License](LICENSE). Third-party dependencies retain their respective licenses.
