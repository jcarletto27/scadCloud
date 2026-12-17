# Airflow simulation reference

See the [SCAD preparation guide](SCAD-guide.md) for model requirements.

## Duct benchmark

**Simulate → Run duct benchmark** runs the bundled [duct](duct.scad)
with a 16 mm bore, 30 mm length and coarse mesh. It uses the steady
preset at 102,000 Pa total inlet pressure, 101,325 Pa static outlet
pressure and 300 K. It ignores the editor source, mesh and pressure
controls. The graph shows the initial pressure residual for each iteration
on a log scale clipped to 1e-6 through 1. The amber line marks 0.001.

The benchmark checks 500 iterations, the last 20 pressure residuals below
0.001, positive flow with under 1% mass imbalance, peak outlet speed
within 5% of 33.87 m/s, and at least one streamline. These are regression
tolerances chosen for this fixture. The speed reference comes from an
earlier run of this same model. It is not an experimental measurement.
The mass check sums density × axial velocity × face area on each end
plane, using ideal-air density from static pressure and temperature.
The absolute difference is divided by inlet mass flow.

**Download benchmark case** saves the OpenFOAM case including the mesh,
fields and `checks.json`. Review failed checks before comparing designs.
Only passing benchmarks enter Saved runs. Passing checks verify numerical
repeatability for this fixture. They do not establish physical accuracy,
mesh independence or high-pressure validity.

## Fluid domain and mesh

The worker subtracts the solid from a box padded on each side by 8% of the
larger transverse span, extending 60 mm downstream. It seals the outside
of the base footprint with a short collar. The STL and color preview show
this Boolean volume before meshing, including isolated cavities. The mesh
uses metres. blockMesh sets inlet, outlet and side casing patches.
snappyHexMesh refines the remaining STL walls and retains the region
connected to a point in the downstream extension. Air around the part can
remain connected to this region. The sides are confined walls. The domain therefore models confined flow. Thin walls and small bores can be lost on a
coarse mesh. Check the geometry and repeat on finer meshes.

## High-Pressure Pulse

Select **Simulate → High-Pressure Pulse**. Set peak absolute static pressure
(1–20 MPa), temperature (600–2000 K), duration (0.5–5 ms) and total time
(2–10 ms in 0.1 ms steps, at least the duration). The API uses integer Pa,
K and microseconds. Both inlet tables decay linearly from their peaks at
time zero to 101325 Pa and 300 K, then hold. Velocity has zero normal
gradient at both ends. The downstream pressure uses waveTransmissive with
gamma 1.4 and a 1 m relaxation length. Reflections are still possible,
especially from the confined sides.

rhoCentralFoam uses perfect gas air with constant transport and heat
capacity, Kurganov fluxes, van Leer reconstruction and adaptive stepping
(initial 100 ns, target maximum Courant number 0.3). Choose compressible
k-omega SST or viscous laminar flow with no-slip adiabatic walls. The
laminar summary records zero modeled k. Fine grids can exceed the job
timeout. Check mesh and time sensitivity before drawing conclusions.

**Play** or drag the time slider to view XZ slices on a fixed scale for
each field. **Frame VTP** downloads the selected sample. Each frame from
0.1 ms through the end has a JSON and VTP file under the job URL using
the stem in result.json. The four curves give peak outlet speed,
area-weighted mean outlet gauge pressure, maximum near-inlet cell gauge
pressure and maximum absolute internal wall pressure. Gauge values use
101325 Pa. Backpressure is a proxy near the prescribed inlet. The internal
wall mask uses fluid regions connected to inlet cells after excluding
the downstream extension by cell center. Side openings or mesh leaks can
include exterior surfaces. Sampling can miss peaks between frames.

Run the worker smoke test with `python smoke.py sst` or
`python smoke.py laminar` inside the rebuilt image for a 2 ms duct run.

## Reading a run

The two legacy presets use ideal air, adiabatic no-slip walls, k-epsilon RANS and a
101325 Pa static outlet. Steady uses rhoSimpleFoam for 500 iterations with
constant total inlet pressure and 300 K. Transient uses sonicFoam with
static inlet pressure and temperature decaying linearly from the input
pressure and 350 K to ambient and 300 K over 1 ms. It runs to 1.2 ms with
a fixed 0.5 microsecond step. The presets prescribe different pressure quantities.

Enter 21,000–70,000 whole PSI absolute (PSIA). The worker converts to
pascals for OpenFOAM. Output pressures remain in Pa. The ideal-air presets
have not been validated at these inlet pressures.

Metrics use the last steady field or independent maxima over transient
fields written every 0.1 ms starting at 0.1 ms. Peaks between writes can
be missed. Near-inlet samples use the cells containing points just inside
each inlet face, offset by 0.1% of domain length up to 0.2 mm.

| Column | Definition |
| --- | --- |
| Outlet speed | Maximum velocity magnitude at the far outlet, m/s. This is 60 mm beyond the physical exit. |
| Inlet gauge | Maximum near-inlet static pressure minus 101325 Pa, a backpressure proxy. |
| Wall abs | Maximum static pressure on the STL walls, Pa. Includes exposed outer surfaces and collar, excludes box casing. |
| Δp | Arithmetic mean near-inlet static pressure minus mean outlet static pressure, Pa. Can be negative during pressure recovery. |
| k | Maximum modeled turbulent kinetic energy across fluid cells, m²/s². |

The viewer and VTP downloads use the frame with highest outlet speed.
The pressure and speed maps share an XZ center slice. The lines trace the
instantaneous velocity field from inlet seeds. Each map uses its own color
range. Compare numbers and units across runs. These are exploratory
cold-flow calculations. Completion does not guarantee convergence. Inspect
residuals, continuity, Courant numbers and mesh sensitivity. High pressure
ratios can cause instability. No combustion, thermal stress or safe operating
limits are modeled.

The worker accepts one job at a time with a one-hour timeout. Cancellation
stops the process group. The last ten jobs' downloads are temporary and
disappear on worker recreation. The comparison table stores up to 100
summaries per project in this browser. Download VTP and STL files to keep
them. The raw case is removed after processing.

## Integration tests

Run the fixed benchmark from the repository root with
`docker compose run --rm --no-deps cfd python smoke.py benchmark`.
Run the other worker integration checks with
`docker compose run --rm --no-deps cfd python smoke.py steady` and repeat
with `pulse` in place of `steady`. Both exercise cancellation and downloads.
They check the PSIA conversion and limits separately and use a 102000 Pa
fixture for numerical regression.
