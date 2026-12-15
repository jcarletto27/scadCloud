"""Run inside the worker image, with an optional steady or pulse argument."""
import json
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen

base = 'http://127.0.0.1:8000/cfd/'
subprocess.run(['openscad','-o','/tmp/duct.stl','duct.scad'],check=True)
model = Path('/tmp/duct.stl').read_bytes()


def submit(mode):
    req = Request(base+mode+'/coarse/21000psia',model,{'Content-Type':'model/stl'})
    return base+json.load(urlopen(req))['id']


# Keep the numerical regression fixture at its original 102000 Pa.
# Validate the real input conversion before substituting the fixture.
fixture = '''
import worker, uvicorn
convert = worker.inlet_pa
assert convert(21000) == 144789903
assert convert(70000) == 482633011
for value in (20999,70001):
    try:
        convert(value)
    except worker.HTTPException as e:
        assert e.status_code == 422
    else:
        raise AssertionError(value)
worker.inlet_pa = lambda value: 102000 if convert(value) else None
uvicorn.run(worker.app, log_level="warning")
'''
with subprocess.Popen([sys.executable,'-c',fixture]) as worker:
    try:
        for _ in range(50):
            try:
                job = submit('steady')
                break
            except ConnectionError:
                time.sleep(.1)
            except OSError as error:
                if hasattr(error,'code'):
                    raise
                time.sleep(.1)
        json.load(urlopen(Request(job,method='DELETE')))
        for _ in range(50):
            if json.load(urlopen(job))['state']=='cancelled':
                break
            time.sleep(.1)
        else:
            raise AssertionError('Cancellation failed')
        mode = sys.argv[1] if len(sys.argv)>1 else 'volume'
        job = submit(mode)
        while True:
            status = json.load(urlopen(job))
            if status['state']!='running':
                break
            time.sleep(1)
        assert status['state']=='complete',status['log'][-2000:]
        assert len(urlopen(job+'/fluid.stl').read())>84
        if mode!='volume':
            result = json.load(urlopen(job+'/result.json'))
            assert result['index'] and result['lines'] and len(result['metrics'])==5
            for asset in ('slice','lines'):
                assert urlopen(job+'/'+asset+'.vtp').read()
            print(result['metrics'])
        print(mode,'passed')
    finally:
        worker.terminate()
