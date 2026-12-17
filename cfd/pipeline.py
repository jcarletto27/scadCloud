import os, sys, subprocess, re
from pathlib import Path
import pyvista as pv
import numpy as np

root, mode, grade, pressure, *options = sys.argv[1:]
central = mode == 'high'
if central:
    temperature, duration_us, end_us, model = options
    duration, end = int(duration_us)/1e6, int(end_us)/1e6
root = Path(root).resolve()
(root/'case').mkdir()
os.chdir(root/'case')
os.environ['PWD'] = os.getcwd()
for folder in ['system','constant/triSurface','0']:
    Path(folder).mkdir(parents=True,exist_ok=True)


def run(*args):
    print('Stage:', *args)
    subprocess.run(args,check=True)


def write(path, body, kind='dictionary'):
    Path(path).write_text('FoamFile\n{ version 2.0; format ascii; class '+kind+
                          '; object '+Path(path).name+'; }\n'+body+'\n')


def volume():
    print('Stage: Extracting air in mm')
    solid = pv.read('../model.stl').clean()
    if not solid.is_manifold or abs(solid.bounds[4])>0.0001:
        raise ValueError('Expected a watertight solid starting at Z=0 mm')
    x,X,y,Y,_,z = solid.bounds
    # Seal the exterior of the mounting face so the inlet feeds only bores.
    base = solid.extract_cells(solid.cell_centers().points[:,2]<1e-5).extract_surface()
    loops = base.extract_feature_edges(boundary_edges=True,feature_edges=False,
        manifold_edges=False,non_manifold_edges=False).strip(join=True)
    polygons = []
    for line in loops.cell:
        pts = line.points[:,:2]
        if np.allclose(pts[0],pts[-1]):
            polygons.append(pts[:-1])
    if len(polygons)<2:
        raise ValueError('Provide a flat mounting face with an open inlet bore')
    def area(p):
        return abs(np.sum(p[:,0]*np.roll(p[:,1],1)-p[:,1]*np.roll(p[:,0],1)))
    outer = max(polygons,key=area)
    pad = max(X-x,Y-y)*.08
    x,X,y,Y,z = x-pad,X+pad,y-pad,Y+pad,z+60
    box = f'translate([{x},{y},0]) cube([{X-x},{Y-y},{z}]);'
    Path('air.scad').write_text(f'''difference(){{
      {box}
      import("../model.stl");
      linear_extrude(height={min(2,(z-60)/4)}) difference(){{
        translate([{x-1},{y-1}]) square([{X-x+2},{Y-y+2}]);
        polygon({outer.tolist()});
      }}
    }}''')
    run('openscad','--export-format','binstl','-o','../fluid.stl','air.scad')
    air = pv.read('../fluid.stl')
    centres = air.cell_centers().points
    lo,hi = centres.min(0),centres.max(0)
    wall = air.extract_cells(((centres>lo+1e-5)&(centres<hi-1e-5)).all(1)).extract_surface()
    wall.points *= .001
    wall.save('constant/triSurface/solid.stl')
    return np.array([x,X,y,Y,z])*.001


