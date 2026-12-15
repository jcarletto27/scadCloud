# Preparing an OpenSCAD model for Simulate

**No special labels are required.** The solver receives a rendered STL.
Module names, comments, colors and variable names do not select parts or
assign boundary conditions. Set pressure, solver mode and mesh resolution
in the Simulate panel.

## Geometry checklist

- Work in millimetres and orient the flow along positive Z.
- Render only the solid material around the passage. Leave the air space
  empty. The simulator generates that volume.
- Start the solid at Z = 0 with one flat base around the inlet. Every
  through-hole in that face can admit air. Omit mounting holes or plug
  unused openings in the simulation version.
- End the passage at the highest Z coordinate. Remove anything projecting
  beyond the intended exit. The worker adds 60 mm downstream automatically.
- Use a watertight solid with a continuous passage. A watertight solid
  means the material has a closed surface, including the bore walls.
  Leave both ends of the air passage open.
- For the center slice, place the passage through the middle of the
  model's Y extent. Off-center branches may fall outside the slice.

## Example with a separate simulation view

```openscad
// All lengths in mm. Flow goes from Z = 0 toward +Z.
simulation_view = true;
length_mm = 30;
outer_d = 30;
bore_d = 16;
$fn = 48;

module duct() {
    difference() {
        cylinder(h = length_mm, d = outer_d);
        // Extend the cutter beyond both faces to leave open ends.
        translate([0, 0, -1])
            cylinder(h = length_mm + 2, d = bore_d);
    }
}

module assembly() {
    duct();
    // Add display-only parts here.
}

if (simulation_view) duct();
else assembly();
```

The switch is ordinary OpenSCAD code. Set it to true yourself before
running the simulation. Calling a module elsewhere at the top level also
adds its geometry to the render.

## Verify before running

1. Select **Simulate → Generate Fluid Volume → Inspect volume**.
2. Rotate the model. Check that blue covers only the intended inlet and
   orange spans the far end of the extension. Translucent surfaces show
   the remaining boundaries. This preview precedes meshing.
3. Correct unwanted openings in the source. **Run Simulation** renders
   the current source again, so regenerate the preview after any edit.

The reported outlet speed is measured at the orange plane. For sampling
details and limitations, see [Reading a run](README.md#reading-a-run).
