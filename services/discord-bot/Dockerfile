FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY pyproject.toml README.md ./
COPY src ./src
COPY config/tudev.example.yaml ./config/tudev.example.yaml

RUN pip install .

# Persist draft queue across container restarts by mounting /app/data
VOLUME ["/app/data"]

CMD ["tudev-discord-bot"]
