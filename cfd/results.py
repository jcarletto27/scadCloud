import json
from pathlib import Path
import numpy as np
import pyvista as pv


def speed(u):
    return np.linalg.norm(u,axis=1)


def export(root,bounds):
    print('Stage: Sampling fields')
    Path('case.foam').touch()
    reader = pv.OpenFOAMReader('case.foam')
    reader.enable_all_patch_arrays()
    peaks = np.full(5,-np.inf)
    best = None
    for t in reader.time_values:
        if t<=0:
            continue
        reader.set_active_time_value(t)
        data = reader.read()
        grid = data['internalMesh']
        patches = data['boundary']
        inlet = patches['inlet'].cell_centers().points.copy()
        inlet[:,2] += min(.0002,bounds[-1]*.001)
        ids = grid.find_containing_cell(inlet)
        if not np.any(ids>=0):
            raise ValueError('No inlet cells, check bore and mesh size')
        p = grid.cell_data['p'][ids[ids>=0]]
        out = patches['outlet'].cell_data
        metrics = [speed(out['U']).max(), p.max()-101325,
                   patches['walls'].cell_data['p'].max(),
                   p.mean()-out['p'].mean(),grid.cell_data['k'].max()]
        if metrics[0]>peaks[0]:
            best = t
        peaks = np.maximum(peaks,metrics)
    if best is None or not np.isfinite(peaks).all():
        raise ValueError('Missing or invalid solver output')
    reader.set_active_time_value(best)
    grid = reader.read()['internalMesh']
    cut = grid.slice(normal='y').triangulate()
    seeds = pv.PolyData(inlet[ids>=0][::max(1,len(ids)//60)])
    lines = grid.streamlines_from_source(seeds,vectors='U',integration_direction='forward',
                                         max_steps=800,max_length=2*grid.length)
    cut.point_data['speed'] = speed(cut.point_data['U'])
    cut.save(root/'slice.vtp')
    lines.save(root/'lines.vtp')
    paths = [line.points.tolist() for line in lines.cell]
    payload = dict(metrics=peaks.tolist(),time=best,points=cut.points.ravel().tolist(),
                   index=cut.faces.reshape(-1,4)[:,1:].ravel().tolist(),
                   p=cut.point_data['p'].tolist(),speed=cut.point_data['speed'].tolist(),
                   lines=paths)
    (root/'result.json').write_text(json.dumps(payload,allow_nan=False))
    print('Sampled maxima',peaks,'at peak outlet frame',best,'streamlines',len(paths))
