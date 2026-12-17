import json
from pathlib import Path
import numpy as np
import pyvista as pv


def speed(u):
    return np.linalg.norm(u,axis=1)


def mass_flow(patch):
    # Both end planes are normal to Z. Preserve the sign of reverse flow.
    fields = patch.cell_data
    area = patch.compute_cell_sizes(length=False,volume=False).cell_data['Area']
    density = fields['p']/(287.1*fields['T'])
    return float(np.sum(area*density*fields['U'][:,2]))


def slice_frame(grid, path):
    cut = grid.slice(normal='y').triangulate()
    cut.point_data['speed'] = speed(cut.point_data['U'])
    cut.save(path)
    return dict(points=cut.points.ravel().tolist(),
                index=cut.faces.reshape(-1,4)[:,1:].ravel().tolist(),
                p=cut.point_data['p'].tolist(), speed=cut.point_data['speed'].tolist())


def internal_faces(grid, walls, inlet_ids, exit_z):
    # Removing the extension separates the duct from air around the body.
    upstream = grid.cell_centers().points[:,2] < exit_z
    part = grid.extract_cells(upstream).connectivity()
    regions = np.full(grid.n_cells,-1,dtype=int)
    regions[part.cell_data['vtkOriginalCellIds']] = part.cell_data['RegionId']
    fed = np.unique(regions[inlet_ids])
    centres = walls.cell_centers().points
    # Boundary polygons share their vertices with the static volume mesh.
    # Require every vertex to belong to an inlet-connected region.
    fed_points = part.points[np.isin(part.point_data['RegionId'],fed[fed>=0])]
    vertices = set(map(tuple,fed_points))
    tagged = walls.copy(deep=False)
    tagged.point_data['inside'] = np.array([tuple(p) in vertices for p in walls.points],np.float32)
    mask = (centres[:,2] < exit_z) & (tagged.point_data_to_cell_data()['inside'] == 1)
    if not mask.any():
        raise ValueError('No internal wall faces, check duct connectivity and resolution')
    return mask


def export(root,bounds,expected=0):
    frames = []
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
        for field in ('p','T'):
            values = grid.cell_data[field]
            if not np.isfinite(values).all() or values.min() <= 0:
                raise ValueError(f'Invalid absolute {field} at {t}')
        inlet = patches['inlet'].cell_centers().points.copy()
        inlet[:,2] += min(.0002,bounds[-1]*.001)
        ids = grid.find_containing_cell(inlet)
        if not np.any(ids>=0):
            raise ValueError('No inlet cells, check bore and mesh size')
        p = grid.cell_data['p'][ids[ids>=0]]
        out = patches['outlet'].cell_data
        if expected and not frames:
            face_mask = internal_faces(grid,patches['walls'],ids[ids>=0],bounds[-1]-.060)
        wall_p = patches['walls'].cell_data['p']
        metrics = [speed(out['U']).max(), p.max()-101325,
                   wall_p[face_mask].max() if expected else wall_p.max(),
                   p.mean()-out['p'].mean(),grid.cell_data['k'].max() if 'k' in grid.cell_data else 0.]
        if expected:
            if abs(t-(len(frames)+1)*.0001)>1e-9:
                raise ValueError('Unexpected frame time')
            stem = f'frame{len(frames):03d}'
            frame = slice_frame(grid,root/(stem+'.vtp'))
            (root/(stem+'.json')).write_text(json.dumps(frame,allow_nan=False))
            area = patches['outlet'].compute_cell_sizes(length=False,volume=False).cell_data['Area']
            frames.append(dict(time=t,stem=stem,velocity=float(metrics[0]),
                               overpressure=float(np.average(out['p'],weights=area)-101325),
                               backpressure=float(metrics[1]),wall=float(metrics[2]),
                               pMin=min(frame['p']),pMax=max(frame['p']),speedMax=max(frame['speed'])))
        if metrics[0]>peaks[0]:
            best = t
        peaks = np.maximum(peaks,metrics)
    if len(frames)!=expected or best is None or not np.isfinite(peaks).all():
        raise ValueError('Missing or invalid solver output')
    reader.set_active_time_value(best)
    grid = reader.read()['internalMesh']
    payload = slice_frame(grid,root/'slice.vtp')
    seeds = pv.PolyData(inlet[ids>=0][::max(1,len(ids)//60)])
    lines = grid.streamlines_from_source(seeds,vectors='U',integration_direction='forward',
                                         max_steps=800,max_length=2*grid.length)
    lines.save(root/'lines.vtp')
    paths = [line.points.tolist() for line in lines.cell]
    payload.update(metrics=peaks.tolist(),time=best,lines=paths,frames=frames)
    if (root/'benchmark').exists():
        from benchmark import assess
        report = assess((root/'log').read_text(errors='replace'),
                        mass_flow(patches['inlet']),mass_flow(patches['outlet']),
                        float(peaks[0]),best,len(paths))
        payload['benchmark'] = report
        Path('checks.json').write_text(json.dumps(report,allow_nan=False,indent=2))
    (root/'result.json').write_text(json.dumps(payload,allow_nan=False))
    print('Sampled maxima',peaks,'at peak outlet frame',best,'streamlines',len(paths))
