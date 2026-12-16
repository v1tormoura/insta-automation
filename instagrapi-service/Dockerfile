FROM python:3.12-slim

WORKDIR /app

# libmagic e tzdata são dependências de bibliotecas do instagrapi; o ffmpeg
# serve ao instagrapi para ler a duração/miniatura dos vídeos.
RUN apt-get update && apt-get install -y --no-install-recommends \
    libmagic1 \
    tzdata \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app/ ./app/

# Usuário sem privilégios; o volume de uploads é do mesmo uid do app (node = 1000).
RUN useradd --uid 1000 --no-create-home --shell /usr/sbin/nologin igsvc
USER igsvc

EXPOSE 8000

# UM worker só: o pool de sessões e os travamentos por conta vivem na memória
# deste processo — com dois workers cada um teria o seu pool.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
