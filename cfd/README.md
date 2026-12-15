# Airflow simulation reference

See the [SCAD preparation guide](SCAD-guide.md) for model requirements.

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

## Reading a run

Both presets use ideal air, adiabatic no-slip walls, k-epsilon RANS and a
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

Run the worker integration checks from the repository root with
`docker compose run --rm --no-deps cfd python smoke.py steady` and repeat
with `pulse` in place of `steady`. Both exercise cancellation and downloads.
They check the PSIA conversion and limits separately and use a 102000 Pa
fixture for numerical regression.