def mesh(bounds):
    x,X,y,Y,z = bounds
    step = max(X-x,Y-y,z)/dict(coarse=36,medium=60,fine=90)[grade]
    cells = ' '.join(str(max(8,round(n/step))) for n in (X-x,Y-y,z))
    write('system/blockMeshDict',f'''
scale 1;
vertices (({x} {y} 0) ({X} {y} 0) ({X} {Y} 0) ({x} {Y} 0)
          ({x} {y} {z}) ({X} {y} {z}) ({X} {Y} {z}) ({x} {Y} {z}));
blocks (hex (0 1 2 3 4 5 6 7) ({cells}) simpleGrading (1 1 1));
edges ();
boundary (
 inlet {{type patch; faces ((0 3 2 1));}}
 outlet {{type patch; faces ((4 5 6 7));}}
 casing {{type wall; faces ((0 1 5 4)(1 2 6 5)(2 3 7 6)(3 0 4 7));}}
);
mergePatchPairs ();
''')
    write('system/snappyHexMeshDict','''
castellatedMesh true;
snap true;
addLayers false;
geometry { solid.stl { type triSurfaceMesh; name walls; } }
castellatedMeshControls {
 maxLocalCells 1500000; maxGlobalCells 1500000; minRefinementCells 0;
 nCellsBetweenLevels 3; features ();
 refinementSurfaces { walls { level (1 2); patchInfo { type wall; } } }
 resolveFeatureAngle 30; refinementRegions {};
 allowFreeStandingZoneFaces true;
 locationInMesh (%g %g %g);
}
snapControls {
 nSmoothPatch 3; tolerance 1.5; nSolveIter 30; nRelaxIter 5;
}
addLayersControls {}
meshQualityControls {
 maxNonOrtho 65; maxBoundarySkewness 20; maxInternalSkewness 4;
 maxConcave 80; minVol 1e-18; minTetQuality 1e-12; minArea -1;
 minTwist 0.02; minDeterminant 0.001; minFaceWeight 0.02;
 minVolRatio 0.01; minTriangleTwist -1; nSmoothScale 4; errorReduction 0.75;
}
mergeTolerance 1e-6;
'''%(x+.517*(X-x),y+.513*(Y-y),z*.955))
    run('blockMesh')
    run('snappyHexMesh','-overwrite')
    print('Stage: Checking mesh and patches')
    report = subprocess.check_output(['checkMesh'],text=True)
    print(report)
    if 'Mesh OK.' not in report or not re.search(r'Number of regions:\s+1\b',report):
        raise ValueError('Mesh checks failed or fluid regions are disconnected')
    for patch in ['inlet','outlet','walls']:
        if not re.search(r'^\s*'+patch+r'\s+[1-9]\d*\s+',report,re.M):
            raise ValueError('No faces on '+patch+' patch. Check openings and resolution.')


