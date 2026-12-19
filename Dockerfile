FROM python:3.12-slim
WORKDIR /app
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt && useradd -m morpheus && mkdir /data && chown morpheus /data
COPY backend/ backend/
COPY frontend/dist/ frontend/dist/
COPY frontend/index.html frontend/
ENV DB_PATH=/data/morpheus.db PYTHONDONTWRITEBYTECODE=1
USER morpheus
EXPOSE 8765
CMD ["python","-m","uvicorn","backend.main:app","--host","0.0.0.0","--port","8765"]
