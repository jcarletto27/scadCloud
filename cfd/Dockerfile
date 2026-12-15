FROM python:3.11-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends openfoam openscad libgl1 libxt6 libxrender1 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir fastapi uvicorn pyvista==0.46.4 vtk==9.5.2 numpy==2.2.6
ENV WM_PROJECT_DIR=/usr/share/openfoam FOAM_ETC=/usr/share/openfoam/etc QT_QPA_PLATFORM=offscreen HOME=/tmp
WORKDIR /worker
COPY . .
USER 1000
CMD ["uvicorn","worker:app","--host","0.0.0.0"]
