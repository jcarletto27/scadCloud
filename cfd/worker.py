import re
import asyncio, tempfile, uuid, shutil, os, signal
from pathlib import Path
from benchmark import history
from typing import Literal
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
jobs = {}
active = set()


async def execute(folder, mode, grade, pressure, options):
    log = folder / 'log'
    with log.open('wb') as out:
        proc = await asyncio.create_subprocess_exec(
            'python', '-u', 'pipeline.py', str(folder), mode, grade, str(pressure), *map(str,options),
            stdout=out, stderr=out, start_new_session=True)
        try:
            code = await asyncio.wait_for(proc.wait(), 3600)
            return 'failed' if code else 'complete'
        except (asyncio.CancelledError, TimeoutError) as error:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            await proc.wait()
            return 'cancelled' if isinstance(error, asyncio.CancelledError) else 'timeout'
        finally:
            shutil.rmtree(folder / 'case', ignore_errors=True)


def inlet_pa(psia):
    if not 21000 <= psia <= 70000:
        raise HTTPException(422, 'Enter 21,000–70,000 PSI absolute')
    return round(psia * 6894.757293168)


@app.post('/cfd/{mode}/{grade}/{psia}psia')
async def start(request: Request, mode: Literal['volume','steady','pulse'],
                grade: Literal['coarse','medium','fine'], psia: int):
    return await enqueue(request,mode,grade,inlet_pa(psia))


@app.post('/cfd/benchmark')
async def benchmark():
    return await enqueue(None,'benchmark','coarse',102000)


@app.post('/cfd/high/{grade}/{pa}/{kelvin}/{duration}/{end}/{model}')
async def high(request: Request, grade: Literal['coarse','medium','fine'],
               pa: int, kelvin: int, duration: int, end: int, model: Literal['sst','laminar']):
    if not (1000000 <= pa <= 20000000 and 600 <= kelvin <= 2000 and
            500 <= duration <= 5000 and 2000 <= end <= 10000 and
            duration <= end and end % 100 == 0):
        raise HTTPException(422, 'Invalid pulse parameters or duration exceeds simulation time')
    return await enqueue(request,'high',grade,pa,(kelvin,duration,end,model))


async def enqueue(request,mode,grade,pressure,options=()):
    if active:
        raise HTTPException(409, 'Worker busy')
    key = uuid.uuid4().hex
    active.add(key)
    folder = Path(tempfile.mkdtemp())
    try:
        if request is not None:
            with (folder/'model.stl').open('wb') as out:
                async for chunk in request.stream():
                    if out.tell()+len(chunk)>32*1024**2:
                        raise HTTPException(413)
                    out.write(chunk)
        while len(jobs)>=10:
            old, _ = jobs.pop(next(iter(jobs)))
            shutil.rmtree(old)
        task = asyncio.create_task(execute(folder,mode,grade,pressure,options))
        task.add_done_callback(lambda _: active.discard(key))
        jobs[key] = folder, task
        return {'id': key}
    except BaseException:
        active.discard(key)
        shutil.rmtree(folder)
        raise


@app.api_route('/cfd/{key}', methods=['GET','DELETE'])
async def status(key: str, request: Request):
    if key not in jobs:
        raise HTTPException(404)
    folder, task = jobs[key]
    if request.method == 'DELETE':
        task.cancel()
    with (folder/'log').open('a+b') as stream:
        stream.seek(max(0,stream.tell()-12000))
        log = stream.read().decode(errors='replace')
    state = 'running'
    if task.done():
        state = 'cancelled' if task.cancelled() else 'failed' if task.exception() else task.result()
    data = dict(state=state,log=log)
    if (folder/'benchmark').exists():
        data['residuals'] = history((folder/'log').read_text(errors='replace'))
    return data


@app.get('/cfd/{key}/{asset}')
async def result(key: str, asset: str):
    if asset not in ('fluid.stl','result.json','slice.vtp','lines.vtp','case.zip') and not re.fullmatch(
            r'frame[0-9]{3}\.(json|vtp)', asset):
        raise HTTPException(404)
    if key not in jobs or key in active or not (jobs[key][0]/asset).is_file():
        raise HTTPException(404)
    return FileResponse(jobs[key][0]/asset)
