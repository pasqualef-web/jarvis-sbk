# L'immagine in cui girano i passi di SBK che PREPARANO i dati (unione, riconoscimento delle persone).
# Su Windows quei passi si fermano alla seconda scrittura di un file: qui girano in Linux.
#
# Dentro ci sono solo Python e i pacchetti che servono a quei passi, alle versioni del file `uv.lock` di SBK 0.1.0.
# Nessun dato e nessun codice di SBK: il codice lo si vede da fuori, in sola lettura, quando il container parte.
#
# Si costruisce una volta sola, dalla cartella del progetto:
#   docker build -t jarvis-sbk:0.1 sbk-contenitore
FROM python:3.12-slim

RUN pip install --no-cache-dir --disable-pip-version-check \
      pandas==3.0.0 pyarrow==23.0.0 numpy==2.4.2 python-dotenv==1.2.1 rapidfuzz==3.14.3 jellyfish==1.2.1 tzdata==2025.3 \
 && useradd --create-home --uid 1000 sbk

# niente file compilati scritti accanto al codice, testi in UTF-8, la casa in memoria
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUTF8=1 PYTHONIOENCODING=utf-8 HOME=/tmp/casa

LABEL jarvis-sbk="sbk" descrizione="Jarvis SBK: passi di preparazione dei dati di SBK, senza rete"

USER sbk
WORKDIR /sbk