def setup():
    pulse = central or mode == 'pulse'
    solver = 'sonicFoam' if pulse else 'rhoSimpleFoam'
    times = ('endTime 0.0012; deltaT 5e-7; writeInterval 200;' if pulse else
             'endTime 500; deltaT 1; writeInterval 500;')
    if central:
        solver = 'rhoCentralFoam'
        times = (f'endTime {end}; deltaT 1e-7; adjustTimeStep yes; maxCo 0.3; '
                 'writeControl adjustableRunTime; writeInterval 0.0001; timePrecision 12;')
    else:
        times += ' writeControl timeStep;'
    write('system/controlDict',f'''
application {solver};
startFrom startTime; startTime 0; stopAt endTime; {times}
writeFormat binary; writePrecision 10;
runTimeModifiable false;
''')
    reconstruction = """
fluxScheme Kurganov;
interpolationSchemes {
 default linear;
 reconstruct(rho) vanLeer;
 reconstruct(U) vanLeerV;
 reconstruct(T) vanLeer;
}
""" if central else "interpolationSchemes { default linear; }"
    write('system/fvSchemes',reconstruction+'ddtSchemes { default '+('Euler' if pulse else 'steadyState')+'''; }
gradSchemes { default cellLimited Gauss linear 1; }
divSchemes {
 default Gauss upwind;
 '''+('div(tauMC) Gauss linear; div(phi,k) Gauss vanLeer; div(phi,omega) Gauss vanLeer;' if central else '')+'''

 div(((rho*nuEff)*dev2(T(grad(U))))) Gauss linear;
 div(((muEff)*dev2(T(grad(U))))) Gauss linear;
 div(U) Gauss linear;
}
laplacianSchemes { default Gauss linear limited 0.5; }
snGradSchemes { default limited 0.5; }
wallDist { method meshWave; }
''')
    write('system/fvSolution','''
solvers {
 "rho.*" {solver diagonal;}
 "(p|U|k|epsilon|omega|h|e).*" {
  solver PBiCGStab; preconditioner diagonal; tolerance 1e-8; relTol 0.01;
 }
}
PIMPLE { nOuterCorrectors 1; nCorrectors 2; nNonOrthogonalCorrectors 0; }
PISO { nCorrectors 2; nNonOrthogonalCorrectors 0; }
SIMPLE { nNonOrthogonalCorrectors 0; }
'''+('' if pulse else '''
relaxationFactors {
 fields {p 0.25; rho 0.1;}
 equations {".*" 0.6;}
}
'''))
    write('constant/thermophysicalProperties','''
thermoType {
 type %s; mixture pureMixture; transport const; thermo hConst;
 equationOfState perfectGas; specie specie; energy %s;
}
mixture {
 specie {molWeight 28.96;}
 thermodynamics {Cp 1005; Hf 0;}
 transport {mu 1.8e-5; Pr 0.71;}
}
'''%(('hePsiThermo','sensibleInternalEnergy') if pulse else ('heRhoThermo','sensibleEnthalpy')))
    laminar = central and model == 'laminar'
    write('constant/turbulenceProperties','simulationType laminar;' if laminar else '''
simulationType RAS;
RAS { RASModel %s; turbulence on; printCoeffs on; }
'''%('kOmegaSST' if central else 'kEpsilon'))
    def field(name,dim,value,inlet,outlet,wall):
        def bc(spec):
            return 'type '+spec+'; value uniform '+value+';'
        write('0/'+name,f'''
dimensions [{dim} 0 0 0];
internalField uniform {value};
boundaryField {{
 inlet {{ {inlet} }}
 outlet {{ {bc(outlet)} }}
 "(walls|casing)" {{ {bc(wall)} }}
}}
''','volVectorField' if name=='U' else 'volScalarField')
    def feed(high,low):
        if central:
            tail = f'({end} {low})' if end > duration else ''
            return (f'type uniformFixedValue; uniformValue table ((0 {high})'
                    f'({duration} {low}){tail}); value uniform {high};')
        if pulse:
            return f'uniformValue table ((0 {high})(0.001 {low})(0.0012 {low})); type uniformFixedValue; value uniform {high};'
        if high == pressure:
            return f'type totalPressure; rho rho; psi none; gamma 1.4; p0 uniform {high}; value uniform {high};'
        return f'type fixedValue; value uniform {high};'
    exit_bc = ('waveTransmissive; psi thermo:psi; gamma 1.4; fieldInf 101325; lInf 1'
               if central else 'fixedValue')
    field('p','1 -1 -2 0','101325',feed(pressure,101325),exit_bc,'zeroGradient')
    field('T','0 0 0 1','300',feed(temperature if central else 350 if pulse else 300,300),'zeroGradient','zeroGradient')
    if central:
        field('U','0 1 -1 0','(0 0 0)','type zeroGradient;','zeroGradient','noSlip')
    else:
        field('U','0 1 -1 0','(0 0 0)','type pressureInletOutletVelocity; value uniform (0 0 0);','pressureInletOutletVelocity','noSlip')
    if laminar:
        return solver
    for name,dim,val,wall in [('k','0 2 -2 0','1','kqRWallFunction'),
                              ('omega','0 0 -1 0','500','omegaWallFunction') if central else ('epsilon','0 2 -3 0','50','epsilonWallFunction'),
                              ('nut','0 2 -1 0','0','nutkWallFunction'),
                              ('alphat','1 -1 -1 0','0','compressible::alphatWallFunction')]:
        inlet = 'calculated' if val=='0' else 'fixedValue'
        field(name,dim,val,f'type {inlet}; value uniform {val};',
              'calculated' if val=='0' else 'zeroGradient',wall)
    return solver


if mode == 'benchmark':
    (root/'benchmark').touch()
    run('openscad','--export-format','binstl','-o','../model.stl',
        str(Path(__file__).with_name('duct.scad')))
bounds = volume()
if mode != 'volume':
    solver = setup()
    mesh(bounds)
    run(solver)
    import results
    results.export(root, bounds, int(end_us)//100 if central else 0)
    if mode == 'benchmark':
        import shutil
        shutil.make_archive(str(root/'case'),'zip',root/'case')
