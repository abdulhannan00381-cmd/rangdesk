FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

# WeasyPrint needs Pango/HarfBuzz; Noto fonts give correct Urdu shaping in PDFs.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz0b libharfbuzz-subset0 libffi8 shared-mime-info \
        fonts-noto-core fonts-noto-extra fontconfig \
    && rm -rf /var/lib/apt/lists/* && fc-cache -f

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY . .
RUN useradd --create-home rangdesk && mkdir -p /data/media && chown -R rangdesk /app /data
USER rangdesk

EXPOSE 8000
ENTRYPOINT ["sh", "/app/entrypoint.sh"]
