// Flange coupling
$fn = 96;

diameter = 72; // [65:1:110]
height = 10; // [5:15]
bore = 20; // [4:30]
bolts = 6; // [3,4,6,8,12]

difference() {
    union() {
        // Base plate and raised hub
        cylinder(h = height, d = diameter);
        cylinder(h = 16, d1 = 48, d2 = 38);
        cylinder(h = 23, d = 36);
    }

    // Center bore
    translate([0, 0, -1])
        cylinder(h = 25, d = bore);

    // Bolt circle
    for (i = [0 : bolts - 1]) {
        rotate([0, 0, i * 360 / bolts])
            translate([28, 0, -1])
                cylinder(h = height + 2, d = 8);
    }
}
